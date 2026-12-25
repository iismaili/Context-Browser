import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import type { ContextMap, Outcome, SearchCancelAck } from '../src/shared/context-contracts';
import {
  createContextClient,
  RENDERER_DEADLINES_MS,
  type ContextRendererBridge,
} from '../src/renderer/src/context/context-client';
import { ContextSearchSession } from '../src/renderer/src/context/search-session';
import { filterNodes, filterSources } from '../src/renderer/src/context/map-model';
import {
  clampViewport,
  clampPosition,
  zoomNetwork,
  HOME_VIEW,
  MAX_NETWORK_ZOOM,
  MIN_NETWORK_ZOOM,
} from '../src/renderer/src/context/network-model';

const TAB = 'tab_r05_review';
const request = { tabId: TAB, requestId: 'req_r05_review', query: 'Jaguar' };
const get = <T>(result: Outcome<T>): T => {
  if (!result.ok) throw new Error(result.error.code);
  return result.data;
};
function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function fixture(): Promise<ContextMap> {
  return get(await createDeterministicTestEngine().run(request));
}

afterEach(() => vi.useRealTimers());

describe('R05 renderer IPC hardening', () => {
  it('projects permitted map fields, normalizes unsafe control characters and owns nested copies', async () => {
    const map = await fixture();
    const node = map.nodes[0]!;
    const source = map.results[0]!;
    const payload = {
      ...map,
      extraSecret: 'not-retained',
      name: 'unused renderer field',
      tags: ['unused'],
      nodes: [
        {
          ...node,
          description: 'safe\u202e text',
          extraSecret: 'node secret',
          position: { x: Infinity, y: NaN },
        },
        ...map.nodes.slice(1),
      ],
      results: [
        { ...source, title: '<img src=x onerror=alert(1)>\u202e', extraSecret: 'source secret' },
        ...map.results.slice(1),
      ],
    };
    const client = createContextClient({
      search: { run: () => Promise.resolve({ ok: true, data: payload }) },
    });
    const received = get(await client.run(request));
    expect(received).not.toHaveProperty('extraSecret');
    expect(received).not.toHaveProperty('tags');
    expect(received.nodes[0]).not.toHaveProperty('position');
    expect(received.nodes[0]?.description).toBe('safe text');
    expect(received.results[0]?.title).toBe('<img src=x onerror=alert(1)>');
    expect(received.results[0]).not.toHaveProperty('extraSecret');
    payload.results[0]!.title = 'mutated after response';
    payload.nodes[0]!.resultIds.pop();
    expect(received.results[0]?.title).toBe('<img src=x onerror=alert(1)>');
    expect(received.nodes[0]?.resultIds.length).toBeGreaterThan(payload.nodes[0]!.resultIds.length);
  });

  it('rejects a mismatched root or fabricated parent scope but accepts the engine case-folded cache key', async () => {
    const map = await fixture();
    const run = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { ...map, query: 'unrelated' } })
      .mockResolvedValueOnce({
        ok: true,
        data: { ...map, parentMapId: 'map_other', parentNodeId: 'node_other' },
      })
      .mockResolvedValueOnce({ ok: true, data: { ...map, cached: true } });
    const client = createContextClient({ search: { run } });
    expect(await client.run(request)).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(await client.run(request)).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(await client.run({ ...request, query: 'jaguar' })).toMatchObject({
      ok: true,
      data: { id: map.id, cached: true },
    });
  });

  it('rejects a child reusing its parent ID and invalid source URL schemes', async () => {
    const map = await fixture();
    const derive = vi.fn().mockResolvedValue({
      ok: true,
      data: { ...map, parentMapId: map.id, parentNodeId: map.nodes[0]!.id },
    });
    expect(
      await createContextClient({ search: { derive } }).derive({
        tabId: TAB,
        requestId: 'req_r05_derive',
        mapId: map.id,
        nodeId: map.nodes[0]!.id,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    for (const url of [
      'data:text/html,unsafe',
      'file:///etc/passwd',
      'https://user:pass@example.org/',
      'javascript:alert(1)',
    ]) {
      const candidate = { ...map, results: [{ ...map.results[0]!, url }, ...map.results.slice(1)] };
      const client = createContextClient({
        search: { run: () => Promise.resolve({ ok: true, data: candidate }) },
      });
      expect(await client.run(request)).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    }
  });

  it('projects links, quota and cancel acknowledgements without retaining extra nested data', async () => {
    const crossLinks = vi.fn().mockResolvedValue({
      ok: true,
      debug: 'outer secret',
      data: {
        items: [
          {
            sourceMapId: 'map_one',
            sourceNodeId: 'node_one',
            targetMapId: 'map_two',
            targetNodeId: 'node_two',
            similarity: 0.91,
            secret: 'not retained',
          },
        ],
        nextCursor: null,
        secret: 'not retained',
      },
    });
    const testConnection = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        providerId: 'brave',
        status: 'ok',
        configured: true,
        latencyMs: 12,
        fallbackSupported: true,
        fallbackMode: 'tfidf',
        secret: 'not retained',
        quota: {
          dailyLimit: 5,
          usedToday: 2,
          remainingToday: 3,
          resetAtUtc: '2026-12-26T00:00:00Z',
          secret: 'not retained',
        },
      },
    });
    const cancel = vi.fn().mockResolvedValue({
      ok: true,
      data: { tabId: TAB, requestId: request.requestId, cancelled: true, secret: 'not retained' },
    });
    const client = createContextClient({
      history: { crossLinks },
      settings: { testConnection },
      search: { cancel },
    });
    const values = await Promise.all([
      client.crossLinks({ mapId: 'map_one' }),
      client.testConnection({ providerId: 'brave' }),
      client.cancel({ tabId: TAB, requestId: request.requestId }),
    ]);
    expect(values.every((value) => value.ok)).toBe(true);
    expect(JSON.stringify(values)).not.toContain('secret');
  });

  it('treats a malformed bridge method as unavailable instead of throwing', async () => {
    const broken = { search: { run: 17 } } as unknown as ContextRendererBridge;
    expect(await createContextClient(broken).run(request)).toMatchObject({
      ok: false,
      error: { code: 'UNAVAILABLE' },
    });
  });

  it('clears the watchdog for completed calls and times out hung cross-links and provider tests', async () => {
    const map = await fixture();
    vi.useFakeTimers();
    const history = pending<Outcome<never>>();
    const settings = pending<Outcome<never>>();
    const client = createContextClient({
      search: { run: () => Promise.resolve({ ok: true, data: map }) },
      history: { crossLinks: () => history.promise },
      settings: { testConnection: () => settings.promise },
    });
    expect((await client.run(request)).ok).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const h = client.crossLinks({ mapId: map.id });
    const p = client.testConnection({ providerId: 'brave' });
    await vi.advanceTimersByTimeAsync(RENDERER_DEADLINES_MS.history);
    expect(await h).toMatchObject({ ok: false, error: { code: 'TIMEOUT', retryable: true } });
    await vi.advanceTimersByTimeAsync(
      RENDERER_DEADLINES_MS.provider - RENDERER_DEADLINES_MS.history,
    );
    expect(await p).toMatchObject({ ok: false, error: { code: 'TIMEOUT', retryable: true } });
    expect(vi.getTimerCount()).toBe(0);
    history.reject(new Error('late transport failure'));
    settings.reject(new Error('late provider failure'));
    await Promise.resolve();
  });

  it('requests scoped cancellation after a hung search deadline and ignores the late result', async () => {
    const map = await fixture();
    vi.useFakeTimers();
    const slow = pending<Outcome<ContextMap>>();
    const cancel = vi.fn(
      (scope: { tabId: string; requestId: string }): Promise<Outcome<SearchCancelAck>> =>
        Promise.resolve({ ok: true, data: { ...scope, cancelled: true } }),
    );
    const session = new ContextSearchSession(
      TAB,
      createContextClient({ search: { run: () => slow.promise, cancel } }),
    );
    const run = session.run('Jaguar');
    const loading = session.getState();
    expect(loading.status).toBe('loading');
    await vi.advanceTimersByTimeAsync(RENDERER_DEADLINES_MS.search);
    await run;
    expect(session.getState()).toMatchObject({
      status: 'error',
      error: { code: 'TIMEOUT', retryable: true },
    });
    expect(cancel).toHaveBeenCalledExactlyOnceWith({
      tabId: TAB,
      requestId: loading.status === 'loading' ? loading.requestId : '',
    });
    slow.resolve({ ok: true, data: map });
    await Promise.resolve();
    expect(session.getState().status).toBe('error');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('unblocks a hung cancellation without allowing its original search reply to restore state', async () => {
    const map = await fixture();
    vi.useFakeTimers();
    const search = pending<Outcome<ContextMap>>();
    const cancel = pending<Outcome<SearchCancelAck>>();
    const session = new ContextSearchSession(
      TAB,
      createContextClient({ search: { run: () => search.promise, cancel: () => cancel.promise } }),
    );
    const run = session.run('Jaguar');
    const cancelling = session.cancel();
    await vi.advanceTimersByTimeAsync(RENDERER_DEADLINES_MS.cancel);
    await cancelling;
    expect(session.getState()).toMatchObject({ status: 'error', error: { code: 'TIMEOUT' } });
    search.resolve({ ok: true, data: map });
    await run;
    expect(session.getState().status).toBe('error');
  });
});

describe('R05 rendering resilience', () => {
  it('caches normalized text without stale results after accidental map mutation', async () => {
    const map = await fixture();
    const source = map.results[0]!;
    const node = map.nodes[0]!;
    source.title = 'İstanbul benzersiz kaynak';
    node.label = 'İstanbul benzersiz bağlam';
    expect(filterSources(map, null, 'istanbul benzersiz kaynak')).toContain(source);
    expect(filterNodes(map, 'istanbul benzersiz baglam')).toContain(node);
    source.title = 'Yeni eşsiz başlık';
    node.label = 'Yeni eşsiz kavram';
    expect(filterSources(map, null, 'istanbul benzersiz kaynak')).not.toContain(source);
    expect(filterNodes(map, 'istanbul benzersiz baglam')).not.toContain(node);
    expect(filterSources(map, null, 'yeni essiz baslik')).toContain(source);
    expect(filterNodes(map, 'yeni essiz kavram')).toContain(node);
    expect(filterSources(map, null, '')).toHaveLength(map.results.length);
    expect(filterNodes(map, '')).toHaveLength(map.nodes.length);
  });

  it('keeps malformed viewport and position numbers finite and within graph bounds', () => {
    const view = clampViewport({ x: Infinity, y: NaN, zoom: NaN });
    expect(Object.values(view).every(Number.isFinite)).toBe(true);
    expect(view.zoom).toBeGreaterThanOrEqual(MIN_NETWORK_ZOOM);
    expect(view.zoom).toBeLessThanOrEqual(MAX_NETWORK_ZOOM);
    const zoomed = zoomNetwork(HOME_VIEW, NaN, { x: NaN, y: Infinity });
    expect(Object.values(zoomed).every(Number.isFinite)).toBe(true);
    expect(Object.values(clampPosition(NaN, Infinity)).every(Number.isFinite)).toBe(true);
  });
});
