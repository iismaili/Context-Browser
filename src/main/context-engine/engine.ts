import { randomUUID } from 'node:crypto';
import {
  validateContextMapIntegrity,
  validateCrossLinksRequest,
  validateSearchCancelRequest,
  validateSearchDeriveRequest,
  validateSearchRunRequest,
  validateTestConnectionRequest,
  type CacheStatsSnapshot,
  type ConnectionTestResult,
  type ContextMap,
  type ContextSearchEngineApi,
  type CrossLinksPage,
  type CrossLinksRequest,
  type Failure,
  type FailureCode,
  type Id,
  type Outcome,
  type ProviderId,
  type QuotaSnapshot,
  type SearchCancelAck,
  type SearchCancelRequest,
  type SearchDeriveRequest,
  type SearchProviderId,
  type SearchRunRequest,
  type Source,
  type TestConnectionRequest,
} from '../../shared/context-contracts';
import { createLogger } from '../../shared/logger';
import { buildQueryCacheKey, DailyQuotaTracker, QueryCache } from './cache-quota';
import { FallbackClusteringOrchestrator } from './clustering';
import { SearchProviderError, type SearchProviderChain } from './search-providers';
import { CrossLinkSimilarityEngine } from './similarity';

const logger = createLogger('context-engine');

export interface ContextEngineOptions {
  searchProviders: SearchProviderChain;
  clustering?: FallbackClusteringOrchestrator;
  cache?: QueryCache;
  quota?: DailyQuotaTracker;
  similarity?: CrossLinkSimilarityEngine;
  now?: () => number;
  idGenerator?: (prefix: string) => Id;
  resolveStoredMap?: (mapId: Id) => Promise<ContextMap | null> | ContextMap | null;
  listStoredMaps?: () => Promise<readonly ContextMap[]> | readonly ContextMap[];
  maxKnownMaps?: number;
  /** Apply the user's site preferences to fresh results. */
  arrangeResults?: (results: Source[]) => Source[];
}

function defaultIdGenerator(prefix: string): Id {
  return `${prefix}_${randomUUID()}`;
}

function isSearchProviderId(id: ProviderId): id is SearchProviderId {
  return id === 'brave' || id === 'searxng' || id === 'serpapi';
}

export class ContextEngine implements ContextSearchEngineApi {
  private readonly searchProviders: SearchProviderChain;
  private readonly clustering: FallbackClusteringOrchestrator;
  private readonly cache: QueryCache;
  private readonly quota: DailyQuotaTracker;
  private readonly similarity: CrossLinkSimilarityEngine;
  private readonly now: () => number;
  private readonly idGenerator: (prefix: string) => Id;
  private readonly resolveStoredMap:
    ((mapId: Id) => Promise<ContextMap | null> | ContextMap | null) | undefined;
  private readonly listStoredMaps:
    (() => Promise<readonly ContextMap[]> | readonly ContextMap[]) | undefined;

  private readonly arrange: (results: Source[]) => Source[];
  private readonly maxKnownMaps: number;
  private readonly mapsById = new Map<Id, ContextMap>();
  private readonly inFlightRequests = new Map<string, AbortController>();

  public constructor(options: ContextEngineOptions) {
    this.searchProviders = options.searchProviders;
    this.clustering = options.clustering ?? new FallbackClusteringOrchestrator();
    this.cache = options.cache ?? new QueryCache();
    this.quota = options.quota ?? new DailyQuotaTracker();
    this.similarity = options.similarity ?? new CrossLinkSimilarityEngine();
    this.now = options.now ?? (() => Date.now());
    this.idGenerator = options.idGenerator ?? defaultIdGenerator;
    this.resolveStoredMap = options.resolveStoredMap;
    this.listStoredMaps = options.listStoredMaps;
    this.arrange = options.arrangeResults ?? ((results) => results);
    this.maxKnownMaps = Math.max(1, options.maxKnownMaps ?? 500);
  }

  public registerMap(map: ContextMap): void {
    this.mapsById.delete(map.id);
    this.mapsById.set(map.id, map);
    while (this.mapsById.size > this.maxKnownMaps) {
      const first = this.mapsById.keys().next().value;
      if (first === undefined) break;
      this.mapsById.delete(first);
    }
  }

  public async getMap(mapId: Id): Promise<ContextMap | null> {
    const inMemory = this.mapsById.get(mapId);
    if (inMemory) {
      return inMemory;
    }
    if (this.resolveStoredMap) {
      const persisted = await this.resolveStoredMap(mapId);
      if (persisted) {
        this.registerMap(persisted);
        return persisted;
      }
    }
    return null;
  }

  public async getAllKnownMaps(): Promise<ContextMap[]> {
    const combined = new Map<Id, ContextMap>(this.mapsById);
    if (this.listStoredMaps) {
      const persisted = await this.listStoredMaps();
      for (const map of persisted) {
        combined.set(map.id, map);
      }
    }
    return [...combined.values()];
  }

  /** Drop one map, or all of them, from memory. Stored copies belong to the history store. */
  public forget(map: ContextMap | null): void {
    if (!map) {
      this.mapsById.clear();
      this.cache.clear();
      return;
    }
    this.mapsById.delete(map.id);
    this.cache.forgetQuery(map.query);
  }

  public cancelAll(): void {
    for (const controller of this.inFlightRequests.values()) controller.abort();
    this.inFlightRequests.clear();
  }

  public getCacheStats(): CacheStatsSnapshot {
    return this.cache.getStats();
  }

  public clearCache(): void {
    this.cache.clear();
  }

  public getQuotaStatus(): QuotaSnapshot {
    return this.quota.getSnapshot();
  }

  public async run(rawRequest: SearchRunRequest): Promise<Outcome<ContextMap>> {
    const validated = validateSearchRunRequest(rawRequest);
    if (!validated.ok) {
      return this.failOutcome('INVALID_INPUT', validated.message, false);
    }

    return this.executeSearchFlow(validated.value.requestId, validated.value.tabId, {
      query: validated.value.query,
      fresh: validated.value.fresh === true,
    });
  }

  public async derive(rawRequest: SearchDeriveRequest): Promise<Outcome<ContextMap>> {
    const validated = validateSearchDeriveRequest(rawRequest);
    if (!validated.ok) {
      return this.failOutcome('INVALID_INPUT', validated.message, false);
    }

    const { requestId, tabId, mapId, nodeId, fresh } = validated.value;
    const parentMap = await this.getMap(mapId);
    if (!parentMap) {
      return this.failOutcome('NOT_FOUND', 'Kaynak bağlam haritası bulunamadı.', false);
    }

    const parentNode = parentMap.nodes.find((node) => node.id === nodeId);
    if (!parentNode) {
      return this.failOutcome('NOT_FOUND', 'Seçilen bağlam düğümü bulunamadı.', false);
    }

    return this.executeSearchFlow(requestId, tabId, {
      query: parentNode.subquery,
      ...(validated.value.branch
        ? { branch: { query: parentMap.query, label: parentNode.label } }
        : {}),
      fresh: fresh === true,
      parentContext: {
        parentMapId: parentMap.id,
        parentNodeId: parentNode.id,
      },
    });
  }

  public cancel(rawRequest: SearchCancelRequest): Promise<Outcome<SearchCancelAck>> {
    const validated = validateSearchCancelRequest(rawRequest);
    if (!validated.ok) {
      return Promise.resolve(this.failOutcome('INVALID_INPUT', validated.message, false));
    }

    const { requestId, tabId } = validated.value;
    const key = this.buildInFlightKey(tabId, requestId);
    const controller = this.inFlightRequests.get(key);

    if (controller) {
      controller.abort();
      this.inFlightRequests.delete(key);
      return Promise.resolve({
        ok: true,
        data: { requestId, tabId, cancelled: true },
      });
    }

    // Idempotent cancellation per docs/IPC_CONTRACTS.md
    return Promise.resolve({
      ok: true,
      data: { requestId, tabId, cancelled: false },
    });
  }

  public async crossLinks(rawRequest: CrossLinksRequest): Promise<Outcome<CrossLinksPage>> {
    const validated = validateCrossLinksRequest(rawRequest);
    if (!validated.ok) {
      return this.failOutcome('INVALID_INPUT', validated.message, false);
    }

    const { mapId, cursor, limit } = validated.value;
    const sourceMap = await this.getMap(mapId);
    if (!sourceMap) {
      return this.failOutcome('NOT_FOUND', 'Çapraz bağlantı aranacak harita bulunamadı.', false);
    }

    const allMaps = await this.getAllKnownMaps();
    const pagingOptions: { cursor?: string; limit?: number } = {};
    if (cursor !== undefined) {
      pagingOptions.cursor = cursor;
    }
    if (limit !== undefined) {
      pagingOptions.limit = limit;
    }

    const page = this.similarity.computeCrossLinks(sourceMap, allMaps, pagingOptions);
    if (!page) {
      return this.failOutcome('INVALID_INPUT', 'Geçersiz sayfalama imleci biçimi.', false);
    }

    return { ok: true, data: page };
  }

  public async testConnection(
    rawRequest: TestConnectionRequest,
  ): Promise<Outcome<ConnectionTestResult>> {
    const validated = validateTestConnectionRequest(rawRequest);
    if (!validated.ok) {
      return this.failOutcome('INVALID_INPUT', validated.message, false);
    }

    const { providerId } = validated.value;
    const quotaSnapshot = this.quota.getSnapshot();

    if (isSearchProviderId(providerId)) {
      const provider = this.searchProviders.getProvider(providerId);
      if (!provider) {
        return {
          ok: true,
          data: {
            providerId,
            status: 'unavailable',
            latencyMs: 0,
            fallbackSupported: true,
            fallbackMode: 'tfidf',
            configured: false,
            quota: quotaSnapshot,
          },
        };
      }

      const configured = provider.isConfigured();
      const probe = await provider.testConnection();
      return {
        ok: true,
        data: {
          providerId,
          status: probe.status,
          latencyMs: probe.latencyMs,
          fallbackSupported: true,
          fallbackMode: 'tfidf',
          configured,
          quota: quotaSnapshot,
        },
      };
    }

    const modeMap =
      providerId === 'cloud-llm' ? 'llm' : providerId === 'ollama' ? 'ollama' : 'tfidf';
    const clusterer = this.clustering.getClusterer(modeMap);
    if (!clusterer) {
      return {
        ok: true,
        data: {
          providerId,
          status: 'unavailable',
          latencyMs: 0,
          fallbackSupported: true,
          fallbackMode: 'tfidf',
          configured: false,
          quota: quotaSnapshot,
        },
      };
    }

    const configured = clusterer.isConfigured();
    const probe = clusterer.testConnection
      ? await clusterer.testConnection()
      : { status: configured ? ('ok' as const) : ('unavailable' as const), latencyMs: 0 };

    return {
      ok: true,
      data: {
        providerId,
        status: probe.status,
        latencyMs: probe.latencyMs,
        fallbackSupported: true,
        fallbackMode: 'tfidf',
        configured,
        quota: quotaSnapshot,
      },
    };
  }

  private async executeSearchFlow(
    requestId: Id,
    tabId: Id,
    params: {
      query: string;
      fresh?: boolean;
      branch?: { query: string; label: string };
      parentContext?: { parentMapId: Id; parentNodeId: Id };
    },
  ): Promise<Outcome<ContextMap>> {
    const cacheKey =
      (params.branch ? 'branch:' : '') + buildQueryCacheKey(params.query, params.parentContext);
    const cachedHit = params.fresh ? null : this.cache.get(cacheKey);
    if (cachedHit) {
      this.registerMap(cachedHit);
      return { ok: true, data: cachedHit };
    }

    if (!this.searchProviders.hasConfiguredProvider()) {
      return this.failOutcome(
        'UNAVAILABLE',
        'Etkinleştirilmiş bir arama sağlayıcısı bulunamadı.',
        false,
      );
    }

    if (!this.quota.tryConsume(1)) {
      return this.failOutcome(
        'RATE_LIMIT',
        'Günlük arama kotası doldu. Önbellekteki aramaları kullanabilir veya limiti güncelleyebilirsiniz.',
        true,
      );
    }

    const inFlightKey = this.buildInFlightKey(tabId, requestId);
    const existingController = this.inFlightRequests.get(inFlightKey);
    existingController?.abort();

    const controller = new AbortController();
    this.inFlightRequests.set(inFlightKey, controller);

    try {
      const found = await this.searchProviders.search(params.query, {
        ...(params.branch ? { branch: params.branch } : {}),
        signal: controller.signal,
      });
      const results = this.arrange(found);

      if (controller.signal.aborted) {
        return this.failOutcome('CANCELLED', 'Arama isteği iptal edildi.', false);
      }

      const clustered = await this.clustering.clusterWithFallback(params.query, results, {
        signal: controller.signal,
      });

      if (controller.signal.aborted)
        return this.failOutcome('CANCELLED', 'Arama isteği iptal edildi.', false);

      const createdMap: ContextMap = {
        id: this.idGenerator('map'),
        query: params.query,
        nodes: clustered.nodes,
        results,
        revision: 1,
        createdAt: new Date(this.now()).toISOString(),
        mode: clustered.mode,
        cached: false,
      };

      if (params.parentContext) {
        createdMap.parentMapId = params.parentContext.parentMapId;
        createdMap.parentNodeId = params.parentContext.parentNodeId;
      }

      const integrity = validateContextMapIntegrity(createdMap);
      if (!integrity.ok) {
        logger.error('ContextMap producer contract validation failed', {
          reason: integrity.message,
        });
        return this.failOutcome('INTERNAL', 'Bağlam haritası veri bütünlüğü doğrulanamadı.', false);
      }

      this.cache.set(cacheKey, createdMap);
      this.registerMap(createdMap);
      return { ok: true, data: createdMap };
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        return this.failOutcome('CANCELLED', 'Arama isteği iptal edildi.', false);
      }
      if (error instanceof SearchProviderError) {
        return this.failOutcome(error.code, error.message, error.retryable);
      }
      logger.error('Unexpected error during search execution');
      return this.failOutcome('INTERNAL', 'Arama işlenirken beklenmeyen bir hata oluştu.', false);
    } finally {
      if (this.inFlightRequests.get(inFlightKey) === controller) {
        this.inFlightRequests.delete(inFlightKey);
      }
    }
  }

  private buildInFlightKey(tabId: Id, requestId: Id): string {
    return `${tabId}:${requestId}`;
  }

  private failOutcome<T>(code: FailureCode, message: string, retryable: boolean): Outcome<T> {
    const failure: Failure = {
      code,
      retryable,
      traceId: this.idGenerator('trc'),
      message,
    };
    return { ok: false, error: failure };
  }
}
