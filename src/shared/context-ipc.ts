import { ENTITY_ID_PATTERN } from './context-contracts';
import type { ValidationResult } from './validation';
import type {
  CacheStatsSnapshot,
  ContextMap,
  ContextSearchEngineApi,
  Outcome,
} from './context-contracts';
import type { Comparison, ComparisonRequest } from './comparison';
import type { MapAnswer, MapQuestionRequest } from './map-question';
import type {
  NotebookAddRequest,
  NotebookEntry,
  NotebookNoteRequest,
  NotebookRemoveRequest,
} from './notebook';
import type { AnswersStatus, PageAnswers, PageAnswersRequest } from './page-answers';
import type { RelevanceRequest, RelevanceVerdict } from './relevance';
import type { SummaryDraft, SummaryRequest } from './research-summary';
import type { ServiceId, ServiceStatus } from './local-services';
import type { SetSiteRequest, SitePreferences } from './site-preferences';

/** Integration contract, scoped to the approved local UI; no generic invoke exposed. */
export const CONTEXT_CHANNELS = {
  RUN: 'search:run',
  DERIVE: 'search:derive',
  CANCEL: 'search:cancel',
  ANSWERS: 'search:answers',
  SUMMARY: 'search:summary',
  RELEVANCE: 'search:relevance',
  ASK: 'search:ask',
  COMPARE: 'search:compare',
  CROSS_LINKS: 'history:crossLinks',
  HISTORY_LIST: 'history:list',
  HISTORY_DELETE: 'history:delete',
  TEST_CONNECTION: 'settings:testConnection',
  ANSWERS_STATUS: 'settings:answersStatus',
  SERVICES_LIST: 'settings:services',
  SERVICES_RESTART: 'settings:restartService',
  SITES_LIST: 'settings:sites',
  SITES_SET: 'settings:setSite',
  CACHE_STATS: 'cache:stats',
  CACHE_CLEAR: 'cache:clear',
  NOTEBOOK_LIST: 'notebook:list',
  NOTEBOOK_ADD: 'notebook:add',
  NOTEBOOK_NOTE: 'notebook:note',
  NOTEBOOK_REMOVE: 'notebook:remove',
} as const;

export interface HistoryDeleteRequest {
  /** null deletes the whole history. */
  mapId: string | null;
}
export interface HistoryDeleteResult {
  /** False when the research engine could not delete the page texts it had stored. */
  answersDeleted: boolean;
}

export function validateHistoryDelete(value: unknown): ValidationResult<HistoryDeleteRequest> {
  if (typeof value === 'object' && value !== null && Object.keys(value).join() === 'mapId') {
    const { mapId } = value as Record<string, unknown>;
    if (mapId === null || (typeof mapId === 'string' && ENTITY_ID_PATTERN.test(mapId)))
      return { ok: true, value: { mapId } };
  }
  return { ok: false, message: 'Geçersiz geçmiş silme isteği.' };
}

export interface ContextIntegrationApi {
  search: Pick<ContextSearchEngineApi, 'run' | 'derive' | 'cancel'> & {
    answers(request: PageAnswersRequest): Promise<Outcome<PageAnswers>>;
    summary(request: SummaryRequest): Promise<Outcome<SummaryDraft>>;
    relevance(request: RelevanceRequest): Promise<Outcome<RelevanceVerdict>>;
    ask(request: MapQuestionRequest): Promise<Outcome<MapAnswer>>;
    compare(request: ComparisonRequest): Promise<Outcome<Comparison>>;
  };
  history: Pick<ContextSearchEngineApi, 'crossLinks'> & {
    list(): Promise<Outcome<ContextMap[]>>;
    delete(request: HistoryDeleteRequest): Promise<Outcome<HistoryDeleteResult>>;
  };
  settings: Pick<ContextSearchEngineApi, 'testConnection'> & {
    answersStatus(): Promise<Outcome<AnswersStatus>>;
    services(): Promise<Outcome<ServiceStatus[]>>;
    restartService(id: ServiceId): Promise<Outcome<ServiceStatus[]>>;
    sites(): Promise<Outcome<SitePreferences>>;
    setSite(request: SetSiteRequest): Promise<Outcome<SitePreferences>>;
  };
  cache: {
    stats(): Promise<Outcome<CacheStatsSnapshot>>;
    clear(): Promise<Outcome<CacheStatsSnapshot>>;
  };
  /** Every change answers with the whole notebook, newest entry first. */
  notebook: {
    list(): Promise<Outcome<NotebookEntry[]>>;
    add(request: NotebookAddRequest): Promise<Outcome<NotebookEntry[]>>;
    setNote(request: NotebookNoteRequest): Promise<Outcome<NotebookEntry[]>>;
    remove(request: NotebookRemoveRequest): Promise<Outcome<NotebookEntry[]>>;
    /** A passage was kept from the page menu; false when that failed. */
    onClipped(callback: (saved: boolean) => void): () => void;
  };
}
