import type {
  CacheStatsSnapshot,
  ContextMap,
  ContextSearchEngineApi,
  Outcome,
} from './context-contracts';

/** Integration contract, scoped to the approved local UI; no generic invoke exposed. */
export const CONTEXT_CHANNELS = {
  RUN: 'search:run',
  DERIVE: 'search:derive',
  CANCEL: 'search:cancel',
  CROSS_LINKS: 'history:crossLinks',
  HISTORY_LIST: 'history:list',
  TEST_CONNECTION: 'settings:testConnection',
  CACHE_STATS: 'cache:stats',
  CACHE_CLEAR: 'cache:clear',
} as const;

export interface ContextIntegrationApi {
  search: Pick<ContextSearchEngineApi, 'run' | 'derive' | 'cancel'>;
  history: Pick<ContextSearchEngineApi, 'crossLinks'> & { list(): Promise<Outcome<ContextMap[]>> };
  settings: Pick<ContextSearchEngineApi, 'testConnection'>;
  cache: {
    stats(): Promise<Outcome<CacheStatsSnapshot>>;
    clear(): Promise<Outcome<CacheStatsSnapshot>>;
  };
}
