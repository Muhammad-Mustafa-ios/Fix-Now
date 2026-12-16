import {
  calculateHaversineMeters,
  distanceToPolylineMeters,
  GeoCoord,
  isValidCoord,
} from './haversine';
import { MinHeap } from './minHeap';
import { isEdgeTraversable, RoadEdge, RoadGraph } from './roadGraph';
import { computeRouteEta, EtaCalculationResult } from './etaEngine';

export type RoutingAlgorithm = 'astar' | 'dijkstra';
export type RoutingObjective = 'distance' | 'time';

export interface ShortestPathResult {
  found: boolean;
  algorithm: RoutingAlgorithm;
  objective: RoutingObjective;
  nodeIds: string[];
  edges: RoadEdge[];
  coordinates: GeoCoord[];
  totalDistanceMeters: number;
  totalTravelTimeSec: number;
  exploredNodes: number;
  reason?: 'INVALID_NODE' | 'SAME_NODE' | 'NO_VALID_ROUTE';
}

export interface NavigationRouteResult {
  found: boolean;
  algorithm: RoutingAlgorithm;
  objective: RoutingObjective;
  startNodeId?: string;
  goalNodeId?: string;
  snapStartMeters?: number;
  snapGoalMeters?: number;
  edgeDistanceMeters: number;
  totalDistanceMeters: number;
  coordinates: GeoCoord[];
  edges: RoadEdge[];
  eta: EtaCalculationResult;
  exploredNodes: number;
  error?: string;
}

interface HeapQueueEntry {
  nodeId: string;
  cost: number;
  priority: number;
  prevNodeId: string | null;
}

const MAX_HEURISTIC_SPEED_MPS = (90 * 1000) / 3600;

function runShortestPathCore(
  graph: RoadGraph,
  startId: string,
  goalId: string,
  algorithm: RoutingAlgorithm,
  objective: RoutingObjective = 'distance'
): ShortestPathResult {
  const startV = graph.getVertex(startId);
  const goalV = graph.getVertex(goalId);
  if (!startV || !goalV) {
    return {
      found: false,
      algorithm,
      objective,
      nodeIds: [],
      edges: [],
      coordinates: [],
      totalDistanceMeters: 0,
      totalTravelTimeSec: 0,
      exploredNodes: 0,
      reason: 'INVALID_NODE',
    };
  }

  if (startId === goalId) {
    return {
      found: true,
      algorithm,
      objective,
      nodeIds: [startId],
      edges: [],
      coordinates: [{ lat: startV.lat, lng: startV.lng }],
      totalDistanceMeters: 0,
      totalTravelTimeSec: 0,
      exploredNodes: 1,
      reason: 'SAME_NODE',
    };
  }

  const distMap = new Map<string, number>();
  const prevNodeMap = new Map<string, string | null>();
  const prevEdgeMap = new Map<string, RoadEdge | null>();
  const visited = new Set<string>();

  const heuristic = (nodeId: string): number => {
    if (algorithm === 'dijkstra') return 0;
    const v = graph.getVertex(nodeId);
    if (!v) return 0;
    const meters = calculateHaversineMeters(v, goalV);
    return objective === 'time' ? meters / MAX_HEURISTIC_SPEED_MPS : meters;
  };

  const pq = new MinHeap<HeapQueueEntry>((a, b) => a.priority - b.priority);
  distMap.set(startId, 0);
  prevNodeMap.set(startId, null);
  prevEdgeMap.set(startId, null);
  pq.push({
    nodeId: startId,
    cost: 0,
    priority: heuristic(startId),
    prevNodeId: null,
  });

  let exploredNodes = 0;

  while (!pq.isEmpty()) {
    const current = pq.pop()!;
    if (visited.has(current.nodeId)) continue;
    visited.add(current.nodeId);
    exploredNodes += 1;

    if (current.nodeId === goalId) {
      break;
    }

    const recordedBest = distMap.get(current.nodeId) ?? Infinity;
    if (current.cost > recordedBest) continue;

    const incomingPrev = prevNodeMap.get(current.nodeId) ?? null;
    const neighbors = graph.getNeighbors(current.nodeId);

    for (const edge of neighbors) {
      if (!isEdgeTraversable(edge)) continue;
      if (!graph.isTurnAllowed(incomingPrev, current.nodeId, edge.to)) continue;
      if (visited.has(edge.to)) continue;

      const weight = objective === 'time' ? edge.travelTimeSec : edge.distanceMeters;
      const nextCost = current.cost + weight;
      const prevBest = distMap.get(edge.to) ?? Infinity;

      if (nextCost < prevBest) {
        distMap.set(edge.to, nextCost);
        prevNodeMap.set(edge.to, current.nodeId);
        prevEdgeMap.set(edge.to, edge);
        pq.push({
          nodeId: edge.to,
          cost: nextCost,
          priority: nextCost + heuristic(edge.to),
          prevNodeId: current.nodeId,
        });
      }
    }
  }

  if (!prevNodeMap.has(goalId)) {
    return {
      found: false,
      algorithm,
      objective,
      nodeIds: [],
      edges: [],
      coordinates: [],
      totalDistanceMeters: 0,
      totalTravelTimeSec: 0,
      exploredNodes,
      reason: 'NO_VALID_ROUTE',
    };
  }

  // Reconstruct route backwards via predecessor pointers
  const reversedNodeIds: string[] = [];
  const reversedEdges: RoadEdge[] = [];
  let cursor: string | null = goalId;
  const safetyGuard = graph.vertexCount + 5;
  let steps = 0;

  while (cursor !== null && steps < safetyGuard) {
    reversedNodeIds.push(cursor);
    const edge = prevEdgeMap.get(cursor);
    if (edge) reversedEdges.push(edge);
    cursor = prevNodeMap.get(cursor) ?? null;
    steps += 1;
  }

  const nodeIds = reversedNodeIds.reverse();
  const edges = reversedEdges.reverse();
  const coordinates: GeoCoord[] = nodeIds
    .map((id) => graph.getVertex(id))
    .filter((v): v is NonNullable<typeof v> => Boolean(v))
    .map((v) => ({ lat: v.lat, lng: v.lng }));

  // Total distance strictly summed from actual road-graph edge weights
  const totalDistanceMeters = edges.reduce((acc, e) => acc + e.distanceMeters, 0);
  const totalTravelTimeSec = edges.reduce((acc, e) => acc + e.travelTimeSec, 0);

  return {
    found: true,
    algorithm,
    objective,
    nodeIds,
    edges,
    coordinates,
    totalDistanceMeters,
    totalTravelTimeSec,
    exploredNodes,
  };
}

export function dijkstraShortestPath(
  graph: RoadGraph,
  startId: string,
  goalId: string,
  objective: RoutingObjective = 'distance'
): ShortestPathResult {
  return runShortestPathCore(graph, startId, goalId, 'dijkstra', objective);
}

export function aStarShortestPath(
  graph: RoadGraph,
  startId: string,
  goalId: string,
  objective: RoutingObjective = 'distance'
): ShortestPathResult {
  return runShortestPathCore(graph, startId, goalId, 'astar', objective);
}

export function computeNavigationRoute(params: {
  graph: RoadGraph;
  from: GeoCoord;
  to: GeoCoord;
  algorithm?: RoutingAlgorithm;
  objective?: RoutingObjective;
  recentSpeedsKmh?: number[];
  maxSnapMeters?: number;
}): NavigationRouteResult {
  const {
    graph,
    from,
    to,
    algorithm = 'astar',
    objective = 'distance',
    recentSpeedsKmh = [],
    maxSnapMeters = 2500,
  } = params;

  if (!isValidCoord(from) || !isValidCoord(to)) {
    return {
      found: false,
      algorithm,
      objective,
      edgeDistanceMeters: 0,
      totalDistanceMeters: 0,
      coordinates: [],
      edges: [],
      eta: computeRouteEta({ distanceMeters: 0 }),
      exploredNodes: 0,
      error: 'Invalid GPS coordinates provided for route calculation.',
    };
  }

  const startSnap = graph.findNearestAccessibleNode(from, maxSnapMeters);
  const goalSnap = graph.findNearestNode(to, maxSnapMeters);

  if (!startSnap || !goalSnap) {
    return {
      found: false,
      algorithm,
      objective,
      edgeDistanceMeters: 0,
      totalDistanceMeters: 0,
      coordinates: [],
      edges: [],
      eta: computeRouteEta({ distanceMeters: 0 }),
      exploredNodes: 0,
      error: 'Location is outside mapped road network coverage.',
    };
  }

  const sp =
    algorithm === 'dijkstra'
      ? dijkstraShortestPath(graph, startSnap.vertex.id, goalSnap.vertex.id, objective)
      : aStarShortestPath(graph, startSnap.vertex.id, goalSnap.vertex.id, objective);

  if (!sp.found) {
    return {
      found: false,
      algorithm,
      objective,
      startNodeId: startSnap.vertex.id,
      goalNodeId: goalSnap.vertex.id,
      snapStartMeters: startSnap.distanceMeters,
      snapGoalMeters: goalSnap.distanceMeters,
      edgeDistanceMeters: 0,
      totalDistanceMeters: 0,
      coordinates: [],
      edges: [],
      eta: computeRouteEta({ distanceMeters: 0 }),
      exploredNodes: sp.exploredNodes,
      error: 'No traversable road path connects these coordinates.',
    };
  }

  const fullCoordinates: GeoCoord[] = [from];
  for (const pt of sp.coordinates) {
    const last = fullCoordinates[fullCoordinates.length - 1];
    if (Math.abs(last.lat - pt.lat) > 1e-6 || Math.abs(last.lng - pt.lng) > 1e-6) {
      fullCoordinates.push(pt);
    }
  }
  const lastCoord = fullCoordinates[fullCoordinates.length - 1];
  if (Math.abs(lastCoord.lat - to.lat) > 1e-6 || Math.abs(lastCoord.lng - to.lng) > 1e-6) {
    fullCoordinates.push(to);
  }

  const totalDistanceMeters = Math.round(
    sp.totalDistanceMeters + startSnap.distanceMeters + goalSnap.distanceMeters
  );
  const eta = computeRouteEta({
    distanceMeters: totalDistanceMeters,
    edges: sp.edges,
    recentSpeedsKmh,
  });

  return {
    found: true,
    algorithm,
    objective,
    startNodeId: startSnap.vertex.id,
    goalNodeId: goalSnap.vertex.id,
    snapStartMeters: Math.round(startSnap.distanceMeters),
    snapGoalMeters: Math.round(goalSnap.distanceMeters),
    edgeDistanceMeters: Math.round(sp.totalDistanceMeters),
    totalDistanceMeters,
    coordinates: fullCoordinates,
    edges: sp.edges,
    eta,
    exploredNodes: sp.exploredNodes,
  };
}

export interface DeviationCheckResult {
  shouldRecalculate: boolean;
  reason: 'initial' | 'off_route' | 'on_route' | 'cooldown';
  deviationMeters: number;
  nextRouteVersion: number;
}

export function evaluateRouteDeviation(params: {
  currentPosition: GeoCoord;
  activePolyline: GeoCoord[];
  lastRecalculatedAt: number;
  nowMs?: number;
  deviationThresholdMeters?: number;
  minRecalcIntervalMs?: number;
  currentRouteVersion: number;
}): DeviationCheckResult {
  const {
    currentPosition,
    activePolyline,
    lastRecalculatedAt,
    nowMs = Date.now(),
    deviationThresholdMeters = 60,
    minRecalcIntervalMs = 6000,
    currentRouteVersion,
  } = params;

  if (!activePolyline || activePolyline.length < 2) {
    return {
      shouldRecalculate: true,
      reason: 'initial',
      deviationMeters: 0,
      nextRouteVersion: Math.max(1, currentRouteVersion),
    };
  }

  const deviationMeters = distanceToPolylineMeters(currentPosition, activePolyline);
  if (deviationMeters <= deviationThresholdMeters) {
    return {
      shouldRecalculate: false,
      reason: 'on_route',
      deviationMeters: Math.round(deviationMeters),
      nextRouteVersion: currentRouteVersion,
    };
  }

  if (nowMs - lastRecalculatedAt < minRecalcIntervalMs) {
    return {
      shouldRecalculate: false,
      reason: 'cooldown',
      deviationMeters: Math.round(deviationMeters),
      nextRouteVersion: currentRouteVersion,
    };
  }

  return {
    shouldRecalculate: true,
    reason: 'off_route',
    deviationMeters: Math.round(deviationMeters),
    nextRouteVersion: currentRouteVersion + 1,
  };
}
