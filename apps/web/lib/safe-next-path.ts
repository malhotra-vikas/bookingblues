/**
 * Where to send someone after they sign in, from a `?next=` value anyone can put in a link.
 * Only a path on this site is allowed: `//evil.com`, `/\evil.com` and `https://evil.com` all
 * fall back, so a link to our login page can't end on another site.
 */
export function safeNextPath(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw || !raw.startsWith('/')) return fallback;
  const base = 'https://site.invalid';
  try {
    const url = new URL(raw, base);
    if (url.origin !== base) return fallback;
    const path = `${url.pathname}${url.search}${url.hash}`;
    return path.startsWith('//') ? fallback : path;
  } catch {
    return fallback;
  }
}
