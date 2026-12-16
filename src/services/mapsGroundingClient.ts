import { MapsGroundingInsight } from '../types/fixnow';
import { apiUrl } from '../utils/apiUrl';

export interface MapsGroundParams {
  lat?: number;
  lng?: number;
  areaQuery?: string;
  categoryName?: string;
}

export async function fetchMapsGroundingInsight(
  params: MapsGroundParams
): Promise<{ insight?: MapsGroundingInsight; error?: string }> {
  try {
    const response = await fetch(apiUrl('/api/maps/ground'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    const data = (await response.json()) as Partial<MapsGroundingInsight> & { error?: string };

    if (!response.ok) {
      return {
        error: data.error || 'Could not retrieve Google Maps location context.',
      };
    }

    return {
      insight: {
        summary: data.summary || 'Location context retrieved from Google Maps.',
        links: Array.isArray(data.links) ? data.links : [],
        resolvedArea: data.resolvedArea,
        updatedAt: data.updatedAt || new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Network error reaching location grounding service.',
    };
  }
}

export interface ReverseGeocodeResult {
  area?: string;
  addressLine?: string;
  formattedAddress?: string;
  source?: string;
  error?: string;
}

async function reverseGeocodeViaNominatim(lat: number, lng: number): Promise<ReverseGeocodeResult> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    lat
  )}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
  const nomRes = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!nomRes.ok) {
    return { error: 'Unable to resolve street address from your GPS coordinates.' };
  }
  const nomData = (await nomRes.json()) as {
    display_name?: string;
    address?: Record<string, string | undefined>;
  };
  const addr = nomData.address ?? {};
  const locality =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.residential ||
    addr.town ||
    addr.city_district ||
    '';
  const city = addr.city || addr.state_district || addr.county || addr.state || '';
  const area = [locality, city].filter(Boolean).join(', ') || city || locality;
  const street = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
  const addressLine =
    street ||
    (nomData.display_name
      ? nomData.display_name
          .split(',')
          .slice(0, 3)
          .map((s) => s.trim())
          .filter(Boolean)
          .join(', ')
      : '');
  return {
    area: area || undefined,
    addressLine: addressLine || undefined,
    formattedAddress: nomData.display_name,
    source: 'openstreetmap_nominatim',
  };
}

export async function reverseGeocodeAddress(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  try {
    const response = await fetch(apiUrl('/api/maps/reverse-geocode'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lng }),
    });

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as ReverseGeocodeResult;
      if (response.ok && (data.area || data.addressLine)) {
        return {
          area: data.area,
          addressLine: data.addressLine,
          formattedAddress: data.formattedAddress,
          source: data.source,
        };
      }
    }
  } catch {
    // Fall back to OpenStreetMap Nominatim when static host has no /api/* backend
  }

  try {
    return await reverseGeocodeViaNominatim(lat, lng);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Network error resolving address.',
    };
  }
}
