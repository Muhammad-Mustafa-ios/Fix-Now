export interface GeoCoord {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_METERS = 6371000;

export const ISLAMABAD_RAWALPINDI_BOUNDS = {
  minLat: 33.48,
  maxLat: 33.76,
  minLng: 72.88,
  maxLng: 73.24,
  center: { lat: 33.629, lng: 73.058 },
} as const;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function isValidCoord(coord: Partial<GeoCoord> | null | undefined): coord is GeoCoord {
  if (!coord || typeof coord.lat !== 'number' || typeof coord.lng !== 'number') return false;
  if (!Number.isFinite(coord.lat) || !Number.isFinite(coord.lng)) return false;
  if (coord.lat < -90 || coord.lat > 90 || coord.lng < -180 || coord.lng > 180) return false;
  if (coord.lat === 0 && coord.lng === 0) return false;
  return true;
}

export function isWithinIslamabadRawalpindi(coord: GeoCoord): boolean {
  return (
    coord.lat >= ISLAMABAD_RAWALPINDI_BOUNDS.minLat &&
    coord.lat <= ISLAMABAD_RAWALPINDI_BOUNDS.maxLat &&
    coord.lng >= ISLAMABAD_RAWALPINDI_BOUNDS.minLng &&
    coord.lng <= ISLAMABAD_RAWALPINDI_BOUNDS.maxLng
  );
}

export function calculateHaversineMeters(a: GeoCoord, b: GeoCoord): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);

  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_METERS * c;
}

export function calculateBearingDeg(from: GeoCoord, to: GeoCoord): number {
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const dLng = toRadians(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

/**
 * Equirectangular local projection distance from point `p` to segment `a -> b` in meters.
 * Accurate within sub-meter tolerances over urban segments (Islamabad/Rawalpindi scale).
 */
export function pointToSegmentDistanceMeters(p: GeoCoord, a: GeoCoord, b: GeoCoord): number {
  const refLatRad = toRadians((a.lat + b.lat + p.lat) / 3);
  const cosLat = Math.cos(refLatRad);

  const ax = toRadians(a.lng) * cosLat * EARTH_RADIUS_METERS;
  const ay = toRadians(a.lat) * EARTH_RADIUS_METERS;
  const bx = toRadians(b.lng) * cosLat * EARTH_RADIUS_METERS;
  const by = toRadians(b.lat) * EARTH_RADIUS_METERS;
  const px = toRadians(p.lng) * cosLat * EARTH_RADIUS_METERS;
  const py = toRadians(p.lat) * EARTH_RADIUS_METERS;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq <= 1e-6) {
    return Math.hypot(px - ax, py - ay);
  }

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToPolylineMeters(point: GeoCoord, polyline: GeoCoord[]): number {
  if (!polyline || polyline.length === 0) return Infinity;
  if (polyline.length === 1) return calculateHaversineMeters(point, polyline[0]);

  let minDist = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const segDist = pointToSegmentDistanceMeters(point, polyline[i], polyline[i + 1]);
    if (segDist < minDist) {
      minDist = segDist;
    }
  }
  return minDist;
}
