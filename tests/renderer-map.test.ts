import { describe, expect, it, vi } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import type { ContextMap, Outcome, SearchDeriveRequest } from '../src/shared/context-contracts';
import { createContextClient } from '../src/renderer/src/context/context-client';
import {
  filterNodes,
  filterSources,
  MAX_MAP_HISTORY,
  sharedSourceEdges,
} from '../src/renderer/src/context/map-model';
import {
  buildNetwork,
  buildAnswerNetwork,
  clampPosition,
  clampViewport,
  contextKey,
  HOME_VIEW,
  MAX_NETWORK_ZOOM,
  MIN_NETWORK_ZOOM,
  NETWORK_HEIGHT,
  NETWORK_WIDTH,
  ROOT_KEY,
  sourceKey,
  zoomNetwork,
} from '../src/renderer/src/context/network-model';
import {
  ContextWorkspaceController,
  type SourceOpenResult,
} from '../src/renderer/src/context/workspace-controller';

const tabA = 'tab_map_alpha';
const tabB = 'tab_map_beta';
const tabs = [{ id: tabA }, { id: tabB }];
function fixture(
  options: { deriveAvailable?: boolean; deriveFailure?: boolean; failOpen?: boolean } = {},
) {
  const engine = createDeterministicTestEngine({ artificialDelayMs: 0 });
  const run = vi.fn(engine.run.bind(engine));
  const derive = vi.fn((request: SearchDeriveRequest): Promise<Outcome<ContextMap>> => {
    if (options.deriveFailure)
      return Promise.resolve({
        ok: false,
        error: {
          code: 'TIMEOUT',
          retryable: true,
          traceId: 'test_trace',
          message: 'secret raw error',
        },
      });
    return engine.derive(request);
  });
  const openSource = vi.fn((_url: string): Promise<SourceOpenResult> => {
    if (options.failOpen) return Promise.reject(new Error('sensitive transport text'));
    return Promise.resolve('opened');
  });
  const workspace = new ContextWorkspaceController(
    createContextClient({ search: { run, derive, cancel: engine.cancel.bind(engine) } }),
    true,
    () => {},
    { derive: options.deriveAvailable ?? true, openSource },
  );
  const map = (): ContextMap => {
    const state = workspace.getState().search;
    if (state.status !== 'success') throw new Error('Expected completed map');
    return state.map;
  };
  const search = async (query = 'Jaguar') => {
    workspace.syncTabs({ tabs, activeTabId: tabA });
    workspace.setQuery(query);
    await workspace.run();
    return map();
  };
  return { workspace, map, search, derive, run, openSource };
}

describe('R03 map relationships and filtering', () => {
  it('lays out every supported context count as unique circular vertices within the canvas', async () => {
    const { search } = fixture();
    const map = await search();
    for (let n = 1; n <= 8; n++) {
      const representative = {
        ...map,
        nodes: Array.from({ length: n }, (_, i) => ({ ...map.nodes[0]!, id: `node_${i}` })),
      };
      const network = buildNetwork(representative);
      expect(network).toEqual(buildNetwork(representative));
      const contexts = network.vertices.filter((v) => v.kind === 'context');
      expect(contexts).toHaveLength(n);
      expect(new Set(contexts.map((v) => `${v.x}:${v.y}`)).size).toBe(n);
      expect(
        network.vertices.every(
          (v) => v.x >= 0 && v.x <= NETWORK_WIDTH && v.y >= 0 && v.y <= NETWORK_HEIGHT,
        ),
      ).toBe(true);
      expect(network.vertices[0]).toMatchObject({
        kind: 'query',
        key: ROOT_KEY,
        x: NETWORK_WIDTH / 2,
        y: NETWORK_HEIGHT / 2,
      });
    }
  });

  it('keeps the query, selected topic and newly discovered sites connected on each page', async () => {
    const map = await fixture().search();
    const node = map.nodes[0]!;
    for (const count of [0, 1, 7, 20]) {
      const results = Array.from({ length: count }, (_, i) => ({
        ...map.results[0]!,
        id: 'branch_' + i,
      }));
      const graph = buildAnswerNetwork({ ...map, results }, node, null);
      const topic = contextKey(node.id);
      expect(graph.edges).toEqual([
        { from: ROOT_KEY, to: topic, kind: 'query' },
        ...results.map((s) => ({ from: topic, to: sourceKey(s.id), kind: 'source' })),
      ]);
      const leaves = graph.vertices.filter((v) => v.kind === 'source');
      expect(leaves.map((v) => v.id)).toEqual(results.map((s) => s.id));
      expect(new Set(leaves.map((v) => v.x + ',' + v.y)).size).toBe(count);
      expect(graph.vertices[0]?.label).toBe(map.query);
      expect(graph.vertices[1]?.label).toBe(node.label);
    }
  });
  it('renders a real source exactly once and retains all map membership edges', async () => {
    const { search } = fixture();
    const map = await search();
    const source = map.results[0]!;
    const first = { ...map.nodes[0]!, resultIds: [source.id] };
    const second = { ...map.nodes[1]!, resultIds: [source.id, map.results[1]!.id] };
    const network = buildNetwork({
      ...map,
      nodes: [first, second],
      results: map.results.slice(0, 2),
    });
    expect(network.vertices.filter((v) => v.kind === 'source')).toHaveLength(2);
    expect(network.edges.filter((e) => e.to === sourceKey(source.id))).toEqual([
      { from: contextKey(first.id), to: sourceKey(source.id), kind: 'source' },
      { from: contextKey(second.id), to: sourceKey(source.id), kind: 'source' },
    ]);
    const keys = new Set(network.vertices.map((v) => v.key));
    expect(network.edges.every((e) => keys.has(e.from) && keys.has(e.to))).toBe(true);
  });

  it('builds a complete network from the deterministic engine with no fabricated source or similarity links', async () => {
    const { search } = fixture();
    const map = await search();
    const network = buildNetwork(map);
    expect(network.vertices).toHaveLength(1 + map.nodes.length + map.results.length);
    expect(network.edges).toHaveLength(
      map.nodes.length + map.nodes.reduce((n, node) => n + node.resultIds.length, 0),
    );
    expect(network.edges.filter((e) => e.kind === 'query').every((e) => e.from === ROOT_KEY)).toBe(
      true,
    );
    expect(new Set(network.vertices.map((v) => v.key)).size).toBe(network.vertices.length);
  });

  it('keeps zoom anchored and bounds zoom, pan and dragged positions', () => {
    const anchor = { x: 600, y: 350 };
    const zoomed = zoomNetwork(HOME_VIEW, 2, anchor);
    expect(zoomed.zoom).toBe(2);
    expect((anchor.x - zoomed.x) * zoomed.zoom).toBeCloseTo(anchor.x);
    expect((anchor.y - zoomed.y) * zoomed.zoom).toBeCloseTo(anchor.y);
    expect(zoomNetwork(HOME_VIEW, 20, anchor).zoom).toBe(MAX_NETWORK_ZOOM);
    expect(zoomNetwork(HOME_VIEW, 0.01, anchor).zoom).toBe(MIN_NETWORK_ZOOM);
    expect(clampPosition(-300, 9000)).toMatchObject({ x: 42, y: NETWORK_HEIGHT - 42 });
    const pan = clampViewport({ x: 100000, y: -100000, zoom: 1 });
    expect(pan.x).toBeLessThan(NETWORK_WIDTH);
    expect(pan.y).toBeGreaterThan(-NETWORK_HEIGHT);
  });

  it('creates exactly one edge per explicit shared-resource pair; never invents similarity', async () => {
    const { search } = fixture();
    const map = await search();
    const first = { ...map.nodes[0]!, resultIds: ['source_one', 'source_two'] };
    const second = { ...map.nodes[1]!, resultIds: ['source_two', 'source_three'] };
    const third = { ...map.nodes[2]!, resultIds: ['source_four'] };
    expect(sharedSourceEdges({ ...map, nodes: [first, second, third] })).toEqual([
      { from: first.id, to: second.id, count: 1 },
    ]);
    expect(sharedSourceEdges({ ...map, nodes: [first, third] })).toEqual([]);
  });

  it('intersects selected context and text filters without altering the source order or data', async () => {
    const { search } = fixture();
    const map = await search();
    const copy = structuredClone(map);
    const node = map.nodes[0]!;
    expect(filterSources(map, null, '')).toEqual(map.results);
    expect(filterSources(map, node.id, '').map((source) => source.id)).toEqual(
      map.results.filter((s) => node.resultIds.includes(s.id)).map((s) => s.id),
    );
    expect(filterSources(map, null, 'PANTHERA  habitat').length).toBeGreaterThan(0);
    expect(filterSources(map, null, 'yağmur').length).toBeGreaterThan(0);
    expect(filterSources(map, null, 'yagmur')).toEqual(filterSources(map, null, 'YAĞMUR'));
    expect(filterSources(map, 'node_missing', '')).toEqual([]);
    expect(filterSources(map, null, 'impossible-xyz-match')).toEqual([]);
    expect(map).toEqual(copy);
  });
});

describe('R03 exploration session', () => {
  it('filters graph nodes, clears excluded selections and preserves the filter on parent return', async () => {
    const { workspace, search, map } = fixture();
    const parent = await search();
    const first = parent.nodes[0]!;
    const last = parent.nodes.at(-1)!;
    workspace.selectNode(parent.id, first.id);
    workspace.setNodeFilter(parent.id, 'impossible-xyz-match');
    expect(workspace.getState().selectedNodeId).toBeNull();
    expect(filterNodes(parent, 'impossible-xyz-match')).toEqual([]);
    await workspace.derive(parent.id, first.id);
    expect(map()).toEqual(parent);
    workspace.setNodeFilter(parent.id, last.label);
    expect(filterNodes(parent, last.label).map((n) => n.id)).toContain(last.id);
    workspace.selectNode(parent.id, last.id);
    await workspace.derive(parent.id, last.id);
    expect(workspace.getState().nodeFilter).toBe('');
    workspace.goBack();
    expect(workspace.getState()).toMatchObject({ nodeFilter: last.label, selectedNodeId: last.id });
  });

  it('derives from a real map/node pair and locally restores the parent selection and filter', async () => {
    const { workspace, map, search, derive, run } = fixture();
    const parent = await search();
    const node = parent.nodes[0]!;
    workspace.selectNode(parent.id, node.id);
    workspace.setSourceFilter(parent.id, 'habitat');
    await workspace.derive(parent.id, node.id);
    expect(derive).toHaveBeenCalledWith(
      expect.objectContaining({ tabId: tabA, mapId: parent.id, nodeId: node.id }),
    );
    const child = map();
    expect(child).toMatchObject({
      parentMapId: parent.id,
      parentNodeId: node.id,
      query: node.subquery,
    });
    expect(workspace.getState()).toMatchObject({
      query: child.query,
      selectedNodeId: null,
      sourceFilter: '',
      canGoBack: true,
    });
    workspace.goBack();
    expect(map()).toEqual(parent);
    expect(workspace.getState()).toMatchObject({
      selectedNodeId: node.id,
      sourceFilter: 'habitat',
      canGoBack: false,
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps node selection, filter and exploration history isolated between tabs', async () => {
    const { workspace, search, map } = fixture();
    const parent = await search();
    workspace.selectNode(parent.id, parent.nodes[0]!.id);
    workspace.setSourceFilter(parent.id, 'habitat');
    await workspace.derive(parent.id, parent.nodes[0]!.id);
    const child = map();
    workspace.syncTabs({ tabs, activeTabId: tabB });
    expect(workspace.getState()).toMatchObject({
      sourceFilter: '',
      selectedNodeId: null,
      canGoBack: false,
    });
    workspace.setQuery('Python');
    await workspace.run();
    const second = map();
    workspace.selectNode(second.id, second.nodes[0]!.id);
    workspace.syncTabs({ tabs, activeTabId: tabA });
    expect(map()).toEqual(child);
    workspace.goBack();
    expect(workspace.getState()).toMatchObject({
      sourceFilter: 'habitat',
      selectedNodeId: parent.nodes[0]!.id,
    });
    workspace.syncTabs({ tabs, activeTabId: tabB });
    expect(workspace.getState().selectedNodeId).toBe(second.nodes[0]!.id);
  });

  it('ignores forged and stale map or node IDs, and respects missing derive bridge', async () => {
    const { workspace, search, derive } = fixture({ deriveAvailable: false });
    const map = await search();
    workspace.selectNode('map_forged', map.nodes[0]!.id);
    workspace.selectNode(map.id, 'node_forged');
    workspace.setSourceFilter('map_forged', 'hidden');
    expect(workspace.getState()).toMatchObject({
      selectedNodeId: null,
      sourceFilter: '',
      canDerive: false,
    });
    await workspace.derive(map.id, map.nodes[0]!.id);
    expect(derive).not.toHaveBeenCalled();
  });

  it('retries a failed derive using the same IDs, not a fresh search, and can return to its parent', async () => {
    const { workspace, search, derive, run } = fixture({ deriveFailure: true });
    const parent = await search();
    const node = parent.nodes[0]!;
    await workspace.derive(parent.id, node.id);
    expect(workspace.getState()).toMatchObject({
      search: { status: 'error', error: { code: 'TIMEOUT' } },
      canGoBack: true,
    });
    await workspace.retry();
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.calls[1]?.[0]).toMatchObject({ mapId: parent.id, nodeId: node.id });
    expect(run).toHaveBeenCalledTimes(1);
    workspace.goBack();
    expect(workspace.getState()).toMatchObject({
      search: { status: 'success', map: parent },
      canGoBack: false,
    });
  });

  it('limits history to a bounded depth and resets it for a new independent search', async () => {
    const { workspace, map, search, derive } = fixture();
    await search('Python');
    for (let i = 0; i < MAX_MAP_HISTORY; i++) {
      const current = map();
      await workspace.derive(current.id, current.nodes[0]!.id);
    }
    expect(workspace.getState().canDerive).toBe(false);
    const limit = map();
    await workspace.derive(limit.id, limit.nodes[0]!.id);
    expect(derive).toHaveBeenCalledTimes(MAX_MAP_HISTORY);
    workspace.setQuery('Jaguar');
    await workspace.run();
    expect(workspace.getState()).toMatchObject({
      canGoBack: false,
      canDerive: true,
      selectedNodeId: null,
      sourceFilter: '',
    });
  });

  it('routes only current, visible and URL-validated sources through the narrow opener', async () => {
    const { workspace, search, openSource } = fixture();
    const map = await search();
    const source = map.results[0]!;
    expect(await workspace.openSource('map_forged', source.id)).toBe('invalid');
    expect(await workspace.openSource(map.id, 'source_forged')).toBe('invalid');
    workspace.setSourceFilter(map.id, 'impossible-xyz-match');
    expect(await workspace.openSource(map.id, source.id)).toBe('invalid');
    workspace.setSourceFilter(map.id, '');
    expect(await workspace.openSource(map.id, source.id)).toBe('opened');
    expect(openSource).toHaveBeenCalledExactlyOnceWith(new URL(source.url).toString(), false);
    source.url = 'javascript:alert(1)'; // defend again even if a map is accidentally mutated
    expect(await workspace.openSource(map.id, source.id)).toBe('invalid');
    expect(openSource).toHaveBeenCalledTimes(1);
  });

  it('sanitizes opener failures and truncates filters', async () => {
    const { workspace, search } = fixture({ failOpen: true });
    const map = await search();
    workspace.setSourceFilter(map.id, 'x'.repeat(201));
    expect(workspace.getState().sourceFilter).toHaveLength(200);
    workspace.setSourceFilter(map.id, '');
    expect(await workspace.openSource(map.id, map.results[0]!.id)).toBe('failed');
  });
});

describe('R07 query-centric result network', () => {
  it('places each result once, directly connected to the centered query, without label overlap', async () => {
    const { search } = fixture();
    const {
      buildResultNetwork,
      RESULT_NETWORK_WIDTH,
      RESULT_NETWORK_HEIGHT,
      RESULT_NODE_WIDTH,
      RESULT_NODE_HEIGHT,
    } = await import('../src/renderer/src/context/network-model');
    const map = await search();
    for (let n = 0; n <= 20; n++) {
      const result = buildResultNetwork({ ...map, results: map.results.slice(0, n) });
      const vertices = result.vertices.slice(1);
      expect(result.vertices[0]).toMatchObject({
        key: ROOT_KEY,
        label: map.query,
        x: RESULT_NETWORK_WIDTH / 2,
        y: RESULT_NETWORK_HEIGHT / 2,
      });
      expect(vertices.length).toBe(n);
      expect(result.edges).toEqual(
        vertices.map((v) => ({ from: ROOT_KEY, to: v.key, kind: 'source' })),
      );
      expect(vertices.map((v) => v.id)).toEqual(map.results.slice(0, n).map((s) => s.id));
      for (const [i, a] of vertices.entries()) {
        expect(a.x - RESULT_NODE_WIDTH / 2).toBeGreaterThanOrEqual(0);
        expect(a.x + RESULT_NODE_WIDTH / 2).toBeLessThanOrEqual(RESULT_NETWORK_WIDTH);
        expect(a.y - RESULT_NODE_HEIGHT / 2).toBeGreaterThanOrEqual(0);
        expect(a.y + RESULT_NODE_HEIGHT / 2).toBeLessThanOrEqual(RESULT_NETWORK_HEIGHT);
        for (const b of vertices.slice(i + 1))
          expect(
            Math.abs(a.x - b.x) >= RESULT_NODE_WIDTH || Math.abs(a.y - b.y) >= RESULT_NODE_HEIGHT,
          ).toBe(true);
      }
    }
  });
});
