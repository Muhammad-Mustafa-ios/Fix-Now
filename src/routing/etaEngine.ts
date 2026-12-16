import { getDefaultSpeedForRoadType, RoadEdge } from './roadGraph';

export interface EtaCalculationInput {
  distanceMeters: number;
  edges?: RoadEdge[];
  recentSpeedsKmh?: number[];
  nowMs?: number;
}

export interface EtaCalculationResult {
  etaMinutes: number;
  etaTimestampMs: number;
  etaFormatted: string;
  effectiveSpeedKmh: number;
  disclaimer: string;
}

const MIN_URBAN_SPEED_KMH = 12;
const MAX_URBAN_SPEED_KMH = 75;

/**
 * Estimates travel ETA using road-type base speeds blended with bounded recent GPS speeds.
 * Uses: Remaining Distance / Estimated Travel Speed (no live traffic claimed).
 */
export function computeRouteEta(input: EtaCalculationInput): EtaCalculationResult {
  const nowMs = input.nowMs ?? Date.now();
  const safeDistanceMeters = Math.max(0, input.distanceMeters);

  let roadGraphSpeedKmh = 30;
  let edgeTravelTimeSec = 0;

  if (input.edges && input.edges.length > 0) {
    let weightedDist = 0;
    for (const edge of input.edges) {
      const speed = edge.maxSpeedKmh || getDefaultSpeedForRoadType(edge.roadType);
      const clampedSpeed = Math.max(MIN_URBAN_SPEED_KMH, Math.min(MAX_URBAN_SPEED_KMH, speed));
      edgeTravelTimeSec += edge.distanceMeters / ((clampedSpeed * 1000) / 3600);
      weightedDist += edge.distanceMeters;
    }
    if (edgeTravelTimeSec > 0 && weightedDist > 0) {
      roadGraphSpeedKmh = (weightedDist / edgeTravelTimeSec) * 3.6;
    }
  }

  const validGpsSpeeds = (input.recentSpeedsKmh || []).filter(
    (s) => typeof s === 'number' && Number.isFinite(s) && s >= 5 && s <= 110
  );

  let effectiveSpeedKmh = roadGraphSpeedKmh;
  if (validGpsSpeeds.length > 0) {
    const avgObserved =
      validGpsSpeeds.reduce((sum, v) => sum + v, 0) / validGpsSpeeds.length;
    effectiveSpeedKmh = 0.65 * roadGraphSpeedKmh + 0.35 * avgObserved;
  }

  effectiveSpeedKmh = Number(
    Math.max(MIN_URBAN_SPEED_KMH, Math.min(MAX_URBAN_SPEED_KMH, effectiveSpeedKmh)).toFixed(1)
  );

  const speedMps = (effectiveSpeedKmh * 1000) / 3600;
  const rawSeconds = safeDistanceMeters / Math.max(1, speedMps);
  const etaMinutes = safeDistanceMeters <= 35 ? 1 : Math.max(1, Math.ceil(rawSeconds / 60));
  const etaTimestampMs = nowMs + etaMinutes * 60_000;

  return {
    etaMinutes,
    etaTimestampMs,
    etaFormatted: etaMinutes <= 1 ? '1 min' : `${etaMinutes} min`,
    effectiveSpeedKmh,
    disclaimer:
      'Estimated from road-network distances and recent movement speed; live traffic is not included.',
  };
}
