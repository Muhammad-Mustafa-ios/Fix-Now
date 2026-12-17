import { MatchingCandidate, ServiceCategoryId, Technician } from '../types/fixnow';
import { apiUrl } from '../utils/apiUrl';

export interface DsaMatchResponse {
  candidates: MatchingCandidate[] | null;
  engineSource: 'cpp_dsa_engine' | 'local_fallback';
  executionTimeMs?: number;
}

export async function matchTechniciansViaCppEngine(params: {
  categoryId: ServiceCategoryId;
  problemName: string;
  area: string;
  baseVisitFee: number;
  technicians: Technician[];
}): Promise<DsaMatchResponse> {
  // Call Express backend C++ DSA bridge (/api/dsa/match)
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
