import { isAllowedNavigationUrl } from './url';

/**
 * Icons travel to the UI with every tab update, so larger ones are skipped. They are not decoded
 * or resized here: website images must not be parsed in the privileged process.
 */
const MAX_ICON = 32 * 1024;
const TIMEOUT_MS = 5000;
const MAX_CACHED = 100;
const TYPES = /^image\/(?:png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Load a page's icon as an image data URL; the UI itself never contacts a website. */
export function createIconLoader(fetchIcon: Fetch): (url: string) => Promise<string | null> {
  const cache = new Map<string, string | null>();
  const load = async (url: string): Promise<string | null> => {
    const response = await fetchIcon(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    const length = Number(response.headers.get('content-length') ?? 0);
    if (!response.ok || !type || !TYPES.test(type) || length > MAX_ICON) {
      await response.body?.cancel();
      return null;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    for (;;) {
      const part = await reader?.read();
      if (!part || part.done) break;
      size += part.value.byteLength;
      if (size > MAX_ICON) {
        await reader?.cancel();
        return null;
      }
      chunks.push(part.value);
    }
    const data = Buffer.concat(chunks);
    return data.length > 0 && data.length <= MAX_ICON
      ? `data:${type};base64,${data.toString('base64')}`
      : null;
  };
  return async (url) => {
    if (!isAllowedNavigationUrl(url)) return null;
    const known = cache.get(url);
    if (known !== undefined) return known;
    const icon = await load(url).catch(() => null);
    cache.set(url, icon);
    const oldest = cache.keys().next().value;
    if (cache.size > MAX_CACHED && oldest !== undefined) cache.delete(oldest);
    return icon;
  };
}
