import { describe, expect, it } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import {
  DEFAULT_CACHE_TTL_MS,
  MIN_CROSS_LINK_SIMILARITY,
  validateContextMapIntegrity,
  validateCrossLinksRequest,
  validateSearchCancelRequest,
  validateSearchDeriveRequest,
  validateSearchRunRequest,
  validateTestConnectionRequest,
  type ContextMap,
} from '../src/shared/context-contracts';

const VALID_TAB_ID = 'tab_11111111-2222-3333-4444-555555555555';

describe('Context engine shared contract validators', () => {
  it('validates and normalizes search.run requests while rejecting invalid inputs', () => {
    const valid = validateSearchRunRequest({
      requestId: 'req_001',
      tabId: VALID_TAB_ID,
      query: '   Jaguar   nedir\u0007  ',
    });
    expect(valid).toEqual({
      ok: true,
      value: {
        requestId: 'req_001',
        tabId: VALID_TAB_ID,
        query: 'Jaguar nedir',
      },
    });

    expect(
      validateSearchRunRequest({
        requestId: 'req_001',
        tabId: VALID_TAB_ID,
        query: '   ',
      }).ok,
    ).toBe(false);

    expect(
      validateSearchRunRequest({
        requestId: 'req_001',
        tabId: VALID_TAB_ID,
        query: 'x'.repeat(501),
      }).ok,
    ).toBe(false);

    expect(
      validateSearchRunRequest({
        requestId: 'req_001',
        tabId: VALID_TAB_ID,
        query: 'jaguar',
        extraField: true,
      }).ok,
    ).toBe(false);
  });

  it('validates derive, cancel, crossLinks, and testConnection payloads', () => {
    expect(
      validateSearchDeriveRequest({
        requestId: 'req_002',
        tabId: VALID_TAB_ID,
        mapId: 'map_1',
        nodeId: 'node_2',
      }).ok,
    ).toBe(true);

    expect(
      validateSearchCancelRequest({
        requestId: 'req_002',
        tabId: VALID_TAB_ID,
      }).ok,
    ).toBe(true);

    expect(validateCrossLinksRequest({ mapId: 'map_1', cursor: 'offset:0', limit: 10 }).ok).toBe(
      true,
    );
    expect(validateCrossLinksRequest({ mapId: 'map_1', limit: 500 }).ok).toBe(false);

    expect(validateTestConnectionRequest({ providerId: 'brave' }).ok).toBe(true);
    expect(validateTestConnectionRequest({ providerId: 'ollama' }).ok).toBe(true);
    expect(validateTestConnectionRequest({ providerId: 'unknown-provider' }).ok).toBe(false);
  });

  it('enforces ContextMap producer integrity rules (no missing coverage or unsafe URLs)', () => {
    const brokenCoverageMap: ContextMap = {
      id: 'map_1',
      query: 'test',
      results: [
        { id: 'src_1', title: 'A', url: 'https://example.com/a', snippet: 'A' },
        { id: 'src_2', title: 'B', url: 'https://example.com/b', snippet: 'B' },
      ],
      nodes: [
        {
          id: 'node_1',
          label: 'Only A',
          description: 'Covers A only',
          subquery: 'test a',
          resultIds: ['src_1'],
        },
      ],
      revision: 1,
      createdAt: new Date().toISOString(),
      mode: 'tfidf',
      cached: false,
    };

    expect(validateContextMapIntegrity(brokenCoverageMap).ok).toBe(false);
  });
});

describe('ContextEngine orchestration (run, derive, cancel, cache, quota, crossLinks)', () => {
  it('clusters multi-meaning "Jaguar" query into 5..8 distinct contexts covering all 20 results', async () => {
    const engine = createDeterministicTestEngine();
    const started = performance.now();

    const outcome = await engine.run({
      requestId: 'req_jaguar_1',
      tabId: VALID_TAB_ID,
      query: 'Jaguar',
    });

    const elapsedMs = performance.now() - started;
    expect(elapsedMs).toBeLessThan(1000);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    const map = outcome.data;
    expect(map.results).toHaveLength(20);
    expect(map.nodes.length).toBeGreaterThanOrEqual(5);
    expect(map.nodes.length).toBeLessThanOrEqual(8);
    expect(map.cached).toBe(false);
    expect(map.mode).toBe('tfidf');
    expect(validateContextMapIntegrity(map).ok).toBe(true);
  });

  it('handles degraded 0, 1, and 3 result responses without inventing fake duplicate nodes', async () => {
    const engine = createDeterministicTestEngine();

    const emptyRes = await engine.run({
      requestId: 'req_empty',
      tabId: VALID_TAB_ID,
      query: '__empty__',
    });
    expect(emptyRes.ok).toBe(true);
    if (emptyRes.ok) {
      expect(emptyRes.data.results).toHaveLength(0);
      expect(emptyRes.data.nodes).toHaveLength(0);
    }

    const singleRes = await engine.run({
      requestId: 'req_single',
      tabId: VALID_TAB_ID,
      query: '__single__',
    });
    expect(singleRes.ok).toBe(true);
    if (singleRes.ok) {
      expect(singleRes.data.results).toHaveLength(1);
      expect(singleRes.data.nodes).toHaveLength(1);
    }

    const fewRes = await engine.run({
      requestId: 'req_few',
      tabId: VALID_TAB_ID,
      query: '__few__',
    });
    expect(fewRes.ok).toBe(true);
    if (fewRes.ok) {
      expect(fewRes.data.results).toHaveLength(3);
      expect(fewRes.data.nodes).toHaveLength(3);
    }
  });

  it('derives child ContextMaps linked via parentMapId and parentNodeId', async () => {
    const engine = createDeterministicTestEngine();
    const rootOutcome = await engine.run({
      requestId: 'req_root',
      tabId: VALID_TAB_ID,
      query: 'Jaguar',
    });
    expect(rootOutcome.ok).toBe(true);
    if (!rootOutcome.ok) return;

    const firstNode = rootOutcome.data.nodes[0];
    expect(firstNode).toBeDefined();
    if (!firstNode) return;

    const derivedOutcome = await engine.derive({
      requestId: 'req_derive_1',
      tabId: VALID_TAB_ID,
      mapId: rootOutcome.data.id,
      nodeId: firstNode.id,
    });

    expect(derivedOutcome.ok).toBe(true);
    if (!derivedOutcome.ok) return;

    expect(derivedOutcome.data.parentMapId).toBe(rootOutcome.data.id);
    expect(derivedOutcome.data.parentNodeId).toBe(firstNode.id);
    expect(derivedOutcome.data.query).toBe(firstNode.subquery);

    const missingOutcome = await engine.derive({
      requestId: 'req_derive_missing',
      tabId: VALID_TAB_ID,
      mapId: rootOutcome.data.id,
      nodeId: 'node_999',
    });
    expect(missingOutcome.ok).toBe(false);
    if (!missingOutcome.ok) {
      expect(missingOutcome.error.code).toBe('NOT_FOUND');
    }
  });

  it('supports idempotent cancellation of in-flight searches', async () => {
    const engine = createDeterministicTestEngine();

    const pendingSearch = engine.run({
      requestId: 'req_slow_1',
      tabId: VALID_TAB_ID,
      query: '__slow__',
    });

    const cancelAck = await engine.cancel({
      requestId: 'req_slow_1',
      tabId: VALID_TAB_ID,
    });
    expect(cancelAck).toEqual({
      ok: true,
      data: {
        requestId: 'req_slow_1',
        tabId: VALID_TAB_ID,
        cancelled: true,
      },
    });

    const searchOutcome = await pendingSearch;
    expect(searchOutcome.ok).toBe(false);
    if (!searchOutcome.ok) {
      expect(searchOutcome.error.code).toBe('CANCELLED');
    }

    // Second cancel call is idempotent
    const secondCancel = await engine.cancel({
      requestId: 'req_slow_1',
      tabId: VALID_TAB_ID,
    });
    expect(secondCancel).toEqual({
      ok: true,
      data: {
        requestId: 'req_slow_1',
        tabId: VALID_TAB_ID,
        cancelled: false,
      },
    });
  });

  it('enforces 24h cache TTL, achieves >=35% cache hit benchmark, and resets daily quota at UTC midnight', async () => {
    let clockMs = Date.UTC(2026, 11, 23, 10, 0, 0);
    const engine = createDeterministicTestEngine({
      dailyLimit: 20,
      now: () => clockMs,
    });

    const sampleQueries = [
      'Jaguar',
      'Electron güvenlik mimarisi',
      'Cytoscape grafik performansı',
      'TypeScript strict mod',
      'SQLite yerel indeksleme',
      'TF-IDF metin kümeleme',
      'WCAG erişilebilirlik standartları',
      'WebContentsView sekme izolasyonu',
      'Anlamsal arama algoritmaları',
      'Yerel LLM Ollama entegrasyonu',
      'Tarayıcı bellek optimizasyonu',
      'BYOK API anahtar güvenliği',
      'İstemci önbellek stratejileri',
      'Dallanan geçmiş ağacı veri yapısı',
      'Açık kaynak arama motorları',
      'React durum yönetimi',
      'CSP içerik güvenlik politikası',
      'Kullanılabilirlik SUS ölçeği',
      // Repeat 12 queries out of 30 total -> 40% cache hit rate (>= 35% target in P12-05)
      'Jaguar',
      'Electron güvenlik mimarisi',
      'Cytoscape grafik performansı',
      'TypeScript strict mod',
      'SQLite yerel indeksleme',
      'TF-IDF metin kümeleme',
      'WCAG erişilebilirlik standartları',
      'WebContentsView sekme izolasyonu',
      'Anlamsal arama algoritmaları',
      'Yerel LLM Ollama entegrasyonu',
      'Tarayıcı bellek optimizasyonu',
      'BYOK API anahtar güvenliği',
    ];

    for (let i = 0; i < sampleQueries.length; i += 1) {
      const q = sampleQueries[i]!;
      const res = await engine.run({
        requestId: `req_bench_${i + 1}`,
        tabId: VALID_TAB_ID,
        query: q,
      });
      expect(res.ok).toBe(true);
    }

    const stats = engine.getCacheStats();
    expect(stats.hits).toBe(12);
    expect(stats.misses).toBe(18);
    expect(stats.hitRate).toBeGreaterThanOrEqual(0.35);

    // Only 18 misses consumed quota; 2 remaining out of 20
    expect(engine.getQuotaStatus().usedToday).toBe(18);
    expect(engine.getQuotaStatus().remainingToday).toBe(2);

    // Consume remaining 2 quota units
    await engine.run({ requestId: 'req_q19', tabId: VALID_TAB_ID, query: 'Yeni Sorgu 19' });
    await engine.run({ requestId: 'req_q20', tabId: VALID_TAB_ID, query: 'Yeni Sorgu 20' });

    const quotaExceeded = await engine.run({
      requestId: 'req_q21',
      tabId: VALID_TAB_ID,
      query: 'Yeni Sorgu 21',
    });
    expect(quotaExceeded.ok).toBe(false);
    if (!quotaExceeded.ok) {
      expect(quotaExceeded.error.code).toBe('RATE_LIMIT');
    }

    // Cached queries STILL work even when daily quota is exhausted!
    const cachedWhileExhausted = await engine.run({
      requestId: 'req_cached_ok',
      tabId: VALID_TAB_ID,
      query: 'Jaguar',
    });
    expect(cachedWhileExhausted.ok).toBe(true);
    if (cachedWhileExhausted.ok) {
      expect(cachedWhileExhausted.data.cached).toBe(true);
    }

    // Advance past 24h TTL (also crosses UTC midnight -> resets quota & expires cache)
    clockMs += DEFAULT_CACHE_TTL_MS + 1000;
    expect(engine.getQuotaStatus().usedToday).toBe(0);

    const refreshedAfterTtl = await engine.run({
      requestId: 'req_after_ttl',
      tabId: VALID_TAB_ID,
      query: 'Jaguar',
    });
    expect(refreshedAfterTtl.ok).toBe(true);
    if (refreshedAfterTtl.ok) {
      expect(refreshedAfterTtl.data.cached).toBe(false);
    }
  });

  it('computes cross-links with similarity >= 0.75 while excluding direct parent/child maps', async () => {
    const engine = createDeterministicTestEngine();

    const mapA: ContextMap = {
      id: 'map_wildlife_1',
      query: 'Panthera onca amazon',
      results: [
        {
          id: 'src_a1',
          title: 'Panthera onca Amazon Rainforest Conservation',
          url: 'https://wildlife.example.org/panthera-onca-habitat',
          snippet: 'Amazon rainforest Panthera onca wildlife corridor conservation.',
        },
      ],
      nodes: [
        {
          id: 'node_a1',
          label: 'Panthera Onca & Amazon Rainforest',
          description: 'Amazon rainforest Panthera onca wildlife conservation habitat',
          subquery: 'Panthera onca amazon rainforest wildlife conservation',
          resultIds: ['src_a1'],
        },
      ],
      revision: 1,
      createdAt: new Date().toISOString(),
      mode: 'tfidf',
      cached: false,
    };

    const mapDirectChild: ContextMap = {
      ...mapA,
      id: 'map_wildlife_child',
      parentMapId: 'map_wildlife_1',
      parentNodeId: 'node_a1',
    };

    const mapIndependentSimilar: ContextMap = {
      id: 'map_wildlife_2',
      query: 'South America big cats',
      results: [
        {
          id: 'src_b1',
          title: 'Panthera onca Amazon Rainforest Conservation',
          url: 'https://wildlife.example.org/panthera-onca-habitat',
          snippet: 'Panthera onca wildlife conservation in Amazon rainforest.',
        },
      ],
      nodes: [
        {
          id: 'node_b1',
          label: 'Panthera Onca & Amazon Rainforest',
          description: 'Amazon rainforest Panthera onca wildlife conservation habitat',
          subquery: 'Panthera onca amazon rainforest wildlife conservation',
          resultIds: ['src_b1'],
        },
      ],
      revision: 1,
      createdAt: new Date().toISOString(),
      mode: 'tfidf',
      cached: false,
    };

    engine.registerMap(mapA);
    engine.registerMap(mapDirectChild);
    engine.registerMap(mapIndependentSimilar);

    const linksOutcome = await engine.crossLinks({ mapId: 'map_wildlife_1', limit: 10 });
    expect(linksOutcome.ok).toBe(true);
    if (!linksOutcome.ok) return;

    expect(linksOutcome.data.items.length).toBe(1);
    const link = linksOutcome.data.items[0]!;
    expect(link.targetMapId).toBe('map_wildlife_2');
    expect(link.targetNodeId).toBe('node_b1');
    expect(link.similarity).toBeGreaterThanOrEqual(MIN_CROSS_LINK_SIMILARITY);

    // Direct child map must never appear as a cross-link
    expect(linksOutcome.data.items.some((item) => item.targetMapId === 'map_wildlife_child')).toBe(
      false,
    );
  });

  it('reports provider connection status and quota via settings.testConnection', async () => {
    const engine = createDeterministicTestEngine();

    const braveStatus = await engine.testConnection({ providerId: 'brave' });
    expect(braveStatus.ok).toBe(true);
    if (braveStatus.ok) {
      expect(braveStatus.data.status).toBe('ok');
      expect(braveStatus.data.fallbackSupported).toBe(true);
      expect(braveStatus.data.fallbackMode).toBe('tfidf');
    }

    const tfidfStatus = await engine.testConnection({ providerId: 'tfidf' });
    expect(tfidfStatus.ok).toBe(true);
    if (tfidfStatus.ok) {
      expect(tfidfStatus.data.status).toBe('ok');
      expect(tfidfStatus.data.configured).toBe(true);
    }
  });
});
