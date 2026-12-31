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
export function createR13SourceScorer(query: string): (source: Source) => number {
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

// Weaker variant evidence is deliberately restricted to orthography and explicit Turkish suffixes.
// No substring or approximate edit-distance matching; the exact R13 baseline remains available.
const VARIANT_SUFFIXES = [
  'da',
  'de',
  'ta',
  'te',
  'dan',
  'den',
  'tan',
  'ten',
  'nda',
  'nde',
  'ndan',
  'nden',
  'lar',
  'ler',
  'lari',
  'leri',
];
const VARIANT_CREDIT = 0.55;

function foldCircumflex(word: string): string {
  return word.replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
}

function variantForms(term: string): Set<string> {
  const base = foldCircumflex(term);
  const forms = new Set([base]);
  // Short acronyms, numbers and very short words must match whole tokens exactly.
  if (base.length >= 5 && /^\p{L}+$/u.test(base)) {
    for (const suffix of VARIANT_SUFFIXES) {
      forms.add(base + suffix);
      if (base.endsWith(suffix) && base.length - suffix.length >= 5) {
        forms.add(base.slice(0, -suffix.length));
      }
    }
  }
  return forms;
}

/** R15: exact evidence, weaker bounded variants, and coverage across both text fields. */
export function createSourceScorer(query: string): (source: Source) => number {
  const queryWords = words(query);
  const terms = [...new Set(queryWords.filter((term) => !QUERY_STOP_WORDS.has(term)))];
  if (terms.length === 0) {
    return () => 0;
  }
  const variants = terms.map((term) => ({ term, forms: variantForms(term) }));
  const phrase = queryWords.join(' ');
  return (source) => {
    const titleWords = words(source.title);
    const snippetWords = words(source.snippet);
    const title = new Set(titleWords);
    const snippet = new Set(snippetWords);
    const foldedTitle = new Set(titleWords.map(foldCircumflex));
    const foldedSnippet = new Set(snippetWords.map(foldCircumflex));

    const evidence = (
      term: string,
      forms: ReadonlySet<string>,
      exact: ReadonlySet<string>,
      folded: ReadonlySet<string>,
    ): number => {
      if (exact.has(term)) {
        return 1;
      }
      if (term.length < 3 || !/^\p{L}+$/u.test(term)) {
        return 0;
      }
      for (const form of forms) {
        if (folded.has(form)) {
          return VARIANT_CREDIT;
        }
      }
      return 0;
    };
    let titleCoverage = 0;
    let snippetCoverage = 0;
    let combinedCoverage = 0;
    for (const { term, forms } of variants) {
      const titleMatch = evidence(term, forms, title, foldedTitle);
      const snippetMatch = evidence(term, forms, snippet, foldedSnippet);
      titleCoverage += titleMatch;
      snippetCoverage += snippetMatch;
      combinedCoverage += Math.max(titleMatch, snippetMatch);
    }
    const titlePhrase =
      queryWords.length > 1 && ` ${titleWords.join(' ')} `.includes(` ${phrase} `) ? 1 : 0;
    return (
      (0.6 * titleCoverage + 0.23 * snippetCoverage + 0.1 * combinedCoverage) / terms.length +
      0.07 * titlePhrase
    );
  };
}
