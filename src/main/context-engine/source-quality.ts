import type { Source } from '../../shared/context-contracts';

const TRACKING_KEYS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'gclid',
  'fbclid',
  'msclkid',
]);

/** Identity only: keep original navigation URLs, path case, query values and SPA fragments. */
export function sourceIdentityKey(url: string): string {
  const parsed = new URL(url);
  const pairs = parsed.search.slice(1).split('&');
  const retained = pairs.filter((pair) => {
    const key = pair.split('=', 1)[0] ?? '';
    // Only literal, recognized campaign parameters; preserve all other raw query data.
    return !TRACKING_KEYS.has(key);
  });
  if (retained.length !== pairs.length) {
    parsed.search = retained.join('&');
  }
  return parsed.href;
}

const QUERY_STOP_WORDS = new Set([
  've',
  'veya',
  'ile',
  'bir',
  'bu',
  'nedir',
  'nasil',
  'için',
  'ne',
  'the',
  'and',
  'or',
  'for',
  'of',
  'in',
  'to',
  'is',
  'what',
  'how',
]);

function words(text: string): string[] {
  // Fold dotted/dotless I for mixed Turkish/English matching, not for displayed text.
  return (
    text
      .normalize('NFKC')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı|\u0307/g, (character) => (character === 'ı' ? 'i' : ''))
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function coverage(terms: readonly string[], tokens: ReadonlySet<string>): number {
  return terms.filter((term) => tokens.has(term)).length / terms.length;
}

/** Bounded lexical evidence; this is relevance, not factual accuracy or source trust. */
export function createSourceScorer(query: string): (source: Source) => number {
  const queryWords = words(query);
  const terms = [...new Set(queryWords.filter((term) => !QUERY_STOP_WORDS.has(term)))];
  if (terms.length === 0) {
    return () => 0;
  }
  const phrase = queryWords.join(' ');
  return (source) => {
    const title = words(source.title);
    const snippet = words(source.snippet);
    const titlePhrase =
      queryWords.length > 1 && ` ${title.join(' ')} `.includes(` ${phrase} `) ? 1 : 0;
    return (
      0.65 * coverage(terms, new Set(title)) +
      0.25 * coverage(terms, new Set(snippet)) +
      0.1 * titlePhrase
    );
  };
}
