import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SitePreferenceStore } from '../src/main/browser/session-store';
import { ContextEngine, createDeterministicTestEngine } from '../src/main/context-engine';
import { createSummary } from '../src/main/context-integration/page-answers';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import type { TopicAnswer } from '../src/renderer/src/context/answer-model';
import {
  citeSummary,
  summaryEvidence,
  summaryItems,
} from '../src/renderer/src/context/summary-model';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import type { ContextMap } from '../src/shared/context-contracts';
import { buildReport } from '../src/shared/report';
import { parseSummaryDraft, validateSummaryRequest } from '../src/shared/research-summary';
import {
  arrangeResults,
  isListedSite,
  parseSitePreferences,
  validateSetSite,
} from '../src/shared/site-preferences';
import { linkToPassage, withoutPassage } from '../src/shared/text-fragment';

const source = (id: string, host: string, snippet = '') => ({
  id,
  title: `Sayfa ${id}`,
  url: `https://${host}/`,
  snippet,
});
const map: ContextMap = {
  id: 'map_1',
  query: 'bartında ne yenir',
  nodes: [
    { id: 'n1', label: 'Mutfak', description: '', subquery: 'x', resultIds: ['s1', 's2', 's3'] },
  ],
  results: [source('s1', 'a.example'), source('s2', 'b.example'), source('s3', 'c.example')],
  revision: 1,
  createdAt: '2026-12-30T00:00:00.000Z',
  mode: 'tfidf',
  cached: false,
};
const answer = (label: string, quotes: Record<string, string>): TopicAnswer => ({
  id: label,
  label,
  quote: Object.values(quotes)[0] ?? '',
  quotes,
  sourceIds: Object.keys(quotes),
});

describe('jumping to a passage', () => {
  it('marks short passages whole and long ones by their ends', () => {
    expect(linkToPassage('https://a.example/x', 'mısır - unu, et suyu, süt')).toBe(
      'https://a.example/x#:~:text=m%C4%B1s%C4%B1r%20%2D%20unu%2C%20et%20suyu%2C%20s%C3%BCt',
    );
    const long = Array.from({ length: 20 }, (_, i) => `k${i}`).join(' ');
    expect(linkToPassage('https://a.example/x#bolum', long)).toBe(
      'https://a.example/x#bolum:~:text=k0%20k1%20k2%20k3%20k4%20k5,k16%20k17%20k18%20k19',
    );
    expect(linkToPassage('https://a.example/', '  ')).toBe('https://a.example/');
    expect(linkToPassage('https://a.example/', 'Uzun Köy Böreği')).toMatch(
      /:~:text=Uzun%20K%C3%B6y%20B%C3%B6re%C4%9Fi&text=K%C3%B6y%20B%C3%B6re%C4%9Fi$/,
    );
  });

  it('looks for the name of a table row, which the page has without separators', () => {
    expect(linkToPassage('https://a.example/', 'Ses | Sessiz | Duyulabilir')).toBe(
      'https://a.example/#:~:text=Ses',
    );
  });

  it('drops the possibly cut last word of a long passage', () => {
    const cut = `${'kelime '.repeat(33)}yarı`;
    expect(cut.length).toBeGreaterThanOrEqual(235);
    expect(linkToPassage('https://a.example/', cut)).not.toContain('yar');
  });

  it('never keeps the passage in the shown address', () => {
    expect(withoutPassage('https://a.example/x#:~:text=a')).toBe('https://a.example/x');
    expect(withoutPassage('https://a.example/x#b:~:text=a')).toBe('https://a.example/x#b');
    expect(withoutPassage('https://a.example/x#b')).toBe('https://a.example/x#b');
  });
});

describe('site preferences', () => {
  const folders: string[] = [];
  afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true })));

  it('hides and prefers a site with its subdomains only', () => {
    expect(isListedSite('https://www.blog.a.example/x', ['a.example'])).toBe(true);
    expect(isListedSite('https://nota.example/', ['a.example'])).toBe(false);
    expect(isListedSite('https://a.example/', ['blog.a.example'])).toBe(false);
    const arranged = arrangeResults(map.results, {
      blocked: ['a.example'],
      preferred: ['c.example'],
    });
    expect(arranged.map(({ id }) => id)).toEqual(['s3', 's2']);
  });

  it('accepts only a plain host and a known choice', () => {
    expect(validateSetSite({ host: 'a.example', preference: 'blocked' }).ok).toBe(true);
    for (const bad of [
      { host: 'https://a.example', preference: 'blocked' },
      { host: 'a.example', preference: 'x' },
      { host: 'a.example' },
      { host: 'a.example', preference: null, path: '/x' },
    ])
      expect(validateSetSite(bad).ok).toBe(false);
    expect(parseSitePreferences({ blocked: ['a.example', 3, '../x'], preferred: [] })).toEqual({
      blocked: ['a.example'],
      preferred: [],
    });
  });

  it('keeps one choice per site on disk and survives a damaged file', () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'sites-'));
    folders.push(folder);
    const file = path.join(folder, 'sites.json');
    const store = new SitePreferenceStore(file);
    store.set({ host: 'a.example', preference: 'blocked' });
    store.set({ host: 'a.example', preference: 'preferred' });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      blocked: [],
      preferred: ['a.example'],
    });
    expect(new SitePreferenceStore(file).get().preferred).toEqual(['a.example']);
    writeFileSync(file, '{');
    expect(new SitePreferenceStore(file).get()).toEqual({ blocked: [], preferred: [] });
  });

  it('arranges fresh results in the engine', async () => {
    const search = vi.fn(() => Promise.resolve(map.results));
    const engine = new ContextEngine({
      searchProviders: { hasConfiguredProvider: () => true, search } as never,
      arrangeResults: (results) =>
        arrangeResults(results, { blocked: ['b.example'], preferred: ['c.example'] }),
    });
    const result = await engine.run({ tabId: 'tab_1', requestId: 'r1', query: 'soru' });
    expect(result.ok && result.data.results.map(({ id }) => id)).toEqual(['s3', 's1']);
  });
});

describe('cited summary', () => {
  const soup = 'Pumpum çorbası mısır unu ve sütle pişirilir.';
  const answers = [
    answer('Pumpum Çorbası', { s1: 'Pumpum Çorbası', s2: soup }),
    answer('Mantı', { s1: 'Mantı fırında pişirilen bir yemektir.' }),
  ];

  it('takes the passage from the page that has it and skips hidden sites', () => {
    expect(summaryEvidence(map, [{ answers, points: {} }], [answers[0]!])).toEqual([
      { label: 'Pumpum Çorbası', text: soup, sourceId: 's2', direct: false },
      {
        label: 'Mantı',
        text: 'Mantı fırında pişirilen bir yemektir.',
        sourceId: 's1',
        direct: false,
      },
    ]);
    expect(
      summaryEvidence(map, [{ answers, points: {} }], [], ['b.example']).map((e) => e.label),
    ).toEqual(['Mantı']);
  });

  it('leads with answering sentences and takes turns between sites', () => {
    const say = (name: string) => `${name} fırında uzun süre pişirilir.`;
    const names = ['Birinci', 'İkinci', 'Üçüncü'].map((name) => answer(name, { s1: say(name) }));
    const other = answer('Dördüncü', { s1: say('Dördüncü'), s2: say('Dördüncü') });
    const found = summaryEvidence(
      map,
      [{ answers: [...names, other], points: { s3: ['Yemek, pişirilmiş besindir.'] } }],
      [],
    );
    expect(found[0]).toMatchObject({ sourceId: 's3', direct: true });
    expect(found.slice(1, 3).map((e) => e.sourceId)).toEqual(['s1', 's2']);
    expect(summaryItems(map, found).map((item) => item.page)).toEqual([0, 1, 2, 1, 1]);
  });

  it('names what a page only lists and jumps to the first name', () => {
    const listed = ['Halışka', 'Ispıt', 'Mantı'].map((name) => answer(name, { s2: name }));
    const found = summaryEvidence(map, [{ answers: listed, points: {} }], []);
    expect(found).toMatchObject([
      { text: 'Sayfada adı geçenler: Halışka, Ispıt, Mantı.', find: 'Halışka', direct: true },
    ]);
    const cited = citeSummary({ sentences: [{ text: 'x', sources: [0] }], questions: [] }, found);
    expect(cited[0]?.citations[0]?.passage).toBe('Halışka');
  });

  it('uses search excerpts when little was read', () => {
    const snippet = 'Bu arama özeti altmış karakterden daha uzun olduğu için kullanılabilir.';
    const plain = { ...map, results: [source('s1', 'a.example', snippet)] };
    expect(summaryEvidence(plain, [], [])).toEqual([
      { label: 'Sayfa s1', text: snippet, sourceId: 's1', direct: false },
    ]);
  });

  it('numbers pages, not passages', () => {
    const evidence = [
      { label: 'A', text: 'a', sourceId: 's2', direct: false },
      { label: 'B', text: 'b', sourceId: 's2', direct: false },
      { label: 'C', text: 'c', sourceId: 's1', direct: false },
    ];
    const cited = citeSummary(
      {
        sentences: [
          { text: 'x', sources: [0, 1] },
          { text: 'y', sources: [2, 1] },
        ],
        questions: [],
      },
      evidence,
    );
    expect(cited.map((s) => s.citations.map((c) => [c.number, c.passage]))).toEqual([
      [[1, 'a']],
      [
        [2, 'c'],
        [1, 'b'],
      ],
    ]);
  });

  it('refuses sentences without a real passage and oversized requests', () => {
    expect(
      parseSummaryDraft(
        {
          sentences: [
            { text: 'x', sources: [0, 7, -1] },
            { text: 'y', sources: [9] },
          ],
          questions: ['q?', 3],
        },
        2,
      ),
    ).toEqual({ sentences: [{ text: 'x', sources: [0] }], questions: ['q?'] });
    expect(parseSummaryDraft({ sentences: [] }, 2)).toBeNull();
    const items = [{ label: 'a', text: 'b', page: 0, direct: false }];
    expect(validateSummaryRequest({ mapId: 'map_1', items }).ok).toBe(true);
    for (const bad of [
      [],
      Array(17).fill(items[0]),
      [{ ...items[0], text: 'x'.repeat(601) }],
      [{ ...items[0], page: 99 }],
    ])
      expect(validateSummaryRequest({ mapId: 'map_1', items: bad }).ok).toBe(false);
  });

  it('asks the engine with the stored question, never one from the caller', async () => {
    const fetchImpl = vi.fn((_url: URL | string, _init?: RequestInit) =>
      Promise.resolve(Response.json({ sentences: [], questions: [] })),
    );
    const summary = createSummary({
      engine: { getMap: (id) => Promise.resolve(id === map.id ? map : null) },
      getOrigin: () => 'http://127.0.0.1:8767',
      fetchImpl: fetchImpl,
    });
    const items = [{ label: 'a', text: 'b', page: 0, direct: false }];
    expect(await summary({ mapId: 'map_1', items })).toMatchObject({ ok: true });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('http://127.0.0.1:8767/summary');
    expect(await summary({ mapId: 'map_2', items })).toMatchObject({ ok: false });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('writes after reading all, opens the passage and follows a question', async () => {
    const engine = createDeterministicTestEngine();
    const openSource = vi.fn((_url: string, _beside: boolean) =>
      Promise.resolve('beside' as const),
    );
    const research = vi.fn();
    const closeBeside = vi.fn(() => Promise.resolve());
    const summary = vi.fn((_request: { items: { label: string; text: string }[] }) =>
      Promise.resolve({
        ok: true as const,
        data: {
          sentences: [{ text: 'Cümle.', sources: [0] }],
          questions: ['Mantı nasıl yapılır?'],
        },
      }),
    );
    const client = {
      run: engine.run.bind(engine),
      cancel: vi.fn(),
      answers: () =>
        Promise.resolve({
          ok: true,
          data: { answers: [{ label: 'Mantı', quote: soup }], points: [soup], source: 'page' },
        }),
      summary,
      setSite: ({ host }: { host: string }) =>
        Promise.resolve({ ok: true, data: { blocked: [host], preferred: [] } }),
    } as unknown as ContextClient;
    const controller = new ContextWorkspaceController(client, true, () => {}, {
      readAnswers: true,
      openSource,
      research,
      closeBeside,
    });
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery('Jaguar');
    await controller.run();
    const { search } = controller.getState();
    if (search.status !== 'success') throw new Error('map expected');
    await controller.toggleReadAll(search.map.id);
    const state = controller.getState();
    expect(summary).toHaveBeenCalledOnce();
    expect(state.summary).toMatchObject({ status: 'done' });
    expect(state.canSummarize).toBeNull();
    const cited = state.summary!.sentences[0]!.citations[0]!;
    await controller.setSplit(true);
    await controller.openSource(search.map.id, cited.sourceId, cited.passage);
    expect(openSource).toHaveBeenCalledWith(expect.stringContaining('#:~:text=Pumpum'), true);
    controller.researchQuestion(search.map.id, 'başka soru');
    controller.researchQuestion(search.map.id, 'Mantı nasıl yapılır?');
    expect(research).toHaveBeenCalledExactlyOnceWith('Mantı nasıl yapılır?');
    await controller.setSplit(false);
    expect(closeBeside).toHaveBeenCalledOnce();
    const { hostname } = new URL(search.map.results[0]!.url);
    expect(await controller.setSite({ host: hostname, preference: 'blocked' })).toBe(true);
    expect(controller.getState().sites.blocked).toEqual([hostname]);
  });

  it('goes into the report as escaped text with its pages', () => {
    const html = buildReport(
      map,
      () => [],
      new Date(0),
      [],
      [{ text: '<b>x</b>', sourceIds: ['s1'] }],
    );
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('>a.example</a>)');
  });
});
