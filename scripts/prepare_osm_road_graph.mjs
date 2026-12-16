#!/usr/bin/env node
/**
 * FixNow — Offline OpenStreetMap Regional Road Graph Preprocessor
 * Coverage: Islamabad & Rawalpindi, Pakistan (bbox: 33.48, 72.88, 33.76, 73.24)
 *
 * Usage:
 *   node scripts/prepare_osm_road_graph.mjs --input path/to/islamabad_rawalpindi.json
 *
 * Accepts an Overpass JSON extract (`{ elements: [...] }`) or GeoJSON/OSM JSON exported from
 * `osmium export` / Geofabrik Pakistan `.osm.pbf` clipped to:
 *   osmium extract -b 72.88,33.48,73.24,33.76 pakistan-latest.osm.pbf -o islamabad_rawalpindi.osm.pbf
 *   osmium tags-filter islamabad_rawalpindi.osm.pbf w/highway r/type=restriction -o roads.osm.pbf
 *   osmium export roads.osm.pbf -f geojson ... (or Overpass API JSON)
 *
 * Output:
 *   public/data/islamabad_rawalpindi_road_graph.json
 */

import fs from 'node:fs';
import path from 'node:path';

const BOUNDS = {
  minLat: 33.48,
  maxLat: 33.76,
  minLng: 72.88,
  maxLng: 73.24,
};

const DRIVABLE_HIGHWAYS = new Set([
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'road',
]);

const DEFAULT_SPEEDS_KMH = {
  motorway: 85,
  trunk: 65,
  primary: 50,
  secondary: 42,
  tertiary: 35,
  unclassified: 28,
  residential: 26,
  living_street: 18,
  service: 20,
  road: 30,
};

function haversineMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function normalizeRoadType(highway) {
  if (!highway) return 'unclassified';
  const base = highway.replace(/_link$/, '');
  return base in DEFAULT_SPEEDS_KMH ? base : 'unclassified';
}

function parseMaxSpeed(raw, fallback) {
  if (!raw) return fallback;
  const num = Number.parseFloat(String(raw));
  if (Number.isFinite(num) && num >= 10 && num <= 130) return Math.round(num);
  return fallback;
}

function parseAccess(tags = {}) {
  const acc = tags.motor_vehicle || tags.vehicle || tags.access || 'yes';
  if (acc === 'no' || acc === 'private' || acc === 'destination' || acc === 'permissive') {
    return acc;
  }
  return 'yes';
}

function parseArgs() {
  const args = process.argv.slice(2);
  let inputPath = null;
  let outputPath = path.resolve(process.cwd(), 'public/data/islamabad_rawalpindi_road_graph.json');
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--input' || args[i] === '-i') && args[i + 1]) {
      inputPath = path.resolve(process.cwd(), args[++i]);
    } else if ((args[i] === '--output' || args[i] === '-o') && args[i + 1]) {
      outputPath = path.resolve(process.cwd(), args[++i]);
    }
  }
  return { inputPath, outputPath };
}

function buildGraphFromOverpassJson(overpassData) {
  const elements = Array.isArray(overpassData?.elements) ? overpassData.elements : [];
  const rawNodes = new Map();
  const ways = [];
  const restrictions = [];

  for (const el of elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      if (
        el.lat >= BOUNDS.minLat - 0.02 &&
        el.lat <= BOUNDS.maxLat + 0.02 &&
        el.lon >= BOUNDS.minLng - 0.02 &&
        el.lon <= BOUNDS.maxLng + 0.02
      ) {
        rawNodes.set(String(el.id), { id: String(el.id), lat: el.lat, lng: el.lon });
      }
    } else if (el.type === 'way' && Array.isArray(el.nodes) && el.tags?.highway) {
      if (DRIVABLE_HIGHWAYS.has(el.tags.highway)) {
        ways.push(el);
      }
    } else if (el.type === 'relation' && el.tags?.type === 'restriction' && Array.isArray(el.members)) {
      restrictions.push(el);
    }
  }

  // Count way node occurrences so intersections & endpoints are preserved
  const nodeUsageCount = new Map();
  for (const w of ways) {
    const len = w.nodes.length;
    for (let i = 0; i < len; i++) {
      const nid = String(w.nodes[i]);
      const inc = i === 0 || i === len - 1 ? 2 : 1;
      nodeUsageCount.set(nid, (nodeUsageCount.get(nid) || 0) + inc);
    }
  }

  const keptVertices = new Map();
  const edges = [];

  for (const w of ways) {
    const tags = w.tags || {};
    const access = parseAccess(tags);
    if (access === 'no' || access === 'private') continue;

    const roadType = normalizeRoadType(tags.highway);
    const maxSpeedKmh = parseMaxSpeed(tags.maxspeed, DEFAULT_SPEEDS_KMH[roadType] || 30);
    const onewayVal = String(tags.oneway || '').toLowerCase();
    const isOneWayForward =
      onewayVal === 'yes' ||
      onewayVal === '1' ||
      onewayVal === 'true' ||
      tags.junction === 'roundabout' ||
      tags.highway === 'motorway';
    const isOneWayReverse = onewayVal === '-1';

    let segStartId = null;
    let accumDist = 0;
    let prevCoord = null;

    for (let i = 0; i < w.nodes.length; i++) {
      const nid = String(w.nodes[i]);
      const coord = rawNodes.get(nid);
      if (!coord) {
        segStartId = null;
        accumDist = 0;
        prevCoord = null;
        continue;
      }

      if (prevCoord) {
        accumDist += haversineMeters(prevCoord, coord);
      }
      prevCoord = coord;

      const isIntersectionOrEndpoint =
        i === 0 || i === w.nodes.length - 1 || (nodeUsageCount.get(nid) || 0) >= 2;

      if (!isIntersectionOrEndpoint) continue;

      if (!keptVertices.has(nid)) {
        keptVertices.set(nid, coord);
      }

      if (segStartId && segStartId !== nid && accumDist > 0.5) {
        const distMeters = Number(accumDist.toFixed(1));
        const timeSec = Number((distMeters / ((maxSpeedKmh * 1000) / 3600)).toFixed(1));

        if (!isOneWayReverse) {
          edges.push({
            id: `w${w.id}-${segStartId}-${nid}`,
            from: segStartId,
            to: nid,
            distanceMeters: distMeters,
            travelTimeSec: timeSec,
            roadType,
            oneway: isOneWayForward,
            access,
            maxSpeedKmh,
            ...(tags.name ? { name: String(tags.name) } : {}),
          });
        }
        if (!isOneWayForward || isOneWayReverse) {
          edges.push({
            id: `w${w.id}-${nid}-${segStartId}`,
            from: nid,
            to: segStartId,
            distanceMeters: distMeters,
            travelTimeSec: timeSec,
            roadType,
            oneway: isOneWayReverse,
            access,
            maxSpeedKmh,
            ...(tags.name ? { name: String(tags.name) } : {}),
          });
        }
      }

      segStartId = nid;
      accumDist = 0;
    }
  }

  return {
    version: 1,
    region: 'Islamabad and Rawalpindi, Pakistan',
    generatedAt: new Date().toISOString(),
    sourceAttribution: '© OpenStreetMap contributors (ODbL)',
    bounds: BOUNDS,
    vertices: Array.from(keptVertices.values()),
    edges,
    turnRestrictions: [],
    stats: {
      rawElements: elements.length,
      waysProcessed: ways.length,
      verticesCount: keptVertices.size,
      directedEdgesCount: edges.length,
    },
  };
}

function main() {
  const { inputPath, outputPath } = parseArgs();
  if (!inputPath) {
    console.error('Missing --input <overpass_or_osm_json_file>');
    console.error(
      'Example: node scripts/prepare_osm_road_graph.mjs --input data/islamabad_rawalpindi_osm.json'
    );
    process.exit(1);
  }
  if (!fs.existsSync(inputPath)) {
    console.error(`Input file does not exist: ${inputPath}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const graphJson = buildGraphFromOverpassJson(raw);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(graphJson));
  console.log(
    `[FixNow OSM Importer] Wrote ${graphJson.vertices.length} vertices and ${graphJson.edges.length} directed edges to ${outputPath}`
  );
}

main();
