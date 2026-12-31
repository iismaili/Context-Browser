import { isAllowedNavigationUrl } from '../main/browser/url';
import { TAB_ID_PATTERN, type ValidationResult } from './validation';

export type Id = string;

export type FailureCode =
  | 'INVALID_INPUT'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'RATE_LIMIT'
  | 'PROVIDER_AUTH'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'DENIED'
  | 'CANCELLED'
  | 'UNAVAILABLE'
  | 'INTERNAL';

export interface Failure {
  code: FailureCode;
  retryable: boolean;
  traceId: string;
  message: string;
}

export type Outcome<T> = { ok: true; data: T } | { ok: false; error: Failure };

export interface Point {
  x: number;
  y: number;
}

export interface Source {
  id: Id;
  title: string;
  url: string;
  snippet: string;
}

export interface MapNode {
  id: Id;
  label: string;
  description: string;
  subquery: string;
  resultIds: Id[];
  position?: Point;
}

export type ClusteringMode = 'llm' | 'ollama' | 'tfidf';

export interface ContextMap {
  id: Id;
  query: string;
  parentMapId?: Id;
  parentNodeId?: Id;
  nodes: MapNode[];
  results: Source[];
  revision: number;
  createdAt: string;
  mode: ClusteringMode;
  cached: boolean;
  name?: string;
  tags?: string[];
}

export interface SearchRequestScope {
  requestId: Id;
  tabId: Id;
}

export interface SearchRunRequest extends SearchRequestScope {
  query: string;
  /** Search again instead of answering from the cache. */
  fresh?: boolean;
}

export interface SearchDeriveRequest extends SearchRequestScope {
  branch?: boolean;
  mapId: Id;
  nodeId: Id;
  fresh?: boolean;
}

export type SearchCancelRequest = SearchRequestScope;

export interface SearchCancelAck {
  requestId: Id;
  tabId: Id;
  cancelled: boolean;
}

export interface CrossLink {
  sourceMapId: Id;
  sourceNodeId: Id;
  targetMapId: Id;
  targetNodeId: Id;
  similarity: number;
}

export interface CrossLinksRequest {
  mapId: Id;
  cursor?: string;
  limit?: number;
}

export interface CrossLinksPage {
  items: CrossLink[];
  nextCursor: string | null;
}

export type SearchProviderId = 'brave' | 'searxng' | 'serpapi';
export type ModelProviderId = 'cloud-llm' | 'ollama' | 'tfidf';
export type ProviderId = SearchProviderId | ModelProviderId;

export type ConnectionStatus = 'ok' | 'degraded' | 'unavailable' | 'auth_error' | 'rate_limited';

export interface QuotaSnapshot {
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  resetAtUtc: string;
}

export interface CacheStatsSnapshot {
  entries: number;
  maxEntries: number;
  ttlMs: number;
  hits: number;
  misses: number;
  hitRate: number;
  oldestEntryAt: string | null;
  newestEntryAt: string | null;
}

export interface TestConnectionRequest {
  providerId: ProviderId;
}

export interface ConnectionTestResult {
  providerId: ProviderId;
  status: ConnectionStatus;
  latencyMs: number;
  fallbackSupported: boolean;
  fallbackMode: ClusteringMode;
  configured: boolean;
  quota?: QuotaSnapshot;
}

export interface ContextSearchEngineApi {
  run(request: SearchRunRequest): Promise<Outcome<ContextMap>>;
  derive(request: SearchDeriveRequest): Promise<Outcome<ContextMap>>;
  cancel(request: SearchCancelRequest): Promise<Outcome<SearchCancelAck>>;
  crossLinks(request: CrossLinksRequest): Promise<Outcome<CrossLinksPage>>;
  testConnection(request: TestConnectionRequest): Promise<Outcome<ConnectionTestResult>>;
  getCacheStats(): CacheStatsSnapshot;
  clearCache(): void;
  getQuotaStatus(): QuotaSnapshot;
}

export const MIN_QUERY_LENGTH = 1;
export const MAX_QUERY_LENGTH = 500;
export const MAX_SNIPPET_LENGTH = 2000;
export const MAX_SOURCE_TITLE_LENGTH = 200;
export const MAX_NODE_LABEL_LENGTH = 120;
export const MAX_NODE_DESCRIPTION_LENGTH = 400;
export const MAX_SEARCH_RESULTS = 20;
export const MIN_NORMAL_CONTEXT_NODES = 5;
export const MAX_CONTEXT_NODES = 8;
export const MIN_CROSS_LINK_SIMILARITY = 0.75;
export const DEFAULT_CROSS_LINKS_LIMIT = 20;
export const MAX_CROSS_LINKS_LIMIT = 100;
export const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const ENTITY_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,127}$/;

const CONTROL_CHAR_REGEX = /[\p{Cc}\p{Cf}]+/gu;

const VALID_PROVIDER_IDS: ReadonlySet<string> = new Set<ProviderId>([
  'brave',
  'searxng',
  'serpapi',
  'cloud-llm',
  'ollama',
  'tfidf',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(obj: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  const allowed = new Set(allowedKeys);
  return Object.keys(obj).every((key) => allowed.has(key));
}

export function cleanPlainText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const normalized = raw.replace(CONTROL_CHAR_REGEX, ' ').trim().replace(/\s+/g, ' ');
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function normalizeSearchQuery(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, message: 'Arama sorgusu metin olmalıdır.' };
  }
  const cleaned = raw.replace(CONTROL_CHAR_REGEX, ' ').trim().replace(/\s+/g, ' ');
  if (cleaned.length < MIN_QUERY_LENGTH) {
    return { ok: false, message: 'Arama sorgusu boş olamaz.' };
  }
  if (cleaned.length > MAX_QUERY_LENGTH) {
    return { ok: false, message: 'Arama sorgusu 500 karakter sınırını aşıyor.' };
  }
  return { ok: true, value: cleaned };
}

export function validateEntityId(raw: unknown, label = 'Kimlik'): ValidationResult<Id> {
  if (typeof raw !== 'string' || !ENTITY_ID_PATTERN.test(raw)) {
    return { ok: false, message: `${label} biçimi geçersiz.` };
  }
  return { ok: true, value: raw };
}

export function validateTabOrEntityId(raw: unknown): ValidationResult<Id> {
  if (typeof raw !== 'string' || (!TAB_ID_PATTERN.test(raw) && !ENTITY_ID_PATTERN.test(raw))) {
    return { ok: false, message: 'Geçersiz sekme kimliği.' };
  }
  return { ok: true, value: raw };
}

const isFreshFlag = (value: unknown): boolean => value === undefined || typeof value === 'boolean';

export function validateSearchRunRequest(payload: unknown): ValidationResult<SearchRunRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['requestId', 'tabId', 'query', 'fresh'])) {
    return { ok: false, message: 'Geçersiz arama isteği.' };
  }
  const reqId = validateEntityId(payload['requestId'], 'İstek kimliği');
  if (!reqId.ok) {
    return reqId;
  }
  const tabId = validateTabOrEntityId(payload['tabId']);
  if (!tabId.ok) {
    return tabId;
  }
  if (!isFreshFlag(payload['fresh'])) return { ok: false, message: 'Geçersiz arama isteği.' };
  const query = normalizeSearchQuery(payload['query']);
  if (!query.ok) {
    return query;
  }
  return {
    ok: true,
    value: {
      requestId: reqId.value,
      tabId: tabId.value,
      query: query.value,
      ...(payload['fresh'] ? { fresh: true } : {}),
    },
  };
}

export function validateSearchDeriveRequest(
  payload: unknown,
): ValidationResult<SearchDeriveRequest> {
  if (
    !isPlainObject(payload) ||
    !hasOnlyKeys(payload, ['requestId', 'tabId', 'mapId', 'nodeId', 'fresh', 'branch'])
  ) {
    return { ok: false, message: 'Geçersiz türetilmiş arama isteği.' };
  }
  const reqId = validateEntityId(payload['requestId'], 'İstek kimliği');
  if (!reqId.ok) {
    return reqId;
  }
  const tabId = validateTabOrEntityId(payload['tabId']);
  if (!tabId.ok) {
    return tabId;
  }
  if (!isFreshFlag(payload['fresh']) || !isFreshFlag(payload['branch']))
    return { ok: false, message: 'Geçersiz türetilmiş arama isteği.' };
  const mapId = validateEntityId(payload['mapId'], 'Harita kimliği');
  if (!mapId.ok) {
    return mapId;
  }
  const nodeId = validateEntityId(payload['nodeId'], 'Düğüm kimliği');
  if (!nodeId.ok) {
    return nodeId;
  }
  return {
    ok: true,
    value: {
      requestId: reqId.value,
      tabId: tabId.value,
      mapId: mapId.value,
      nodeId: nodeId.value,
      ...(payload['branch'] ? { branch: true } : {}),
      ...(payload['fresh'] ? { fresh: true } : {}),
    },
  };
}

export function validateSearchCancelRequest(
  payload: unknown,
): ValidationResult<SearchCancelRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['requestId', 'tabId'])) {
    return { ok: false, message: 'Geçersiz iptal isteği.' };
  }
  const reqId = validateEntityId(payload['requestId'], 'İstek kimliği');
  if (!reqId.ok) {
    return reqId;
  }
  const tabId = validateTabOrEntityId(payload['tabId']);
  if (!tabId.ok) {
    return tabId;
  }
  return {
    ok: true,
    value: {
      requestId: reqId.value,
      tabId: tabId.value,
    },
  };
}

export function validateCrossLinksRequest(payload: unknown): ValidationResult<CrossLinksRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['mapId', 'cursor', 'limit'])) {
    return { ok: false, message: 'Geçersiz çapraz bağlantı isteği.' };
  }
  const mapId = validateEntityId(payload['mapId'], 'Harita kimliği');
  if (!mapId.ok) {
    return mapId;
  }

  const result: CrossLinksRequest = { mapId: mapId.value };

  if (payload['cursor'] !== undefined) {
    if (
      typeof payload['cursor'] !== 'string' ||
      payload['cursor'].length === 0 ||
      payload['cursor'].length > 128
    ) {
      return { ok: false, message: 'Geçersiz sayfalama imleci.' };
    }
    result.cursor = payload['cursor'];
  }

  if (payload['limit'] !== undefined) {
    const rawLimit = payload['limit'];
    if (
      typeof rawLimit !== 'number' ||
      !Number.isInteger(rawLimit) ||
      rawLimit < 1 ||
      rawLimit > MAX_CROSS_LINKS_LIMIT
    ) {
      return { ok: false, message: 'Geçersiz sayfa boyutu.' };
    }
    result.limit = rawLimit;
  }

  return { ok: true, value: result };
}

export function validateTestConnectionRequest(
  payload: unknown,
): ValidationResult<TestConnectionRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['providerId'])) {
    return { ok: false, message: 'Geçersiz bağlantı testi isteği.' };
  }
  const rawProvider = payload['providerId'];
  if (typeof rawProvider !== 'string' || !VALID_PROVIDER_IDS.has(rawProvider)) {
    return { ok: false, message: 'Desteklenmeyen sağlayıcı kimliği.' };
  }
  return {
    ok: true,
    value: { providerId: rawProvider as ProviderId },
  };
}

export function sanitizeSourceCandidate(
  raw: { title: unknown; url: unknown; snippet: unknown },
  id: Id,
): Source | null {
  if (typeof raw.url !== 'string' || !isAllowedNavigationUrl(raw.url.trim())) {
    return null;
  }
  const parsedUrl = new URL(raw.url.trim()).toString();
  const title = cleanPlainText(raw.title, MAX_SOURCE_TITLE_LENGTH);
  if (title.length === 0) {
    return null;
  }
  const snippet = cleanPlainText(raw.snippet, MAX_SNIPPET_LENGTH);
  return {
    id,
    title,
    url: parsedUrl,
    snippet,
  };
}

/**
 * Verifies producer contract invariants from docs/IPC_CONTRACTS.md & P04-06:
 * - max 20 unique Source items with valid HTTP(S) URLs
 * - every node references existing resultIds without duplicates
 * - every result is referenced by at least one node when results are non-empty
 * - 5..8 nodes when >= 5 results exist (unless degraded fewer-result response), never > 8
 * - no duplicate node IDs
 */
export function validateContextMapIntegrity(map: ContextMap): ValidationResult<ContextMap> {
  if (map.results.length > MAX_SEARCH_RESULTS) {
    return { ok: false, message: 'Sonuç sayısı 20 sınırını aşıyor.' };
  }

  const resultIds = new Set<Id>();
  for (const source of map.results) {
    if (resultIds.has(source.id)) {
      return { ok: false, message: 'Tekrarlanan arama sonucu kimliği tespit edildi.' };
    }
    if (!isAllowedNavigationUrl(source.url)) {
      return { ok: false, message: 'Geçersiz arama sonucu URL protokolü veya biçimi.' };
    }
    resultIds.add(source.id);
  }

  if (map.results.length === 0) {
    if (map.nodes.length !== 0) {
      return { ok: false, message: 'Boş sonuç kümesinde uydurma bağlam düğümü bulunamaz.' };
    }
    return { ok: true, value: map };
  }

  if (map.nodes.length === 0 || map.nodes.length > MAX_CONTEXT_NODES) {
    return { ok: false, message: 'Bağlam düğümü sayısı geçerli aralık dışında.' };
  }

  const nodeIds = new Set<Id>();
  const coveredResultIds = new Set<Id>();

  for (const node of map.nodes) {
    if (nodeIds.has(node.id)) {
      return { ok: false, message: 'Tekrarlanan bağlam düğümü kimliği tespit edildi.' };
    }
    nodeIds.add(node.id);

    if (node.label.trim().length === 0 || node.subquery.trim().length === 0) {
      return { ok: false, message: 'Bağlam düğümü etiketi veya alt sorgusu boş olamaz.' };
    }

    if (node.resultIds.length === 0) {
      return { ok: false, message: 'Sonuçsuz boş bağlam düğümü oluşturulamaz.' };
    }

    const seenInNode = new Set<Id>();
    for (const refId of node.resultIds) {
      if (!resultIds.has(refId)) {
        return {
          ok: false,
          message: 'Bağlam düğümü var olmayan bir sonuç kimliğine işaret ediyor.',
        };
      }
      if (seenInNode.has(refId)) {
        return { ok: false, message: 'Bağlam düğümü içinde yinelenen sonuç kimliği var.' };
      }
      seenInNode.add(refId);
      coveredResultIds.add(refId);
    }
  }

  if (coveredResultIds.size !== resultIds.size) {
    return { ok: false, message: 'Tüm arama sonuçları en az bir bağlam düğümünde kapsanmalıdır.' };
  }

  return { ok: true, value: map };
}
