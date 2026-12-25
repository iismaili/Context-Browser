import {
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
  type ConnectionTestResult,
  type ContextMap,
  type CrossLinksPage,
  type CrossLinksRequest,
  type TestConnectionRequest,
  type ContextSearchEngineApi,
  type FailureCode,
  type Outcome,
} from '../../../shared/context-contracts';
import type { ValidationResult } from '../../../shared/validation';

/** Proposed narrow renderer-facing shape from the Phase 2 handoff.
 * The actual preload bridge is owned by the main/preload workstream.
 * Missing namespaces are intentional: the current Phase 1 preload is supported.
 */
export interface ContextRendererBridge {
  search?: Partial<Pick<ContextSearchEngineApi, 'run' | 'derive' | 'cancel'>>;
  history?: Partial<Pick<ContextSearchEngineApi, 'crossLinks'>>;
  settings?: Partial<Pick<ContextSearchEngineApi, 'testConnection'>>;
}

export type ContextClient = Pick<
  ContextSearchEngineApi,
  'run' | 'derive' | 'cancel' | 'crossLinks' | 'testConnection'
>;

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
  UNAVAILABLE: 'Bağlam motoru bağlantısı henüz kullanılamıyor.',
  INTERNAL: 'Bağlam motoru yanıtı işlenemedi.',
};

function localFailure<T>(code: FailureCode, message = failureMessages[code]): Outcome<T> {
  return {
    ok: false,
    error: {
      code,
      message,
      retryable: code === 'UNAVAILABLE',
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
        typeof node.description === 'string' &&
        node.description.length <= MAX_NODE_DESCRIPTION_LENGTH &&
        typeof node.subquery === 'string' &&
        node.subquery.length <= MAX_QUERY_LENGTH &&
        Array.isArray(node.resultIds) &&
        node.resultIds.length <= MAX_SEARCH_RESULTS,
    ) &&
    map.results.every(
      (source) =>
        typeof source.id === 'string' &&
        ENTITY_ID_PATTERN.test(source.id) &&
        typeof source.title === 'string' &&
        source.title.length <= MAX_SOURCE_TITLE_LENGTH &&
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

async function invoke<Request, Response>(
  validated: ValidationResult<Request>,
  transport: ((request: Request) => Promise<Outcome<Response>>) | undefined,
  validateResponse?: (response: Response) => boolean,
): Promise<Outcome<Response>> {
  if (!validated.ok) {
    return localFailure('INVALID_INPUT', validated.message);
  }
  if (!transport) {
    return localFailure('UNAVAILABLE');
  }

  let result: Outcome<Response>;
  try {
    result = await transport(validated.value);
  } catch {
    // Transport rejection is not a provider error; do not forward exception text.
    return localFailure('UNAVAILABLE');
  }

  try {
    if (result.ok === false) {
      return sanitizeFailure(result);
    }
    if (
      result.ok !== true ||
      result.data == null ||
      (validateResponse && !validateResponse(result.data))
    ) {
      return localFailure('INTERNAL');
    }
    return result;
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
  return {
    run: (request) =>
      invoke(validateSearchRunRequest(request), search?.run?.bind(search), isValidMap),
    derive: (request) =>
      invoke(
        validateSearchDeriveRequest(request),
        search?.derive?.bind(search),
        (map) =>
          isValidMap(map) &&
          map.parentMapId === request.mapId &&
          map.parentNodeId === request.nodeId,
      ),
    cancel: (request) =>
      invoke(
        validateSearchCancelRequest(request),
        search?.cancel?.bind(search),
        (ack) =>
          ack.requestId === request.requestId &&
          ack.tabId === request.tabId &&
          typeof ack.cancelled === 'boolean',
      ),
    crossLinks: (request) =>
      invoke(validateCrossLinksRequest(request), history?.crossLinks?.bind(history), (page) =>
        isValidCrossLinks(page, request),
      ),
    testConnection: (request) =>
      invoke(
        validateTestConnectionRequest(request),
        settings?.testConnection?.bind(settings),
        (result) => isValidConnection(result, request),
      ),
  };
}
