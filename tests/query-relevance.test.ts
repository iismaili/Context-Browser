import { describe, expect, it, vi } from 'vitest';
import { SearxngSearchProvider, type FetchLike } from '../src/main/context-engine';
import {
  mentionsQuery,
  planQuery,
  queryTerms,
  rankByRelevance,
} from '../src/main/context-engine/query-relevance';

describe('Turkish query planning', () => {
  it('separates an inflected name with or without an apostrophe', () => {
    for (const query of ['bartında ne yenir', "Bartın'da ne yenir"]) {
      const plan = planQuery(query);
      expect(plan.subject).toBe('bartin');
      expect(plan.queries).toEqual(["Bartın'da ne yenir", 'Bartın yöresel yemekler']);
    }
    expect(planQuery('izmirde gezilecek yerler').queries).toEqual([
      "İzmir'de gezilecek yerler",
      'İzmir gezilecek yerler',
    ]);
  });

  it('sends other queries unchanged', () => {
    for (const query of ['jaguar', 'nerede ne yenir', 'react context api', 'panda belgeseli'])
      expect(planQuery(query)).toMatchObject({ queries: [query], subject: null });
  });
});

describe('result relevance', () => {
  const plan = planQuery('bartında ne yenir');
  const item = (title: string, url = 'https://a.test/') => ({ title, url, snippet: '' });

  it('drops results without the subject and ranks topical ones first', () => {
    const ranked = rankByRelevance(plan, [
      item('Kena: Scars of Kosmora'),
      item('Bartın Üniversitesi'),
      item('Sahurda Ne Yenir'),
      item('BARTIN Yöresel Yemekleri'),
      item('Rehber', 'https://a.test/bart%C4%B1n-gezi'),
    ]);
    expect(ranked.map((r) => r.title)).toEqual([
      'BARTIN Yöresel Yemekleri',
      'Bartın Üniversitesi',
      'Rehber',
    ]);
  });

  it('keeps everything when too few results confirm the subject', () => {
    expect(rankByRelevance(plan, [item('A'), item('Bartın')]).map((r) => r.title)).toEqual([
      'Bartın',
      'A',
    ]);
  });

  it('keeps the alternate wording in the shortlist even with 20 exact titles', async () => {
    const query = "İzmir'de ne yenir?";
    const alternative = 'https://example.org/local';
    const provider = new SearxngSearchProvider({
      getBaseUrl: () => 'http://127.0.0.1:8888',
      fetchImpl: (url) => {
        const text = new URL(url).searchParams.get('q');
        const results = text?.includes('yöresel')
          ? [{ title: 'İzmir yöresel yemekler', url: alternative, content: 'İzmir mutfağı' }]
          : Array.from({ length: 20 }, (_, i) => ({
              title: query,
              url: 'https://example.org/' + i,
              content: query,
            }));
        return Promise.resolve(Response.json({ results }));
      },
    });
    const sources = await provider.search(query);
    expect(sources).toHaveLength(20);
    expect(sources.map((s) => s.url)).toContain(alternative);
    expect(sources[0]?.title).toBe(query);
  });

  it('survives one failed wording and reports a total failure', async () => {
    const reply = () =>
      new Response(JSON.stringify({ results: [{ title: 'Bartın', url: 'https://a.test/' }] }));
    const partial: FetchLike = vi.fn((input: string | URL) =>
      Promise.resolve(
        new URL(input.toString()).searchParams.get('q')?.includes('yemekler')
          ? new Response(null, { status: 500 })
          : reply(),
      ),
    );
    const getBaseUrl = () => 'https://searx.example.org';
    const provider = new SearxngSearchProvider({ getBaseUrl, fetchImpl: partial });
    await expect(provider.search('bartında ne yenir')).resolves.toHaveLength(1);
    expect(partial).toHaveBeenCalledTimes(2);
    const down = new SearxngSearchProvider({
      getBaseUrl,
      fetchImpl: () => Promise.resolve(new Response(null, { status: 500 })),
    });
    await expect(down.search('bartında ne yenir')).rejects.toMatchObject({ retryable: true });
  });
});

describe('queries without a named subject', () => {
  const item = (title: string) => ({ title, url: 'https://a.test/', snippet: '' });
  const titles = (query: string, items: string[]) =>
    rankByRelevance(planQuery(query), items.map(item)).map((entry) => entry.title);

  it('ignores generic words and years', () => {
    expect(queryTerms('en iyi kulaklık 2026')).toEqual(['kulak']);
    expect(queryTerms('atatürk kimdir')).toEqual(['atatu']);
  });

  it('drops pages that share only a generic word', () => {
    const good = Array.from({ length: 8 }, (_, i) => `Kulaklık önerileri ${i}`);
    expect(titles('en iyi kulaklık 2026', ['İYİ Parti', ...good, 'Daha İyi'])).toEqual(good);
    // Too little evidence: the wording may simply differ, so nothing is hidden.
    expect(titles('en iyi kulaklık', ['İYİ Parti', 'Kulaklık'])).toHaveLength(2);
  });

  it('ranks pages that cover more of the query first', () => {
    expect(
      titles('python listeye eleman ekleme', [
        'Welcome to Python.org',
        'Emlakjet',
        'Python Liste İşlemleri: Ekleme',
        "Python'da Listeye Eleman Ekleme",
      ]),
    ).toEqual([
      "Python'da Listeye Eleman Ekleme",
      'Python Liste İşlemleri: Ekleme',
      'Welcome to Python.org',
      'Emlakjet',
    ]);
  });

  it('recognises results that have nothing to do with the query', () => {
    expect(mentionsQuery('asdkjhqwe zzxxq', [item('ZOAA'), item('Börze topic')])).toBe(false);
    expect(mentionsQuery('jaguar', [item('Jaguar Cars')])).toBe(true);
    expect(mentionsQuery('en iyi', [item('Başka')])).toBe(true);
  });
});

it('uses one scoped follow-up and keeps original results on failure', async () => {
  const original = ['a', 'a', 'b', 'c', 'd', 'e'].map((site, i) => ({
    title: 'Ankara yemek tarifleri ' + i,
    url: 'https://' + site + '.example/' + i,
  }));
  for (const fail of [false, true]) {
    const calls: string[] = [];
    const provider = new SearxngSearchProvider({
      getBaseUrl: () => 'http://127.0.0.1:8888',
      fetchImpl: (url) => {
        const query = new URL(url).searchParams.get('q') ?? '';
        calls.push(query);
        if (calls.length <= 2)
          return Promise.resolve(
            Response.json({
              results: original.slice(0, 5).concat({ ...original[5]!, title: 'Ankara gezi' }),
            }),
          );
        return Promise.resolve(
          fail
            ? new Response('', { status: 503 })
            : Response.json({
                results: [
                  { title: 'Bursa yemek tarifleri', url: 'https://bad.example' },
                  { title: 'Ankara yemek tarifleri', url: 'https://new.example' },
                ],
              }),
        );
      },
    });
    const sources = await provider.search("Ankara'da ne yenir?");
    expect(calls).toHaveLength(3);
    expect(sources).toHaveLength(6);
    expect(sources.some((s) => s.url.includes('bad.example'))).toBe(false);
    expect(sources.some((s) => s.url.includes('new.example'))).toBe(!fail);
  }
});

it('diversifies a broad topic using different publishers and keeps a fallback on timeout', async () => {
  const first = Array.from({ length: 6 }, (_, i) => ({
    title: i === 5 ? 'Ordu Belediyesi' : 'Ordu Haberleri ' + i,
    url: i === 5 ? 'https://ordu.bel.tr/' : 'https://a.example/' + i,
  }));
  const extra = [
    { title: 'Ordu Haber', url: 'https://a.example/new' },
    { title: 'İzmir Haber', url: 'https://other.example/' },
    { title: 'Ordu Haberleri', url: 'https://b.example/story' },
    { title: 'Ordu Haberleri', url: 'https://b.example/' },
    { title: 'Ordu Son Dakika Haberleri', url: 'https://c.example/' },
  ];
  for (const fail of [false, true]) {
    const calls: string[] = [];
    const provider = new SearxngSearchProvider({
      getBaseUrl: () => 'http://127.0.0.1:8888',
      fetchImpl: (url) => {
        calls.push(new URL(url).searchParams.get('q') ?? '');
        return Promise.resolve(
          fail && calls.length > 1
            ? new Response('', { status: 504 })
            : Response.json({ results: calls.length === 1 ? first : extra }),
        );
      },
    });
    const results = await provider.search('ordu');
    expect(calls).toEqual(['ordu', 'ordu haberler']);
    expect(results).toHaveLength(6);
    const urls = results.map((s) => s.url);
    expect(urls).toContain('https://ordu.bel.tr/');
    expect(urls).not.toContain('https://other.example/');
    expect(urls.includes('https://b.example/')).toBe(!fail);
    expect(urls.includes('https://c.example/')).toBe(!fail);
  }
});

describe('independent branch searches', () => {
  it('combines parallel wordings, ignores failed ones, scopes and deduplicates publishers', async () => {
    const queries: string[] = [];
    const provider = new SearxngSearchProvider({
      getBaseUrl: () => 'http://localhost:8888',
      fetchImpl: (url) => {
        const q = new URL(url).searchParams.get('q')!;
        queries.push(q);
        if (q.endsWith('siteleri')) return Promise.resolve(new Response(null, { status: 503 }));
        return Promise.resolve(
          Response.json({
            results: (q.endsWith('ler')
              ? [
                  ['İzmir Haberleri', 'www.a.test/story'],
                  ['İzmir Belediyesi Haberler', 'izmir.bel.tr/news/'],
                  ['Van Haberleri', 'b.test/'],
                ]
              : [
                  ['İzmir Haber', 'a.test/'],
                  ['İzmir Son Dakika', 'c.test/'],
                ]
            ).map(([title, host]) => ({ title, url: 'https://' + host, content: title })),
          }),
        );
      },
    });
    const results = await provider.search('İzmir Haberler', {
      branch: { query: 'İzmir', label: 'Haberler' },
    });
    expect(queries.sort()).toEqual(['İzmir haber', 'İzmir haber siteleri', 'İzmir haberler']);
    expect(results.map((s) => s.url).sort()).toEqual(['https://a.test/', 'https://c.test/']);
  });
  it('uses the selected topic for a different kind of branch', async () => {
    const provider = new SearxngSearchProvider({
      getBaseUrl: () => 'http://localhost:8888',
      fetchImpl: () =>
        Promise.resolve(
          Response.json({
            results: [
              { title: 'Konya Belediyesi', url: 'https://konya.bel.tr/', content: 'Konya' },
              { title: 'Konya Haberleri', url: 'https://news.test/', content: 'Konya' },
            ],
          }),
        ),
    });
    expect(
      (
        await provider.search('Konya Kamu kaynakları', {
          branch: { query: 'Konya', label: 'Kamu kaynakları' },
        })
      ).map((s) => s.url),
    ).toEqual(['https://konya.bel.tr/']);
  });
});
