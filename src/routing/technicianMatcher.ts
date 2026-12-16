import { computeRouteEta } from './etaEngine';
import { calculateHaversineMeters, GeoCoord, isValidCoord } from './haversine';
import { MinHeap } from './minHeap';
import { RoadGraph } from './roadGraph';
import { computeNavigationRoute } from './shortestPath';
import { MatchingCandidate, ServiceCategoryId, Technician } from '../types/fixnow';
import { scoreFromDistanceKm } from '../utils/geo';

export interface RankTechniciansInput {
  categoryId: ServiceCategoryId;
  problemName: string;
  area: string;
  baseVisitFee: number;
  requestLocation?: GeoCoord | null;
  technicians: Technician[];
  roadGraph?: RoadGraph | null;
}

export interface RankedTechnicianResult extends MatchingCandidate {
  estimatedEtaMinutes?: number;
  routingMethod: 'osm_road_graph' | 'haversine' | 'area_match';
}

function extractCity(areaStr: string): string {
  const parts = areaStr.split(',');
  return (parts[parts.length - 1] || areaStr).trim().toLowerCase();
}

export function rankTechniciansWithMinHeap(
  input: RankTechniciansInput
): RankedTechnicianResult[] {
  const reqCity = extractCity(input.area);
  const reqAreaNorm = input.area.trim().toLowerCase();

  // Max-priority via negated totalScore in MinHeap (+ tie-break on shortest ETA/distance, highest rating)
  const heap = new MinHeap<RankedTechnicianResult>((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    const etaA = a.estimatedEtaMinutes ?? Number.MAX_SAFE_INTEGER;
    const etaB = b.estimatedEtaMinutes ?? Number.MAX_SAFE_INTEGER;
    if (etaA !== etaB) return etaA - etaB;
    return (b.rating || 0) - (a.rating || 0);
  });

  for (const tech of input.technicians) {
    if (tech.role !== 'technician') continue;
    if (tech.verificationStatus !== 'verified') continue;
    if (tech.availability !== 'online') continue;
    const hasSkill =
      tech.skills.includes(input.problemName) || tech.categories.includes(input.categoryId);
    if (!hasSkill) continue;

    const skillScore = tech.skills.includes(input.problemName) ? 100 : 72;
    const techCity = extractCity(tech.area);

    let areaScore =
      tech.area.trim().toLowerCase() === reqAreaNorm
        ? 100
        : techCity === reqCity
          ? 78
          : 45;

    let distanceKm: number | undefined;
    let estimatedEtaMinutes: number | undefined;
    let routingMethod: RankedTechnicianResult['routingMethod'] = 'area_match';

    if (isValidCoord(input.requestLocation) && isValidCoord(tech.location)) {
      let distMeters = calculateHaversineMeters(tech.location, input.requestLocation);
      routingMethod = 'haversine';

      if (input.roadGraph) {
        const nav = computeNavigationRoute({
          graph: input.roadGraph,
          from: tech.location,
          to: input.requestLocation,
          algorithm: 'astar',
        });
        if (nav.found && nav.totalDistanceMeters > 0) {
          distMeters = nav.totalDistanceMeters;
          estimatedEtaMinutes = nav.eta.etaMinutes;
          routingMethod = 'osm_road_graph';
        }
      }

      if (estimatedEtaMinutes === undefined) {
        estimatedEtaMinutes = computeRouteEta({
          distanceMeters: distMeters,
          recentSpeedsKmh:
            typeof tech.location.speedKmh === 'number' ? [tech.location.speedKmh] : [],
        }).etaMinutes;
      }

      distanceKm = Number((distMeters / 1000).toFixed(2));
      areaScore = scoreFromDistanceKm(distanceKm);
    }

    const reliabilityComponent = Math.min(100, Math.max(0, tech.reliabilityScore));
    const ratingBonus =
      tech.reviewCount > 0 ? Math.min(100, Math.round((tech.rating / 5) * 100)) : reliabilityComponent;
    const blendedTrust = Math.round(0.7 * reliabilityComponent + 0.3 * ratingBonus);

    const priceRatio = tech.hourlyRate / Math.max(500, input.baseVisitFee);
    const priceScore =
      priceRatio <= 1.15
        ? 96
        : priceRatio <= 1.45
          ? 84
          : Math.max(55, Math.round(100 - (priceRatio - 1) * 30));

    // Factor in travel ETA when available
    const etaBoost =
      typeof estimatedEtaMinutes === 'number'
        ? estimatedEtaMinutes <= 12
          ? 100
          : estimatedEtaMinutes <= 25
            ? 85
            : Math.max(45, Math.round(100 - estimatedEtaMinutes))
        : areaScore;

    const totalScore = Math.round(
      0.35 * skillScore +
        0.25 * areaScore +
        0.15 * etaBoost +
        0.15 * blendedTrust +
        0.1 * priceScore
    );

    heap.push({
      technicianId: tech.id,
      technicianName: tech.fullName,
      area: tech.area,
      hourlyRate: tech.hourlyRate,
      rating: tech.rating,
      skillScore,
      areaScore,
      reliabilityScore: reliabilityComponent,
      priceScore,
      totalScore,
      distanceKm,
      estimatedEtaMinutes,
      routingMethod,
    });
  }

  const ranked: RankedTechnicianResult[] = [];
  while (!heap.isEmpty()) {
    ranked.push(heap.pop()!);
  }
  return ranked;
}
