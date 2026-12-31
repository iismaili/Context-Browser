import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { buildContextVectors, TfIdfContextClusterer } from '../src/main/context-engine/clustering';
import {
  BraveSearchProvider,
  normalizeProviderResults,
  SearxngSearchProvider,
  SerpApiSearchProvider,
  type RawProviderResultItem,
} from '../src/main/context-engine/search-providers';
import {
  createR13SourceScorer,
  createSourceScorer,
} from '../src/main/context-engine/source-quality';
import {
  MAX_NODE_LABEL_LENGTH,
  validateContextMapIntegrity,
  type ContextMap,
  type Source,
} from '../src/shared/context-contracts';

function row(title: string, index: number, snippet = ''): RawProviderResultItem {
  return { title, url: `https://example.com/r15/${index}`, snippet };
}

function source(title: string, snippet = ''): Source {
  return { id: 'src_1', title, snippet, url: 'https://example.com/doc' };
}

describe('R15 bounded relevance optimization', () => {
  it('promotes complete Turkish suffix variants missed by the frozen R13 scorer', () => {
    const rows = [row('Futbol', 0), row('Enerjide depolama', 1), row('Enerjiler', 2)];
    assert.equal(normalizeProviderResults(rows, 1, 'enerji', 'r13')[0]?.title, 'Futbol');
    assert.equal(normalizeProviderResults(rows, 1, 'enerji')[0]?.title, 'Enerjide depolama');
    assert.equal(
      normalizeProviderResults([row('Futbol', 0), row('Enerji', 1)], 1, 'enerjide')[0]?.title,
      'Enerji',
    );
  });

  it('credits orthographic variants less than exact words, preserving original display', () => {
    const score = createSourceScorer('zekâ');
    assert.ok(score(source('zekâ')) > score(source('zeka')));
    assert.ok(score(source('zeka')) > 0);
    assert.equal(createR13SourceScorer('zekâ')(source('zeka')), 0);
    assert.equal(
      normalizeProviderResults([row('Yapay Zekâ', 0)], 1, 'yapay zeka')[0]?.title,
      'Yapay Zekâ',
    );
  });

  it('never treats substrings, numeric prefixes or short acronyms as inflection evidence', () => {
    for (const [query, title] of [
      ['ai', 'aile mail'],
      ['2026', '20260'],
      ['car', 'carpet'],
      ['cat', 'catlar'],
      ['enerji', 'bioenerji'],
      ['enerji', 'enerjix'],
      ['panel', 'panelx'],
    ]) {
      assert.equal(createSourceScorer(query ?? '')(source(title ?? '')), 0);
    }
  });

  it('gives exact title evidence priority over suffix variants in the same field', () => {
    const rows = [row('Enerjiler', 0), row('Enerji', 1), row('Enerjide', 2)];
    assert.equal(normalizeProviderResults(rows, 1, 'enerji')[0]?.title, 'Enerji');
  });

  it('values complementary title and snippet evidence over repetition', () => {
    const score = createSourceScorer('güneş enerji');
    assert.ok(score(source('Güneş', 'Enerji')) > score(source('Güneş', 'Güneş')));
    assert.equal(score(source('Güneş')), score(source('Güneş Güneş Güneş Güneş')));
  });

  it('preserves the earlier provider order for a zero-evidence or stopword-only query', () => {
    const rows = [row('Futbol', 0), row('Enerjiler', 1)];
    for (const query of ['unmatched', 've and the']) {
      assert.deepEqual(
        normalizeProviderResults(rows, 20, query).map((item) => item.title),
        ['Futbol', 'Enerjiler'],
      );
    }
  });

  it('applies R15 ranking through all actual adapters, not just a test helper', async () => {
    const rows = [row('Spor', 0), row('Enerjide', 1)];
    const response = (body: unknown) => Promise.resolve(Response.json(body));
    const providers = [
      new BraveSearchProvider({
        getApiKey: () => 'fixture-token',
        fetchImpl: () => response({ web: { results: rows } }),
      }),
      new SearxngSearchProvider({
        getBaseUrl: () => 'http://127.0.0.1:8080',
        fetchImpl: () => response({ results: rows }),
      }),
      new SerpApiSearchProvider({
        getApiKey: () => 'fixture-token',
        fetchImpl: () => response({ organic_results: rows }),
      }),
    ];
    for (const provider of providers) {
      assert.equal((await provider.search('enerji', { maxResults: 1 }))[0]?.title, 'Enerjide');
    }
  });
});

describe('R15 context optimization', () => {
  it('uses title weight without inventing cross-field or repeated-title bigrams', () => {
    const vec = buildContextVectors('query', [source('panel batarya', 'lityum')])[0];
    assert.ok(vec);
    assert.ok(vec.has('panel_batarya'));
    assert.ok(!vec.has('batarya_panel'));
    assert.ok(!vec.has('batarya_lityum'));
    assert.ok((vec.get('panel') ?? 0) > (vec.get('lityum') ?? 0));
  });

  it('does not bridge phrases across excluded terms or Turkish and English CTA words', () => {
    const vec = buildContextVectors('enerji', [
      source('panel enerji batarya click subscribe lityum ve depolama tıklayın abone'),
    ])[0];
    assert.ok(vec);
    for (const term of [
      'panel_batarya',
      'batarya_lityum',
      'lityum_depolama',
      'enerji',
      'click',
      'subscribe',
      'tıklayın',
      'abone',
    ]) {
      assert.ok(!vec.has(term), term);
    }
  });

  it('excludes normalized query spelling without modifying displayed terms', () => {
    const vec = buildContextVectors('İstanbul zekâ', [source('ISTANBUL zeka Güneş')])[0];
    assert.ok(vec);
    assert.deepEqual([...vec.keys()], ['güneş']);
  });

  it('does not invent shared graph memberships from CTA boilerplate alone', async () => {
    const results = normalizeProviderResults(
      Array.from({ length: 12 }, (_, i) => row(`belge${i}`, i, 'click subscribe '.repeat(30))),
    );
    const nodes = await new TfIdfContextClusterer().cluster('test', results);
    assert.equal(nodes.flatMap((node) => node.resultIds).length, results.length);
    assert.ok(nodes.every((node) => !/click|subscribe/i.test(node.label)));
  });

  it('keeps labels unique even when several primary groups have identical long titles', async () => {
    const results = normalizeProviderResults(
      Array.from({ length: 8 }, (_, i) => row('enerji ' + 'a'.repeat(170), i)),
    );
    const nodes = await new TfIdfContextClusterer().cluster('enerji', results);
    assert.equal(
      new Set(nodes.map((node) => node.label.toLocaleLowerCase('tr-TR'))).size,
      nodes.length,
    );
    assert.ok(nodes.every((node) => node.label.length <= MAX_NODE_LABEL_LENGTH));
  });

  it('is deterministic, bounded and complete with the maximum validated source count', async () => {
    const results = normalizeProviderResults(
      Array.from({ length: 100 }, (_, i) =>
        row(`Enerji ${i} kategori${i % 6}`, i, ('batarya lityum depolama ' + i + ' ').repeat(100)),
      ),
      20,
      'enerji',
    );
    const clusterer = new TfIdfContextClusterer();
    const nodes = await clusterer.cluster('enerji', results);
    const map: ContextMap = {
      id: 'map_r15',
      query: 'enerji',
      results,
      nodes,
      revision: 1,
      mode: 'tfidf',
      cached: false,
      createdAt: '2026-12-29T00:00:00.000Z',
    };
    assert.ok(validateContextMapIntegrity(map).ok);
    assert.equal(results.length, 20);
    assert.ok(nodes.length >= 5 && nodes.length <= 8);
    assert.deepEqual(await clusterer.cluster('enerji', results), nodes);
    for (const result of results) {
      const memberships = nodes.filter((node) => node.resultIds.includes(result.id)).length;
      assert.ok(memberships >= 1 && memberships <= 2);
    }
  });
});
