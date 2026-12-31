import { describe, expect, it, vi } from 'vitest';
import { createRelevance } from '../src/main/context-integration/page-answers';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import type { ContextMap, Outcome } from '../src/shared/context-contracts';
import type { PageAnswersRequest } from '../src/shared/page-answers';
import {
  isRelevanceVerdict,
  parseRelevance,
  validateRelevanceRequest,
  type RelevanceVerdict,
} from '../src/shared/relevance';

const source = (id: string) => ({ id, title: id, url: `https://${id}.example/`, snippet: 'özet' });
const map: ContextMap = {
  id: 'map_1',
  query: 'deprem nasıl oluşur',
  nodes: [{ id: 'n1', label: 'Konu', description: '', subquery: 'q', resultIds: ['s1', 's2'] }],
  results: [source('s1'), source('s2'), source('s3')],
  revision: 1,
  createdAt: '2026-12-30T00:00:00.000Z',
  mode: 'tfidf',
  cached: false,
};

describe('results about another subject', () => {
  it('trusts only positions that exist and never an empty map', () => {
    const ids = ['s1', 's2', 's3'];
    expect(parseRelevance({ off: [1] }, ids)).toEqual({ off: ['s2'] });
    for (const bad of [null, {}, { off: [3] }, { off: ['1'] }, { off: [1, 1] }, { off: [0, 1, 2] }])
      expect(parseRelevance(bad, ids)).toBeNull();
    expect(isRelevanceVerdict({ off: ['s1'] })).toBe(true);
    expect(isRelevanceVerdict({ off: [1] })).toBe(false);
    expect(validateRelevanceRequest({ mapId: 'map_1' }).ok).toBe(true);
    expect(validateRelevanceRequest({ mapId: 'map_1', url: 'x' }).ok).toBe(false);
  });

  it('sends titles and excerpts of the stored map to the local engine', async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(Response.json({ off: [2] })),
    );
    const judge = createRelevance({
      engine: { getMap: (id) => Promise.resolve(id === map.id ? map : null) },
      getOrigin: () => 'http://127.0.0.1:8767',
      fetchImpl,
    });
    expect(await judge({ mapId: 'map_1' })).toEqual({ ok: true, data: { off: ['s3'] } });
    const sent = JSON.parse(fetchImpl.mock.calls[0]?.[1]?.body as string) as { results: object[] };
    expect(sent.results[0]).toEqual({ title: 's1', url: 'https://s1.example/', snippet: 'özet' });
    expect(await judge({ mapId: 'map_2' })).toMatchObject({ ok: false });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  const start = async (judge: (shown: ContextMap) => Promise<Outcome<RelevanceVerdict>>) => {
    const read: string[] = [];
    let shown: ContextMap | null = null;
    const client = {
      run: () => Promise.resolve({ ok: true, data: map }),
      cancel: vi.fn(),
      answers: ({ sourceId }: PageAnswersRequest) => {
        read.push(sourceId);
        return Promise.resolve({ ok: true, data: { answers: [], points: ['x'], source: 'page' } });
      },
      relevance: () => {
        const state = controller.getState().search;
        if (state.status !== 'success') throw new Error('no map');
        shown = state.map;
        return judge(state.map);
      },
    } as unknown as ContextClient;
    const controller: ContextWorkspaceController = new ContextWorkspaceController(
      client,
      true,
      () => {},
      { readAnswers: true },
    );
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery('ekoloji');
    await controller.run();
    return { controller, read, map: shown as unknown as ContextMap };
  };

  it('waits for the judgement, skips the page and reads it once it is brought back', async () => {
    let answer: (verdict: Outcome<RelevanceVerdict>) => void = () => {};
    const {
      controller,
      read,
      map: shown,
    } = await start(() => new Promise((resolve) => (answer = resolve)));
    const node = shown.nodes.find((item) => item.resultIds.length > 1)!;
    const [off, kept] = node.resultIds as [string, string];
    expect(controller.getState().leftOut).toEqual({ checking: true, pages: [] });
    controller.selectNode(shown.id, node.id);
    await new Promise((resolve) => setTimeout(resolve));
    expect(read).toEqual([]);
    answer({ ok: true, data: { off: [off] } });
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    expect(read).toContain(kept);
    expect(read).not.toContain(off);
    expect(controller.getState().leftOut?.pages.map(({ id }) => id)).toEqual([off]);

    controller.restorePages(shown.id, [off]);
    expect(controller.getState().leftOut).toBeNull();
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    expect(read.filter((id) => id === off)).toHaveLength(1);
    expect(new Set(read).size).toBe(read.length);
  });

  it('keeps every page when the judgement fails', async () => {
    const { controller, map: shown } = await start(() =>
      Promise.resolve({
        ok: false,
        error: { code: 'UNAVAILABLE', message: '', retryable: true, traceId: 't' },
      }),
    );
    await vi.waitFor(() => expect(controller.getState().leftOut).toBeNull());
    await controller.toggleReadAll(shown.id);
    expect(controller.getState().readAll?.done).toBe(controller.getState().readAll?.total);
  });
});

it('retains the same subject and branch only with two distinct root references', async () => {
  const results = [
    "İzmir'de ne var? Müzeler",
    "İzmir'de ne var? Gezilecek müzeler",
    'İzmir müzeleri',
    'Ankara müzeleri',
    'İzmir parkları',
  ].map((title, i) => ({ ...source('s' + i), title }));
  const shown = {
    ...map,
    query: "İzmir'de ne var?",
    results,
    nodes: [
      {
        id: 'n1',
        label: 'Müzeler',
        description: '',
        subquery: 'q',
        resultIds: results.map((s) => s.id),
      },
    ],
  };
  const judge = createRelevance({
    engine: { getMap: () => Promise.resolve(shown) },
    getOrigin: () => 'http://127.0.0.1:8767',
    fetchImpl: () => Promise.resolve(Response.json({ off: [2, 3, 4] })),
  });
  expect(await judge({ mapId: map.id })).toEqual({ ok: true, data: { off: ['s3', 's4'] } });
  results[1]!.url = results[0]!.url + 'other';
  expect(await judge({ mapId: map.id })).toEqual({ ok: true, data: { off: ['s2', 's3', 's4'] } });
});

it('keeps broad topical matches without reviving off-topic or narrow-query pages', async () => {
  const results = ['Ordu Haberleri', 'Ordu Belediyesi', 'Bursa Haberleri', 'Ordu'].map(
    (title, i) => ({ ...source('s' + i), title }),
  );
  const shown = {
    ...map,
    query: 'ordu',
    results,
    nodes: [{ ...map.nodes[0]!, label: 'Haberler', resultIds: results.map((s) => s.id) }],
  };
  const judge = createRelevance({
    engine: { getMap: () => Promise.resolve(shown) },
    getOrigin: () => 'http://127.0.0.1:8767',
    fetchImpl: () => Promise.resolve(Response.json({ off: [0, 1, 2] })),
  });
  expect(await judge({ mapId: map.id })).toEqual({ ok: true, data: { off: ['s1', 's2'] } });
  results[1]!.url = 'https://www.ordu.bel.tr/';
  expect(await judge({ mapId: map.id })).toEqual({ ok: true, data: { off: ['s2'] } });
  shown.query = 'ordu gezilecek yerler';
  expect(await judge({ mapId: map.id })).toEqual({ ok: true, data: { off: ['s0', 's1', 's2'] } });
});
