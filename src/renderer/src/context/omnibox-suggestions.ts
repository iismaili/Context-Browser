import { foldTurkish } from '../../../main/context-engine/query-relevance';

export const MAX_SUGGESTIONS = 5;

export interface Suggestion {
  kind: 'tab' | 'bookmark' | 'search';
  /** Tab id, bookmark address or stored map id. */
  target: string;
  label: string;
  detail: string;
}

/**
 * Local suggestions only: nothing typed here is sent anywhere. Every typed word must match;
 * entries starting with the text come first, then open tabs, bookmarks and past searches.
 */
export function suggest(typed: string, entries: readonly Suggestion[]): Suggestion[] {
  const text = foldTurkish(typed.trim());
  if (!text) return [];
  const words = text.split(/\s+/);
  const seen = new Set<string>();
  return entries
    .map((entry, order) => {
      const label = foldTurkish(entry.label);
      const address = foldTurkish(entry.detail).replace(/^https?:\/\/(?:www\.)?/, '');
      const all = `${label} ${address}`;
      const matched = words.every((word) => all.includes(word));
      const starts = label.startsWith(text) || address.startsWith(text);
      return { entry, order, matched, starts };
    })
    .filter((item) => item.matched)
    .sort((a, b) => Number(b.starts) - Number(a.starts) || a.order - b.order)
    .map((item) => item.entry)
    .filter((entry) => {
      // An open tab already covers a bookmark of the same page.
      const key = entry.kind === 'search' ? `search ${foldTurkish(entry.label)}` : entry.detail;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_SUGGESTIONS);
}

/** True for a page sent without encryption; pages on this computer never cross the network. */
export function isInsecurePage(address: string): boolean {
  try {
    const { protocol, hostname } = new URL(address);
    return (
      protocol === 'http:' &&
      !/^(?:localhost|.+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname)
    );
  } catch {
    return false;
  }
}
