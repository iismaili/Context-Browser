import { describe, expect, it, vi } from 'vitest';
import { createComparison } from '../src/main/context-integration/page-answers';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import { comparisonFinding } from '../src/renderer/src/context/comparison-model';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import {
  comparisonAsTable,
  parseComparison,
  parseEngineComparison,
  splitNames,
  suggestOptions,
  validateComparison,
  type Comparison,
  type ComparisonRequest,
} from '../src/shared/comparison';
import type { ContextMap, Outcome } from '../src/shared/context-contracts';
import { cleanDraft } from '../src/shared/notebook';

const source = (id: string) => ({ id, title: id, url: `https://${id}.example/`, snippet: 'özet' });
const map: ContextMap = {
  id: 'map_1',
  query: 'ssd ile hdd farkı',
  nodes: [{ id: 'n1', label: 'Konu', description: '', subquery: 'q', resultIds: ['s1', 's2'] }],
  results: [source('s1'), source('s2'), source('s3')],
  revision: 1,
  createdAt: '2026-12-30T00:00:00.000Z',
  mode: 'tfidf',
  cached: false,
};
const request: ComparisonRequest = {
  mapId: 'map_1',
  options: ['SSD', 'HDD'],
  criteria: [],
  sourceIds: ['s3', 's1'],
};
const engineReply = {
  criteria: ['Hız', 'Ses'],
  cells: [
    [
      { page: 1, value: 'yüksek', text: 'Hız | yüksek | düşük', table: true },
      { page: 1, value: 'düşük', text: 'Hız | yüksek | düşük', table: true },
    ],
    [{ page: 0, value: 'Sessiz çalışır.', text: 'SSD sessiz çalışır.', table: false }, null],
  ],
  read: 2,
};
const cell = (sourceId: string, value: string, text: string, table: boolean) => ({
  sourceId,
  value,
  text,
  table,
});
const comparison: Comparison = {
  criteria: ['Hız', 'Ses'],
  cells: [
    [
      cell('s1', 'yüksek', 'Hız | yüksek | düşük', true),
      cell('s1', 'düşük', 'Hız | yüksek | düşük', true),
    ],
    [cell('s3', 'Sessiz çalışır.', 'SSD sessiz çalışır.', false), null],
  ],
  read: 2,
};

describe('comparison table', () => {
  it('reads the options from the search only when it names them', () => {
    expect(suggestOptions('React mi Vue mu?')).toEqual(['React', 'Vue']);
    expect(suggestOptions('hibrit mi yoksa elektrikli mi almalı')).toEqual([
      'hibrit',
      'elektrikli',
    ]);
    expect(suggestOptions('ssd ile hdd arasındaki farklar')).toEqual(['ssd', 'hdd']);
    expect(suggestOptions('postgresql vs mysql')).toEqual(['postgresql', 'mysql']);
    expect(suggestOptions('mars ile venüs karşılaştırma')).toEqual(['mars', 'venüs']);
    for (const other of ['Bartın gezilecek yerler', 'süt ile yapılan tatlılar', 'fark nedir', 'ev'])
      expect(suggestOptions(other)).toEqual([]);
  });

  it('accepts only bounded lists of different names', () => {
    expect(splitNames(' iPhone 15 , Galaxy  S24,, iphone 15 ; ?')).toEqual([
      'iPhone 15',
      'Galaxy S24',
    ]);
    expect(validateComparison(request)).toEqual({ ok: true, value: request });
    for (const change of [
      { options: ['SSD'] },
      { options: ['SSD', 'ssd'] },
      { options: ['a', 'b', 'c', 'd', 'e'] },
      { options: ['SSD', ' '] },
      { options: ['SSD', 'x'.repeat(61)] },
      { criteria: Array.from({ length: 9 }, (_, i) => `c${i}`) },
      { criteria: [1] },
      { sourceIds: [] },
      { sourceIds: ['s1', 's1'] },
      { url: 'https://x.example' },
    ])
      expect(validateComparison({ ...request, ...change }).ok).toBe(false);
  });

  it('shows no value without a page to check it on', () => {
    expect(parseEngineComparison(engineReply, request)).toEqual(comparison);
    expect(parseEngineComparison({ ...engineReply, cells: [[null]] }, request)).toBeNull();
    const stray = { ...engineReply, criteria: ['Hız'], cells: [[{ page: 7, value: 'x' }, null]] };
    expect(parseEngineComparison(stray, request)?.cells).toEqual([[null, null]]);
    expect(parseComparison(comparison, request)).toEqual(comparison);
    expect(parseComparison(comparison, { ...request, sourceIds: ['s9'] })?.cells.flat()).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it('sends the chosen pages of the stored map to the local engine', async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(Response.json(engineReply)),
    );
    const compare = createComparison({
      engine: { getMap: (id) => Promise.resolve(id === map.id ? map : null) },
      getOrigin: () => 'http://127.0.0.1:8767',
      fetchImpl,
    });
    expect(await compare(request)).toEqual({ ok: true, data: comparison });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url instanceof URL && url.href).toBe('http://127.0.0.1:8767/compare');
    expect(Object.keys(JSON.parse(init?.body as string) as object).sort()).toEqual([
      'criteria',
      'options',
      'pages',
    ]);
    expect(await compare({ ...request, sourceIds: ['s9'] })).toMatchObject({ ok: false });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('becomes a notebook entry that quotes every page row once', () => {
    const finding = comparisonFinding(['SSD', 'HDD'], comparison, 20);
    expect(finding.passages).toEqual([
      { sourceId: 's1', text: 'Hız | yüksek | düşük' },
      { sourceId: 's3', text: 'SSD sessiz çalışır.' },
    ]);
    const quotes = [{ title: 's1', url: 'https://s1.example/', text: 'x' }];
    const kept = cleanDraft({ topic: 'q', title: finding.title, text: finding.text, quotes });
    expect(kept?.text).toBe('Hız — SSD: yüksek | HDD: düşük\nSes — SSD: Sessiz çalışır. | HDD: —');
  });

  it('is copied as a table in which no page text can become a formula', () => {
    const risky = structuredClone(comparison);
    risky.cells[0]![0]!.value = '=HYPERLINK("https://x.example")';
    const lines = comparisonAsTable(['SSD', 'HDD'], risky, (id) => `https://${id}.example/`);
    expect(lines.split('\n').map((line) => line.split('\t'))).toEqual([
      ['Ölçüt', 'SSD', 'HDD', 'Kaynaklar'],
      ['Hız', `'=HYPERLINK("https://x.example")`, 'düşük', 'https://s1.example/'],
      ['Ses', 'Sessiz çalışır.', '', 'https://s3.example/'],
    ]);
  });

  const start = async (compare: (r: ComparisonRequest) => Promise<Outcome<Comparison>>) => {
    const client = {
      run: () => Promise.resolve({ ok: true, data: map }),
      cancel: vi.fn(),
      compare: vi.fn(compare),
      relevance: () => Promise.resolve({ ok: true, data: { off: ['s2'] } }),
      deleteHistory: () => Promise.resolve({ ok: true, data: { answersDeleted: true } }),
    };
    const copyText = vi.fn(() => Promise.resolve(true));
    const controller = new ContextWorkspaceController(
      client as unknown as ContextClient,
      true,
      () => {},
      { readAnswers: true, copyText },
    );
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery('ssd ile hdd farkı');
    await controller.run();
    const state = controller.getState().search;
    if (state.status !== 'success') throw new Error('no map');
    return { controller, compare: client.compare, shown: state.map, copyText };
  };

  it('fills one table at a time from the pages that are not hidden', async () => {
    const { controller, compare, shown, copyText } = await start(() =>
      Promise.resolve({ ok: true, data: comparison }),
    );
    expect(await controller.copyComparison(shown.id)).toBe(false);
    const first = controller.compare(shown.id, ['SSD', 'HDD'], []);
    void controller.compare(shown.id, ['A', 'B'], []);
    expect(controller.getState().comparison).toMatchObject({ status: 'reading' });
    await first;
    expect(compare).toHaveBeenCalledOnce();
    expect(compare.mock.calls[0]?.[0].sourceIds).not.toContain('s2');
    expect(controller.getState().comparison).toMatchObject({
      status: 'done',
      options: ['SSD', 'HDD'],
      result: comparison,
    });
    expect(await controller.copyComparison(shown.id)).toBe(true);
    expect(copyText).toHaveBeenCalledOnce();
  });

  it('forgets a table whose map is deleted while it is filled', async () => {
    let done: (value: Outcome<Comparison>) => void = () => {};
    const { controller, shown } = await start(() => new Promise((resolve) => (done = resolve)));
    const comparing = controller.compare(shown.id, ['SSD', 'HDD'], ['hız']);
    await vi.waitFor(() => expect(controller.getState().comparison).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve));
    await controller.deleteHistory(null);
    done({ ok: true, data: comparison });
    await comparing;
    expect(controller.getState().comparison).toBeNull();
  });
});
