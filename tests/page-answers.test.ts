import { describe, expect, it, vi } from 'vitest';
import {
  configuredAnswersOrigin,
  createAnswerEraser,
  createPageAnswers,
} from '../src/main/context-integration/page-answers';
import {
  supportingSites,
  answerIdentity,
  answerPages,
  answerQuery,
  answersAsText,
  mergeAnswers,
} from '../src/renderer/src/context/answer-model';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import { buildAnswerNetwork } from '../src/renderer/src/context/network-model';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import type { ContextMap, Outcome } from '../src/shared/context-contracts';
import {
  parsePageAnswers,
  validatePageAnswersRequest,
  type PageAnswers,
} from '../src/shared/page-answers';

const source = (id: string) => ({
  id,
  title: `Sayfa ${id}`,
  url: `https://www.${id.replace('_', '')}.example/x`,
  snippet: 'özet',
});
const map: ContextMap = {
  id: 'map_1',
  query: 'bartında ne yenir',
  nodes: [
    {
      id: 'node_1',
      label: 'Yöresel mutfak',
      description: 'd',
      subquery: 'q',
      resultIds: ['src_1', 'src_2'],
    },
    { id: 'node_2', label: 'Haberler', description: 'd', subquery: 'q', resultIds: ['src_3'] },
  ],
  results: [source('src_1'), source('src_2'), source('src_3')],
  revision: 1,
  createdAt: '2026-12-30T00:00:00.000Z',
  mode: 'tfidf',
  cached: false,
};
const page = (...labels: string[]): PageAnswers => ({
  answers: labels.map((label) => ({ label, quote: `${label} meşhurdur.` })),
  points: [],
  source: 'page',
});
const request = { mapId: 'map_1', nodeId: 'node_1', sourceId: 'src_1' };

describe('page answers in the main process', () => {
  const setup = (response: Response) => {
    const fetchImpl = vi.fn((_input: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(response),
    );
    const read = createPageAnswers({
      engine: { getMap: (id) => Promise.resolve(id === map.id ? map : null) },
      getOrigin: () => 'http://127.0.0.1:8767',
      fetchImpl,
    });
    return { fetchImpl, read };
  };

  it('accepts only a loopback engine', () => {
    expect(configuredAnswersOrigin('http://127.0.0.1:8767')).toBe('http://127.0.0.1:8767');
    for (const value of [
      undefined,
      'https://example.com',
      'http://10.0.0.2:8767',
      'http://127.0.0.1:1/x',
    ])
      expect(configuredAnswersOrigin(value)).toBeUndefined();
  });

  it('sends the stored page with a readable question, never a caller supplied URL', async () => {
    const { fetchImpl, read } = setup(Response.json(page('Amasra Salatası')));
    expect(await read(request)).toEqual({ ok: true, data: page('Amasra Salatası') });
    expect(JSON.parse(fetchImpl.mock.calls[0]?.[1]?.body as string)).toEqual({
      question: "Bartın'da ne yenir",
      topic: 'Yöresel mutfak',
      title: 'Sayfa src_1',
      url: 'https://www.src1.example/x',
      snippet: 'özet',
    });
    expect(await read({ ...request, sourceId: 'src_3' })).toMatchObject({ ok: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('erases exactly what was stored for a map, or everything', async () => {
    const { fetchImpl, read } = setup(Response.json(page('Tirit')));
    await read(request);
    const stored = fetchImpl.mock.calls[0]?.[1]?.body;
    const erased: (RequestInit | undefined)[] = [];
    let status = 200;
    const erase = createAnswerEraser({
      getOrigin: () => 'http://127.0.0.1:8767',
      fetchImpl: (_url, init) => {
        erased.push(init);
        return Promise.resolve(Response.json({}, { status }));
      },
    });
    expect(await erase(map)).toBe(true);
    expect(erased.map((init) => init?.method)).toEqual(['DELETE', 'DELETE', 'DELETE']);
    expect(erased[0]?.body).toBe(stored);
    expect(await erase(null)).toBe(true);
    expect(erased[3]?.body).toBeUndefined();
    status = 503;
    expect(await erase(null)).toBe(false);
  });

  it('separates an unreadable page from an engine that is down', async () => {
    const code = async (response: Response) => {
      const result = await setup(response).read(request);
      return result.ok ? null : result.error.code;
    };
    expect(await code(Response.json({}, { status: 422 }))).toBe('NOT_FOUND');
    expect(await code(Response.json({}, { status: 503 }))).toBe('UNAVAILABLE');
    expect(await code(Response.json({ answers: 'x' }))).toBe('INTERNAL');
  });

  it('validates requests and cleans engine output', () => {
    expect(validatePageAnswersRequest(request).ok).toBe(true);
    expect(validatePageAnswersRequest({ ...request, url: 'https://x' }).ok).toBe(false);
    expect(
      parsePageAnswers({
        answers: [{ label: ' A\u0000 ' }, 5],
        points: ['Tanım.', 3, ' '],
        source: 'page',
      }),
    ).toEqual({
      answers: [{ label: 'A', quote: '' }],
      points: ['Tanım.'],
      source: 'page',
    });
  });
});

describe('answers in the graph', () => {
  it('merges spelling variants and puts better supported answers first', () => {
    const first = mergeAnswers([], 'src_1', page('Tirit', 'Pumpum Çorbası'));
    const both = mergeAnswers(first, 'src_2', page('Pum Pum çorbası'));
    expect(both.map((a) => [a.label, a.sourceIds])).toEqual([
      ['Pumpum Çorbası', ['src_1', 'src_2']],
      ['Tirit', ['src_1']],
    ]);
  });

  it('recognises one answer in different spellings and drops an echo of the question', () => {
    const id = (label: string) => answerIdentity(label, 'bartında ne yenir');
    expect(id('Yumurtalı Ispıt')).toBe(id('Yumurtalı İsbut'));
    expect(id('Yumurtalı Isput')).toBe(id('Yumurtalı İsbut'));
    expect(id('Bartın Pirinçli Mantısı')).toBe(id('Pirinçli Mantı'));
    expect(id('Bartın Şapşap Köftesi')).toBe(id('Şapşap Köfte'));
    expect(id("Bartın'ın meşhur yemekleri")).toBeNull();
    expect(id('Bartın')).toBeNull();
    expect(id('!!')).toBeNull();
    const different = [
      'Pirinçli Mantı',
      'Pirinçli Mantar',
      'Tirit',
      'Etli Ayva',
      'Amasra Salatası',
    ];
    expect(new Set(different.map(id)).size).toBe(different.length);
    expect(id('Pide')).not.toBe(id('Bide'));
    // Without a known place, its name stays part of the answer.
    expect(answerIdentity('Bartın Mantısı')).not.toBe(answerIdentity('Mantı'));
  });

  it('draws one vertex per answer, linked to its context', () => {
    const answers = mergeAnswers([], 'src_1', page('Tirit', 'Etli Ayva', 'Zırva'));
    const network = buildAnswerNetwork(map, map.nodes[0]!, answers);
    const drawn = network.vertices.filter((vertex) => vertex.kind === 'answer');
    expect(drawn.map((v) => v.label)).toEqual(['Tirit', 'Etli Ayva', 'Zırva']);
    expect(drawn[0]?.detail).toBe('src1.example');
    expect(new Set(drawn.map((v) => `${v.x}:${v.y}`)).size).toBe(3);
    expect(network.edges.filter((edge) => edge.from === 'context:node_1')).toHaveLength(3);
  });

  const open = async (answers: NonNullable<ContextClient['answers']>) => {
    const client = {
      run: () => Promise.resolve({ ok: true, data: map }),
      cancel: vi.fn(),
      answers,
    } as unknown as ContextClient;
    const controller = new ContextWorkspaceController(client, true, () => {}, {
      readAnswers: true,
    });
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery(map.query);
    await controller.run();
    return controller;
  };

  it('reads a selected context once and skips topics that list no answers', async () => {
    const read = vi.fn(() =>
      Promise.resolve<Outcome<PageAnswers>>({ ok: true, data: page('Tirit') }),
    );
    const controller = await open(read);
    expect(answerPages(map, map.nodes[1]!)).toEqual([]);
    controller.selectNode(map.id, 'node_2');
    expect(read).not.toHaveBeenCalled();
    controller.selectNode(map.id, 'node_1');
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    expect(controller.getState().answers).toMatchObject({
      read: 2,
      total: 2,
      failed: [],
      queue: [],
    });
    controller.selectNode(map.id, null);
    controller.selectNode(map.id, 'node_1');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('tries only the failed pages again and keeps the answers found before', async () => {
    let refuse = true;
    const read = vi.fn(({ sourceId }: { sourceId: string }) =>
      Promise.resolve<Outcome<PageAnswers>>(
        sourceId === 'src_1' && refuse
          ? {
              ok: false,
              error: { code: 'NOT_FOUND', message: '', retryable: false, traceId: 't' },
            }
          : { ok: true, data: page(sourceId === 'src_1' ? 'Tirit' : 'Etli Ayva') },
      ),
    );
    const controller = await open(read);
    controller.selectNode(map.id, 'node_1');
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    expect(controller.getState().answers).toMatchObject({ read: 2, failed: ['src_1'] });
    await controller.retryFailedPages(map.id, 'node_1');
    expect(controller.getState().answers).toMatchObject({ read: 2, failed: ['src_1'] });
    refuse = false;
    await controller.retryFailedPages(map.id, 'node_1');
    expect(read.mock.calls.map(([request]) => request.sourceId)).toEqual([
      'src_1',
      'src_2',
      'src_1',
      'src_1',
    ]);
    expect(controller.getState().answers).toMatchObject({ status: 'done', read: 2, failed: [] });
    expect(
      controller
        .getState()
        .answers?.answers.map((item) => item.label)
        .sort(),
    ).toEqual(['Etli Ayva', 'Tirit']);
    await controller.retryFailedPages(map.id, 'node_1');
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('prefers a sentence to a heading as the quote', () => {
    const say = (quote: string): PageAnswers => ({
      answers: [{ label: 'Tirit', quote }],
      points: [],
      source: 'page',
    });
    const heading = mergeAnswers([], 'src_1', say('Tirit'));
    const sentence = mergeAnswers(heading, 'src_2', say('Tirit, bayat ekmekle yapılır.'));
    expect(sentence[0]?.quote).toBe('Tirit, bayat ekmekle yapılır.');
    const later = mergeAnswers(sentence, 'src_3', say('Tirit için uzun başka bir cümle daha.'));
    expect(later[0]?.quote).toBe('Tirit, bayat ekmekle yapılır.');
  });

  it('writes answers as plain text and keeps the place in a new search', () => {
    const answers = mergeAnswers([], 'src_1', page('Tirit'));
    const topics = [
      { label: 'Yöresel mutfak', answers },
      { label: 'Haberler', answers: [] },
    ];
    expect(answersAsText(map, topics, answers)).toBe(
      'bartında ne yenir\n\nÖne çıkanlar\n- Tirit (1 sayfa)\n\nYöresel mutfak\n- Tirit (https://www.src1.example/x)\n',
    );
    expect(answersAsText(map, topics.slice(1))).toBe('');
    expect(answerQuery('bartında ne yenir', 'Pirinçli Mantı')).toBe('bartın Pirinçli Mantı');
    expect(answerQuery('bartında ne yenir', 'Bartın Mantısı')).toBe('Bartın Mantısı');
    expect(answerQuery('en iyi telefon', 'X 200')).toBe('X 200');
  });

  it('closes a deleted map in the tab that shows it', async () => {
    const deleteHistory = vi.fn(() =>
      Promise.resolve({ ok: true as const, data: { answersDeleted: true } }),
    );
    const client = {
      run: () => Promise.resolve({ ok: true, data: map }),
      cancel: vi.fn(),
      deleteHistory,
    } as unknown as ContextClient;
    const controller = new ContextWorkspaceController(client, true, () => {});
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery(map.query);
    await controller.run();
    await controller.deleteHistory('map_other');
    expect(controller.getState().search.status).toBe('success');
    await controller.deleteHistory(map.id);
    expect(controller.getState()).toMatchObject({ query: '', search: { status: 'idle' } });
    expect(controller.getRecentMaps()).toEqual([]);
    expect(controller.reopenRecentMap(map.id)).toBe(false);
  });

  it('reads every topic, the selected one first, and gathers repeated answers', async () => {
    const wide: ContextMap = {
      ...map,
      nodes: [
        map.nodes[0]!,
        { ...map.nodes[0]!, id: 'node_3', label: 'Neyi meşhur', resultIds: ['src_3'] },
        map.nodes[1]!,
      ],
    };
    const calls: string[] = [];
    let available = true;
    let onRead = (): void => {};
    const client = {
      run: () => Promise.resolve({ ok: true, data: wide }),
      cancel: vi.fn(),
      answers: ({ sourceId }: { sourceId: string }) => {
        calls.push(sourceId);
        onRead();
        return Promise.resolve(
          available
            ? { ok: true, data: page('Pumpum', `Yalnız ${sourceId}`) }
            : { ok: false, error: { code: 'UNAVAILABLE', message: '' } },
        );
      },
    } as unknown as ContextClient;
    const start = async () => {
      calls.length = 0;
      const controller = new ContextWorkspaceController(client, true, () => {}, {
        readAnswers: true,
      });
      controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
      controller.setQuery(map.query);
      await controller.run();
      return controller;
    };

    const controller = await start();
    expect(controller.getState().readAll).toEqual({ running: false, done: 0, total: 2 });
    onRead = () => {
      if (calls.length === 1) controller.selectNode(map.id, 'node_3');
    };
    await controller.toggleReadAll(map.id);
    expect(calls).toEqual(['src_1', 'src_3', 'src_2']);
    expect(controller.getState().readAll).toEqual({ running: false, done: 2, total: 2 });
    expect(controller.getState().highlights).toMatchObject([
      { label: 'Pumpum', sourceIds: ['src_1', 'src_2', 'src_3'] },
    ]);

    const stopped = await start();
    onRead = () => void stopped.toggleReadAll(map.id);
    await stopped.toggleReadAll(map.id);
    expect(calls).toEqual(['src_1']);

    const offline = await start();
    onRead = () => {};
    available = false;
    await offline.toggleReadAll(map.id);
    expect(calls).toEqual(['src_1']);
    expect(offline.getState().readAll?.running).toBe(false);
  });

  it('publishes first evidence while reading and promotes a matching second site', async () => {
    const replies: ((value: Outcome<PageAnswers>) => void)[] = [];
    const controller = await open(() => new Promise((resolve) => replies.push(resolve)));
    controller.selectNode(map.id, 'node_1');
    replies[0]!({ ok: true, data: page('Tek', 'Güneş Müzesi') });
    await vi.waitFor(() => expect(controller.getState().answers?.read).toBe(1));
    const partial = controller.getState().answers!;
    expect(partial.status).toBe('reading');
    expect(partial.answers).toHaveLength(2);
    replies[1]!({ ok: true, data: page('GÜNEŞ MÜZESİ') });
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    const final = controller.getState().answers!.answers;
    expect(final[0]?.label).toBe('Güneş Müzesi');
    expect(supportingSites(map, final[0]!)).toHaveLength(2);
    expect(buildAnswerNetwork(map, map.nodes[0]!, final).vertices[2]?.detail).toBe(
      '2 sitede eşleşti',
    );
    expect(partial.answers[1]?.sourceIds).toHaveLength(1);
  });

  it('does not treat excerpts, close spellings, repeated hosts or syndicated quotes as confirmation', () => {
    const first = mergeAnswers([], 'src_1', page('Kaya'));
    const count = (next: PageAnswers, data = map) =>
      supportingSites(data, mergeAnswers(first, 'src_2', next)[0]!).length;
    expect(count({ ...page('Kaya'), source: 'snippet' })).toBe(1);
    expect(
      count(page('Kaya'), {
        ...map,
        results: [source('src_1'), { ...source('src_2'), url: 'https://blog.src1.example/y' }],
      }),
    ).toBe(1);
    const copy = page('Kaya');
    copy.answers[0]!.quote =
      'Kaya hakkında başka bir internet sitesinden alınan uzun bir kopya metin.';
    const both = mergeAnswers(mergeAnswers([], 'src_1', copy), 'src_2', copy);
    expect(supportingSites(map, both[0]!)).toHaveLength(1);
    const near = mergeAnswers(mergeAnswers([], 'src_1', page('Kayada')), 'src_2', page('Kayata'));
    expect(near).toHaveLength(1);
    expect(supportingSites(map, near[0]!)).toHaveLength(1);
  });

  it('checks stored candidates and adds a different site without accepting arbitrary URLs', async () => {
    for (const verifyIndex of [-1, 24, 0.1, '1'])
      expect(validatePageAnswersRequest({ ...request, verifyIndex }).ok).toBe(false);
    expect(
      validatePageAnswersRequest({ ...request, verifyIndex: 0, url: 'https://other.example' }).ok,
    ).toBe(false);
    const proof = {
      label: 'Kent Müzesi',
      url: 'https://museum.example/',
      quote: 'Kent Müzesi ziyaretçi rehberi',
    };
    expect(
      parsePageAnswers({ ...page(), proof: { ...proof, url: 'file:///etc/passwd' } }),
    ).toBeNull();
    const read = vi.fn((r: typeof request & { verifyIndex?: number }) =>
      Promise.resolve<Outcome<PageAnswers>>({
        ok: true,
        data:
          r.verifyIndex !== undefined
            ? { ...page(), proof }
            : r.sourceId === 'src_1'
              ? { ...page('Kent Müzesi'), canVerify: true }
              : page(),
      }),
    );
    const controller = await open(read);
    controller.selectNode(map.id, 'node_1');
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    expect(read).toHaveBeenLastCalledWith({ ...request, verifyIndex: 0 });
    expect(controller.getState().answers?.checking?.done).toBe(1);
    expect(supportingSites(map, controller.getState().answers!.answers[0]!)).toHaveLength(2);
  });

  it('pauses when the user leaves and continues with the next page', async () => {
    const replies: ((value: Outcome<PageAnswers>) => void)[] = [];
    const read = vi.fn(() => new Promise<Outcome<PageAnswers>>((resolve) => replies.push(resolve)));
    const controller = await open(read);
    controller.selectNode(map.id, 'node_1');
    controller.selectNode(map.id, null);
    replies[0]!({ ok: true, data: page('Tirit') });
    await new Promise((resolve) => setTimeout(resolve));
    expect(read).toHaveBeenCalledTimes(1);
    controller.selectNode(map.id, 'node_1');
    expect(read).toHaveBeenLastCalledWith({ mapId: 'map_1', nodeId: 'node_1', sourceId: 'src_2' });
    replies[1]!({ ok: true, data: page('Zırva') });
    await vi.waitFor(() => expect(controller.getState().answers?.status).toBe('done'));
    expect(controller.getState().answers?.answers).toHaveLength(2);
  });
});

it('reads distinct sites before repeats without reviving blocked sources', () => {
  const results = ['www.a', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, i) => ({
    ...source('s' + i),
    url: 'https://' + name + '.example/' + i,
  }));
  const node = { ...map.nodes[0]!, resultIds: results.map((s) => s.id) };
  expect(answerPages({ ...map, results }, node, ['c.example'])).toEqual([
    's0',
    's2',
    's4',
    's5',
    's6',
    's7',
  ]);
  expect(answerPages({ ...map, results: results.slice(0, 3) }, node)).toEqual(['s0', 's2', 's1']);
});
