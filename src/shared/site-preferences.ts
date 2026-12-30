import type { ValidationResult } from './validation';

export interface SitePreferences {
  /** Never shown in research results. */
  blocked: string[];
  /** Moved to the front of the results. */
  preferred: string[];
}
export type SitePreference = 'blocked' | 'preferred';
export interface SetSiteRequest {
  host: string;
  /** null removes the site from both lists. */
  preference: SitePreference | null;
}

export const NO_SITE_PREFERENCES: SitePreferences = { blocked: [], preferred: [] };
export const MAX_SITE_PREFERENCES = 200;
const HOST_PATTERN = /^(?=.{1,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/** Host without "www."; empty when the address has none. */
export function siteOf(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return HOST_PATTERN.test(host) ? host : '';
  } catch {
    return '';
  }
}

/** A listed site covers its subdomains too, but not the site above it. */
export function isListedSite(url: string, sites: readonly string[]): boolean {
  const host = siteOf(url);
  return host !== '' && sites.some((site) => host === site || host.endsWith(`.${site}`));
}

export function arrangeResults<T extends { url: string }>(
  results: readonly T[],
  { blocked, preferred }: SitePreferences,
): T[] {
  const kept = results.filter((item) => !isListedSite(item.url, blocked));
  const first = kept.filter((item) => isListedSite(item.url, preferred));
  return [...first, ...kept.filter((item) => !first.includes(item))];
}

export function withSitePreference(
  current: SitePreferences,
  { host, preference }: SetSiteRequest,
): SitePreferences {
  const without = (sites: readonly string[]) => sites.filter((site) => site !== host);
  const next = { blocked: without(current.blocked), preferred: without(current.preferred) };
  if (preference) next[preference] = [host, ...next[preference]];
  return next;
}

export function validateSetSite(payload: unknown): ValidationResult<SetSiteRequest> {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    Object.keys(payload).sort().join() === 'host,preference'
  ) {
    const { host, preference } = payload as Record<string, unknown>;
    if (
      typeof host === 'string' &&
      HOST_PATTERN.test(host) &&
      (preference === null || preference === 'blocked' || preference === 'preferred')
    )
      return { ok: true, value: { host, preference } };
  }
  return { ok: false, message: 'Geçersiz site tercihi.' };
}

/** Null when the value is not a preference list; unknown entries are dropped. */
export function parseSitePreferences(value: unknown): SitePreferences | null {
  if (typeof value !== 'object' || value === null) return null;
  const { blocked, preferred } = value as Record<string, unknown>;
  if (!Array.isArray(blocked) || !Array.isArray(preferred)) return null;
  const clean = (sites: unknown[]) =>
    [
      ...new Set(
        sites.filter((site): site is string => typeof site === 'string' && HOST_PATTERN.test(site)),
      ),
    ].slice(0, MAX_SITE_PREFERENCES);
  return { blocked: clean(blocked), preferred: clean(preferred) };
}
