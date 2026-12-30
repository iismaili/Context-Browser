import type { ContextMap } from '../../../shared/context-contracts';
import { isInformativeQuote } from '../../../shared/page-answers';
import {
  MAX_SUMMARY_ITEMS,
  MAX_SUMMARY_LABEL,
  MAX_SUMMARY_TEXT,
  type SummaryDraft,
  type SummaryItem,
} from '../../../shared/research-summary';
import { isListedSite } from '../../../shared/site-preferences';
import type { TopicAnswer, TopicAnswers } from './answer-model';

/** Below this many passages the search excerpts of the first results help out. */
const ENOUGH_PASSAGES = 6;
const ENOUGH_WITHOUT_EXCERPTS = 3;
const MIN_LISTED = 3;
const MAX_LISTED = 6;
/** The engine knows this beginning (LISTED in summary.py). */
const LISTED = 'Sayfada adı geçenler: ';
const MIN_SNIPPET_LENGTH = 60;

export interface Evidence {
  label: string;
  text: string;
  sourceId: string;
  /** The passage answers the question itself. */
  direct: boolean;
  /** Text to look for on the page when the passage itself is not written there. */
  find?: string;
}

export interface Citation {
  /** Number shown to the user; one per page across the summary. */
  number: number;
  sourceId: string;
  /** Text to jump to on that page. */
  passage: string;
}

export interface MapSummary {
  status: 'writing' | 'done' | 'failed';
  sentences: { text: string; citations: Citation[] }[];
  questions: string[];
  /** Identifies the evidence, so new answers can offer a new summary. */
  basis: string;
}

/**
 * Passages for a summary. Sentences that answer the question itself lead when few names were
 * found, then answers named by several pages, then the rest from one site after another.
 */
export function summaryEvidence(
  map: ContextMap,
  topics: readonly Pick<TopicAnswers, 'answers' | 'points'>[],
  highlights: readonly TopicAnswer[],
  blocked: readonly string[] = [],
): Evidence[] {
  const shown = new Map(
    map.results.filter(({ url }) => !isListedSite(url, blocked)).map((item) => [item.id, item]),
  );
  const siteOf = (sourceId: string) => siteName(shown.get(sourceId)?.url ?? '');
  const evidence: Evidence[] = [];
  const texts = new Set<string>();
  const counts = new Map<string, number>();
  const uses = (sourceId: string) => counts.get(siteOf(sourceId)) ?? 0;
  const add = (sourceId: string, label: string, text: string, direct = false, find?: string) => {
    // Several short answers can come from the same sentence of a page.
    if (texts.has(text) || !label) return;
    texts.add(text);
    counts.set(siteOf(sourceId), uses(sourceId) + 1);
    evidence.push({
      label: label.slice(0, MAX_SUMMARY_LABEL),
      text: text.slice(0, MAX_SUMMARY_TEXT),
      sourceId,
      direct,
      ...(find ? { find } : {}),
    });
  };
  const leastUsed = (sourceIds: readonly string[]) =>
    sourceIds.reduce((best, id) => (uses(id) < uses(best) ? id : best));

  const names = new Map<string, { label: string; quotes: Map<string, string> }>();
  for (const { id, label, quotes } of [...highlights, ...topics.flatMap((t) => t.answers)]) {
    const known = names.get(id) ?? { label, quotes: new Map<string, string>() };
    for (const [sourceId, quote] of Object.entries(quotes))
      if (shown.has(sourceId) && isInformativeQuote(label, quote) && !known.quotes.has(sourceId))
        known.quotes.set(sourceId, quote);
    if (known.quotes.size > 0) names.set(id, known);
  }
  if (names.size < ENOUGH_PASSAGES) {
    const bare = new Map<string, string[]>();
    for (const { id, label, sourceIds } of topics.flatMap((topic) => topic.answers)) {
      const sourceId = sourceIds.find((item) => shown.has(item));
      if (sourceId && !names.has(id) && !label.includes(', '))
        bare.set(sourceId, [...(bare.get(sourceId) ?? []), label]);
    }
    for (const [sourceId, labels] of bare)
      if (labels.length >= MIN_LISTED) {
        const text = `${LISTED}${labels.slice(0, MAX_LISTED).join(', ')}.`;
        add(sourceId, shown.get(sourceId)!.title, text, true, labels[0]);
      }
    const points = topics.flatMap((topic) =>
      Object.entries(topic.points).filter(([sourceId]) => shown.has(sourceId)),
    );
    const longest = Math.max(0, ...points.map(([, sentences]) => sentences.length));
    for (let i = 0; i < longest; i++)
      for (const [sourceId, sentences] of points)
        if (sentences[i]) add(sourceId, shown.get(sourceId)!.title, sentences[i]!, true);
  }
  const addName = (id: string, sourceId: string) => {
    const { label, quotes } = names.get(id)!;
    names.delete(id);
    add(sourceId, label, quotes.get(sourceId)!);
  };
  for (const { id } of highlights) {
    const found = names.get(id);
    if (found) addName(id, leastUsed([...found.quotes.keys()]));
  }
  while (names.size > 0 && evidence.length < MAX_SUMMARY_ITEMS) {
    const sourceId = leastUsed([...names.values()].flatMap(({ quotes }) => [...quotes.keys()]));
    addName([...names].find(([, { quotes }]) => quotes.has(sourceId))![0], sourceId);
  }
  // Excerpts of pages without an answer would pull the summary to another subject.
  if (evidence.length < ENOUGH_WITHOUT_EXCERPTS && !evidence.some(({ find }) => find))
    for (const { id, title, snippet } of shown.values())
      if (snippet.length >= MIN_SNIPPET_LENGTH) add(id, title, snippet);
  return evidence.slice(0, MAX_SUMMARY_ITEMS);
}

const siteName = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** What the engine receives: passages of one site share a number. */
export function summaryItems(map: ContextMap, evidence: readonly Evidence[]): SummaryItem[] {
  const sites: string[] = [];
  return evidence.map(({ label, text, sourceId, direct }) => {
    const site = siteName(map.results.find(({ id }) => id === sourceId)?.url ?? sourceId);
    if (!sites.includes(site)) sites.push(site);
    return { label, text, page: sites.indexOf(site), direct };
  });
}

export const evidenceKey = (evidence: readonly Evidence[]): string =>
  evidence.map(({ label, sourceId, text }) => `${sourceId}:${label}:${text.length}`).join('|');

/** Turn passage numbers into page numbers, counted in the order the reader meets them. */
export function citeSummary(
  { sentences }: SummaryDraft,
  evidence: readonly Evidence[],
): MapSummary['sentences'] {
  const numbers = new Map<string, number>();
  return sentences.map(({ text, sources }) => {
    const citations = new Map<string, Citation>();
    for (const index of sources) {
      const item = evidence[index];
      if (!item || citations.has(item.sourceId)) continue;
      const number = numbers.get(item.sourceId) ?? numbers.size + 1;
      numbers.set(item.sourceId, number);
      citations.set(item.sourceId, {
        number,
        sourceId: item.sourceId,
        passage: item.find ?? item.text,
      });
    }
    return { text, citations: [...citations.values()] };
  });
}
