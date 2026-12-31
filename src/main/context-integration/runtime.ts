import path from 'node:path';
import {
  BraveSearchProvider,
  ContextEngine,
  QueryCache,
  SearchProviderChain,
  SearxngSearchProvider,
  SerpApiSearchProvider,
  type FetchLike,
} from '../context-engine';
import { HistoryStore } from './history-store';
import { NotebookStore } from './notebook-store';
import {
  configuredAnswersOrigin,
  createAnswerEraser,
  createAnswersStatus,
  createPageAnswers,
  createComparison,
  createMapQuestion,
  createRelevance,
  createSummary,
} from './page-answers';
import { SitePreferenceStore } from '../browser/session-store';
import { arrangeResults } from '../../shared/site-preferences';
import { createLogger } from '../../shared/logger';

const logger = createLogger('context-runtime');
const MAX_PROVIDER_BYTES = 2 * 1024 * 1024;

/** Only explicit local or HTTPS SearXNG origins. No public default, redirects or URL credentials. */
export function configuredSearxngOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/')
      return undefined;
    if (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
      return url.origin;
  } catch {
    /* malformed configuration */
  }
  return undefined;
}

/** Buffer within the engine's deadline, cap untrusted bodies, and never follow redirects. */
export function boundedProviderFetch(fetchImpl: FetchLike = globalThis.fetch): FetchLike {
  return async (input, init) => {
    const response = await fetchImpl(input, { ...init, redirect: 'error', credentials: 'omit' });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return new Response(null, { status: response.status, headers: response.headers });
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > MAX_PROVIDER_BYTES) throw new Error('Provider response exceeds size limit');
        chunks.push(part.value);
      }
      return new Response(Buffer.concat(chunks), {
        status: response.status,
        headers: response.headers,
      });
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  };
}

export interface ContextRuntime {
  engine: ContextEngine;
  history: HistoryStore | null;
  notebook: NotebookStore | null;
  answers: ReturnType<typeof createPageAnswers>;
  forgetAnswers: ReturnType<typeof createAnswerEraser>;
  answersStatus: ReturnType<typeof createAnswersStatus>;
  summary: ReturnType<typeof createSummary>;
  relevance: ReturnType<typeof createRelevance>;
  ask: ReturnType<typeof createMapQuestion>;
  compare: ReturnType<typeof createComparison>;
  sites: Pick<SitePreferenceStore, 'get' | 'set'>;
  dispose(): void;
}

export function createContextRuntime(userDataPath: string, env = process.env): ContextRuntime {
  const fetchImpl = boundedProviderFetch();
  const providers = new SearchProviderChain([
    new SearxngSearchProvider({
      getBaseUrl: () => configuredSearxngOrigin(env['CONTEXT_BROWSER_SEARXNG_ORIGIN']),
      fetchImpl,
    }),
    new BraveSearchProvider({ getApiKey: () => env['CONTEXT_BROWSER_BRAVE_API_KEY'], fetchImpl }),
    new SerpApiSearchProvider({
      getApiKey: () => env['CONTEXT_BROWSER_SERPAPI_API_KEY'],
      fetchImpl,
    }),
  ]);
  let history: HistoryStore | null = null;
  try {
    history = new HistoryStore(path.join(userDataPath, 'context-history.sqlite'));
  } catch {
    logger.warn('Local context history unavailable');
  }
  let notebook: NotebookStore | null = null;
  try {
    notebook = new NotebookStore(path.join(userDataPath, 'research-notebook.sqlite'));
  } catch {
    logger.warn('Research notebook unavailable');
  }
  const sites = new SitePreferenceStore(path.join(userDataPath, 'site-preferences.json'));
  const engine = new ContextEngine({
    arrangeResults: (results) => arrangeResults(results, sites.get()),
    searchProviders: providers,
    cache: new QueryCache({ maxEntries: 80 }),
    maxKnownMaps: 80,
    resolveStoredMap: (id) => history?.get(id) ?? null,
    listStoredMaps: () => history?.list() ?? [],
  });
  const getOrigin = () => configuredAnswersOrigin(env['CONTEXT_BROWSER_ANSWERS_ORIGIN']);
  return {
    engine,
    history,
    notebook,
    answers: createPageAnswers({
      engine,
      getOrigin,
      fetchImpl,
      verificationSites: () =>
        configuredSearxngOrigin(env['CONTEXT_BROWSER_SEARXNG_ORIGIN']) === 'http://127.0.0.1:8888'
          ? sites.get().blocked
          : null,
    }),
    forgetAnswers: createAnswerEraser({ getOrigin, fetchImpl }),
    answersStatus: createAnswersStatus({ getOrigin, fetchImpl }),
    summary: createSummary({ engine, getOrigin, fetchImpl }),
    relevance: createRelevance({ engine, getOrigin, fetchImpl }),
    ask: createMapQuestion({ engine, getOrigin, fetchImpl }),
    compare: createComparison({ engine, getOrigin, fetchImpl }),
    sites,
    dispose: () => {
      engine.cancelAll();
      history?.close();
      notebook?.close();
    },
  };
}
