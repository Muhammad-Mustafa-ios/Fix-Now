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

    const data = (await response.json()) as ReverseGeocodeResult;
    if (!response.ok) {
      return {
        error: data.error || 'Unable to resolve street address from your GPS coordinates.',
      };
    }

    return {
      area: data.area,
      addressLine: data.addressLine,
      formattedAddress: data.formattedAddress,
      source: data.source,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Network error resolving address.',
    };
  }
}
