import { NO_SITE_PREFERENCES } from '../src/shared/site-preferences';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { HistoryStore, HISTORY_LIMIT } from '../src/main/context-integration/history-store';
import { NotebookStore } from '../src/main/context-integration/notebook-store';
import {
  boundedProviderFetch,
  configuredSearxngOrigin,
  createContextRuntime,
} from '../src/main/context-integration/runtime';
import { registerContextIpc } from '../src/main/context-integration/ipc';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import { CONTEXT_CHANNELS } from '../src/shared/context-ipc';
import type { ContextMap } from '../src/shared/context-contracts';
import type { TabManager } from '../src/main/browser/tab-manager';
import { createContextClient } from '../src/renderer/src/context/context-client';

const tabId = 'tab_12345678-1234-1234-1234-123456789012';
async function getMap(): Promise<ContextMap> {
  const engine = createDeterministicTestEngine();
  const result = await engine.run({ tabId, requestId: 'request_1', query: 'Jaguar' });
  if (!result.ok) throw new Error(result.error.code);
  return result.data;
}
describe('Native context integration', () => {
  it('stores bound history, reopens a real SQLite file, rejects unknown IDs and evicts older rows', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'context-history-test-'));
    const filename = path.join(dir, 'history.sqlite');
    try {
      const original = await getMap();
      const db = new HistoryStore(filename);
      for (let i = 0; i <= HISTORY_LIMIT; i++) db.save({ ...original, id: 'map_' + i });
      db.close();
      const reopened = new HistoryStore(filename);
      try {
        expect(reopened.list()).toHaveLength(HISTORY_LIMIT);
        expect(reopened.get('map_0')).toBeNull();
        expect(reopened.get('map_40')?.query).toBe(original.query);
        expect(reopened.get("x' OR 1=1")).toBeNull();
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not use fixtures or consume quota without an explicitly configured provider', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'context-runtime-test-'));
    const runtime = createContextRuntime(dir, {});
    try {
      const quota = runtime.engine.getQuotaStatus();
      expect(
        await runtime.engine.run({ tabId, requestId: 'request_1', query: 'Jaguar' }),
      ).toMatchObject({ ok: false, error: { code: 'UNAVAILABLE' } });
      expect(runtime.engine.getQuotaStatus()).toEqual(quota);
      expect(runtime.history?.list()).toEqual([]);
    } finally {
      runtime.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('restricts configured SearXNG origins', () => {
    expect(configuredSearxngOrigin('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
    expect(configuredSearxngOrigin('https://search.example')).toBe('https://search.example');
    for (const origin of [
      'http://search.example',
      'https://user:pass@search.example',
      'https://search.example/a',
      'file:///tmp/file',
      'https://search.example/?k=v',
    ])
      expect(configuredSearxngOrigin(origin)).toBeUndefined();
  });
  it('disallows redirects and limits provider bodies before parsing', async () => {
    const mock = vi.fn(() => Promise.resolve(new Response('x'.repeat(2 * 1024 * 1024 + 1))));
    await expect(boundedProviderFetch(mock)('https://search.example')).rejects.toThrow(
      'size limit',
    );
    expect(mock).toHaveBeenCalledWith(
      'https://search.example',
      expect.objectContaining({ redirect: 'error', credentials: 'omit' }),
    );
  });
  it('deletes one stored map or the whole history', async () => {
    const map = await getMap();
    const db = new HistoryStore(':memory:');
    db.save(map);
    db.save({ ...map, id: 'map_second' });
    db.remove(map.id);
    expect(db.list().map((item) => item.id)).toEqual(['map_second']);
    db.remove(null);
    expect(db.list()).toEqual([]);
    db.close();
  });
  it('authorizes only approved frame / typed payloads / existing tab and disposes all IPC', async () => {
    const engine = createDeterministicTestEngine();
    const map = await getMap();
    const handlers = new Map<string, (evt: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
    const manager = {
      getState: () => ({ tabs: [{ id: tabId }], activeTabId: tabId }),
    } as unknown as TabManager;
    const saved: ContextMap[] = [];
    const notebook = new NotebookStore(':memory:');
    const remove = vi.fn();
    const forgetAnswers = vi.fn(() => Promise.resolve(false));
    const allowedRendererUrl = 'file:///app/index.html';
    const dispose = registerContextIpc(
      {
        handle: (channel, handler) => {
          handlers.set(channel, handler);
        },
        removeHandler: (channel) => {
          handlers.delete(channel);
        },
      },
      manager,
      { expectedSenderId: 1, allowedRendererUrl },
      {
        engine,
        history: {
          save: (m: ContextMap) => saved.push(m),
          list: () => [map],
          remove,
        } as unknown as HistoryStore,
        notebook,
        answers: vi.fn(),
        forgetAnswers,
        answersStatus: () => Promise.resolve({ state: 'no-model' }),
        summary: vi.fn(),
        relevance: vi.fn(),
        ask: vi.fn(),
        compare: vi.fn(),
        sites: { get: () => NO_SITE_PREFERENCES, set: () => NO_SITE_PREFERENCES },
        dispose: () => engine.cancelAll(),
      },
    );
    const event = (id = 1, url = allowedRendererUrl, parent: unknown = null) =>
      ({ sender: { id }, senderFrame: { url, parent } }) as unknown as IpcMainInvokeEvent;
    const run = handlers.get(CONTEXT_CHANNELS.RUN)!;
    const req = { tabId, requestId: 'request_2', query: 'Jaguar' };
    for (const sender of [
      event(2),
      event(1, 'https://example.com'),
      event(1, allowedRendererUrl, {}),
    ])
      expect(await run(sender, req)).toMatchObject({ ok: false, error: { code: 'DENIED' } });
    expect(await run(event(), { ...req, arbitraryUrl: 'https://example.com' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
    expect(await run(event(), { ...req, tabId: 'missing_tab' })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(await run(event(), req)).toMatchObject({ ok: true });
    expect(saved).toHaveLength(1);
    expect(await handlers.get(CONTEXT_CHANNELS.HISTORY_LIST)!(event(), null)).toMatchObject({
      ok: true,
      data: [map],
    });
    const status = handlers.get(CONTEXT_CHANNELS.ANSWERS_STATUS)!;
    expect(await status(event(), null)).toEqual({ ok: true, data: { state: 'no-model' } });
    expect(await status(event(2), null)).toMatchObject({ error: { code: 'DENIED' } });
    const erase = handlers.get(CONTEXT_CHANNELS.HISTORY_DELETE)!;
    expect(await erase(event(2), { mapId: null })).toMatchObject({ ok: false });
    expect(await erase(event(), {})).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(await erase(event(), { mapId: 'map_missing' })).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
    expect(remove).not.toHaveBeenCalled();
    const kept = saved[0]!;
    expect(await erase(event(), { mapId: kept.id })).toEqual({
      ok: true,
      data: { answersDeleted: false },
    });
    expect(remove).toHaveBeenCalledWith(kept.id);
    expect(forgetAnswers).toHaveBeenCalledWith(expect.objectContaining({ id: kept.id }));
    expect(await engine.getMap(kept.id)).toBeNull();
    expect(engine.getCacheStats().entries).toBe(0);
    const keep = handlers.get(CONTEXT_CHANNELS.NOTEBOOK_ADD)!;
    const again = (await run(event(), { ...req, requestId: 'request_4' })) as { data: ContextMap };
    const source = again.data.results[0]!;
    const finding = {
      mapId: again.data.id,
      title: 'Soru?',
      text: 'Yanıt.',
      passages: [{ sourceId: source.id, text: 'Alıntı.' }],
    };
    expect(await keep(event(2), finding)).toMatchObject({ error: { code: 'DENIED' } });
    expect(await keep(event(), { ...finding, url: 'https://x.example' })).toMatchObject({
      error: { code: 'INVALID_INPUT' },
    });
    expect(
      await keep(event(), { ...finding, passages: [{ sourceId: 'no_such', text: 'a' }] }),
    ).toMatchObject({ error: { code: 'NOT_FOUND' } });
    // The address comes from the stored map, not from the interface.
    expect(await keep(event(), finding)).toMatchObject({
      ok: true,
      data: [{ topic: 'Jaguar', title: 'Soru?', quotes: [{ url: source.url, text: 'Alıntı.' }] }],
    });
    const pending = run(event(), { ...req, requestId: 'request_3' });
    expect(await erase(event(), { mapId: null })).toMatchObject({ error: { code: 'CONFLICT' } });
    await pending;
    expect(await erase(event(), { mapId: null })).toMatchObject({ ok: true });
    expect(remove).toHaveBeenLastCalledWith(null);
    expect(notebook.list()).toHaveLength(1);
    notebook.close();
    dispose();
    expect(handlers.size).toBe(0);
    expect(await run(event(), req)).toMatchObject({ ok: false, error: { code: 'DENIED' } });
  });
  it('projects validated persisted maps and rejects oversized or corrupted history payloads', async () => {
    const map = await getMap();
    const client = createContextClient({
      history: { list: () => Promise.resolve({ ok: true, data: [map] }) },
    });
    expect(await client.listHistory?.()).toMatchObject({ ok: true, data: [{ id: map.id }] });
    const corrupt = createContextClient({
      history: {
        list: () => Promise.resolve({ ok: true, data: Array(41).fill(map) as ContextMap[] }),
      },
    });
    expect(await corrupt.listHistory?.()).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
  });
});
