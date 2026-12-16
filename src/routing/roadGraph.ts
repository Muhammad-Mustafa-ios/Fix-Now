import { calculateHaversineMeters, GeoCoord, isValidCoord } from './haversine';
import { apiUrl } from '../utils/apiUrl';

export type OsmRoadType =
  | 'motorway'
  | 'trunk'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'unclassified'
  | 'residential'
  | 'living_street'
  | 'service'
  | 'road';

export type EdgeAccess = 'yes' | 'permissive' | 'destination' | 'private' | 'no';

export interface RoadVertex {
  id: string;
  lat: number;
  lng: number;
  degreeOut?: number;
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  distanceMeters: number;
  travelTimeSec: number;
  roadType: OsmRoadType;
  oneway: boolean;
  access: EdgeAccess;
  maxSpeedKmh: number;
  name?: string;
}

export interface TurnRestriction {
  fromNode: string;
  viaNode: string;
  toNode: string;
  type: 'no' | 'only';
}

export interface SerializedRoadGraph {
  version: number;
  region: string;
  generatedAt: string;
  sourceAttribution: string;
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  };
  vertices: Array<{ id: string; lat: number; lng: number }>;
  edges: Array<{
    id?: string;
    from: string;
    to: string;
    distanceMeters: number;
    travelTimeSec?: number;
    roadType?: OsmRoadType;
    oneway?: boolean;
    access?: EdgeAccess;
    maxSpeedKmh?: number;
    name?: string;
  }>;
  turnRestrictions?: TurnRestriction[];
}

export const ROAD_TYPE_DEFAULT_SPEED_KMH: Record<OsmRoadType, number> = {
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

export function getDefaultSpeedForRoadType(roadType?: string): number {
  if (roadType && roadType in ROAD_TYPE_DEFAULT_SPEED_KMH) {
    return ROAD_TYPE_DEFAULT_SPEED_KMH[roadType as OsmRoadType];
  }
  return 30;
}

export function isEdgeTraversable(edge: RoadEdge): boolean {
  return edge.access !== 'no' && edge.access !== 'private';
}

/**
 * Uniform spatial grid index (bucket resolution ~0.005 deg ≈ 500m) for fast nearest-road-node queries.
 */
export class SpatialGridIndex {
  private readonly cellSizeDeg: number;
  private readonly buckets = new Map<string, RoadVertex[]>();

  constructor(cellSizeDeg = 0.005) {
    this.cellSizeDeg = cellSizeDeg;
  }

  private keyFor(lat: number, lng: number): { gx: number; gy: number; key: string } {
    const gy = Math.floor(lat / this.cellSizeDeg);
    const gx = Math.floor(lng / this.cellSizeDeg);
    return { gx, gy, key: `${gy}:${gx}` };
  }

  public insert(vertex: RoadVertex): void {
    const { key } = this.keyFor(vertex.lat, vertex.lng);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(vertex);
  }

  public clear(): void {
    this.buckets.clear();
  }

  public findNearest(
    target: GeoCoord,
    maxDistanceMeters = 2500,
    filter?: (vertex: RoadVertex) => boolean
  ): { vertex: RoadVertex; distanceMeters: number } | null {
    if (!isValidCoord(target) || this.buckets.size === 0) return null;

    const { gx, gy } = this.keyFor(target.lat, target.lng);
    const maxRing = Math.min(8, Math.ceil(maxDistanceMeters / (this.cellSizeDeg * 111000)) + 1);

    let bestVertex: RoadVertex | null = null;
    let bestDistance = Infinity;

    for (let ring = 0; ring <= maxRing; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (ring > 0 && Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
          const bucket = this.buckets.get(`${gy + dy}:${gx + dx}`);
          if (!bucket) continue;
          for (const candidate of bucket) {
            if (filter && !filter(candidate)) continue;
            const d = calculateHaversineMeters(target, candidate);
            if (d < bestDistance) {
              bestDistance = d;
              bestVertex = candidate;
            }
          }
        }
      }

      if (bestVertex && bestDistance <= (ring + 1) * this.cellSizeDeg * 85000) {
        break;
      }
    }

    if (!bestVertex || bestDistance > maxDistanceMeters) {
      return null;
    }
    return { vertex: bestVertex, distanceMeters: bestDistance };
  }
}

export class RoadGraph {
  private readonly vertices = new Map<string, RoadVertex>();
  private readonly adjacency = new Map<string, RoadEdge[]>();
  private readonly turnRestrictions = new Map<string, TurnRestriction[]>();
  private readonly spatialIndex = new SpatialGridIndex(0.005);
  private edgeCount = 0;

  public region = 'Islamabad and Rawalpindi, Pakistan';
  public generatedAt = '';

  public get vertexCount(): number {
    return this.vertices.size;
  }

  public get totalEdges(): number {
    return this.edgeCount;
  }

  public addVertex(vertex: RoadVertex): void {
    if (!this.vertices.has(vertex.id)) {
      const normalized: RoadVertex = {
        id: vertex.id,
        lat: vertex.lat,
        lng: vertex.lng,
        degreeOut: 0,
      };
      this.vertices.set(vertex.id, normalized);
      this.adjacency.set(vertex.id, []);
      this.spatialIndex.insert(normalized);
    }
  }

  public addEdge(params: {
    id?: string;
    from: string;
    to: string;
    distanceMeters?: number;
    travelTimeSec?: number;
    roadType?: OsmRoadType;
    oneway?: boolean;
    access?: EdgeAccess;
    maxSpeedKmh?: number;
    name?: string;
  }): RoadEdge | null {
    const fromV = this.vertices.get(params.from);
    const toV = this.vertices.get(params.to);
    if (!fromV || !toV || params.from === params.to) return null;

    const roadType: OsmRoadType = params.roadType || 'unclassified';
    const maxSpeedKmh =
      typeof params.maxSpeedKmh === 'number' && params.maxSpeedKmh > 0
        ? params.maxSpeedKmh
        : getDefaultSpeedForRoadType(roadType);

    const distanceMeters =
      typeof params.distanceMeters === 'number' && params.distanceMeters > 0
        ? params.distanceMeters
        : calculateHaversineMeters(fromV, toV);

    const travelTimeSec =
      typeof params.travelTimeSec === 'number' && params.travelTimeSec > 0
        ? params.travelTimeSec
        : distanceMeters / ((maxSpeedKmh * 1000) / 3600);

    const edge: RoadEdge = {
      id: params.id || `${params.from}->${params.to}:${this.edgeCount}`,
      from: params.from,
      to: params.to,
      distanceMeters,
      travelTimeSec,
      roadType,
      oneway: Boolean(params.oneway),
      access: params.access || 'yes',
      maxSpeedKmh,
      name: params.name,
    };

    const list = this.adjacency.get(params.from)!;
    list.push(edge);
    fromV.degreeOut = list.length;
    this.edgeCount += 1;
    return edge;
  }

  public addTurnRestriction(restriction: TurnRestriction): void {
    const key = `${restriction.fromNode}:${restriction.viaNode}`;
    const existing = this.turnRestrictions.get(key) || [];
    existing.push(restriction);
    this.turnRestrictions.set(key, existing);
  }

  public isTurnAllowed(prevNodeId: string | null, viaNodeId: string, nextNodeId: string): boolean {
    if (!prevNodeId) return true;
    const list = this.turnRestrictions.get(`${prevNodeId}:${viaNodeId}`);
    if (!list || list.length === 0) return true;

    const onlyRules = list.filter((r) => r.type === 'only');
    if (onlyRules.length > 0) {
      return onlyRules.some((r) => r.toNode === nextNodeId);
    }
    return !list.some((r) => r.type === 'no' && r.toNode === nextNodeId);
  }

  public getVertex(id: string): RoadVertex | undefined {
    return this.vertices.get(id);
  }

  public getNeighbors(id: string): RoadEdge[] {
    return this.adjacency.get(id) || [];
  }

  public findNearestAccessibleNode(
    coord: GeoCoord,
    maxDistanceMeters = 2500
  ): { vertex: RoadVertex; distanceMeters: number } | null {
    return this.spatialIndex.findNearest(coord, maxDistanceMeters, (v) => {
      const edges = this.adjacency.get(v.id);
      return Boolean(edges && edges.some((e) => isEdgeTraversable(e)));
    });
  }

  public findNearestNode(
    coord: GeoCoord,
    maxDistanceMeters = 2500
  ): { vertex: RoadVertex; distanceMeters: number } | null {
    return this.spatialIndex.findNearest(coord, maxDistanceMeters);
  }

  public static fromSerialized(data: SerializedRoadGraph): RoadGraph {
    const graph = new RoadGraph();
    graph.region = data.region || 'Islamabad and Rawalpindi, Pakistan';
    graph.generatedAt = data.generatedAt || '';

    for (const v of data.vertices || []) {
      graph.addVertex({ id: v.id, lat: v.lat, lng: v.lng });
    }
    for (const e of data.edges || []) {
      graph.addEdge(e);
    }
    for (const r of data.turnRestrictions || []) {
      graph.addTurnRestriction(r);
    }
    return graph;
  }
}

export type GraphLoadStatus = 'idle' | 'loading' | 'ready' | 'awaiting_osm_import' | 'error';

export interface RoadGraphLoadResult {
  status: GraphLoadStatus;
  graph: RoadGraph | null;
  message?: string;
  region?: string;
  vertexCount?: number;
  edgeCount?: number;
}

let cachedGraphLoadPromise: Promise<RoadGraphLoadResult> | null = null;
let cachedLoadedResult: RoadGraphLoadResult | null = null;

export async function loadRegionalRoadGraph(forceReload = false): Promise<RoadGraphLoadResult> {
  if (cachedLoadedResult && !forceReload) {
    return cachedLoadedResult;
  }
  if (cachedGraphLoadPromise && !forceReload) {
    return cachedGraphLoadPromise;
  }

  cachedGraphLoadPromise = (async () => {
    try {
      const res = await fetch(apiUrl('/api/routing/graph'), {
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.status === 404 || res.status === 503 || !contentType.includes('application/json')) {
        const body = contentType.includes('application/json')
          ? ((await res.json().catch(() => ({}))) as { message?: string })
          : {};
        const result: RoadGraphLoadResult = {
          status: 'awaiting_osm_import',
          graph: null,
          message:
            body.message ||
            'Regional OpenStreetMap road graph for Islamabad & Rawalpindi has not been imported yet.',
        };
        cachedLoadedResult = result;
        return result;
      }
      if (!res.ok) {
        const result: RoadGraphLoadResult = {
          status: 'error',
          graph: null,
          message: `Failed to load road routing graph (HTTP ${res.status}).`,
        };
        return result;
      }

      const payload = (await res.json()) as {
        status?: string;
        graph?: SerializedRoadGraph;
        message?: string;
      };

      if (payload.status === 'awaiting_osm_import' || !payload.graph) {
        const result: RoadGraphLoadResult = {
          status: 'awaiting_osm_import',
          graph: null,
          message:
            payload.message ||
            'Regional OpenStreetMap road graph for Islamabad & Rawalpindi has not been imported yet.',
        };
        cachedLoadedResult = result;
        return result;
      }

      const graph = RoadGraph.fromSerialized(payload.graph);
      const result: RoadGraphLoadResult = {
        status: graph.vertexCount > 0 && graph.totalEdges > 0 ? 'ready' : 'awaiting_osm_import',
        graph: graph.vertexCount > 0 ? graph : null,
        region: graph.region,
        vertexCount: graph.vertexCount,
        edgeCount: graph.totalEdges,
      };
      cachedLoadedResult = result;
      return result;
    } catch {
      return {
        status: 'error',
        graph: null,
        message: 'Could not reach routing graph endpoint.',
      };
    } finally {
      cachedGraphLoadPromise = null;
    }
  })();

  return cachedGraphLoadPromise;
}

export function resetCachedRoadGraph(): void {
  cachedLoadedResult = null;
  cachedGraphLoadPromise = null;
}
