import { describe, expect, it, vi } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import {
  type ContextMap,
  type CrossLinksPage,
  type Outcome,
  type ConnectionTestResult,
} from '../src/shared/context-contracts';
import { createContextClient } from '../src/renderer/src/context/context-client';
import {
  CrossLinkPager,
  CROSS_LINK_PAGE_SIZE,
  isValidCacheSnapshot,
  ProviderProbe,
} from '../src/renderer/src/context/research-utilities';
import {
  ContextWorkspaceController,
  MAX_RECENT_MAPS,
} from '../src/renderer/src/context/workspace-controller';

const TAB = 'tab_11111111-2222-3333-4444-555555555555';

function get<T>(result: Outcome<T>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.data;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function page(mapId: string, nextCursor: string | null, node = 'node_1'): Outcome<CrossLinksPage> {
  return {
    ok: true,
    data: {
      items: [
        {
          sourceMapId: mapId,
          sourceNodeId: node,
          targetMapId: 'map_target',
          targetNodeId: 'node_target',
          similarity: 0.91,
        },
      ],
      nextCursor,
    },
  };
}
function connection(providerId: ConnectionTestResult['providerId']): Outcome<ConnectionTestResult> {
  return {
    ok: true,
    data: {
      providerId,
      status: 'ok',
      configured: true,
      latencyMs: 2,
      fallbackSupported: true,
      fallbackMode: 'tfidf',
    },
  };
}
const quiet = () => {};

describe('R04 cross-link pagination', () => {
  it('uses the real engine cursor, keeps prior pages without new requests, and refreshes', async () => {
    const engine = createDeterministicTestEngine();
    const root = get(await engine.run({ tabId: TAB, requestId: 'req_r04', query: 'Jaguar' }));
    const related = get(
      await engine.run({ tabId: TAB, requestId: 'req_r04_2', query: 'Jaguar otomobil' }),
    );
    expect(root.id).not.toBe(related.id);
    // One independent identical-map record guarantees a multi-page engine response.
    engine.registerMap({ ...root, id: 'map_independent' });
    const transport = vi.fn(engine.crossLinks.bind(engine));
    const pager = new CrossLinkPager(
      createContextClient({ history: { crossLinks: transport } }),
      quiet,
    );
    pager.select(root.id);
    await pager.refresh();
    expect(pager.getState()).toMatchObject({
      status: 'ready',
      pageNumber: 1,
      canNext: true,
      canPrevious: false,
    });
    const first = pager.getState().page;
    expect(first?.items).toHaveLength(CROSS_LINK_PAGE_SIZE);
    const cursor = first?.nextCursor;
    await pager.next();
    expect(transport).toHaveBeenLastCalledWith({
      mapId: root.id,
      cursor,
      limit: CROSS_LINK_PAGE_SIZE,
    });
    expect(pager.getState().pageNumber).toBe(2);
    pager.previous();
    expect(pager.getState().page).toEqual(first);
    await pager.next();
    expect(transport).toHaveBeenCalledTimes(2);
    await pager.refresh();
    expect(pager.getState()).toMatchObject({ pageNumber: 1, canPrevious: false });
    expect(transport).toHaveBeenLastCalledWith({ mapId: root.id, limit: CROSS_LINK_PAGE_SIZE });
  });

  it('ignores an old response after selecting a different map', async () => {
    const old = deferred<Outcome<CrossLinksPage>>();
    const crossLinks = vi.fn((request: { mapId: string }) =>
      request.mapId === 'map_old' ? old.promise : Promise.resolve(page(request.mapId, null)),
    );
    const pager = new CrossLinkPager(createContextClient({ history: { crossLinks } }), quiet);
    pager.select('map_old');
    const request = pager.refresh();
    pager.select('map_new');
    await pager.refresh();
    old.resolve(page('map_old', null));
    await request;
    expect(pager.getState()).toMatchObject({
      mapId: 'map_new',
      page: { items: [{ sourceMapId: 'map_new' }] },
    });
  });

  it('blocks duplicate requests and suppresses replies after disposal', async () => {
    const response = deferred<Outcome<CrossLinksPage>>();
    const crossLinks = vi.fn(() => response.promise);
    const changed = vi.fn();
    const pager = new CrossLinkPager(createContextClient({ history: { crossLinks } }), changed);
    pager.select('map_root');
    const pending = pager.refresh();
    await pager.refresh();
    await pager.next();
    expect(crossLinks).toHaveBeenCalledTimes(1);
    pager.dispose();
    const count = changed.mock.calls.length;
    response.resolve(page('map_root', null));
    await pending;
    expect(changed).toHaveBeenCalledTimes(count);
  });

  it('rejects malformed and duplicate cross-link results in the client', async () => {
    const first = get(page('map_root', 'cursor_1'));
    const crossLinks = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { ...first, items: [...first.items, ...first.items] },
      })
      .mockResolvedValueOnce({ ok: true, data: { ...first, items: [], nextCursor: 'cursor_2' } })
      .mockResolvedValueOnce({ ok: true, data: first });
    const client = createContextClient({ history: { crossLinks } });
    expect(await client.crossLinks({ mapId: 'map_root' })).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
    expect(await client.crossLinks({ mapId: 'map_root' })).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
    expect(await client.crossLinks({ mapId: 'map_root', cursor: 'cursor_1' })).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
  });

  it('detects a multi-page cursor loop and retains the last valid page', async () => {
    const crossLinks = vi
      .fn()
      .mockResolvedValueOnce(page('map_root', 'cursor_1'))
      .mockResolvedValueOnce(page('map_root', 'cursor_2', 'node_2'))
      .mockResolvedValueOnce(page('map_root', 'cursor_1', 'node_3'));
    const pager = new CrossLinkPager(createContextClient({ history: { crossLinks } }), quiet);
    pager.select('map_root');
    await pager.refresh();
    await pager.next();
    await pager.next();
    expect(pager.getState()).toMatchObject({
      status: 'error',
      pageNumber: 2,
      page: { items: [{ sourceNodeId: 'node_2' }] },
    });
    pager.previous();
    expect(pager.getState()).toMatchObject({ status: 'ready', pageNumber: 1 });
  });

  it('handles missing bridge and engine failures without exposing raw provider messages', async () => {
    const pager = new CrossLinkPager(createContextClient(), quiet);
    pager.select('map_root');
    await pager.refresh();
    expect(pager.getState()).toMatchObject({ status: 'error', pageNumber: 0 });
    const failing = new CrossLinkPager(
      createContextClient({
        history: {
          crossLinks: () =>
            Promise.resolve({
              ok: false,
              error: {
                code: 'TIMEOUT',
                traceId: 'test_trace',
                retryable: true,
                message: 'secret token',
              },
            }),
        },
      }),
      quiet,
    );
    failing.select('map_root');
    await failing.refresh();
    expect(failing.getState().error).not.toContain('secret');
  });
});

describe('R04 research history', () => {
  it('reopens a validated map and selected node with no new search call', async () => {
    const engine = createDeterministicTestEngine();
    const run = vi.fn(engine.run.bind(engine));
    const workspace = new ContextWorkspaceController(
      createContextClient({ search: { run } }),
      true,
      quiet,
    );
    workspace.syncTabs({ tabs: [{ id: TAB }], activeTabId: TAB });
    workspace.setQuery('Jaguar');
    await workspace.run();
    const map = workspace.getRecentMaps()[0]!;
    workspace.setQuery('Python');
    await workspace.run();
    const targetNode = map.nodes[0]!;
    expect(workspace.reopenRecentMap(map.id, targetNode.id)).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    expect(workspace.getState()).toMatchObject({
      query: 'Jaguar',
      selectedNodeId: targetNode.id,
      search: { status: 'success', map: { id: map.id } },
    });
    expect(workspace.reopenRecentMap(map.id, 'node_invalid')).toBe(false);
    expect(workspace.reopenRecentMap('map_unknown')).toBe(false);
    workspace.dispose();
    expect(workspace.getRecentMaps()).toEqual([]);
  });

  it('deduplicates and bounds recent maps, and refuses restore during another search', async () => {
    const engine = createDeterministicTestEngine();
    const sample = get(await engine.run({ tabId: TAB, requestId: 'req_sample', query: 'Jaguar' }));
    let seq = 0;
    const pending = deferred<Outcome<ContextMap>>();
    const run = vi.fn((request: { query: string }) =>
      request.query === 'slow'
        ? pending.promise
        : Promise.resolve<Outcome<ContextMap>>({
            ok: true,
            data: {
              ...sample,
              id: request.query === 'repeat' ? 'map_repeat' : `map_${++seq}`,
              query: request.query,
            },
          }),
    );
    const workspace = new ContextWorkspaceController(
      createContextClient({ search: { run } }),
      true,
      quiet,
    );
    workspace.syncTabs({ tabs: [{ id: TAB }], activeTabId: TAB });
    workspace.setQuery('repeat');
    await workspace.run();
    await workspace.run();
    expect(workspace.getRecentMaps()).toHaveLength(1);
    for (let i = 0; i < MAX_RECENT_MAPS + 2; i++) {
      workspace.setQuery(`Query ${i}`);
      await workspace.run();
    }
    expect(workspace.getRecentMaps()).toHaveLength(MAX_RECENT_MAPS);
    expect(workspace.getRecentMaps().some((map) => map.id === 'map_repeat')).toBe(false);
    const current = workspace.getRecentMaps()[0]!;
    workspace.setQuery('slow');
    const request = workspace.run();
    expect(workspace.reopenRecentMap(current.id)).toBe(false);
    pending.resolve({ ok: true, data: { ...sample, id: 'map_slow', query: 'slow' } });
    await request;
    expect(workspace.getRecentMaps()[0]?.id).toBe('map_slow');
  });
});

describe('R04 engine settings', () => {
  it('tests only on explicit action and reflects real fixture statuses and quota', async () => {
    const engine = createDeterministicTestEngine({ dailyLimit: 4 });
    await engine.run({ tabId: TAB, requestId: 'req_quota', query: 'Jaguar' });
    const testConnection = vi.fn(engine.testConnection.bind(engine));
    const probe = new ProviderProbe(createContextClient({ settings: { testConnection } }), quiet);
    expect(testConnection).not.toHaveBeenCalled();
    await probe.test('brave');
    expect(probe.getState()).toMatchObject({
      status: 'ready',
      result: {
        status: 'ok',
        configured: true,
        quota: { dailyLimit: 4, usedToday: 1, remainingToday: 3 },
      },
    });
    await probe.test('ollama');
    expect(probe.getState()).toMatchObject({
      status: 'ready',
      result: { status: 'unavailable', configured: false, fallbackMode: 'tfidf' },
    });
  });
  it('enforces single flight and avoids late UI writes after disposal', async () => {
    const result = deferred<Outcome<ConnectionTestResult>>();
    const testConnection = vi.fn(() => result.promise);
    const changed = vi.fn();
    const probe = new ProviderProbe(createContextClient({ settings: { testConnection } }), changed);
    const request = probe.test('brave');
    await probe.test('ollama');
    expect(testConnection).toHaveBeenCalledTimes(1);
    probe.dispose();
    result.resolve(connection('brave'));
    await request;
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it('reports missing connection and validates actual cache metrics', async () => {
    const probe = new ProviderProbe(createContextClient(), quiet);
    await probe.test('tfidf');
    expect(probe.getState()).toMatchObject({ status: 'error', error: { code: 'UNAVAILABLE' } });
    const engine = createDeterministicTestEngine();
    await engine.run({ tabId: TAB, requestId: 'req_cache_1', query: 'Jaguar' });
    await engine.run({ tabId: TAB, requestId: 'req_cache_2', query: 'Jaguar' });
    const stats = engine.getCacheStats();
    expect(stats.hitRate).toBe(0.5);
    expect(isValidCacheSnapshot(stats)).toBe(true);
    expect(isValidCacheSnapshot({ ...stats, hitRate: 1 })).toBe(false);
    expect(isValidCacheSnapshot({ ...stats, entries: -1 })).toBe(false);
    expect(isValidCacheSnapshot({ ...stats, oldestEntryAt: null })).toBe(false);
  });
});
