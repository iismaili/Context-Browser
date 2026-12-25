import { MAX_QUERY_LENGTH } from '../../../shared/context-contracts';
import { parseAndValidateWebUrl } from '../../../main/browser/url';

export type OmniboxIntent =
  | { kind: 'navigate'; url: string }
  | { kind: 'search'; query: string }
  | { kind: 'invalid'; message: string };

/** Route explicit URL intent through the existing navigation policy, never the search provider. */
export function classifyOmnibox(raw: string): OmniboxIntent {
  const value = raw.trim();
  if (!value) return { kind: 'invalid', message: 'Bir adres veya arama sözcüğü yazın.' };
  if (/[\p{Cc}\p{Cf}]/u.test(value))
    return { kind: 'invalid', message: 'Geçersiz kontrol karakterleri içeriyor.' };

  const first = value.split(/\s/, 1)[0] ?? '';
  const host = first.split(/[/?#]/, 1)[0] ?? '';
  const explicit = /^[a-z][a-z0-9+.-]*:/i.test(value) || /^[/\\]{2}/.test(value);
  const hostLike =
    /^localhost(?::\d+)?$/i.test(host) ||
    /^\[[^\]]+\](?::\d+)?$/.test(host) ||
    /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?::\d+)?$/u.test(host);
  const credentialLike = !/\s/.test(value) && /@/.test(host) && /[.:]/.test(host);
  if (explicit || (hostLike && !/\s/.test(value)) || credentialLike) {
    const result = parseAndValidateWebUrl(value);
    return result.ok
      ? { kind: 'navigate', url: result.url }
      : { kind: 'invalid', message: result.message };
  }

  if (value.length > MAX_QUERY_LENGTH)
    return { kind: 'invalid', message: 'Arama sorgusu çok uzun.' };
  return { kind: 'search', query: value };
}
