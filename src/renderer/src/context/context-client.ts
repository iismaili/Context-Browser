import {
  cleanPlainText,
  normalizeSearchQuery,
  DEFAULT_CROSS_LINKS_LIMIT,
  ENTITY_ID_PATTERN,
  MAX_CONTEXT_NODES,
  MAX_NODE_DESCRIPTION_LENGTH,
  MAX_NODE_LABEL_LENGTH,
  MAX_QUERY_LENGTH,
  MAX_SEARCH_RESULTS,
  MAX_SNIPPET_LENGTH,
  MAX_SOURCE_TITLE_LENGTH,
  MIN_CROSS_LINK_SIMILARITY,
  validateContextMapIntegrity,
  validateCrossLinksRequest,
  validateSearchCancelRequest,
  validateSearchDeriveRequest,
  validateSearchRunRequest,
  validateTestConnectionRequest,
  type CacheStatsSnapshot,
  type ConnectionTestResult,
  type ContextMap,
  type CrossLinksPage,
  type CrossLinksRequest,
  type SearchCancelAck,
  type TestConnectionRequest,
  type ContextSearchEngineApi,
  type FailureCode,
  type Outcome,
} from '../../../shared/context-contracts';
import type { ValidationResult } from '../../../shared/validation';
import {
  validateHistoryDelete,
  type ContextIntegrationApi,
  type HistoryDeleteRequest,
  type HistoryDeleteResult,
} from '../../../shared/context-ipc';
import {
  isServiceList,
  validateServiceId,
  type ServiceId,
  type ServiceStatus,
} from '../../../shared/local-services';
import {
  parseComparison,
  validateComparison,
  type Comparison,
  type ComparisonRequest,
} from '../../../shared/comparison';
import {
  parseMapAnswer,
  validateMapQuestion,
  type MapAnswer,
  type MapQuestionRequest,
} from '../../../shared/map-question';
import {
  isRelevanceVerdict,
  validateRelevanceRequest,
  type RelevanceRequest,
  type RelevanceVerdict,
} from '../../../shared/relevance';
import {
  parseSummaryDraft,
  validateSummaryRequest,
  type SummaryDraft,
  type SummaryRequest,
} from '../../../shared/research-summary';
import {
  parseSitePreferences,
  validateSetSite,
  type SetSiteRequest,
  type SitePreferences,
} from '../../../shared/site-preferences';
import {
  parseNotebook,
  validateNotebookAdd,
  validateNotebookNote,
  validateNotebookRemove,
  type NotebookAddRequest,
  type NotebookEntry,
  type NotebookNoteRequest,
  type NotebookRemoveRequest,
} from '../../../shared/notebook';
import {
  ANSWERS_STATES,
  parsePageAnswers,
  validatePageAnswersRequest,
  type AnswersStatus,
  type PageAnswers,
  type PageAnswersRequest,
} from '../../../shared/page-answers';
import { isValidCacheSnapshot } from './research-utilities';

/** Proposed narrow renderer-facing shape from the Phase 2 handoff.
 * The actual preload bridge is owned by the main/preload workstream.
 * Missing namespaces are intentional: the current Phase 1 preload is supported.
 */
export interface ContextRendererBridge {
  cache?: Partial<ContextIntegrationApi['cache']>;
  search?: Partial<ContextIntegrationApi['search']>;
  history?: Partial<Pick<ContextSearchEngineApi, 'crossLinks'>> & {
    list?: () => Promise<Outcome<ContextMap[]>>;
    delete?: (request: HistoryDeleteRequest) => Promise<Outcome<HistoryDeleteResult>>;
  };
  settings?: Partial<ContextIntegrationApi['settings']>;
  notebook?: ContextIntegrationApi['notebook'];
}

export type ContextClient = Pick<
  ContextSearchEngineApi,
  'run' | 'derive' | 'cancel' | 'crossLinks' | 'testConnection'
> & {
  answers?: (request: PageAnswersRequest) => Promise<Outcome<PageAnswers>>;
  answersStatus?: () => Promise<Outcome<AnswersStatus>>;
  services?: () => Promise<Outcome<ServiceStatus[]>>;
  restartService?: (id: ServiceId) => Promise<Outcome<ServiceStatus[]>>;
  summary?: (request: SummaryRequest) => Promise<Outcome<SummaryDraft>>;
  relevance?: (request: RelevanceRequest) => Promise<Outcome<RelevanceVerdict>>;
  ask?: (request: MapQuestionRequest) => Promise<Outcome<MapAnswer>>;
  compare?: (request: ComparisonRequest) => Promise<Outcome<Comparison>>;
  sites?: () => Promise<Outcome<SitePreferences>>;
  setSite?: (request: SetSiteRequest) => Promise<Outcome<SitePreferences>>;
  deleteHistory?: (request: HistoryDeleteRequest) => Promise<Outcome<HistoryDeleteResult>>;
  listHistory?: () => Promise<Outcome<ContextMap[]>>;
  cacheStats?: () => Promise<Outcome<CacheStatsSnapshot>>;
  clearCache?: () => Promise<Outcome<CacheStatsSnapshot>>;
  notebook?: {
    list: () => Promise<Outcome<NotebookEntry[]>>;
    add: (request: NotebookAddRequest) => Promise<Outcome<NotebookEntry[]>>;
    setNote: (request: NotebookNoteRequest) => Promise<Outcome<NotebookEntry[]>>;
    remove: (request: NotebookRemoveRequest) => Promise<Outcome<NotebookEntry[]>>;
  };
};

/** Generous renderer watchdogs; main/preload still owns transport cancellation. */
export const RENDERER_DEADLINES_MS = {
  search: 60_000,
  cancel: 10_000,
  history: 15_000,
  provider: 20_000,
  answers: 100_000,
  summary: 130_000,
  relevance: 60_000,
  ask: 165_000,
  compare: 165_000,
} as const;

const failureMessages: Record<FailureCode, string> = {
  INVALID_INPUT: 'Arama isteğini kontrol edin.',
  OFFLINE: 'Ağ bağlantısı kurulamadı.',
  TIMEOUT: 'İşlem zaman aşımına uğradı.',
  RATE_LIMIT: 'Arama kotası veya sağlayıcı istek sınırı doldu.',
  PROVIDER_AUTH: 'Sağlayıcı kimlik doğrulaması başarısız. Ayarları kontrol edin.',
  NOT_FOUND: 'İstenen bağlam veya kaynak bulunamadı.',
  CONFLICT: 'İşlem mevcut durumla çakışıyor.',
  DENIED: 'Bu işlem için izin verilmedi.',
  CANCELLED: 'Arama iptal edildi.',
  UNAVAILABLE: 'Bağlam motoru veya sağlayıcı kullanılamıyor. Ayarları kontrol edin.',
  INTERNAL: 'Bağlam motoru yanıtı işlenemedi.',
};

function localFailure<T>(code: FailureCode, message = failureMessages[code]): Outcome<T> {
  return {
    ok: false,
    error: {
      code,
      message,
      retryable: code === 'UNAVAILABLE' || code === 'TIMEOUT',
      traceId: `renderer_${crypto.randomUUID()}`,
    },
  };
}

function sanitizeFailure<T>(result: Extract<Outcome<T>, { ok: false }>): Outcome<T> {
  const { code, retryable, traceId } = result.error;
  if (
    !Object.hasOwn(failureMessages, code) ||
    typeof retryable !== 'boolean' ||
    typeof traceId !== 'string' ||
    !ENTITY_ID_PATTERN.test(traceId)
  ) {
    return localFailure('INTERNAL');
  }

  // Never render raw provider/IPC messages: they can contain secrets or local paths.
  return { ok: false, error: { code, retryable, traceId, message: failureMessages[code] } };
}

function isValidMap(map: ContextMap): boolean {
  return (
    typeof map.id === 'string' &&
    ENTITY_ID_PATTERN.test(map.id) &&
    typeof map.query === 'string' &&
    map.query.length <= MAX_QUERY_LENGTH &&
    normalizeSearchQuery(map.query).ok &&
    Number.isSafeInteger(map.revision) &&
    map.revision >= 1 &&
    typeof map.createdAt === 'string' &&
    Number.isFinite(Date.parse(map.createdAt)) &&
    (map.mode === 'tfidf' || map.mode === 'ollama' || map.mode === 'llm') &&
    typeof map.cached === 'boolean' &&
    Array.isArray(map.nodes) &&
    map.nodes.length <= MAX_CONTEXT_NODES &&
    Array.isArray(map.results) &&
    map.results.length <= MAX_SEARCH_RESULTS &&
    map.nodes.every(
      (node) =>
        typeof node.id === 'string' &&
        ENTITY_ID_PATTERN.test(node.id) &&
        typeof node.label === 'string' &&
        node.label.length <= MAX_NODE_LABEL_LENGTH &&
        cleanPlainText(node.label, MAX_NODE_LABEL_LENGTH).length > 0 &&
        typeof node.description === 'string' &&
        node.description.length <= MAX_NODE_DESCRIPTION_LENGTH &&
        typeof node.subquery === 'string' &&
        node.subquery.length <= MAX_QUERY_LENGTH &&
        normalizeSearchQuery(node.subquery).ok &&
        Array.isArray(node.resultIds) &&
        node.resultIds.length <= MAX_SEARCH_RESULTS,
    ) &&
    map.results.every(
      (source) =>
        typeof source.id === 'string' &&
        ENTITY_ID_PATTERN.test(source.id) &&
        typeof source.title === 'string' &&
        source.title.length <= MAX_SOURCE_TITLE_LENGTH &&
        cleanPlainText(source.title, MAX_SOURCE_TITLE_LENGTH).length > 0 &&
        typeof source.url === 'string' &&
        typeof source.snippet === 'string' &&
        source.snippet.length <= MAX_SNIPPET_LENGTH,
    ) &&
    validateContextMapIntegrity(map).ok
  );
}

function isEntityId(value: unknown): value is string {
  return typeof value === 'string' && ENTITY_ID_PATTERN.test(value);
}

function isValidCrossLinks(page: CrossLinksPage, request: CrossLinksRequest): boolean {
  return (
    Array.isArray(page.items) &&
    page.items.length <= (request.limit ?? DEFAULT_CROSS_LINKS_LIMIT) &&
    (page.nextCursor === null ||
      (typeof page.nextCursor === 'string' &&
        page.nextCursor.length > 0 &&
        page.nextCursor.length <= 128 &&
        page.nextCursor !== request.cursor &&
        page.items.length > 0)) &&
    new Set(
      page.items.map((link) => `${link.sourceNodeId}:${link.targetMapId}:${link.targetNodeId}`),
    ).size === page.items.length &&
    page.items.every(
      (link) =>
        link.sourceMapId === request.mapId &&
        isEntityId(link.sourceNodeId) &&
        isEntityId(link.targetMapId) &&
        link.targetMapId !== request.mapId &&
        isEntityId(link.targetNodeId) &&
        Number.isFinite(link.similarity) &&
        link.similarity >= MIN_CROSS_LINK_SIMILARITY &&
        link.similarity <= 1,
    )
  );
}

function isValidConnection(result: ConnectionTestResult, request: TestConnectionRequest): boolean {
  const quota = result.quota;
  return (
    result.providerId === request.providerId &&
    ['ok', 'degraded', 'unavailable', 'auth_error', 'rate_limited'].includes(result.status) &&
    Number.isFinite(result.latencyMs) &&
    result.latencyMs >= 0 &&
    result.latencyMs <= 600_000 &&
    typeof result.fallbackSupported === 'boolean' &&
    ['llm', 'ollama', 'tfidf'].includes(result.fallbackMode) &&
    typeof result.configured === 'boolean' &&
    (quota === undefined ||
      (Number.isSafeInteger(quota.dailyLimit) &&
        quota.dailyLimit >= 0 &&
        Number.isSafeInteger(quota.usedToday) &&
        quota.usedToday >= 0 &&
        quota.remainingToday === Math.max(0, quota.dailyLimit - quota.usedToday) &&
        typeof quota.resetAtUtc === 'string' &&
        Number.isFinite(Date.parse(quota.resetAtUtc))))
  );
}

/** Retain only the renderer's current contract fields, not bridge metadata or arbitrary extras.
 * In particular, future persistent layout/name/tags metadata is deliberately not stored by R05.
 */
function projectMap(map: ContextMap): ContextMap {
  const projected: ContextMap = {
    id: map.id,
    query: cleanPlainText(map.query, MAX_QUERY_LENGTH),
    ...(map.parentMapId !== undefined ? { parentMapId: map.parentMapId } : {}),
    ...(map.parentNodeId !== undefined ? { parentNodeId: map.parentNodeId } : {}),
    nodes: map.nodes.map((node) => ({
      id: node.id,
      label: cleanPlainText(node.label, MAX_NODE_LABEL_LENGTH),
      description: cleanPlainText(node.description, MAX_NODE_DESCRIPTION_LENGTH),
      subquery: cleanPlainText(node.subquery, MAX_QUERY_LENGTH),
      resultIds: [...node.resultIds],
    })),
    results: map.results.map((source) => ({
      id: source.id,
      title: cleanPlainText(source.title, MAX_SOURCE_TITLE_LENGTH),
      url: new URL(source.url).toString(),
      snippet: cleanPlainText(source.snippet, MAX_SNIPPET_LENGTH),
    })),
    revision: map.revision,
    createdAt: new Date(map.createdAt).toISOString(),
    mode: map.mode,
    cached: map.cached,
  };
  if (!validateContextMapIntegrity(projected).ok) throw new Error('Invalid projected map');
  return projected;
}

function projectLinks(page: CrossLinksPage): CrossLinksPage {
  return {
    items: page.items.map((link) => ({
      sourceMapId: link.sourceMapId,
      sourceNodeId: link.sourceNodeId,
      targetMapId: link.targetMapId,
      targetNodeId: link.targetNodeId,
      similarity: link.similarity,
    })),
    nextCursor: page.nextCursor,
  };
}
function projectConnection(result: ConnectionTestResult): ConnectionTestResult {
  const quota = result.quota;
  return {
    providerId: result.providerId,
    status: result.status,
    latencyMs: result.latencyMs,
    fallbackSupported: result.fallbackSupported,
    fallbackMode: result.fallbackMode,
    configured: result.configured,
    ...(quota !== undefined
      ? {
          quota: {
            dailyLimit: quota.dailyLimit,
            usedToday: quota.usedToday,
            remainingToday: quota.remainingToday,
            resetAtUtc: new Date(quota.resetAtUtc).toISOString(),
          },
        }
      : {}),
  };
}
function projectCancel(ack: SearchCancelAck): SearchCancelAck {
  return { requestId: ack.requestId, tabId: ack.tabId, cancelled: ack.cancelled };
}
function bindMethod<Req, Res>(
  owner: unknown,
  method: ((request: Req) => Promise<Outcome<Res>>) | undefined,
) {
  return typeof method === 'function' ? method.bind(owner) : undefined;
}

async function invoke<Request, Response>(
  validated: ValidationResult<Request>,
  transport: ((request: Request) => Promise<Outcome<Response>>) | undefined,
  timeoutMs: number,
  validateResponse: (response: Response, request: Request) => boolean,
  project: (response: Response) => Response,
): Promise<Outcome<Response>> {
  if (!validated.ok) return localFailure('INVALID_INPUT', validated.message);
  if (!transport) return localFailure('UNAVAILABLE');

  const deadline = Symbol('renderer deadline');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: Outcome<Response> | typeof deadline;
  try {
    result = await Promise.race([
      transport(validated.value),
      new Promise<typeof deadline>((resolve) => {
        timer = setTimeout(() => resolve(deadline), timeoutMs);
      }),
    ]);
  } catch {
    // Transport rejection is not a provider error; do not forward exception text.
    return localFailure('UNAVAILABLE');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  if (result === deadline) return localFailure('TIMEOUT');
  try {
    if (result.ok === false) return sanitizeFailure(result);
    if (
      result.ok !== true ||
      result.data == null ||
      !validateResponse(result.data, validated.value)
    )
      return localFailure('INTERNAL');
    return { ok: true, data: project(result.data) };
  } catch {
    return localFailure('INTERNAL');
  }
}

/** No Node APIs, network calls, generic IPC channels or test fixtures enter the renderer.
 * Each function is available only through its corresponding narrow preload method.
 */
export function createContextClient(bridge?: ContextRendererBridge): ContextClient {
  const search = bridge?.search;
  const history = bridge?.history;
  const settings = bridge?.settings;
  const cache = bridge?.cache;
  const notebook = bridge?.notebook;
  const readNotebook = <Request>(
    request: ValidationResult<Request>,
    method: (request: Request) => Promise<Outcome<NotebookEntry[]>>,
  ) =>
    invoke(
      request,
      method,
      RENDERER_DEADLINES_MS.history,
      (entries) => parseNotebook(entries) !== null,
      (entries) => parseNotebook(entries) ?? entries,
    );
  const readCache = (method: () => Promise<Outcome<CacheStatsSnapshot>>) =>
    invoke(
      { ok: true, value: null },
      method,
      RENDERER_DEADLINES_MS.history,
      isValidCacheSnapshot,
      (s) => ({
        entries: s.entries,
        maxEntries: s.maxEntries,
        ttlMs: s.ttlMs,
        hits: s.hits,
        misses: s.misses,
        hitRate: s.hitRate,
        oldestEntryAt: s.oldestEntryAt,
        newestEntryAt: s.newestEntryAt,
      }),
    );
  return {
    ...(notebook
      ? {
          notebook: {
            list: () => readNotebook({ ok: true, value: null }, () => notebook.list()),
            add: (request: NotebookAddRequest) =>
              readNotebook(validateNotebookAdd(request), (valid) => notebook.add(valid)),
            setNote: (request: NotebookNoteRequest) =>
              readNotebook(validateNotebookNote(request), (valid) => notebook.setNote(valid)),
            remove: (request: NotebookRemoveRequest) =>
              readNotebook(validateNotebookRemove(request), (valid) => notebook.remove(valid)),
          },
        }
      : {}),
    ...(typeof cache?.stats === 'function'
      ? { cacheStats: () => readCache(() => cache.stats!()) }
      : {}),
    ...(typeof cache?.clear === 'function'
      ? { clearCache: () => readCache(() => cache.clear!()) }
      : {}),
    ...(typeof settings?.answersStatus === 'function'
      ? {
          answersStatus: () =>
            invoke(
              { ok: true, value: null },
              () => settings.answersStatus!(),
              RENDERER_DEADLINES_MS.history,
              (status: AnswersStatus) => ANSWERS_STATES.includes(status.state),
              ({ state }) => ({ state }),
            ),
        }
      : {}),
    ...(typeof settings?.services === 'function' && typeof settings.restartService === 'function'
      ? {
          services: () =>
            invoke(
              { ok: true, value: null },
              () => settings.services!(),
              RENDERER_DEADLINES_MS.history,
              isServiceList,
              (list: ServiceStatus[]) => list,
            ),
          restartService: (id: ServiceId) =>
            invoke(
              validateServiceId(id),
              bindMethod(settings, settings.restartService),
              RENDERER_DEADLINES_MS.answers,
              isServiceList,
              (list: ServiceStatus[]) => list,
            ),
        }
      : {}),
    ...(typeof history?.list === 'function'
      ? {
          listHistory: () =>
            invoke(
              { ok: true, value: null },
              () => history.list!(),
              RENDERER_DEADLINES_MS.history,
              (maps: ContextMap[]) =>
                Array.isArray(maps) &&
                maps.length <= 40 &&
                new Set(maps.map((map) => map.id)).size === maps.length &&
                maps.every(
                  (map) =>
                    isValidMap(map) &&
                    ((map.parentMapId === undefined && map.parentNodeId === undefined) ||
                      (isEntityId(map.parentMapId) && isEntityId(map.parentNodeId))),
                ),
              (maps) => maps.map(projectMap),
            ),
        }
      : {}),
    ...(typeof history?.delete === 'function'
      ? {
          deleteHistory: (request: HistoryDeleteRequest) =>
            invoke(
              validateHistoryDelete(request),
              bindMethod(history, history.delete),
              RENDERER_DEADLINES_MS.history,
              (result) => typeof result?.answersDeleted === 'boolean',
              ({ answersDeleted }) => ({ answersDeleted }),
            ),
        }
      : {}),
    ...(typeof search?.summary === 'function'
      ? {
          summary: (request: SummaryRequest) =>
            invoke(
              validateSummaryRequest(request),
              bindMethod(search, search.summary),
              RENDERER_DEADLINES_MS.summary,
              (draft, sent) => parseSummaryDraft(draft, sent.items.length) !== null,
              (draft) => parseSummaryDraft(draft, request.items.length) ?? draft,
            ),
        }
      : {}),
    ...(typeof search?.relevance === 'function'
      ? {
          relevance: (request: RelevanceRequest) =>
            invoke(
              validateRelevanceRequest(request),
              bindMethod(search, search.relevance),
              RENDERER_DEADLINES_MS.relevance,
              isRelevanceVerdict,
              ({ off }) => ({ off }),
            ),
        }
      : {}),
    ...(typeof search?.compare === 'function'
      ? {
          compare: (request: ComparisonRequest) =>
            invoke(
              validateComparison(request),
              bindMethod(search, search.compare),
              RENDERER_DEADLINES_MS.compare,
              (result, sent) => parseComparison(result, sent) !== null,
              (result) => parseComparison(result, request) ?? result,
            ),
        }
      : {}),
    ...(typeof search?.ask === 'function'
      ? {
          ask: (request: MapQuestionRequest) =>
            invoke(
              validateMapQuestion(request),
              bindMethod(search, search.ask),
              RENDERER_DEADLINES_MS.ask,
              (answer, sent) => parseMapAnswer(answer, sent.sourceIds) !== null,
              (answer) => parseMapAnswer(answer, request.sourceIds) ?? answer,
            ),
        }
      : {}),
    ...(typeof settings?.sites === 'function' && typeof settings.setSite === 'function'
      ? {
          sites: () =>
            invoke(
              { ok: true, value: null },
              () => settings.sites!(),
              RENDERER_DEADLINES_MS.history,
              (sites) => parseSitePreferences(sites) !== null,
              (sites) => parseSitePreferences(sites) ?? sites,
            ),
          setSite: (request: SetSiteRequest) =>
            invoke(
              validateSetSite(request),
              bindMethod(settings, settings.setSite),
              RENDERER_DEADLINES_MS.history,
              (sites) => parseSitePreferences(sites) !== null,
              (sites) => parseSitePreferences(sites) ?? sites,
            ),
        }
      : {}),
    ...(typeof search?.answers === 'function'
      ? {
          answers: (request: PageAnswersRequest) =>
            invoke(
              validatePageAnswersRequest(request),
              bindMethod(search, search.answers),
              RENDERER_DEADLINES_MS.answers,
              (page) => parsePageAnswers(page) !== null,
              (page) => parsePageAnswers(page) ?? page,
            ),
        }
      : {}),
    run: (request) =>
      invoke(
        validateSearchRunRequest(request),
        bindMethod(search, search?.run),
        RENDERER_DEADLINES_MS.search,
        (map, req) =>
          isValidMap(map) &&
          map.parentMapId === undefined &&
          map.parentNodeId === undefined &&
          cleanPlainText(map.query, MAX_QUERY_LENGTH).toLocaleLowerCase('tr-TR') ===
            req.query.toLocaleLowerCase('tr-TR'),
        projectMap,
      ),
    derive: (request) =>
      invoke(
        validateSearchDeriveRequest(request),
        bindMethod(search, search?.derive),
        RENDERER_DEADLINES_MS.search,
        (map, req) =>
          isValidMap(map) &&
          map.id !== req.mapId &&
          map.parentMapId === req.mapId &&
          map.parentNodeId === req.nodeId,
        projectMap,
      ),
    cancel: (request) =>
      invoke(
        validateSearchCancelRequest(request),
        bindMethod(search, search?.cancel),
        RENDERER_DEADLINES_MS.cancel,
        (ack, req) =>
          ack.requestId === req.requestId &&
          ack.tabId === req.tabId &&
          typeof ack.cancelled === 'boolean',
        projectCancel,
      ),
    crossLinks: (request) =>
      invoke(
        validateCrossLinksRequest(request),
        bindMethod(history, history?.crossLinks),
        RENDERER_DEADLINES_MS.history,
        isValidCrossLinks,
        projectLinks,
      ),
    testConnection: (request) =>
      invoke(
        validateTestConnectionRequest(request),
        bindMethod(settings, settings?.testConnection),
        RENDERER_DEADLINES_MS.provider,
        isValidConnection,
        projectConnection,
      ),
  };
}
