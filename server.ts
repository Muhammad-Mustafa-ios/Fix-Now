import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express, { type Request, type Response } from 'express';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 3000);
const CPP_DIR = path.resolve(process.cwd(), 'cpp_dsa');
const CPP_BINARY_PATH = path.resolve('/tmp', 'fixnow_dsa_engine');

const ALLOWED_CATEGORIES = new Set(['electrical', 'plumbing', 'appliance', 'carpentry']);

interface TechnicianPayload {
  id: string;
  fullName: string;
  area: string;
  categories: string[];
  skills: string[];
  hourlyRate: number;
  availability: string;
  verificationStatus: string;
  reliabilityScore: number;
  rating: number;
}

interface MatchRequestBody {
  categoryId: string;
  problemName: string;
  area: string;
  baseVisitFee: number;
  technicians: TechnicianPayload[];
}

function sanitizeField(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[|\r\n]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeCsvList(items: unknown, maxItems = 30): string {
  if (!Array.isArray(items)) return '';
  return items
    .slice(0, maxItems)
    .map((item) => sanitizeField(item, 60).replace(/,/g, ' '))
    .filter(Boolean)
    .join(',');
}

let cppBinaryReady = false;

async function ensureCppBinaryCompiled(): Promise<boolean> {
  const includeDir = path.join(CPP_DIR, 'include');
  const engineCpp = path.join(CPP_DIR, 'src', 'FixNowEngine.cpp');
  const mainCpp = path.join(CPP_DIR, 'src', 'main.cpp');

  if (!fs.existsSync(engineCpp) || !fs.existsSync(mainCpp)) {
    cppBinaryReady = false;
    return false;
  }

  try {
    await execFileAsync(
      'g++',
      ['-std=c++17', '-O2', '-I', includeDir, engineCpp, mainCpp, '-o', CPP_BINARY_PATH],
      { timeout: 15000 }
    );
    cppBinaryReady = fs.existsSync(CPP_BINARY_PATH);
    return cppBinaryReady;
  } catch (err) {
    console.warn('[FixNow] C++ DSA compiler unavailable or failed:', (err as Error).message);
    cppBinaryReady = fs.existsSync(CPP_BINARY_PATH);
    return cppBinaryReady;
  }
}

function runCppMatcher(stdinPayload: string): Promise<{ candidates: unknown[] }> {
  return new Promise((resolve, reject) => {
    const child = spawn(CPP_BINARY_PATH, ['--match-stdin'], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('C++ DSA matcher timed out'));
    }, 3000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr || `C++ matcher exited with code ${code}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim()) as { candidates: unknown[] };
        resolve(parsed);
      } catch {
        reject(new Error('Invalid JSON output from C++ DSA engine'));
      }
    });

    child.stdin.write(stdinPayload);
    child.stdin.end();
  });
}

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

interface MapsGroundRequestBody {
  lat?: number;
  lng?: number;
  areaQuery?: string;
  categoryName?: string;
}

async function startServer() {
  await ensureCppBinaryCompiled();

  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      dsaEngineReady: cppBinaryReady,
      mapsGroundingReady: Boolean(process.env.GEMINI_API_KEY?.trim()),
      engine: 'cpp17-fixnow-dsa',
    });
  });

  app.post('/api/maps/ground', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Maps Grounding is unavailable until GEMINI_API_KEY is configured on the server.',
      });
      return;
    }

    const body = (req.body || {}) as MapsGroundRequestBody;
    const hasLatLng =
      typeof body.lat === 'number' &&
      typeof body.lng === 'number' &&
      Number.isFinite(body.lat) &&
      Number.isFinite(body.lng) &&
      body.lat >= -90 &&
      body.lat <= 90 &&
      body.lng >= -180 &&
      body.lng <= 180;

    const areaQuery = sanitizeField(body.areaQuery, 140);
    const categoryName = sanitizeField(body.categoryName, 80);

    if (!hasLatLng && !areaQuery) {
      res.status(400).json({
        error: 'Provide GPS coordinates (lat, lng) or an area query to look up Google Maps context.',
      });
      return;
    }

    const promptParts: string[] = [];
    if (hasLatLng) {
      promptParts.push(
        `Based on the GPS coordinates (${body.lat!.toFixed(6)}, ${body.lng!.toFixed(6)})${areaQuery ? ` and user area note "${areaQuery}"` : ''}, identify the neighborhood, sector, or city area and nearby notable landmarks or main roads.`
      );
    } else {
      promptParts.push(
        `Identify the residential neighborhood or area "${areaQuery}" and nearby main roads or landmarks.`
      );
    }

    if (categoryName) {
      promptParts.push(
        `Briefly mention 1-2 nearby hardware, electrical, or home-maintenance supply markets relevant to "${categoryName}" if available on Google Maps.`
      );
    }

    promptParts.push(
      'Keep the response concise (2-4 short sentences) and practical for a home repair technician arriving at this location.'
    );

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptParts.join(' '),
        config: {
          tools: [{ googleMaps: {} }],
          ...(hasLatLng
            ? {
                toolConfig: {
                  retrievalConfig: {
                    latLng: {
                      latitude: body.lat!,
                      longitude: body.lng!,
                    },
                  },
                },
              }
            : {}),
        },
      });

      const summary = (response.text || '').trim();
      const rawChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

      const seenUris = new Set<string>();
      const links: { title: string; uri: string }[] = [];

      for (const chunk of rawChunks) {
        const mapsObj = (
          chunk as {
            maps?: {
              uri?: string;
              title?: string;
              placeAnswerSources?: { reviewSnippets?: { googleMapsUri?: string; title?: string }[] };
            };
          }
        ).maps;

        if (mapsObj?.uri && !seenUris.has(mapsObj.uri)) {
          seenUris.add(mapsObj.uri);
          links.push({
            title: mapsObj.title || 'View on Google Maps',
            uri: mapsObj.uri,
          });
        }

        const snippets = mapsObj?.placeAnswerSources?.reviewSnippets || [];
        for (const snippet of snippets) {
          if (snippet.googleMapsUri && !seenUris.has(snippet.googleMapsUri)) {
            seenUris.add(snippet.googleMapsUri);
            links.push({
              title: snippet.title || mapsObj?.title || 'Place Details on Google Maps',
              uri: snippet.googleMapsUri,
            });
          }
        }
      }

      res.json({
        summary: summary || 'Location verified via Google Maps.',
        links,
        resolvedArea: links[0]?.title || areaQuery || undefined,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to ground location with Google Maps.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/maps/reverse-geocode', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { lat?: number; lng?: number };
    const lat = Number(body.lat);
    const lng = Number(body.lng);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Valid GPS coordinates (lat, lng) are required.' });
      return;
    }

    let area = '';
    let addressLine = '';
    let formattedAddress = '';
    let source = 'nominatim';

    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', lat.toFixed(6));
      url.searchParams.set('lon', lng.toFixed(6));
      url.searchParams.set('zoom', '18');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'en');

      const geoRes = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'FixNowHomeServices/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      });

      if (geoRes.ok) {
        const data = (await geoRes.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const addr = data.address || {};
        const neighborhood =
          addr.neighbourhood ||
          addr.suburb ||
          addr.quarter ||
          addr.residential ||
          addr.city_district ||
          addr.town ||
          addr.village ||
          '';
        const city =
          addr.city ||
          addr.town ||
          addr.municipality ||
          addr.state_district ||
          addr.county ||
          addr.state ||
          '';

        const areaParts = [neighborhood, city]
          .map((p) => p.trim())
          .filter(Boolean)
          .filter((p, idx, arr) => arr.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx);
        area = areaParts.join(', ');

        const streetBits = [
          addr.house_number,
          addr.road || addr.pedestrian || addr.footway || addr.path,
        ]
          .map((p) => p?.trim())
          .filter((p): p is string => Boolean(p));

        const localityBits = [
          addr.sector,
          addr.block,
          addr.neighbourhood || addr.suburb || addr.quarter,
        ]
          .map((p) => p?.trim())
          .filter((p): p is string => Boolean(p))
          .filter((p, idx, arr) => arr.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx);

        if (streetBits.length > 0) {
          addressLine = streetBits.join(' ');
          if (localityBits.length > 0 && !addressLine.toLowerCase().includes(localityBits[0].toLowerCase())) {
            addressLine = `${addressLine}, ${localityBits[0]}`;
          }
        } else if (localityBits.length > 0) {
          addressLine = localityBits.join(', ');
        } else if (data.display_name) {
          addressLine = data.display_name
            .split(',')
            .slice(0, 2)
            .map((s) => s.trim())
            .filter(Boolean)
            .join(', ');
        }

        formattedAddress = data.display_name || [addressLine, area].filter(Boolean).join(', ');
      }
    } catch {
      // Fall through to Gemini Google Maps grounding fallback if available
    }

    if (!area) {
      const ai = getGeminiClient();
      if (ai) {
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Reverse geocode coordinates (${lat.toFixed(6)}, ${lng.toFixed(6)}). Return ONLY valid JSON with two string fields: "area" (format "Neighborhood or Sector, City", e.g. "DHA Phase 5, Lahore") and "addressLine" (nearest street, road, or block name). No markdown.`,
            config: {
              tools: [{ googleMaps: {} }],
              toolConfig: {
                retrievalConfig: {
                  latLng: { latitude: lat, longitude: lng },
                },
              },
            },
          });

          const rawText = (response.text || '').trim();
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]) as { area?: string; addressLine?: string };
            area = sanitizeField(parsed.area, 100);
            addressLine = addressLine || sanitizeField(parsed.addressLine, 140);
            formattedAddress = [addressLine, area].filter(Boolean).join(', ');
            source = 'google_maps_grounding';
          }
        } catch {
          // Ignore fallback errors
        }
      }
    }

    if (!area && !addressLine) {
      res.status(502).json({
        error: 'Could not look up a street or area name for your GPS location right now. Please type your area manually.',
      });
      return;
    }

    res.json({
      area: area || addressLine,
      addressLine: addressLine || area,
      formattedAddress: formattedAddress || [addressLine, area].filter(Boolean).join(', '),
      source,
    });
  });

  app.post('/api/dsa/match', async (req: Request, res: Response) => {
    if (!cppBinaryReady) {
      const compiled = await ensureCppBinaryCompiled();
      if (!compiled) {
        res.status(503).json({
          error: 'C++ DSA binary is not compiled in this environment.',
          engineSource: 'unavailable',
        });
        return;
      }
    }

    const body = req.body as Partial<MatchRequestBody> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const categoryId = sanitizeField(body.categoryId, 32).toLowerCase();
    const problemName = sanitizeField(body.problemName, 120);
    const area = sanitizeField(body.area, 120);
    const baseVisitFee = Number(body.baseVisitFee);

    if (!ALLOWED_CATEGORIES.has(categoryId)) {
      res.status(400).json({ error: 'Unsupported service category.' });
      return;
    }
    if (!problemName || !area) {
      res.status(400).json({ error: 'Problem name and service area are required.' });
      return;
    }
    if (!Number.isFinite(baseVisitFee) || baseVisitFee < 100 || baseVisitFee > 500000) {
      res.status(400).json({ error: 'Invalid base visit fee.' });
      return;
    }
    if (!Array.isArray(body.technicians) || body.technicians.length > 200) {
      res.status(400).json({ error: 'Technicians list must be an array of at most 200 entries.' });
      return;
    }

    const lines: string[] = [
      `${categoryId}|${problemName}|${area}|${Math.round(baseVisitFee)}`,
    ];

    for (const rawTech of body.technicians) {
      if (!rawTech || typeof rawTech !== 'object') continue;
      const id = sanitizeField(rawTech.id, 64);
      const fullName = sanitizeField(rawTech.fullName, 100);
      const techArea = sanitizeField(rawTech.area, 100);
      const catsCsv = sanitizeCsvList(rawTech.categories, 10);
      const skillsCsv = sanitizeCsvList(rawTech.skills, 25);
      const hourlyRate = Math.max(500, Math.min(250000, Math.round(Number(rawTech.hourlyRate) || 1200)));
      const availability = sanitizeField(rawTech.availability, 20).toLowerCase();
      const verification = sanitizeField(rawTech.verificationStatus, 20).toLowerCase();
      const reliability = Math.max(0, Math.min(100, Math.round(Number(rawTech.reliabilityScore) || 85)));
      const rating = Math.max(0, Math.min(5, Number(rawTech.rating) || 0));

      if (!id || !fullName || !techArea) continue;

      lines.push(
        `${id}|${fullName}|${techArea}|${catsCsv}|${skillsCsv}|${hourlyRate}|${availability}|${verification}|${reliability}|${rating}`
      );
    }

    const startedAt = performance.now();
    try {
      const result = await runCppMatcher(lines.join('\n') + '\n');
      const executionTimeMs = Number((performance.now() - startedAt).toFixed(2));
      res.json({
        candidates: result.candidates,
        engineSource: 'cpp_dsa_engine',
        executionTimeMs,
      });
    } catch (err) {
      res.status(500).json({
        error: `C++ DSA execution error: ${(err as Error).message}`,
        engineSource: 'error',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[FixNow] Server listening on http://0.0.0.0:${PORT} (C++ DSA ready: ${cppBinaryReady})`);
  });
}

startServer().catch((err) => {
  console.error('[FixNow] Fatal server startup error:', err);
  process.exit(1);
});
