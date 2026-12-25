import { describe, expect, it, vi } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import {
  ContextSearchSession,
  createContextClient,
  type ContextRendererBridge,
  type SearchState,
} from '../src/renderer/src/context';
import type {
  ContextMap,
  Outcome,
  SearchCancelRequest,
  SearchRunRequest,
} from '../src/shared/context-contracts';

const TAB = 'tab_11111111-2222-3333-4444-555555555555';

function request(query: string, requestId = 'req_renderer_1'): SearchRunRequest {
  return { tabId: TAB, requestId, query };
}

function fixture(options?: Parameters<typeof createDeterministicTestEngine>[0]) {
  const engine = createDeterministicTestEngine(options);
  const bridge: ContextRendererBridge = {
    search: {
      run: engine.run.bind(engine),
      derive: engine.derive.bind(engine),
      cancel: engine.cancel.bind(engine),
    },
    history: { crossLinks: engine.crossLinks.bind(engine) },
    settings: { testConnection: engine.testConnection.bind(engine) },
  };
  return { engine, client: createContextClient(bridge), bridge };
}

function getData<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) {
    throw new Error(outcome.error.code);
  }
  return outcome.data;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('Renderer context client (Phase 2 handoff)', () => {
  it('P02: normalizes a valid query and rejects invalid input before IPC', async () => {
    const { engine } = fixture();
    const run = vi.fn(engine.run.bind(engine));
    const client = createContextClient({ search: { run } });
    const result = getData(await client.run(request('  Jaguar   nedir  ')));

    expect(result.query).toBe('Jaguar nedir');
    expect(run).toHaveBeenCalledExactlyOnceWith(request('Jaguar nedir'));
    expect(await client.run(request('   '))).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
    expect(await client.run(request('x'.repeat(501)))).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('P04: returns 20 sources and 5–8 context nodes without real search API calls', async () => {
    const { client } = fixture();
    const map = getData(await client.run(request('Jaguar')));
    expect(map.results).toHaveLength(20);
    expect(map.nodes.length).toBeGreaterThanOrEqual(5);
    expect(map.nodes.length).toBeLessThanOrEqual(8);
    expect(new Set(map.nodes.flatMap((node) => node.resultIds))).toEqual(
      new Set(map.results.map((result) => result.id)),
    );
    expect(map.mode).toBe('tfidf');
  });

  it.each([
    ['__empty__', 0],
    ['__single__', 1],
    ['__few__', 3],
  ])('P04: handles %s without inventing extra results or nodes', async (query, count) => {
    const { client } = fixture();
    const map = getData(await client.run(request(query)));
    expect(map.results).toHaveLength(count);
    expect(map.nodes).toHaveLength(count);
  });

  it('P06: derives a map linked to its parent node', async () => {
    const { client } = fixture();
    const root = getData(await client.run(request('Jaguar')));
    const node = root.nodes[0];
    expect(node).toBeDefined();
    if (!node) throw new Error('Missing fixture node');

    const child = getData(
      await client.derive({
        tabId: TAB,
        requestId: 'req_derive',
        mapId: root.id,
        nodeId: node.id,
      }),
    );
    expect(child.parentMapId).toBe(root.id);
    expect(child.parentNodeId).toBe(node.id);
    expect(child.query).toBe(node.subquery);
  });

  it.each([
    ['__error_rate_limit__', 'RATE_LIMIT', true],
    ['__error_auth__', 'PROVIDER_AUTH', false],
    ['__error_timeout__', 'TIMEOUT', true],
    ['__error_offline__', 'OFFLINE', true],
  ])('P12: preserves %s error code and retry status', async (query, code, retryable) => {
    const { client } = fixture();
    const result = await client.run(request(query));
    expect(result).toMatchObject({
      ok: false,
      error: { code, retryable },
    });
    if (result.ok) throw new Error('Expected failure');
    expect(typeof result.error.traceId).toBe('string');
  });

  it('P09: reports ≥35% fixture cache hits and connection quota without a network request', async () => {
    const { engine, client } = fixture();
    const queries = ['Jaguar', 'Jaguar', 'Java', 'Java', 'Jaguar'];
    for (const [index, query] of queries.entries()) {
      const map = getData(await client.run(request(query, `req_cache_${index}`)));
      if (index === 1 || index === 3 || index === 4) {
        expect(map.cached).toBe(true);
      }
    }

    expect(engine.getCacheStats().hitRate).toBeGreaterThanOrEqual(0.35);
    const result = getData(await client.testConnection({ providerId: 'brave' }));
    expect(result.status).toBe('ok');
    expect(result.quota?.usedToday).toBe(2);
    expect(result.quota?.remainingToday).toBe(498);
  });

  it('P08: accepts safe cross-link pages and rejects invalid pagination', async () => {
    const { client } = fixture();
    const map = getData(await client.run(request('Jaguar')));
    expect(getData(await client.crossLinks({ mapId: map.id, limit: 10 }))).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(await client.crossLinks({ mapId: map.id, limit: 101 })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
  });

  it('P08: preserves cross-link similarity and excludes a direct child map', async () => {
    const { engine, client } = fixture();
    const root = getData(await client.run(request('__single__')));
    const node = root.nodes[0];
    if (!node) throw new Error('Missing fixture node');
    engine.registerMap({ ...root, id: 'map_independent' });
    engine.registerMap({
      ...root,
      id: 'map_child',
      parentMapId: root.id,
      parentNodeId: node.id,
    });
    const page = getData(await client.crossLinks({ mapId: root.id, limit: 1 }));
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      sourceMapId: root.id,
      targetMapId: 'map_independent',
    });
    expect(page.items[0]?.similarity).toBeGreaterThanOrEqual(0.75);
  });

  it('rejects malformed cross-link or mismatched connection responses', async () => {
    const { client } = fixture();
    const map = getData(await client.run(request('Jaguar')));
    const crossLinks = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            sourceMapId: map.id,
            sourceNodeId: 'node_source',
            targetMapId: 'map_target',
            targetNodeId: 'node_target',
            similarity: 0.2,
          },
        ],
        nextCursor: null,
      },
    });
    const testConnection = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        providerId: 'ollama',
        status: 'ok',
        latencyMs: 5,
        configured: true,
        fallbackMode: 'tfidf',
        fallbackSupported: true,
      },
    });
    const malformedClient = createContextClient({
      history: { crossLinks },
      settings: { testConnection },
    });
    expect(await malformedClient.crossLinks({ mapId: map.id })).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
    expect(await malformedClient.testConnection({ providerId: 'brave' })).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
  });

  it('reports an absent bridge or transport rejection without leaking exception secrets', async () => {
    expect(await createContextClient().run(request('Jaguar'))).toMatchObject({
      ok: false,
      error: { code: 'UNAVAILABLE' },
    });
    const run = vi.fn().mockRejectedValue(new Error('secret-api-token'));
    const client = createContextClient({ search: { run } });
    const result = await client.run(request('Jaguar'));
    expect(result).toMatchObject({ ok: false, error: { code: 'UNAVAILABLE' } });
    expect(JSON.stringify(result)).not.toContain('secret-api-token');
  });

  it('omits unsafe provider error text while retaining a valid trace ID', async () => {
    const run = vi
      .fn<NonNullable<NonNullable<ContextRendererBridge['search']>['run']>>()
      .mockResolvedValue({
        ok: false,
        error: {
          code: 'PROVIDER_AUTH',
          retryable: false,
          traceId: 'trc_123',
          message: 'private-api-key',
        },
      });
    const result = await createContextClient({ search: { run } }).run(request('Jaguar'));
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'PROVIDER_AUTH', traceId: 'trc_123' },
    });
    expect(JSON.stringify(result)).not.toContain('private-api-key');
  });

  it('rejects source URLs that violate the browser navigation and map contract', async () => {
    const { client } = fixture();
    const map = getData(await client.run(request('Jaguar')));
    const source = map.results[0];
    if (!source) throw new Error('Missing fixture source');
    source.url = 'javascript:alert(1)';
    const run = vi.fn().mockResolvedValue({ ok: true, data: map });
    expect(await createContextClient({ search: { run } }).run(request('Jaguar'))).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
  });

  it('rejects a cancel acknowledgement for a different request or tab', async () => {
    const cancel = vi.fn().mockResolvedValue({
      ok: true,
      data: { tabId: 'tab_wrong', requestId: 'req_wrong', cancelled: true },
    });
    expect(
      await createContextClient({ search: { cancel } }).cancel({
        tabId: TAB,
        requestId: 'req_123',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
  });
});

describe('Renderer search session', () => {
  it('transitions idle → loading → success and distinguishes an empty successful map', async () => {
    const states: SearchState[] = [];
    const { client } = fixture();
    const session = new ContextSearchSession(TAB, client, (state) => states.push(state));
    expect(session.getState()).toEqual({ status: 'idle' });
    await session.run('__empty__');
    expect(states.map((state) => state.status)).toEqual(['loading', 'success']);
    expect(session.getState()).toMatchObject({ status: 'success', map: { results: [] } });
  });

  it('cancels an in-flight fixture search without displaying its late response', async () => {
    const { client } = fixture({ artificialDelayMs: 30 });
    const session = new ContextSearchSession(TAB, client);
    const pending = session.run('__slow__');
    expect(session.getState().status).toBe('loading');
    await session.cancel();
    await pending;
    expect(session.getState()).toEqual({ status: 'cancelled', acknowledged: true });
  });

  it('preserves only the latest request when replies arrive out of order', async () => {
    const { client } = fixture();
    const olderMap = getData(await client.run(request('Jaguar')));
    const newerMap = getData(await client.run(request('Java', 'req_java')));
    const older = deferred<Outcome<ContextMap>>();
    const run = vi.fn((scope: SearchRunRequest) =>
      scope.query === 'Jaguar'
        ? older.promise
        : Promise.resolve({ ok: true as const, data: newerMap }),
    );
    const cancel = vi.fn((scope: SearchCancelRequest) =>
      Promise.resolve({ ok: true as const, data: { ...scope, cancelled: true } }),
    );
    const session = new ContextSearchSession(TAB, createContextClient({ search: { run, cancel } }));
    const pending = session.run('Jaguar');
    const oldState = session.getState();
    if (oldState.status !== 'loading') throw new Error('Search did not start');

    await session.run('Java');
    older.resolve({ ok: true, data: olderMap });
    await pending;

    expect(cancel).toHaveBeenCalledExactlyOnceWith({ tabId: TAB, requestId: oldState.requestId });
    expect(session.getState()).toMatchObject({ status: 'success', map: { query: 'Java' } });
  });

  it('keeps two tab sessions isolated and stops publishing when one is disposed', async () => {
    const { client } = fixture();
    const listener = vi.fn();
    const first = new ContextSearchSession(TAB, client, listener);
    const second = new ContextSearchSession('tab_99999999-8888-7777-6666-555555555555', client);

    const slow = first.run('__slow__');
    await second.run('Jaguar');
    first.dispose();
    await slow;
    await first.run('ignored');

    expect(first.getState()).toEqual({ status: 'idle' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(second.getState()).toMatchObject({ status: 'success', map: { query: 'Jaguar' } });
  });

  it('exposes a recoverable failure state; the next query can succeed', async () => {
    const { client } = fixture();
    const session = new ContextSearchSession(TAB, client);
    await session.run('__error_timeout__');
    expect(session.getState()).toMatchObject({
      status: 'error',
      error: { code: 'TIMEOUT', retryable: true },
    });
    await session.run('Jaguar');
    expect(session.getState()).toMatchObject({ status: 'success', map: { query: 'Jaguar' } });
  });
});
