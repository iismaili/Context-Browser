import { matchesBroadTopic } from '../context-engine/topics';
import { randomUUID } from 'node:crypto';
import type { ContextEngine, FetchLike } from '../context-engine';
import { foldTurkish, planQuery } from '../context-engine/query-relevance';
import type { ContextMap, FailureCode, Outcome, Source } from '../../shared/context-contracts';
import {
  parseEngineComparison,
  type Comparison,
  type ComparisonRequest,
} from '../../shared/comparison';
import {
  parsePageAnswers,
  REST_TOPIC,
  type AnswersStatus,
  type PageAnswers,
  type PageAnswersRequest,
} from '../../shared/page-answers';
import {
  parseEngineAnswer,
  type MapAnswer,
  type MapQuestionRequest,
} from '../../shared/map-question';
import {
  MAX_JUDGED_RESULTS,
  parseRelevance,
  type RelevanceRequest,
  type RelevanceVerdict,
} from '../../shared/relevance';
import {
  parseSummaryDraft,
  type SummaryDraft,
  type SummaryRequest,
} from '../../shared/research-summary';

/** Reading one page takes two local model calls; the first one may also load the model. */
const TIMEOUT_MS = 90_000;
const SUMMARY_TIMEOUT_MS = 120_000;
const RELEVANCE_TIMEOUT_MS = 45_000;
/** Opening twenty pages comes before the model, which may be busy with a page of the map. */
const QUESTION_TIMEOUT_MS = 150_000;
const ERASE_TIMEOUT_MS = 8_000;
const STATUS_TIMEOUT_MS = 5_000;

/** The research engine reads pages on this computer only, so nothing but loopback is accepted. */
export function configuredAnswersOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.href === `${url.origin}/`
    )
      return url.origin;
  } catch {
    /* malformed configuration */
  }
  return undefined;
}

const failure = (code: FailureCode, message: string): Outcome<never> => ({
  ok: false,
  error: { code, message, retryable: code !== 'NOT_FOUND', traceId: randomUUID() },
});

const askedQuestion = (map: ContextMap): string =>
  (planQuery(map.query).queries[0] ?? map.query).slice(0, 300);

/** Also the key under which the research engine stores what it read. */
function pageRequest(map: ContextMap, node: ContextMap['nodes'][number], source: Source): string {
  return JSON.stringify({
    question: askedQuestion(map),
    topic: node.label === REST_TOPIC ? '' : node.label.slice(0, 120),
    title: source.title.slice(0, 300),
    url: source.url,
    snippet: source.snippet.slice(0, 2000),
  });
}

/** Make the research engine forget the pages of one map, or everything. False when it did not. */
export function createAnswerEraser(options: {
  getOrigin: () => string | undefined;
  fetchImpl: FetchLike;
}): (map: ContextMap | null) => Promise<boolean> {
  return async (map) => {
    const origin = options.getOrigin();
    if (!origin) return true;
    const bodies = map
      ? map.nodes.flatMap((node) =>
          map.results
            .filter((source) => node.resultIds.includes(source.id))
            .map((source) => pageRequest(map, node, source)),
        )
      : [undefined];
    const signal = AbortSignal.timeout(ERASE_TIMEOUT_MS);
    try {
      for (const body of bodies) {
        const response = await options.fetchImpl(new URL('/answers', origin), {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          ...(body ? { body } : {}),
          signal,
        });
        if (!response.ok) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}

/** Ask whether the research engine and its local model are up. Reads no page. */
export function createAnswersStatus(options: {
  getOrigin: () => string | undefined;
  fetchImpl: FetchLike;
}): () => Promise<AnswersStatus> {
  return async () => {
    const origin = options.getOrigin();
    if (!origin) return { state: 'off' };
    try {
      const response = await options.fetchImpl(new URL('/health', origin), {
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      });
      if (!response.ok) return { state: 'unreachable' };
      const body = (await response.json()) as { model?: unknown } | null;
      return { state: body?.model === true ? 'ready' : 'no-model' };
    } catch {
      return { state: 'unreachable' };
    }
  };
}

/** Ask the local research engine for the names on one result page that answer the search. */
export function createPageAnswers(options: {
  engine: Pick<ContextEngine, 'getMap'>;
  verificationSites?: () => string[] | null;
  getOrigin: () => string | undefined;
  fetchImpl: FetchLike;
}): (request: PageAnswersRequest, signal?: AbortSignal) => Promise<Outcome<PageAnswers>> {
  return async (request, signal) => {
    const origin = options.getOrigin();
    if (!origin) return failure('UNAVAILABLE', 'Araştırma motoru yapılandırılmadı.');
    const map = await options.engine.getMap(request.mapId);
    const node = map?.nodes.find((item) => item.id === request.nodeId);
    const source = map?.results.find((item) => item.id === request.sourceId);
    if (!map || !node || !source || !node.resultIds.includes(source.id))
      return failure('NOT_FOUND', 'Kaynak bulunamadı.');

    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const blocked = options.verificationSites?.();
    const verifying = request.verifyIndex !== undefined;
    const plan = planQuery(map.query);
    const scope =
      plan.queries[0]
        ?.split(/\s+/)
        .map((w) => w.split("'")[0])
        .find((w) => w && foldTurkish(w) === plan.subject) ?? '';
    if (verifying && !blocked) return failure('UNAVAILABLE', 'Yerel arama kapalı.');
    const payload = pageRequest(map, node, source);
    try {
      const response = await options.fetchImpl(
        new URL(verifying ? '/verify' : '/answers', origin),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: verifying
            ? JSON.stringify({
                page: JSON.parse(payload) as unknown,
                index: request.verifyIndex,
                scope,
                blocked,
              })
            : payload,
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        },
      );
      // The page itself could not be read; other pages of the topic still can.
      if (response.status === 422) return failure('NOT_FOUND', 'Sayfa okunamadı.');
      if (!response.ok) return failure('UNAVAILABLE', 'Araştırma motoru yanıt vermedi.');
      const answers = parsePageAnswers(await response.json());
      if (
        answers &&
        !verifying &&
        blocked &&
        node.label !== REST_TOPIC &&
        answers.source === 'page'
      )
        answers.canVerify = true;
      return answers
        ? { ok: true, data: answers }
        : failure('INTERNAL', 'Araştırma motoru geçersiz yanıt verdi.');
    } catch {
      return timeout.aborted
        ? failure('TIMEOUT', 'Sayfa zamanında okunamadı.')
        : failure('UNAVAILABLE', 'Araştırma motoruna ulaşılamadı.');
    }
  };
}

/** Ask the local model for a short summary of passages that were already found. */
export function createSummary(options: {
  engine: Pick<ContextEngine, 'getMap'>;
  getOrigin: () => string | undefined;
  fetchImpl: FetchLike;
}): (request: SummaryRequest, signal?: AbortSignal) => Promise<Outcome<SummaryDraft>> {
  return async ({ mapId, items }, signal) => {
    const origin = options.getOrigin();
    if (!origin) return failure('UNAVAILABLE', 'Araştırma motoru yapılandırılmadı.');
    const map = await options.engine.getMap(mapId);
    if (!map) return failure('NOT_FOUND', 'Araştırma bulunamadı.');
    const timeout = AbortSignal.timeout(SUMMARY_TIMEOUT_MS);
    try {
      const response = await options.fetchImpl(new URL('/summary', origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: askedQuestion(map), items }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) return failure('UNAVAILABLE', 'Araştırma motoru yanıt vermedi.');
      const draft = parseSummaryDraft(await response.json(), items.length);
      return draft
        ? { ok: true, data: draft }
        : failure('INTERNAL', 'Araştırma motoru geçersiz yanıt verdi.');
    } catch {
      return timeout.aborted
        ? failure('TIMEOUT', 'Özet zamanında yazılamadı.')
        : failure('UNAVAILABLE', 'Araştırma motoruna ulaşılamadı.');
    }
  };
}

/** A page about a narrower, corroborated branch can lack the root question's wording. */
function retainSupportedBranches(map: ContextMap, verdict: RelevanceVerdict): RelevanceVerdict {
  const plan = planQuery(map.query);
  if (!plan.subject) {
    const term = foldTurkish(map.query.trim());
    if (!/^[\p{L}\p{N}]{3,}$/u.test(term)) return verdict;
    const off = verdict.off.filter((id) => {
      const page = map.results.find((s) => s.id === id);
      if (
        page &&
        foldTurkish(page.title)
          .split(/[^\p{L}\p{N}]+/u)
          .includes(term)
      ) {
        const address = new URL(page.url);
        if (
          address.pathname === '/' &&
          address.hostname.replace(/^www\./, '').split('.')[0] === term
        )
          return false;
      }
      return (
        !page ||
        !map.nodes.some(
          (node) =>
            node.resultIds.includes(id) && matchesBroadTopic(map.query, node.label, page.title),
        )
      );
    });
    return { off };
  }
  const subject = plan.subject;
  const phrase = foldTurkish(askedQuestion(map))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const off = new Set(verdict.off);
  for (const node of map.nodes) {
    if (node.label === REST_TOPIC) continue;
    const members = map.results.filter((s) => node.resultIds.includes(s.id));
    const anchors = members.filter((s) =>
      foldTurkish(s.title)
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .includes(phrase),
    );
    if (
      !anchors.some((s) => !off.has(s.id)) ||
      new Set(anchors.map((s) => new URL(s.url).hostname.replace(/^www\./, ''))).size < 2
    )
      continue;
    const stem = foldTurkish(node.label).split(' ')[0]?.slice(0, 6);
    if (!stem || stem.length < 5) continue;
    for (const member of members) {
      const words = foldTurkish(member.title).split(/[^\p{L}\p{N}]+/u);
      if (words.includes(subject) && words.some((w) => w.startsWith(stem))) off.delete(member.id);
    }
  }
  return { off: [...off] };
}

/** Ask the local models which results are about another subject. No page is opened for this. */
export function createRelevance(options: {
  engine: Pick<ContextEngine, 'getMap'>;
  getOrigin: () => string | undefined;
  fetchImpl: FetchLike;
}): (request: RelevanceRequest, signal?: AbortSignal) => Promise<Outcome<RelevanceVerdict>> {
  return async ({ mapId }, signal) => {
    const origin = options.getOrigin();
    if (!origin) return failure('UNAVAILABLE', 'Araştırma motoru yapılandırılmadı.');
    const map = await options.engine.getMap(mapId);
    if (!map) return failure('NOT_FOUND', 'Araştırma bulunamadı.');
    const judged = map.results.slice(0, MAX_JUDGED_RESULTS);
    const timeout = AbortSignal.timeout(RELEVANCE_TIMEOUT_MS);
    try {
      const response = await options.fetchImpl(new URL('/relevance', origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: askedQuestion(map),
          results: judged.map(({ title, url, snippet }) => ({
            title: title.slice(0, 300),
            url: url.slice(0, 2000),
            snippet: snippet.slice(0, 2000),
          })),
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) return failure('UNAVAILABLE', 'Araştırma motoru yanıt vermedi.');
      const verdict = parseRelevance(
        await response.json(),
        judged.map(({ id }) => id),
      );
      return verdict
        ? { ok: true, data: retainSupportedBranches(map, verdict) }
        : failure('INTERNAL', 'Araştırma motoru geçersiz yanıt verdi.');
    } catch {
      return timeout.aborted
        ? failure('TIMEOUT', 'Sonuçlar zamanında ayıklanamadı.')
        : failure('UNAVAILABLE', 'Araştırma motoruna ulaşılamadı.');
    }
  };
}

interface MapPagesOptions {
  engine: Pick<ContextEngine, 'getMap'>;
  getOrigin: () => string | undefined;
  fetchImpl: FetchLike;
}

/** Send chosen pages of the stored map to the engine; the interface only names them by id. */
async function askPages<T>(
  options: MapPagesOptions,
  path: string,
  { mapId, sourceIds }: { mapId: string; sourceIds: readonly string[] },
  body: Record<string, unknown>,
  parse: (value: unknown) => T | null,
  signal?: AbortSignal,
): Promise<Outcome<T>> {
  const origin = options.getOrigin();
  if (!origin) return failure('UNAVAILABLE', 'Araştırma motoru yapılandırılmadı.');
  const map = await options.engine.getMap(mapId);
  const pages = sourceIds.flatMap((id) => map?.results.find((item) => item.id === id) ?? []);
  if (pages.length !== sourceIds.length) return failure('NOT_FOUND', 'Araştırma bulunamadı.');
  const timeout = AbortSignal.timeout(QUESTION_TIMEOUT_MS);
  try {
    const response = await options.fetchImpl(new URL(path, origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        pages: pages.map(({ title, url, snippet }) => ({
          title: title.slice(0, 300),
          url: url.slice(0, 2000),
          snippet: snippet.slice(0, 2000),
        })),
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return failure('UNAVAILABLE', 'Araştırma motoru yanıt vermedi.');
    const data = parse(await response.json());
    return data
      ? { ok: true, data }
      : failure('INTERNAL', 'Araştırma motoru geçersiz yanıt verdi.');
  } catch {
    return timeout.aborted
      ? failure('TIMEOUT', 'Araştırma motoru zamanında yanıt vermedi.')
      : failure('UNAVAILABLE', 'Araştırma motoruna ulaşılamadı.');
  }
}

/** Ask the pages of a map a question of the user's own. */
export function createMapQuestion(
  options: MapPagesOptions,
): (request: MapQuestionRequest, signal?: AbortSignal) => Promise<Outcome<MapAnswer>> {
  return (request, signal) =>
    askPages(
      options,
      '/ask',
      request,
      { question: request.question },
      (value) => parseEngineAnswer(value, request.sourceIds),
      signal,
    );
}

/** Compare options under the same criteria from the pages of a map. */
export function createComparison(
  options: MapPagesOptions,
): (request: ComparisonRequest, signal?: AbortSignal) => Promise<Outcome<Comparison>> {
  return (request, signal) =>
    askPages(
      options,
      '/compare',
      request,
      { options: request.options, criteria: request.criteria },
      (value) => parseEngineComparison(value, request),
      signal,
    );
}
