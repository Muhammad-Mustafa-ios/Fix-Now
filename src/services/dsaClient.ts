import { MatchingCandidate, ServiceCategoryId, Technician } from '../types/fixnow';
import { apiUrl } from '../utils/apiUrl';

export interface DsaMatchResponse {
  candidates: MatchingCandidate[] | null;
  engineSource: 'cpp_dsa_engine' | 'local_fallback';
  executionTimeMs?: number;
}

interface CapacitorFixNowPlugin {
  matchTechnicians: (options: {
    categoryId: string;
    problemName: string;
    area: string;
    baseVisitFee: number;
    techniciansTable: string;
  }) => Promise<{ candidates?: MatchingCandidate[]; engineSource?: string }>;
}

function formatTechniciansTable(technicians: Technician[]): string {
  const clean = (s: string) => s.replace(/[|\r\n]/g, ' ').trim();
  const cleanCsv = (list: string[]) => list.map((x) => clean(x).replace(/,/g, ' ')).join(',');
  return technicians
    .map((t) =>
      [
        clean(t.id),
        clean(t.fullName),
        clean(t.area),
        cleanCsv(t.categories),
        cleanCsv(t.skills),
        Math.round(t.hourlyRate),
        clean(t.availability),
        clean(t.verificationStatus),
        Math.round(t.reliabilityScore),
        t.rating,
      ].join('|')
    )
    .join('\n');
}

export async function matchTechniciansViaCppEngine(params: {
  categoryId: ServiceCategoryId;
  problemName: string;
  area: string;
  baseVisitFee: number;
  technicians: Technician[];
}): Promise<DsaMatchResponse> {
  // 1. If packaged on Android via Capacitor, invoke native C++ JNI plugin directly
  const capWindow = window as unknown as {
    Capacitor?: { Plugins?: { FixNowDsa?: CapacitorFixNowPlugin } };
  };
  const nativePlugin = capWindow.Capacitor?.Plugins?.FixNowDsa;
  if (nativePlugin) {
    try {
      const nativeRes = await nativePlugin.matchTechnicians({
        categoryId: params.categoryId,
        problemName: params.problemName,
        area: params.area,
        baseVisitFee: params.baseVisitFee,
        techniciansTable: formatTechniciansTable(params.technicians),
      });
      if (Array.isArray(nativeRes.candidates)) {
        return {
          candidates: nativeRes.candidates,
          engineSource: 'cpp_dsa_engine',
        };
      }
    } catch {
      // Fall through to HTTP /api/dsa/match or local fallback
    }
  }

  // 2. Otherwise call Express backend C++ DSA bridge (/api/dsa/match)
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch(apiUrl('/api/dsa/match'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        categoryId: params.categoryId,
        problemName: params.problemName,
        area: params.area,
        baseVisitFee: params.baseVisitFee,
        technicians: params.technicians.map((t) => ({
          id: t.id,
          fullName: t.fullName,
          area: t.area,
          categories: t.categories,
          skills: t.skills,
          hourlyRate: t.hourlyRate,
          availability: t.availability,
          verificationStatus: t.verificationStatus,
          reliabilityScore: t.reliabilityScore,
          rating: t.rating,
        })),
      }),
    });

    if (!response.ok) {
      return { candidates: null, engineSource: 'local_fallback' };
    }

    const data = (await response.json()) as {
      candidates?: MatchingCandidate[];
      engineSource?: string;
      executionTimeMs?: number;
    };

    if (!Array.isArray(data.candidates) || data.engineSource !== 'cpp_dsa_engine') {
      return { candidates: null, engineSource: 'local_fallback' };
    }

    return {
      candidates: data.candidates,
      engineSource: 'cpp_dsa_engine',
      executionTimeMs: data.executionTimeMs,
    };
  } catch {
    return { candidates: null, engineSource: 'local_fallback' };
  } finally {
    window.clearTimeout(timeout);
  }
}
