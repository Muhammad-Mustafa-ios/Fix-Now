export interface LatLngPoint {
  lat: number;
  lng: number;
}

/**
 * Fallback viewport center (Lahore, Pakistan) used ONLY when no live GPS
 * coordinates have been captured yet for a map viewport.
 */
export const DEFAULT_VIEWPORT_CENTER: LatLngPoint = {
  lat: 31.5204,
  lng: 74.3587,
};

export const NEARBY_OFFER_RADIUS_KM = 35;

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function calculateHaversineKm(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);

  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export function formatDistanceKm(km: number): string {
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function estimateTravelMinutes(km: number): number {
  // Average urban speed ~28 km/h + 3 min buffer
  return Math.max(3, Math.round((km / 28) * 60 + 3));
}

export function scoreFromDistanceKm(km: number): number {
  if (km <= 2) return 100;
  if (km <= 5) return 94;
  if (km <= 10) return 86;
  if (km <= 18) return 76;
  if (km <= 30) return 64;
  return Math.max(35, Math.round(70 - km * 0.6));
}

export function formatCoordinates(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
