/** Turkish-aware query rewriting and result filtering for keyword-only metasearch. */

export interface QueryPlan {
  /** Queries to send, the user's own wording first. */
  readonly queries: readonly string[];
  /** Folded name every relevant result should mention, if the query marks one. */
  readonly subject: string | null;
  /** Folded stems of the other meaningful words. */
  readonly terms: readonly string[];
}

export interface RelevanceItem {
  readonly title?: unknown;
  readonly url?: unknown;
  readonly snippet?: unknown;
}

const MIN_SUBJECT_LENGTH = 4;
/** Below this many matches the subject was probably misread, so nothing is dropped. */
const MIN_MATCHES = 3;
/** Without a named subject the evidence is weaker, so more matches are needed to drop the rest. */
const MIN_TERM_MATCHES = 8;

/** Question and pronoun forms that look like "name + locative" but name nothing. */
const NOT_SUBJECTS = new Set(
  'nerede nereden burada buradan surada orada oradan hakkinda arasinda sonunda icinde uzerinde altinda ustunde yaninda sirasinda sayesinde aslinda dunyada evinde gunde'.split(
    ' ',
  ),
);
const STOP_TERMS = new Set(
  'bir ile icin gibi olan nasil neden nedir neler hangi kadar daha cok var the and for what how with'.split(
    ' ',
  ),
);

/** Words that appear in countless unrelated pages, such as "İYİ Parti" for "en iyi kulaklık". */
const GENERIC_TERMS = new Set(
  'iyi iyiler yeni guzel onemli kim kimdir nedir nedeni nerede nereden zaman yapilir yapilan yapimi gelir olur best top new who where when why does'.split(
    ' ',
  ),
);

/** Local food questions share almost no words with the pages that answer them. */
const FOOD_QUESTION =
  /(?:^|\s)(?:nerede\s+)?ne\s+(?:yenir|yenilir|yiyebilirim|yemeli)(?=\s|\?|$)/iu;

export function foldTurkish(value: string): string {
  return value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

function tokens(value: string): string[] {
  return foldTurkish(value).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Split "bartında" or "Bartın'da" into its name, or null when the word has no case suffix. */
function subjectOf(word: string): string | null {
  const marked = /^([\p{L}\p{N}-]+)['’]\p{L}+$/u.exec(word);
  if (marked?.[1] && marked[1].length >= 2) return marked[1];
  if (NOT_SUBJECTS.has(foldTurkish(word))) return null;
  const bare = /^(\p{L}+?)(?:[dt][ae]n?)$/u.exec(word.toLocaleLowerCase('tr'));
  return bare?.[1] && bare[1].length >= MIN_SUBJECT_LENGTH ? bare[1] : null;
}

/** Folded stems of the words that say what a query is about; empty when nothing stands out. */
export function queryTerms(query: string): string[] {
  const stems = tokens(query)
    .filter(
      (term) =>
        term.length > 2 &&
        !/^\p{N}+$/u.test(term) &&
        !STOP_TERMS.has(term) &&
        !GENERIC_TERMS.has(term),
    )
    .map((term) => term.slice(0, 5));
  return [...new Set(stems)];
}

/** False when no result contains any word of the query, as happens with typos and nonsense. */
export function mentionsQuery(query: string, items: readonly RelevanceItem[]): boolean {
  const terms = queryTerms(query);
  if (terms.length === 0 || items.length === 0) return true;
  return items.some((item) => {
    const words = tokens(`${readable(item.title)} ${readable(item.snippet)} ${readable(item.url)}`);
    return terms.some((term) => words.some((word) => word.startsWith(term)));
  });
}

export function planQuery(query: string): QueryPlan {
  const words = query.trim().split(/\s+/);
  const index = words.findIndex((word) => subjectOf(word.replace(/[?!.,]+$/u, '')) !== null);
  const word = words[index]?.replace(/[?!.,]+$/u, '');
  const name = word ? subjectOf(word) : null;
  // A lone inflected word gives no evidence that it is a name.
  if (!word || !name || words.length < 2)
    return { queries: [query], subject: null, terms: queryTerms(query) };

  const proper = name.charAt(0).toLocaleUpperCase('tr') + name.slice(1);
  const suffix = word.slice(name.length).replace(/^['’]/u, '');
  const replace = (value: string): string =>
    words.map((entry, i) => (i === index ? value : entry)).join(' ');
  const plain = replace(proper);
  const second = FOOD_QUESTION.test(plain)
    ? plain.replace(FOOD_QUESTION, ' yöresel yemekler').trim()
    : plain;
  return {
    queries: [...new Set([replace(`${proper}'${suffix}`), second])],
    subject: foldTurkish(name),
    terms: tokens([...words.filter((_, i) => i !== index), second].join(' '))
      .filter((term) => term.length > 2 && !STOP_TERMS.has(term) && term !== foldTurkish(name))
      .map((term) => term.slice(0, 5)),
  };
}

function readable(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Drop results that mention neither the subject nor, without one, any query word. Then rank by
 * title and matched words. A single word cannot rank anything, so the engine order stays.
 */
export function rankByRelevance<T extends RelevanceItem>(
  plan: QueryPlan,
  items: readonly T[],
): T[] {
  const { subject } = plan;
  if (!subject && plan.terms.length === 0) return [...items];
  const scored = items.map((item, order) => {
    const title = tokens(readable(item.title));
    const all = [...title, ...tokens(`${readable(item.snippet)} ${readable(item.url)}`)];
    const has = (list: string[], stem: string): boolean => list.some((t) => t.startsWith(stem));
    const matched = subject ? has(all, subject) : plan.terms.some((term) => has(all, term));
    const score =
      (subject && has(title, subject) ? 2 : 0) +
      new Set(plan.terms.filter((term) => has(all, term))).size * 2 +
      new Set(plan.terms.filter((term) => has(title, term))).size;
    return { item, order, matched, score };
  });
  const relevant = scored.filter((entry) => entry.matched);
  const kept = relevant.length >= (subject ? MIN_MATCHES : MIN_TERM_MATCHES) ? relevant : scored;
  if (!subject && plan.terms.length === 1) return kept.map((entry) => entry.item);
  return kept
    .sort((a, b) => Number(b.matched) - Number(a.matched) || b.score - a.score || a.order - b.order)
    .map((entry) => entry.item);
}
