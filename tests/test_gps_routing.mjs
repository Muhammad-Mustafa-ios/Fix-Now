import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { MinHeap } from '../src/routing/minHeap.ts';
import {
  calculateHaversineMeters,
  distanceToPolylineMeters,
  isValidCoord,
  isWithinIslamabadRawalpindi,
} from '../src/routing/haversine.ts';
import {
  loadRegionalRoadGraph,
  resetCachedRoadGraph,
  RoadGraph,
} from '../src/routing/roadGraph.ts';
import {
  aStarShortestPath,
  computeNavigationRoute,
  dijkstraShortestPath,
  evaluateRouteDeviation,
} from '../src/routing/shortestPath.ts';
import { computeRouteEta } from '../src/routing/etaEngine.ts';
import { rankTechniciansWithMinHeap } from '../src/routing/technicianMatcher.ts';
import {
  authorizeBookingTrackingAccess,
  isAdminTrackingLocationStale,
  mapAdminTrackingSnapshot,
  publishLiveLocation,
  publishRouteSession,
  stopLiveLocationSharing,
  validateLiveLocationNode,
} from '../src/services/appwriteRealtime.ts';
import { isValidCoordinatePair } from '../src/hooks/useGeolocation.ts';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

/**
 * Isolated test-only Islamabad & Rawalpindi intersection subgraph
 * strictly for automated unit/integration verification of the DSA routing engine.
 * Coordinates correspond to real sector intersections (F-7, Blue Area, Zero Point, Faizabad, Saddar).
 */
function buildTestIslamabadRawalpindiGraph() {
  const g = new RoadGraph();
  const nodes = [
    { id: 'f7_markaz', lat: 33.7215, lng: 73.0561 },
    { id: 'blue_area_w', lat: 33.7112, lng: 73.0638 },
    { id: 'blue_area_e', lat: 33.7073, lng: 73.0745 },
    { id: 'zero_point', lat: 33.6938, lng: 73.0652 },
    { id: 'faizabad', lat: 33.6632, lng: 73.0846 },
    { id: 'murree_rd_6th', lat: 33.6428, lng: 73.0769 },
    { id: 'saddar_rwp', lat: 33.5973, lng: 73.0518 },
    { id: 'alt_kashmir_hwy', lat: 33.6884, lng: 73.0432 },
    { id: 'isolated_dead_node', lat: 33.541, lng: 73.12 },
  ];
  nodes.forEach((n) => g.addVertex(n));

  // Main bidirectional avenues
  const addBi = (a, b, roadType = 'primary', maxSpeedKmh = 50, name = '') => {
    g.addEdge({ from: a, to: b, roadType, maxSpeedKmh, oneway: false, name });
    g.addEdge({ from: b, to: a, roadType, maxSpeedKmh, oneway: false, name });
  };

  addBi('f7_markaz', 'blue_area_w', 'secondary', 42, 'Margalla / Jinnah Connector');
  addBi('blue_area_w', 'zero_point', 'primary', 55, 'Faisal Avenue');
  addBi('zero_point', 'faizabad', 'trunk', 65, 'Islamabad Expressway');
  addBi('faizabad', 'murree_rd_6th', 'primary', 50, 'Murree Road');
  addBi('murree_rd_6th', 'saddar_rwp', 'primary', 45, 'Murree Road South');
  addBi('f7_markaz', 'alt_kashmir_hwy', 'secondary', 40, '9th Avenue');
  addBi('alt_kashmir_hwy', 'zero_point', 'trunk', 65, 'Srinagar Highway');

  // Strict ONE-WAY road from zero_point -> blue_area_e ONLY (must NOT traverse blue_area_e -> zero_point)
  g.addEdge({
    from: 'zero_point',
    to: 'blue_area_e',
    roadType: 'primary',
    maxSpeedKmh: 50,
    oneway: true,
    name: 'One-Way Eastbound Loop',
  });
  // From blue_area_e, reverse route back only via blue_area_w (longer detour)
  g.addEdge({
    from: 'blue_area_e',
    to: 'blue_area_w',
    roadType: 'secondary',
    maxSpeedKmh: 40,
    oneway: true,
    name: 'Jinnah Ave Westbound',
  });

  // Private/blocked service road
  g.addEdge({
    from: 'f7_markaz',
    to: 'faizabad',
    roadType: 'service',
    oneway: false,
    access: 'private',
    name: 'Restricted Compound Road',
  });

  return g;
}

async function run() {
  console.log('=== FixNow GPS, OSM & DSA Routing Test Suite ===');

  assert.equal(isAdminTrackingLocationStale(1_000_000, 1_020_000), false);
  assert.equal(isAdminTrackingLocationStale(1_000_000, 1_040_000), true);
  const adminTracking = mapAdminTrackingSnapshot(
    [
      {
        $id: 'loc-active',
        requestId: 'request-active',
        role: 'technician',
        technicianId: 'technician-1',
        latitude: 33.7,
        longitude: 73.0,
        recordedAt: new Date(1_000_000).toISOString(),
        sharingActive: true,
      },
      {
        $id: 'loc-stopped',
        requestId: 'request-stopped',
        role: 'technician',
        technicianId: 'technician-2',
        latitude: 33.7,
        longitude: 73.0,
        sharingActive: false,
      },
    ],
    [
      {
        $id: 'route-active',
        requestId: 'request-active',
        trackingStatus: 'travelling',
        updatedAt: new Date(1_000_000).toISOString(),
      },
    ]
  );
  assert.equal(adminTracking.records.length, 1);
  assert.equal(adminTracking.records[0].routeSession?.trackingStatus, 'travelling');
  console.log('0. Admin live-tracking freshness and mapping: OK');

  // 1 & 2. Coordinate validation & Islamabad/Rawalpindi bounds
  assert.equal(isValidCoordinatePair(33.7215, 73.0561), true, 'Valid F-7 coordinates accepted');
  assert.equal(isValidCoordinatePair(0, 0), false, 'Null-island (0,0) rejected');
  assert.equal(isValidCoordinatePair(95, 73), false, 'Out-of-range latitude rejected');
  assert.equal(isValidCoordinatePair(Number.NaN, 73.05), false, 'NaN rejected');
  assert.equal(
    isWithinIslamabadRawalpindi({ lat: 33.6632, lng: 73.0846 }),
    true,
    'Faizabad lies within Islamabad/Rawalpindi coverage bounds'
  );
  assert.equal(
    isWithinIslamabadRawalpindi({ lat: 31.5204, lng: 74.3587 }),
    false,
    'Lahore lies outside initial Islamabad/Rawalpindi coverage bounds'
  );
  console.log('1-2. GPS coordinate validation & regional bounds: OK');

  // 3. MinHeap priority queue correctness
  const heap = new MinHeap((a, b) => a - b);
  [42, 7, 19, 3, 25, 11].forEach((n) => heap.push(n));
  const sorted = [];
  while (!heap.isEmpty()) sorted.push(heap.pop());
  assert.deepEqual(sorted, [3, 7, 11, 19, 25, 42], 'MinHeap must pop elements in ascending order');
  console.log('3. MinHeap Binary Priority Queue: OK');

  // 4 & 5. Graph routing & one-way / private road enforcement
  const graph = buildTestIslamabadRawalpindiGraph();
  const oneWayForward = aStarShortestPath(graph, 'zero_point', 'blue_area_e', 'distance');
  assert.equal(oneWayForward.found, true, 'Forward traversal on one-way edge allowed');
  assert.deepEqual(oneWayForward.nodeIds, ['zero_point', 'blue_area_e']);

  const oneWayReverse = aStarShortestPath(graph, 'blue_area_e', 'zero_point', 'distance');
  assert.equal(oneWayReverse.found, true, 'Reverse direction must detour via blue_area_w');
  assert.deepEqual(
    oneWayReverse.nodeIds,
    ['blue_area_e', 'blue_area_w', 'zero_point'],
    'Reverse traversal must NOT go backwards on oneway edge'
  );

  // Private road f7_markaz -> faizabad must NOT be taken
  const avoidPrivate = aStarShortestPath(graph, 'f7_markaz', 'faizabad', 'distance');
  assert.equal(avoidPrivate.found, true);
  assert.equal(
    avoidPrivate.edges.every((e) => e.access !== 'private' && e.access !== 'no'),
    true,
    'Routing must skip private/no access roads'
  );

  // Disconnected node must return NO_VALID_ROUTE cleanly
  const disconnected = dijkstraShortestPath(graph, 'f7_markaz', 'isolated_dead_node');
  assert.equal(disconnected.found, false);
  assert.equal(disconnected.reason, 'NO_VALID_ROUTE');
  console.log('4-5. One-way enforcement, access filtering & disconnected rejection: OK');

  // 6 & 7. Dijkstra vs A* optimal distance parity + exact edge-sum distance
  const dijkRes = dijkstraShortestPath(graph, 'f7_markaz', 'saddar_rwp', 'distance');
  const astarRes = aStarShortestPath(graph, 'f7_markaz', 'saddar_rwp', 'distance');
  assert.equal(dijkRes.found, true);
  assert.equal(astarRes.found, true);
  assert.ok(
    Math.abs(dijkRes.totalDistanceMeters - astarRes.totalDistanceMeters) < 0.01,
    `Dijkstra (${dijkRes.totalDistanceMeters}m) and A* (${astarRes.totalDistanceMeters}m) must match optimal distance`
  );
  const manualSum = astarRes.edges.reduce((acc, e) => acc + e.distanceMeters, 0);
  assert.ok(
    Math.abs(manualSum - astarRes.totalDistanceMeters) < 0.01,
    'Total route distance must equal sum of actual road edge distances'
  );
  assert.ok(
    astarRes.exploredNodes <= dijkRes.exploredNodes,
    'A* should explore <= nodes than Dijkstra with admissible Haversine heuristic'
  );
  console.log(
    `6-7. Dijkstra vs A* exact parity (${Math.round(astarRes.totalDistanceMeters)} m, A* explored ${astarRes.exploredNodes} vs Dijkstra ${dijkRes.exploredNodes} nodes): OK`
  );

  // 8. ETA updates realistically as remaining distance shrinks or speed increases
  const navFar = computeNavigationRoute({
    graph,
    from: { lat: 33.7212, lng: 73.0564 }, // near F-7
    to: { lat: 33.5976, lng: 73.052 }, // near Saddar Rawalpindi
    algorithm: 'astar',
    recentSpeedsKmh: [35],
  });
  const navCloser = computeNavigationRoute({
    graph,
    from: { lat: 33.643, lng: 73.077 }, // near 6th Road
    to: { lat: 33.5976, lng: 73.052 }, // near Saddar Rawalpindi
    algorithm: 'astar',
    recentSpeedsKmh: [45],
  });
  assert.equal(navFar.found, true);
  assert.equal(navCloser.found, true);
  assert.ok(
    navCloser.totalDistanceMeters < navFar.totalDistanceMeters,
    'Closer position must yield shorter remaining distance'
  );
  assert.ok(
    navCloser.eta.etaMinutes < navFar.eta.etaMinutes,
    'Closer position with faster speed must yield smaller ETA'
  );
  assert.match(navFar.eta.disclaimer, /traffic is not included/i);
  console.log(
    `8. ETA progression (${navFar.eta.etaMinutes} min @ ${Math.round(navFar.totalDistanceMeters / 100) / 10} km -> ${navCloser.eta.etaMinutes} min @ ${Math.round(navCloser.totalDistanceMeters / 100) / 10} km): OK`
  );

  // 9. Deviation detection & routeVersion increment with cooldown
  const polyline = navFar.coordinates;
  const onRoutePoint = polyline[Math.floor(polyline.length / 2)];
  const onRouteCheck = evaluateRouteDeviation({
    currentPosition: onRoutePoint,
    activePolyline: polyline,
    lastRecalculatedAt: 10_000,
    nowMs: 20_000,
    deviationThresholdMeters: 60,
    minRecalcIntervalMs: 6000,
    currentRouteVersion: 1,
  });
  assert.equal(onRouteCheck.shouldRecalculate, false);
  assert.equal(onRouteCheck.reason, 'on_route');

  const offRoutePoint = { lat: onRoutePoint.lat + 0.0025, lng: onRoutePoint.lng + 0.0025 }; // ~350m off route
  assert.ok(distanceToPolylineMeters(offRoutePoint, polyline) > 150);

  const cooldownCheck = evaluateRouteDeviation({
    currentPosition: offRoutePoint,
    activePolyline: polyline,
    lastRecalculatedAt: 18_000,
    nowMs: 20_000,
    deviationThresholdMeters: 60,
    minRecalcIntervalMs: 6000,
    currentRouteVersion: 1,
  });
  assert.equal(cooldownCheck.shouldRecalculate, false);
  assert.equal(cooldownCheck.reason, 'cooldown');

  const recalcCheck = evaluateRouteDeviation({
    currentPosition: offRoutePoint,
    activePolyline: polyline,
    lastRecalculatedAt: 10_000,
    nowMs: 20_000,
    deviationThresholdMeters: 60,
    minRecalcIntervalMs: 6000,
    currentRouteVersion: 1,
  });
  assert.equal(recalcCheck.shouldRecalculate, true);
  assert.equal(recalcCheck.reason, 'off_route');
  assert.equal(recalcCheck.nextRouteVersion, 2);
  console.log('9. Deviation detection & cooldown routeVersion increment: OK');

  // 10, 11 & 12. Two-way authorization, Appwrite tracking schema, completion stop-sharing, invalid payload rejection
  const sampleBooking = {
    id: 'REQ-TEST-101',
    customerId: 'cust-1',
    assignedTechnicianId: 'tech-1',
    status: 'travelling',
  };

  assert.equal(
    authorizeBookingTrackingAccess({
      booking: sampleBooking,
      actorId: 'cust-1',
      actorRole: 'customer',
      writeTargetRole: 'customer',
    }).allowed,
    true
  );
  assert.equal(
    authorizeBookingTrackingAccess({
      booking: sampleBooking,
      actorId: 'tech-1',
      actorRole: 'technician',
      writeTargetRole: 'technician',
    }).allowed,
    true
  );
  // Cross-role write forbidden
  assert.equal(
    authorizeBookingTrackingAccess({
      booking: sampleBooking,
      actorId: 'cust-1',
      actorRole: 'customer',
      writeTargetRole: 'technician',
    }).allowed,
    false,
    'Customer must NOT write technician location node'
  );
  // Unassigned user blocked
  assert.equal(
    authorizeBookingTrackingAccess({
      booking: sampleBooking,
      actorId: 'tech-intruder',
      actorRole: 'technician',
    }).allowed,
    false,
    'Unassigned technician must NOT read/write booking tracking'
  );
  // Completed booking blocks GPS writes
  assert.equal(
    authorizeBookingTrackingAccess({
      booking: { ...sampleBooking, status: 'completed' },
      actorId: 'tech-1',
      actorRole: 'technician',
      writeTargetRole: 'technician',
    }).allowed,
    false,
    'Completed booking must stop live GPS writes'
  );
  // Invalid coordinate rejection
  assert.equal(validateLiveLocationNode({ lat: 999, lng: 73 }).valid, false);
  assert.equal(validateLiveLocationNode({ lat: 33.72, lng: 73.05, accuracy: 12 }).valid, true);

  // Verify Appwrite tracking schema configures live_tracking_locations and route_sessions with rowSecurity
  const setupScript = fs.readFileSync(
    path.resolve(process.cwd(), 'scripts/setup-appwrite.mjs'),
    'utf8'
  );
  assert.ok(setupScript.includes("tableId: 'live_tracking_locations'"));
  assert.ok(setupScript.includes("tableId: 'route_sessions'"));
  assert.ok(setupScript.includes('rowSecurity: true'));
  console.log('10-12. Booking authorization, Appwrite tracking schema, completion stop-sharing & validation: OK');

  // 13. MinHeap technician matcher incorporating distance + ETA + rating + availability
  const ranked = rankTechniciansWithMinHeap({
    categoryId: 'electrical',
    problemName: 'UPS & Inverter Setup',
    area: 'F-7, Islamabad',
    baseVisitFee: 1500,
    requestLocation: { lat: 33.7215, lng: 73.0561 },
    roadGraph: graph,
    technicians: [
      {
        id: 'tech-near',
        role: 'technician',
        fullName: 'Farhan Electrician',
        email: 'f@test.pk',
        phone: '03001111111',
        password: 'password',
        area: 'Blue Area, Islamabad',
        cnicNumber: '61101-1111111-1',
        categories: ['electrical'],
        skills: ['UPS & Inverter Setup'],
        experienceYears: 5,
        hourlyRate: 1500,
        availability: 'online',
        verificationStatus: 'verified',
        reliabilityScore: 95,
        completedJobsCount: 40,
        rating: 4.9,
        reviewCount: 25,
        bio: 'UPS specialist',
        location: {
          lat: 33.7112,
          lng: 73.0638,
          updatedAt: new Date().toISOString(),
          source: 'gps',
        },
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tech-far',
        role: 'technician',
        fullName: 'Saddar Electrician',
        email: 's@test.pk',
        phone: '03002222222',
        password: 'password',
        area: 'Saddar, Rawalpindi',
        cnicNumber: '61101-2222222-2',
        categories: ['electrical'],
        skills: ['UPS & Inverter Setup'],
        experienceYears: 5,
        hourlyRate: 1500,
        availability: 'online',
        verificationStatus: 'verified',
        reliabilityScore: 95,
        completedJobsCount: 40,
        rating: 4.9,
        reviewCount: 25,
        bio: 'UPS specialist',
        location: {
          lat: 33.5973,
          lng: 73.0518,
          updatedAt: new Date().toISOString(),
          source: 'gps',
        },
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tech-offline',
        role: 'technician',
        fullName: 'Offline Tech',
        email: 'o@test.pk',
        phone: '03003333333',
        password: 'password',
        area: 'F-7, Islamabad',
        cnicNumber: '61101-3333333-3',
        categories: ['electrical'],
        skills: ['UPS & Inverter Setup'],
        experienceYears: 8,
        hourlyRate: 1500,
        availability: 'offline',
        verificationStatus: 'verified',
        reliabilityScore: 99,
        completedJobsCount: 60,
        rating: 5,
        reviewCount: 50,
        bio: 'Offline',
        location: {
          lat: 33.7216,
          lng: 73.0562,
          updatedAt: new Date().toISOString(),
          source: 'gps',
        },
        createdAt: new Date().toISOString(),
      },
    ],
  });

  assert.equal(ranked.length, 2, 'Offline technician must be excluded');
  assert.equal(ranked[0].technicianId, 'tech-near', 'Closer technician with lower ETA must rank #1');
  assert.equal(ranked[0].routingMethod, 'osm_road_graph');
  assert.ok(ranked[0].estimatedEtaMinutes < ranked[1].estimatedEtaMinutes);
  console.log('13. MinHeap nearby technician ranking with OSM ETA: OK');

  // 14. Test OSM preprocessor CLI on isolated temp Overpass JSON fixture
  const tmpIn = path.join(os.tmpdir(), `fixnow_test_osm_extract_${process.pid}.json`);
  const tmpOut = path.join(os.tmpdir(), `fixnow_test_osm_graph_${process.pid}.json`);
  const osmExtract = {
    elements: [
      { type: 'node', id: 101, lat: 33.7215, lon: 73.0561 },
      { type: 'node', id: 102, lat: 33.716, lon: 73.06 },
      { type: 'node', id: 103, lat: 33.7112, lon: 73.0638 },
      { type: 'node', id: 104, lat: 33.6938, lon: 73.0652 },
      {
        type: 'way',
        id: 9001,
        nodes: [101, 102, 103],
        tags: { highway: 'primary', name: 'Jinnah Ave', oneway: 'yes', maxspeed: '60' },
      },
      {
        type: 'way',
        id: 9002,
        nodes: [103, 104],
        tags: { highway: 'trunk', name: 'Faisal Ave' },
      },
    ],
  };
  fs.writeFileSync(tmpIn, JSON.stringify(osmExtract));
  execFileSync('node', ['scripts/prepare_osm_road_graph.mjs', '--input', tmpIn, '--output', tmpOut]);
  const generatedGraphRaw = JSON.parse(fs.readFileSync(tmpOut, 'utf8'));
  const parsedGraph = RoadGraph.fromSerialized(generatedGraphRaw);
  assert.ok(parsedGraph.vertexCount >= 3);
  assert.ok(parsedGraph.totalEdges >= 3);
  assert.equal(aStarShortestPath(parsedGraph, '101', '104').found, true);
  assert.equal(aStarShortestPath(parsedGraph, '103', '101').found, false, 'Generated OSM graph preserves oneway=yes');
  fs.rmSync(tmpIn, { force: true });
  fs.rmSync(tmpOut, { force: true });
  console.log('14. Offline OSM preprocessor script & one-way preservation: OK');

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response('routing endpoint unavailable', {
        status: 503,
        headers: { 'Content-Type': 'text/plain' },
      });
    const invalidResponse = await loadRegionalRoadGraph(true);
    assert.equal(invalidResponse.status, 'error');
    assert.match(invalidResponse.message || '', /non-JSON response \(HTTP 503\)/);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          status: 'awaiting_osm_import',
          message: 'Regional graph fixture is not imported.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const missingGraph = await loadRegionalRoadGraph(true);
    assert.equal(missingGraph.status, 'awaiting_osm_import');
    assert.match(missingGraph.message || '', /fixture is not imported/);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ status: 'error', message: 'Graph fixture could not be parsed.' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    const graphFailure = await loadRegionalRoadGraph(true);
    assert.equal(graphFailure.status, 'error');
    assert.equal(graphFailure.message, 'Graph fixture could not be parsed.');
  } finally {
    globalThis.fetch = originalFetch;
    resetCachedRoadGraph();
  }
  console.log('14b. OSM graph unavailable, invalid response & server error diagnostics: OK');

  // 15. Express API routing & two-way tracking endpoints verification
  const graphStatusRes = await fetch(`${BASE_URL}/api/routing/graph-status`);
  assert.equal(graphStatusRes.status, 200);
  const graphStatusJson = await graphStatusRes.json();
  assert.ok(
    graphStatusJson.status === 'awaiting_osm_import' || graphStatusJson.status === 'ready',
    'Server reports honest graph status without crashing'
  );

  // Live location & route session server sync round-trip + completion stop-sharing
  const pubTech = await publishLiveLocation({
    booking: sampleBooking,
    actorId: 'tech-1',
    actorRole: 'technician',
    location: { lat: 33.7112, lng: 73.0638, accuracy: 8, speed: 34, heading: 165 },
  });
  assert.equal(pubTech.ok, true);

  const pubCust = await publishLiveLocation({
    booking: sampleBooking,
    actorId: 'cust-1',
    actorRole: 'customer',
    location: { lat: 33.6938, lng: 73.0652, accuracy: 12, speed: null, heading: null },
  });
  assert.equal(pubCust.ok, true);

  const pubRoute = await publishRouteSession({
    booking: sampleBooking,
    actorId: 'tech-1',
    actorRole: 'technician',
    session: {
      distanceRemaining: Math.round(navFar.totalDistanceMeters),
      estimatedArrival: new Date(navFar.eta.etaTimestampMs).toISOString(),
      estimatedMinutes: navFar.eta.etaMinutes,
      routeUpdatedAt: Date.now(),
      trackingStatus: 'travelling',
      routeVersion: 1,
      algorithm: 'astar',
    },
  });
  assert.equal(pubRoute.ok, true);

  // Verify HTTP server sync roundtrip
  const putLocRes = await fetch(`${BASE_URL}/api/tracking/locations/REQ-TEST-101`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'technician',
      node: { lat: 33.7112, lng: 73.0638, accuracy: 8, speed: 34, heading: 165, updatedAt: Date.now() },
    }),
  });
  assert.equal(putLocRes.status, 200);
  const getTrackRes = await fetch(`${BASE_URL}/api/tracking/bookings/REQ-TEST-101`);
  assert.equal(getTrackRes.status, 200);
  const getTrackJson = await getTrackRes.json();
  assert.equal(getTrackJson.liveLocations.technician.lat, 33.7112);

  const stopped = await stopLiveLocationSharing({
    booking: sampleBooking,
    actorId: 'tech-1',
    actorRole: 'technician',
    finalStatus: 'completed',
  });
  assert.equal(stopped.ok, true);
  console.log('15. Express routing status & two-way tracking API sync: OK');

  console.log('ALL 15 GPS, OSM & DSA ROUTING TESTS PASSED.');
}

run().catch((err) => {
  console.error('GPS/Routing test suite failed:', err);
  process.exit(1);
});
