import { randomUUID } from 'node:crypto';
import type { IpcMainLike, SenderVerificationContext } from '../ipc/handlers';
import { isAuthorizedSender } from '../ipc/handlers';
import type { TabManager } from '../browser/tab-manager';
import {
  validateSearchRunRequest,
  validateSearchDeriveRequest,
  validateSearchCancelRequest,
  validateCrossLinksRequest,
  validateTestConnectionRequest,
  type ContextMap,
  type FailureCode,
  type Outcome,
  type SearchRequestScope,
} from '../../shared/context-contracts';
import type { ValidationResult } from '../../shared/validation';
import { validateComparison } from '../../shared/comparison';
import { validateMapQuestion } from '../../shared/map-question';
import {
  validateNotebookAdd,
  validateNotebookNote,
  validateNotebookRemove,
} from '../../shared/notebook';
import { validatePageAnswersRequest } from '../../shared/page-answers';
import { validateRelevanceRequest } from '../../shared/relevance';
import { validateSummaryRequest } from '../../shared/research-summary';
import { validateSetSite } from '../../shared/site-preferences';
import { CONTEXT_CHANNELS, validateHistoryDelete } from '../../shared/context-ipc';
import { validateServiceId, type ServiceId, type ServiceStatus } from '../../shared/local-services';
import type { ContextRuntime } from './runtime';

/** What this layer needs from the programs the app starts. */
export interface LocalServices {
  list(): ServiceStatus[];
  ready(id: ServiceId, timeoutMs: number): Promise<void>;
  restart(id: ServiceId): Promise<void>;
}
const NO_SERVICES: LocalServices = {
  list: () => [],
  ready: () => Promise.resolve(),
  restart: () => Promise.resolve(),
};
/** Right after launch a request waits for its service instead of failing. */
const SEARCH_WAIT_MS = 20_000;
const ANSWERS_WAIT_MS = 8_000;

const failure = <T>(code: FailureCode, message: string): Outcome<T> => ({
  ok: false,
  error: { code, message, retryable: code === 'RATE_LIMIT', traceId: randomUUID() },
});

/** Dedicated outcome contract. No privileged method accepts arbitrary paths or endpoints. */
export function registerContextIpc(
  ipc: IpcMainLike,
  manager: TabManager,
  sender: SenderVerificationContext,
  runtime: ContextRuntime,
  services: LocalServices = NO_SERVICES,
): () => void {
  const active = new Map<string, SearchRequestScope>();
  let disposed = false;
  let probing = false;
  let reading = 0;
  const closing = new AbortController();
  let historyHealthy = true;
  const channels: string[] = [];
  function register<T, R>(
    channel: string,
    validate: (p: unknown) => ValidationResult<T>,
    handler: (request: T) => Promise<Outcome<R>> | Outcome<R>,
  ) {
    channels.push(channel);
    ipc.handle(channel, async (event, ...args) => {
      if (disposed || !isAuthorizedSender(event, sender) || event.senderFrame?.parent)
        return failure('DENIED', 'Yetkisiz IPC isteği.');
      if (args.length !== 1) return failure('INVALID_INPUT', 'Geçersiz argüman sayısı.');
      try {
        const result = validate(args[0]);
        return result.ok ? await handler(result.value) : failure('INVALID_INPUT', result.message);
      } catch {
        return failure('INTERNAL', 'İşlem tamamlanamadı.');
      }
    });
  }
  const hasTab = (id: string) => manager.getState().tabs.some((t) => t.id === id);
  async function search<T extends SearchRequestScope>(
    request: T,
    run: (req: T) => Promise<Outcome<ContextMap>>,
    background = false,
  ): Promise<Outcome<ContextMap>> {
    if (!hasTab(request.tabId)) return failure('NOT_FOUND', 'Sekme bulunamadı.');
    const key = background ? request.tabId + ':' + request.requestId : request.tabId;
    if (active.has(key) || active.size >= (background ? 3 : 4))
      return failure('RATE_LIMIT', 'Eşzamanlı arama sınırı.');
    active.set(key, request);
    try {
      await services.ready('search', SEARCH_WAIT_MS);
      const result = await run(request);
      if (disposed || !hasTab(request.tabId)) return failure('CANCELLED', 'Arama kapatıldı.');
      if (!background && result.ok && runtime.history) {
        // If disk fails the successful search remains usable. history.list reports storage failure.
        try {
          runtime.history.save(result.data);
          historyHealthy = true;
        } catch {
          historyHealthy = false;
        }
      }
      return result;
    } finally {
      active.delete(key);
    }
  }
  register(CONTEXT_CHANNELS.RUN, validateSearchRunRequest, (r) =>
    search(r, (q) => runtime.engine.run(q)),
  );
  register(CONTEXT_CHANNELS.DERIVE, validateSearchDeriveRequest, (r) =>
    search(r, (q) => runtime.engine.derive(q), r.branch === true),
  );
  register(CONTEXT_CHANNELS.CANCEL, validateSearchCancelRequest, (r) => runtime.engine.cancel(r));
  register(CONTEXT_CHANNELS.ANSWERS, validatePageAnswersRequest, async (r) => {
    // Tabs may each read one page; the local model works through them in turn.
    if (reading >= 4) return failure('RATE_LIMIT', 'Eşzamanlı okuma sınırı.');
    reading += 1;
    try {
      await services.ready('answers', ANSWERS_WAIT_MS);
      return await runtime.answers(r, closing.signal);
    } finally {
      reading -= 1;
    }
  });
  register(CONTEXT_CHANNELS.SUMMARY, validateSummaryRequest, async (r) => {
    if (reading >= 4) return failure('RATE_LIMIT', 'Eşzamanlı okuma sınırı.');
    reading += 1;
    try {
      await services.ready('answers', ANSWERS_WAIT_MS);
      return await runtime.summary(r, closing.signal);
    } finally {
      reading -= 1;
    }
  });
  register(CONTEXT_CHANNELS.RELEVANCE, validateRelevanceRequest, async (r) => {
    if (reading >= 4) return failure('RATE_LIMIT', 'Eşzamanlı okuma sınırı.');
    reading += 1;
    try {
      await services.ready('answers', ANSWERS_WAIT_MS);
      return await runtime.relevance(r, closing.signal);
    } finally {
      reading -= 1;
    }
  });
  register(CONTEXT_CHANNELS.ASK, validateMapQuestion, async (r) => {
    if (reading >= 4) return failure('RATE_LIMIT', 'Eşzamanlı okuma sınırı.');
    reading += 1;
    try {
      await services.ready('answers', ANSWERS_WAIT_MS);
      return await runtime.ask(r, closing.signal);
    } finally {
      reading -= 1;
    }
  });
  register(CONTEXT_CHANNELS.COMPARE, validateComparison, async (r) => {
    if (reading >= 4) return failure('RATE_LIMIT', 'Eşzamanlı okuma sınırı.');
    reading += 1;
    try {
      await services.ready('answers', ANSWERS_WAIT_MS);
      return await runtime.compare(r, closing.signal);
    } finally {
      reading -= 1;
    }
  });
  register(CONTEXT_CHANNELS.CROSS_LINKS, validateCrossLinksRequest, (r) =>
    runtime.engine.crossLinks(r),
  );
  register(CONTEXT_CHANNELS.TEST_CONNECTION, validateTestConnectionRequest, async (r) => {
    if (probing) return failure('RATE_LIMIT', 'Bağlantı testi sürüyor.');
    probing = true;
    try {
      return await runtime.engine.testConnection(r);
    } finally {
      probing = false;
    }
  });
  register(
    CONTEXT_CHANNELS.HISTORY_LIST,
    (value) =>
      value === null
        ? { ok: true, value: null }
        : { ok: false, message: 'Geçersiz geçmiş isteği.' },
    () =>
      runtime.history && historyHealthy
        ? { ok: true, data: runtime.history.list() }
        : failure('UNAVAILABLE', 'Kalıcı geçmiş açılamadı.'),
  );
  register(CONTEXT_CHANNELS.HISTORY_DELETE, validateHistoryDelete, async ({ mapId }) => {
    // A running search or page read would store its result again after the deletion.
    if (active.size || reading)
      return failure('CONFLICT', 'Arama veya sayfa okuma sürüyor. Bitince yeniden deneyin.');
    const map = mapId === null ? null : await runtime.engine.getMap(mapId);
    if (mapId !== null && !map) return failure('NOT_FOUND', 'Kayıt bulunamadı.');
    runtime.history?.remove(mapId);
    runtime.engine.forget(map);
    return { ok: true, data: { answersDeleted: await runtime.forgetAnswers(map) } };
  });
  const noPayload = (value: unknown): ValidationResult<null> =>
    value === null ? { ok: true, value: null } : { ok: false, message: 'Geçersiz istek.' };
  register(CONTEXT_CHANNELS.ANSWERS_STATUS, noPayload, async () => ({
    ok: true,
    data: await runtime.answersStatus(),
  }));
  register(CONTEXT_CHANNELS.SERVICES_LIST, noPayload, async () => {
    await services.ready('search', 0); // The list is empty until the programs were looked up.
    return { ok: true, data: services.list() };
  });
  register(CONTEXT_CHANNELS.SERVICES_RESTART, validateServiceId, async (id) => {
    await services.restart(id);
    return { ok: true, data: services.list() };
  });
  register(CONTEXT_CHANNELS.SITES_LIST, noPayload, () => ({ ok: true, data: runtime.sites.get() }));
  register(CONTEXT_CHANNELS.SITES_SET, validateSetSite, (r) => {
    const data = runtime.sites.set(r);
    // Cached maps were arranged with the old choice.
    runtime.engine.clearCache();
    return { ok: true, data };
  });
  register(CONTEXT_CHANNELS.CACHE_STATS, noPayload, () => ({
    ok: true,
    data: runtime.engine.getCacheStats(),
  }));
  register(CONTEXT_CHANNELS.CACHE_CLEAR, noPayload, () => {
    if (active.size) return failure('CONFLICT', 'Etkin aramalar sırasında önbellek temizlenemez.');
    runtime.engine.clearCache();
    return { ok: true, data: runtime.engine.getCacheStats() };
  });
  const { notebook } = runtime;
  const entries = () =>
    notebook
      ? ({ ok: true, data: notebook.list() } as const)
      : failure<never>('UNAVAILABLE', 'Defter açılamadı.');
  register(CONTEXT_CHANNELS.NOTEBOOK_LIST, noPayload, entries);
  register(CONTEXT_CHANNELS.NOTEBOOK_ADD, validateNotebookAdd, async (r) => {
    const map = await runtime.engine.getMap(r.mapId);
    const quotes = r.passages.flatMap(({ sourceId, text }) => {
      const source = map?.results.find(({ id }) => id === sourceId);
      return source ? [{ title: source.title, url: source.url, text }] : [];
    });
    if (!map || quotes.length !== r.passages.length)
      return failure('NOT_FOUND', 'Kaynak bulunamadı.');
    const added = notebook?.add({ topic: map.query, title: r.title, text: r.text, quotes });
    if (added === 'full') return failure('CONFLICT', 'Defter dolu.');
    if (added === 'empty') return failure('INVALID_INPUT', 'Kaydedilecek metin yok.');
    return entries();
  });
  register(CONTEXT_CHANNELS.NOTEBOOK_NOTE, validateNotebookNote, ({ id, note }) =>
    notebook && !notebook.setNote(id, note) ? failure('NOT_FOUND', 'Kayıt bulunamadı.') : entries(),
  );
  register(CONTEXT_CHANNELS.NOTEBOOK_REMOVE, validateNotebookRemove, ({ id }) => {
    notebook?.remove(id);
    return entries();
  });
  return () => {
    disposed = true;
    closing.abort();
    for (const channel of channels) ipc.removeHandler(channel);
    active.clear();
    runtime.dispose();
  };
}
