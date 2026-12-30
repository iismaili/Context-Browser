import { describe, expect, it, vi } from 'vitest';
import { createMapQuestion } from '../src/main/context-integration/page-answers';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import type { ContextMap, Outcome } from '../src/shared/context-contracts';
import {
  MAX_QUESTION_LENGTH,
  parseEngineAnswer,
  parseMapAnswer,
  validateMapQuestion,
  type MapAnswer,
  type MapQuestionRequest,
} from '../src/shared/map-question';

const source = (id: string) => ({ id, title: id, url: `https://${id}.example/`, snippet: 'özet' });
const map: ContextMap = {
  id: 'map_1',
  query: 'ekoloji',
  nodes: [{ id: 'n1', label: 'Konu', description: '', subquery: 'q', resultIds: ['s1', 's2'] }],
  results: [source('s1'), source('s2'), source('s3')],
  revision: 1,
  createdAt: '2026-12-30T00:00:00.000Z',
  mode: 'tfidf',
  cached: false,
};
const answer: MapAnswer = { answer: 'A.', passages: [{ sourceId: 's1', text: 'a' }], read: 2 };

describe('questions to a map', () => {
  it('accepts only bounded questions about named pages', () => {
    const good = { mapId: 'map_1', question: ' kaç  metre? ', sourceIds: ['s1'] };
    expect(validateMapQuestion(good)).toEqual({
      ok: true,
      value: { ...good, question: 'kaç metre?' },
    });
    for (const bad of [
      null,
      { ...good, url: 'https://x.example' },
      { ...good, question: '  ' },
      { ...good, question: 'a'.repeat(MAX_QUESTION_LENGTH + 1) },
      { ...good, sourceIds: [] },
      { ...good, sourceIds: ['s1', 's1'] },
      { ...good, sourceIds: Array.from({ length: 21 }, (_, i) => `s${i}`) },
    ])
      expect(validateMapQuestion(bad).ok).toBe(false);
  });

  it('never shows an answer without a page to check it on', () => {
    const passages = [{ page: 0, text: 'a' }];
    expect(parseEngineAnswer({ answer: 'A.', passages, read: 2 }, ['s1'])).toEqual(answer);
    expect(parseEngineAnswer({ answer: 'A.', passages, read: 2 }, [])).toBeNull();
    expect(parseEngineAnswer({ answer: 'A.', passages: [], read: 2 }, ['s1'])).toBeNull();
    expect(parseEngineAnswer({ answer: '', passages: [], read: 0 }, ['s1'])).not.toBeNull();
    expect(parseMapAnswer(answer, ['s1'])).toEqual(answer);
    expect(parseMapAnswer(answer, ['s2'])).toBeNull();
  });

  it('sends the chosen pages of the stored map to the local engine', async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(Response.json({ answer: 'A.', passages: [{ page: 1, text: 'a' }], read: 2 })),
    );
    const ask = createMapQuestion({
      engine: { getMap: (id) => Promise.resolve(id === map.id ? map : null) },
      getOrigin: () => 'http://127.0.0.1:8767',
      fetchImpl,
    });
    const request = { mapId: 'map_1', question: 'q?', sourceIds: ['s3', 's1'] };
    expect(await ask(request)).toEqual({ ok: true, data: answer });
    const sent = JSON.parse(fetchImpl.mock.calls[0]?.[1]?.body as string) as { pages: object[] };
    expect(sent.pages[0]).toEqual({ title: 's3', url: 'https://s3.example/', snippet: 'özet' });
    expect(await ask({ ...request, mapId: 'map_2' })).toMatchObject({ ok: false });
    expect(await ask({ ...request, sourceIds: ['s9'] })).toMatchObject({ ok: false });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  const start = async (ask: (request: MapQuestionRequest) => Promise<Outcome<MapAnswer>>) => {
    const client = {
      run: () => Promise.resolve({ ok: true, data: map }),
      cancel: vi.fn(),
      ask: vi.fn(ask),
      relevance: () => Promise.resolve({ ok: true, data: { off: ['s2'] } }),
      deleteHistory: () => Promise.resolve({ ok: true, data: { answersDeleted: true } }),
    };
    const controller = new ContextWorkspaceController(
      client as unknown as ContextClient,
      true,
      () => {},
      { readAnswers: true },
    );
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery('ekoloji');
    await controller.run();
    const state = controller.getState().search;
    if (state.status !== 'success') throw new Error('no map');
    return { controller, ask: client.ask, shown: state.map };
  };

  it('asks once at a time, leaves hidden pages out and keeps earlier answers', async () => {
    const { controller, ask, shown } = await start(() =>
      Promise.resolve({ ok: true, data: answer }),
    );
    const first = controller.askMap(shown.id, '  ilk   soru? ');
    void controller.askMap(shown.id, 'ikinci?');
    expect(controller.getState().questions).toMatchObject([
      { question: 'ilk soru?', status: 'reading' },
    ]);
    await first;
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0]?.[0].sourceIds).not.toContain('s2');
    await controller.askMap(shown.id, 'ikinci?');
    await controller.askMap(shown.id, 'ilk soru?');
    expect(controller.getState().questions.map(({ question }) => question)).toEqual([
      'ilk soru?',
      'ikinci?',
    ]);
    expect(controller.getState().questions[0]).toMatchObject({ status: 'done', answer });
  });

  it('forgets a question whose map is deleted while it is answered', async () => {
    let done: (value: Outcome<MapAnswer>) => void = () => {};
    const { controller, shown } = await start(() => new Promise((resolve) => (done = resolve)));
    const asking = controller.askMap(shown.id, 'soru?');
    await vi.waitFor(() => expect(controller.getState().questions).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve));
    await controller.deleteHistory(null);
    done({ ok: true, data: answer });
    await asking;
    expect(controller.getState().questions).toEqual([]);
  });
});
