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
import { CONTEXT_CHANNELS } from '../../shared/context-ipc';
import type { ContextRuntime } from './runtime';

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
): () => void {
  const active = new Map<string, SearchRequestScope>();
  let disposed = false;
  let probing = false;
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
  ): Promise<Outcome<ContextMap>> {
    if (!hasTab(request.tabId)) return failure('NOT_FOUND', 'Sekme bulunamadı.');
    if (active.has(request.tabId) || active.size >= 4)
      return failure('RATE_LIMIT', 'Eşzamanlı arama sınırı.');
    active.set(request.tabId, request);
    try {
      const result = await run(request);
      if (disposed || !hasTab(request.tabId)) return failure('CANCELLED', 'Arama kapatıldı.');
      if (result.ok && runtime.history) {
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
      active.delete(request.tabId);
    }
  }
  register(CONTEXT_CHANNELS.RUN, validateSearchRunRequest, (r) =>
    search(r, (q) => runtime.engine.run(q)),
  );
  register(CONTEXT_CHANNELS.DERIVE, validateSearchDeriveRequest, (r) =>
    search(r, (q) => runtime.engine.derive(q)),
  );
  register(CONTEXT_CHANNELS.CANCEL, validateSearchCancelRequest, (r) => runtime.engine.cancel(r));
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
  const noPayload = (value: unknown): ValidationResult<null> =>
    value === null
      ? { ok: true, value: null }
      : { ok: false, message: 'Geçersiz önbellek isteği.' };
  register(CONTEXT_CHANNELS.CACHE_STATS, noPayload, () => ({
    ok: true,
    data: runtime.engine.getCacheStats(),
  }));
  register(CONTEXT_CHANNELS.CACHE_CLEAR, noPayload, () => {
    if (active.size) return failure('CONFLICT', 'Etkin aramalar sırasında önbellek temizlenemez.');
    runtime.engine.clearCache();
    return { ok: true, data: runtime.engine.getCacheStats() };
  });
  return () => {
    disposed = true;
    for (const channel of channels) ipc.removeHandler(channel);
    active.clear();
    runtime.dispose();
  };
}
