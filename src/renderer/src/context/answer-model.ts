import { foldTurkish, planQuery, queryTerms } from '../../../main/context-engine/query-relevance';
import type { ContextMap, MapNode } from '../../../shared/context-contracts';
import {
  isInformativeQuote,
  TOPICS_WITHOUT_ANSWERS,
  type PageAnswers,
  type CandidateProof,
} from '../../../shared/page-answers';
import { isListedSite, siteOf } from '../../../shared/site-preferences';

/** Each page costs several seconds of local model time. */
export const MAX_ANSWER_PAGES = 6;
export const MAX_SHOWN_ANSWERS = 20;

export interface TopicAnswer {
  id: string;
  label: string;
  quote: string;
  /** What each page says about the answer, by page. */
  quotes: Record<string, string>;
  /** Pages naming this answer, in reading order. */
  sourceIds: string[];
  /** Full-page labels only. A loose spelling match alone cannot corroborate a name. */
  candidateIndex?: number;
  proof?: CandidateProof;
  checked?: boolean;
  pageLabels?: Record<string, string>;
}

export interface TopicAnswers {
  checking?: { done: number; total: number; label: string; errors: number } | undefined;
  status: 'reading' | 'paused' | 'done' | 'unavailable';
  /** Pages handled so far, including unreadable ones. */
  read: number;
  total: number;
  /** Pages that could not be read; they can be tried again. */
  failed: string[];
  /** Pages still to read, in order. */
  queue: string[];
  answers: TopicAnswer[];
  /** Sentences answering the question itself, by page. */
  points: Record<string, string[]>;
}

/** Stems of words that only announce a list, such as "en meşhur yöresel yemekler". */
const LISTING_STEMS =
  /^(?:meshur|unlu|yoresel|geleneksel|yemek|lezzet|mutfa|mekan|yerler|liste|oneri|tarif|iyi|guzel)/;
const MIN_LOOSE_LENGTH = 6;

/**
 * Key shared by the spellings of one answer: "Yumurtalı Ispıt" and "Yumurtalı İsbut", or
 * "Pirinçli Mantı" and "Bartın Pirinçli Mantısı" when the query is about Bartın. Null for a
 * label that only repeats the question.
 */
export function answerIdentity(label: string, query = ''): string | null {
  const words = foldTurkish(label).match(/[\p{L}\p{N}]+/gu) ?? [];
  const { subject } = planQuery(query);
  const own = words.filter(
    (word) => !(subject && word.startsWith(subject) && word.length <= subject.length + 4),
  );
  const asked = queryTerms(query);
  const says = own.some(
    (word) =>
      word.length > 2 && !LISTING_STEMS.test(word) && !asked.some((stem) => word.startsWith(stem)),
  );
  if (words.length === 0 || (query && !says)) return null;
  // "Mantısı" and "Mantı" differ only by the possessive ending.
  const exact = own.join('').replace(/([aeiou])s[iu]$/, '$1');
  if (exact.length < MIN_LOOSE_LENGTH) return exact;
  return exact
    .replace(/u/g, 'i')
    .replace(/b/g, 'p')
    .replace(/d/g, 't')
    .replace(/g/g, 'k')
    .replace(/(.)\1+/g, '$1');
}

export function answerPages(
  map: ContextMap,
  node: MapNode,
  blocked: readonly string[] = [],
): string[] {
  if (TOPICS_WITHOUT_ANSWERS.has(node.label)) return [];
  const hosts = new Map(
    map.results.filter(({ url }) => !isListedSite(url, blocked)).map((s) => [s.id, siteOf(s.url)]),
  );
  const first: string[] = [],
    more: string[] = [];
  const seen = new Set<string>();
  for (const id of node.resultIds) {
    const host = hosts.get(id);
    if (host === undefined) continue;
    (seen.has(host) ? more : first).push(id);
    seen.add(host);
  }
  return [...first, ...more].slice(0, MAX_ANSWER_PAGES);
}

/** Text to look for on a page that names the answer. */
export function passageOf({ label, quotes }: TopicAnswer, sourceId: string): string {
  const quote = quotes[sourceId];
  return quote && isInformativeQuote(label, quote) ? quote : label;
}

/** Prefer the first real sentence to a page heading that only repeats the name. */
function betterQuote(known: TopicAnswer, quote: string): string {
  const { label } = known;
  return !isInformativeQuote(label, known.quote) && isInformativeQuote(label, quote)
    ? quote
    : known.quote;
}

const exactName = (name: string) =>
  name
    .normalize('NFC')
    .toLocaleLowerCase('tr')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Count distinct hosts for this exact name. Collapse subdomains and copied long passages. */
export function supportingSites(map: ContextMap, answer: TopicAnswer): string[] {
  const hosts: string[] = [];
  const seen = new Set<string>();
  for (const id of answer.sourceIds) {
    const label = answer.pageLabels?.[id];
    if (!label || exactName(label) !== exactName(answer.label)) continue;
    const host = siteOf(map.results.find((s) => s.id === id)?.url ?? '');
    if (
      !host ||
      isListedSite('https://' + host, hosts) ||
      hosts.some((h) => h.endsWith('.' + host))
    )
      continue;
    const passage = exactName(answer.quotes[id] ?? '');
    if (passage.length >= exactName(label).length + 32) {
      if (seen.has(passage)) continue;
      seen.add(passage);
    }
    hosts.push(host);
  }
  if (answer.proof) {
    const host = siteOf(answer.proof.url);
    if (
      host &&
      !isListedSite(answer.proof.url, hosts) &&
      !hosts.some((h) => h.endsWith('.' + host))
    )
      hosts.push(host);
  }
  return hosts;
}

/** Spelling variants such as "Pumpum" and "Pum Pum" count as one answer; best supported first. */
export function mergeAnswers(
  current: readonly TopicAnswer[],
  sourceId: string,
  page: PageAnswers,
  query = '',
  map?: ContextMap,
): TopicAnswer[] {
  const merged = new Map(current.map((answer) => [answer.id, answer]));
  for (const [index, { label, quote }] of page.answers.entries()) {
    const id = answerIdentity(label, query);
    if (!id) continue;
    const known = merged.get(id);
    const pageLabels =
      page.source === 'page'
        ? { ...known?.pageLabels, [sourceId]: label }
        : (known?.pageLabels ?? {});
    if (!known)
      merged.set(id, {
        id,
        ...(page.canVerify ? { candidateIndex: index } : {}),
        pageLabels,
        label,
        quote,
        quotes: { [sourceId]: quote },
        sourceIds: [sourceId],
      });
    else if (!known.sourceIds.includes(sourceId))
      merged.set(id, {
        ...known,
        pageLabels,
        quote: betterQuote(known, quote),
        quotes: { ...known.quotes, [sourceId]: quote },
        sourceIds: [...known.sourceIds, sourceId],
      });
  }
  const count = (a: TopicAnswer) => (map ? supportingSites(map, a).length : a.sourceIds.length);
  return [...merged.values()].sort((a, b) => count(b) - count(a));
}

/** A search for one answer that keeps the place asked about: "bartın Pirinçli Mantı". */
export function answerQuery(query: string, label: string): string {
  const { subject } = planQuery(query);
  if (!subject || foldTurkish(label).includes(subject)) return label;
  const word = query.split(/\s+/).find((item) => foldTurkish(item).startsWith(subject));
  return word ? `${word.slice(0, subject.length)} ${label}` : label;
}

/** Plain text of the answers for the clipboard; empty when nothing was found yet. */
export function answersAsText(
  map: ContextMap,
  topics: readonly { label: string; answers: readonly TopicAnswer[] }[],
  highlights: readonly TopicAnswer[] = [],
): string {
  const found = topics.filter((topic) => topic.answers.length > 0);
  if (found.length === 0) return '';
  const address = (id: string | undefined) =>
    map.results.find((source) => source.id === id)?.url ?? '';
  const blocks = found.map(({ label, answers }) =>
    [label, ...answers.map((answer) => `- ${answer.label} (${address(answer.sourceIds[0])})`)].join(
      '\n',
    ),
  );
  if (highlights.length > 0)
    blocks.unshift(
      [
        'Öne çıkanlar',
        ...highlights.map((answer) => `- ${answer.label} (${answer.sourceIds.length} sayfa)`),
      ].join('\n'),
    );
  return `${[map.query, ...blocks].join('\n\n')}\n`;
}

export const MAX_HIGHLIGHTS = 10;

/** Answers named by at least two different pages, gathered from all topics of a map. */
export function highlightAnswers(topics: readonly TopicAnswers[], map: ContextMap): TopicAnswer[] {
  const merged = new Map<string, TopicAnswer>();
  for (const answer of topics.flatMap((topic) => topic.answers)) {
    const known = merged.get(answer.id);
    merged.set(
      answer.id,
      known
        ? {
            ...known,
            quote: betterQuote(known, answer.quote),
            pageLabels: { ...answer.pageLabels, ...known.pageLabels },
            quotes: { ...answer.quotes, ...known.quotes },
            sourceIds: [...new Set([...known.sourceIds, ...answer.sourceIds])],
          }
        : answer,
    );
  }
  return [...merged.values()]
    .filter((answer) => supportingSites(map, answer).length > 1)
    .sort((a, b) => supportingSites(map, b).length - supportingSites(map, a).length)
    .slice(0, MAX_HIGHLIGHTS);
}

/** Progress of reading every topic of a map. */
export interface ReadAllState {
  running: boolean;
  done: number;
  total: number;
}

export function overviewText(readAll: ReadAllState): string {
  if (readAll.running) return `Konular okunuyor (${readAll.done}/${readAll.total})…`;
  return readAll.done > 0 ? `${readAll.done}/${readAll.total} konu okundu.` : '';
}

export function answersText(node: MapNode, state: TopicAnswers | null, map: ContextMap): string {
  if (!state) return `${node.label} · ${node.description}`;
  const supported = state.answers.filter((a) => supportingSites(map, a).length > 1).length;
  const found = `${state.answers.length} cevap · ${supported} çok kaynaklı`;
  const skipped =
    (state.failed.length > 0 ? ` · ${state.failed.length} sayfa okunamadı` : '') +
    (state.checking?.errors ? ` · ${state.checking.errors} kontrol başarısız` : '');
  if (state.checking && state.status === 'reading') {
    const { done, total, label } = state.checking;
    return `Doğrulanıyor · ${done}/${total} · ${label} · ${supported} eşleşme`;
  }
  switch (state.status) {
    case 'reading':
      return `${node.label} · ${state.read ? 'Kaynaklar karşılaştırılıyor' : 'İlk cevap aranıyor'} (${state.read}/${state.total})… ${found}`;
    case 'paused':
      return `${node.label} · Okuma duraklatıldı. ${found}`;
    case 'unavailable':
      return `${node.label} · Araştırma motoru kapalı, cevaplar çıkarılamadı.`;
    case 'done':
      return state.answers.length > 0 || Object.keys(state.points).length > 0
        ? `${node.label} · ${state.total} sayfadan ${state.answers.length > 0 ? found : 'açıklama'}${skipped}`
        : `${node.label} · Bu sayfalardan cevap çıkarılamadı${skipped}`;
  }
}
