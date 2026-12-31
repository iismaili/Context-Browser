import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { TfIdfContextClusterer } from '../src/main/context-engine/clustering';
import { ContextEngine } from '../src/main/context-engine/engine';
import {
  BraveSearchProvider,
  normalizeProviderResults,
  SearchProviderChain,
  SearxngSearchProvider,
  SerpApiSearchProvider,
  type RawProviderResultItem,
} from '../src/main/context-engine/search-providers';
import { CrossLinkSimilarityEngine } from '../src/main/context-engine/similarity';
import { sourceIdentityKey } from '../src/main/context-engine/source-quality';
import { createDeterministicTestEngine } from '../src/main/context-engine/test-adapter';
import { buildNetwork, sourceKey } from '../src/renderer/src/context/network-model';
import { validateContextMapIntegrity, type ContextMap } from '../src/shared/context-contracts';

function row(title: string, path: string, snippet = ''): RawProviderResultItem {
  return { title, url: `https://example.com/${path}`, snippet };
}

function fixtureRows(): RawProviderResultItem[] {
  return [
    'güneş paneli fotovoltaik üretim',
    'batarya depolama lityum kapasite',
    'rüzgar türbini kanat jeneratör',
    'jeotermal kuyu sıcaklık buhar',
    'hidroelektrik baraj su akış',
    'biyokütle atık metan biyogaz',
    'güneş paneli fotovoltaik batarya depolama lityum',
    'güneş paneli fotovoltaik üretim',
    'batarya depolama lityum kapasite',
  ].map((title, index) => row(title, String(index), title));
}

describe('R13 source relevance and identity', () => {
  it('ranks whole query terms ahead of partial hits before truncation', () => {
    const rows = [
      row('Futbol', 'sports'),
      row('Güneş', 'partial'),
      row('Araştırma', 'snippet', 'Güneş enerjisi'),
      row('GÜNEŞ ENERJİSİ', 'strong', 'Güneş enerjisi'),
    ];
    assert.deepEqual(
      normalizeProviderResults(rows, 3, 'güneş enerjisi').map((source) => source.url),
      ['https://example.com/strong', 'https://example.com/partial', 'https://example.com/snippet'],
    );
  });

  it('matches mixed Turkish and English case, short terms and numeric queries', () => {
    const records = [row('Başka bir konu', 'other'), row('AI İSTANBUL 2026', 'match')];
    for (const query of ['ai', 'İstanbul', '2026', 'AI ISTANBUL 2026']) {
      assert.equal(
        normalizeProviderResults(records, 1, query)[0]?.url,
        'https://example.com/match',
      );
    }
  });

  it('keeps provider order on equal evidence and retains nonmatching sources', () => {
    const records = [row('Alpha', 'a'), row('Beta', 'b'), row('Gamma', 'c')];
    assert.deepEqual(
      normalizeProviderResults(records, 20, 'unseen').map((source) => source.title),
      ['Alpha', 'Beta', 'Gamma'],
    );
    assert.equal(normalizeProviderResults(records, NaN).length, 3);
  });

  it('deduplicates tracking variants without changing the selected navigation URL', () => {
    const records = [
      row('Belge', 'Guide?lang=TR&utm_source=news'),
      row('Güneş enerjisi', 'Guide?lang=TR&fbclid=abc'),
    ];
    const sources = normalizeProviderResults(records, 20, 'güneş enerjisi');
    assert.equal(sources.length, 1);
    assert.equal(sources[0]?.url, 'https://example.com/Guide?lang=TR&fbclid=abc');
    assert.equal(
      sourceIdentityKey('HTTPS://EXAMPLE.COM/Guide?lang=TR&utm_source=x'),
      'https://example.com/Guide?lang=TR',
    );
  });

  it('preserves distinct path, meaningful query case, query order and fragment', () => {
    const paths = ['Guide', 'guide', 'Guide?q=TR', 'Guide?q=tr', 'Guide#A', 'Guide#a'];
    assert.equal(normalizeProviderResults(paths.map((path) => row('Doc', path))).length, 6);
    assert.notEqual(
      sourceIdentityKey('https://example.com/a?a=1&b=2'),
      sourceIdentityKey('https://example.com/a?b=2&a=1'),
    );
    assert.equal(
      sourceIdentityKey('https://example.com/a?q=a%20b&utm_medium=x#Route'),
      'https://example.com/a?q=a%20b#Route',
    );
  });

  it('rejects unsafe source URLs and respects candidate and result caps', () => {
    const records = Array.from({ length: 101 }, (_, index) => row('Belge', String(index)));
    records[0] = { title: 'Hedef', url: 'javascript:alert(1)', snippet: '' };
    records[100] = row('Hedef', 'outside');
    const results = normalizeProviderResults(records, Infinity, 'hedef');
    assert.equal(results.length, 20);
    assert.ok(results.every((source) => source.url.startsWith('https://')));
    assert.ok(results.every((source) => !source.url.endsWith('/outside')));
    assert.equal(new Set(results.map((source) => source.id)).size, results.length);
  });

  it('applies the same query-aware ranking to all three real provider adapters', async () => {
    const results = [row('Spor', 'sports'), row('Güneş enerjisi', 'energy')];
    const response = (body: unknown) => Promise.resolve(Response.json(body));
    const providers = [
      new BraveSearchProvider({
        getApiKey: () => 'fixture-token',
        fetchImpl: () => response({ web: { results } }),
      }),
      new SearxngSearchProvider({
        getBaseUrl: () => 'http://127.0.0.1:8080',
        fetchImpl: () => response({ results }),
      }),
      new SerpApiSearchProvider({
        getApiKey: () => 'fixture-token',
        fetchImpl: () => response({ organic_results: results }),
      }),
    ];
    for (const provider of providers) {
      assert.equal(
        (await provider.search('güneş enerjisi', { maxResults: 1 }))[0]?.url,
        'https://example.com/energy',
      );
    }
  });
});

describe('R13 contextual relationships', () => {
  it('creates a single shared source vertex for a strong interdisciplinary bridge', async () => {
    const sources = normalizeProviderResults(fixtureRows());
    const nodes = await new TfIdfContextClusterer().cluster('enerji', sources);
    const bridge = sources[6];
    assert.ok(bridge);
    const memberships = nodes.filter((node) => node.resultIds.includes(bridge.id));
    assert.equal(memberships.length, 2);
    const labels = memberships.map((node) => node.label.toLocaleLowerCase('tr-TR'));
    assert.ok(labels.some((label) => label.includes('güneş')));
    assert.ok(labels.some((label) => label.includes('batarya')));
    const map: ContextMap = {
      id: 'map_fixture',
      query: 'enerji',
      results: sources,
      nodes,
      mode: 'tfidf',
      revision: 1,
      createdAt: '2026-12-29T00:00:00.000Z',
      cached: false,
    };
    assert.ok(validateContextMapIntegrity(map).ok);
    const graph = buildNetwork(map);
    assert.equal(graph.vertices.filter((vertex) => vertex.key === sourceKey(bridge.id)).length, 1);
    assert.equal(graph.edges.filter((edge) => edge.to === sourceKey(bridge.id)).length, 2);
    for (const source of sources) {
      const count = nodes.filter((node) => node.resultIds.includes(source.id)).length;
      assert.ok(count >= 1 && count <= 2);
    }
    assert.deepEqual(await new TfIdfContextClusterer().cluster('enerji', sources), nodes);
  });

  it('does not generate bridges based only on query words or a single shared word', async () => {
    const records = [
      'enerji model güneş',
      'enerji model batarya',
      'enerji model rüzgar',
      'enerji model termal',
      'enerji model baraj',
      'enerji model biyogaz',
      'enerji model robot',
      'enerji model futbol',
      'enerji model sinema',
    ].map((title, index) => row(title, String(index), title));
    const sources = normalizeProviderResults(records);
    const nodes = await new TfIdfContextClusterer().cluster('enerji', sources);
    assert.equal(nodes.flatMap((node) => node.resultIds).length, sources.length);
  });

  it('spreads zero-evidence ties without inventing extra memberships', async () => {
    const sources = normalizeProviderResults(
      Array.from({ length: 20 }, (_, index) => row(`belge${index}`, String(index))),
    );
    const nodes = await new TfIdfContextClusterer().cluster('test', sources);
    const sizes = nodes.map((node) => node.resultIds.length);
    assert.equal(
      sizes.reduce((sum, size) => sum + size, 0),
      20,
    );
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
  });

  it('retains empty and degraded map behavior', async () => {
    const clusterer = new TfIdfContextClusterer();
    for (const count of [0, 1, 2, 3, 4]) {
      const results = normalizeProviderResults(fixtureRows().slice(0, count));
      const nodes = await clusterer.cluster('enerji', results);
      assert.equal(nodes.length, count);
      assert.equal(nodes.flatMap((node) => node.resultIds).length, count);
    }
  });

  it('compares shared-source URLs using the same conservative identity across maps', () => {
    function makeMap(id: string, url: string, title: string): ContextMap {
      return {
        id,
        query: 'test',
        revision: 1,
        cached: false,
        mode: 'tfidf',
        createdAt: '2026-12-29T00:00:00.000Z',
        results: [{ id: 'src_1', url, title, snippet: '' }],
        nodes: [
          { id: 'node_1', label: title, description: title, subquery: title, resultIds: ['src_1'] },
        ],
      };
    }
    const source = makeMap('map_a', 'https://example.com/Guide?utm_source=a', 'güneş paneli');
    const same = makeMap('map_b', 'https://example.com/Guide?fbclid=b', 'güneş paneli');
    const distinct = makeMap('map_c', 'https://example.com/guide', 'güneş paneli');
    const engine = new CrossLinkSimilarityEngine({ threshold: 0 });
    // Use less identical text in both candidates to avoid saturating the blended score.
    const sameNode = same.nodes[0];
    const distinctNode = distinct.nodes[0];
    assert.ok(sameNode && distinctNode);
    sameNode.description = 'fotovoltaik hücre üretimi';
    distinctNode.description = 'fotovoltaik hücre üretimi';
    const matches = engine.computeCrossLinks(source, [source, distinct, same])?.items;
    assert.ok(matches);
    assert.equal(matches.length, 2);
    assert.equal(matches[0]?.targetMapId, same.id);
    assert.ok((matches[0]?.similarity ?? 0) > (matches[1]?.similarity ?? 0));
  });

  it('preserves 20 sources and 5–8 contexts for the existing Jaguar fixture', async () => {
    const outcome = await createDeterministicTestEngine().run({
      tabId: 'tab_11111111-2222-3333-4444-555555555555',
      requestId: 'req_r13_jaguar',
      query: 'Jaguar',
    });
    assert.ok(outcome.ok);
    assert.equal(outcome.data.results.length, 20);
    assert.ok(outcome.data.nodes.length >= 5 && outcome.data.nodes.length <= 8);
    assert.ok(validateContextMapIntegrity(outcome.data).ok);
    assert.equal(
      buildNetwork(outcome.data).vertices.filter((vertex) => vertex.kind === 'source').length,
      20,
    );
  });

  it('runs SearXNG adapter, ranking, graph and cache through the engine', async () => {
    let requests = 0;
    const provider = new SearxngSearchProvider({
      getBaseUrl: () => 'http://127.0.0.1:8080',
      fetchImpl: (input) => {
        requests += 1;
        const url = new URL(input);
        assert.equal(url.searchParams.get('q'), 'enerji');
        assert.equal(url.searchParams.get('format'), 'json');
        return Promise.resolve(Response.json({ results: fixtureRows() }));
      },
    });
    const engine = new ContextEngine({ searchProviders: new SearchProviderChain([provider]) });
    const request = {
      tabId: 'tab_11111111-2222-3333-4444-555555555555',
      requestId: 'req_r13_1',
      query: 'enerji',
    };
    const first = await engine.run(request);
    assert.ok(first.ok);
    assert.ok(validateContextMapIntegrity(first.data).ok);
    assert.equal(first.data.results.length, 9);
    assert.ok(first.data.nodes.length >= 5);
    const bridge = first.data.results.find((source) => source.url.endsWith('/6'));
    assert.ok(bridge);
    assert.equal(first.data.nodes.filter((node) => node.resultIds.includes(bridge.id)).length, 2);
    const second = await engine.run({ ...request, requestId: 'req_r13_2' });
    assert.ok(second.ok);
    assert.equal(second.data.cached, true);
    assert.equal(requests, 1);
  });
});
