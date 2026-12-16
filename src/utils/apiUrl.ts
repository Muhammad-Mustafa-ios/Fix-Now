/**
 * Resolves relative /api/* paths against VITE_API_BASE_URL when configured
 * (for example, in bundled offline mobile shells), or keeps same-origin
 * /api/* paths when running on the live full-stack host or inside a live-URL APK.
 */
export function apiUrl(path: string): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const base = (env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
