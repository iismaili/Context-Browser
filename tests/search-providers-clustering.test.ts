import { describe, expect, it, vi } from 'vitest';
import {
  BraveSearchProvider,
  CloudLlmClusterer,
  FallbackClusteringOrchestrator,
  OllamaClusterer,
  SearchProviderChain,
  SearxngSearchProvider,
  SerpApiSearchProvider,
  TfIdfContextClusterer,
  repairAndValidateModelNodes,
  type FetchLike,
} from '../src/main/context-engine';
import type { Source } from '../src/shared/context-contracts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Search providers & provider fallback chain', () => {
  it('normalizes, deduplicates, and filters unsafe URLs in BraveSearchProvider', async () => {
    const mockFetch: FetchLike = vi.fn((input: string | URL, init?: RequestInit) => {
      const reqUrl = new URL(input.toString());
      expect(reqUrl.searchParams.get('q')).toBe('context browser');
      const headers = init?.headers as Record<string, string>;
      expect(headers['X-Subscription-Token']).toBe('brave-test-token');

      return Promise.resolve(
        jsonResponse({
          web: {
            results: [
              {
                title: 'Valid Result 1',
                url: 'https://example.com/article-1',
                description: 'First clean snippet',
              },
              {
                // Duplicate URL (case-insensitive) should be deduplicated
                title: 'Duplicate Result 1',
                url: 'HTTPS://EXAMPLE.COM/article-1',
                description: 'Duplicate',
              },
              {
                // Unsafe scheme must be stripped
                title: 'Malicious XSS',
                url: 'javascript:alert(1)',
                description: 'Bad scheme',
              },
              {
                title: 'Valid Result 2',
                url: 'https://docs.example.org/guide',
                description: 'Second clean snippet',
              },
            ],
          },
        }),
      );
    });

    const brave = new BraveSearchProvider({
      getApiKey: () => 'brave-test-token',
      fetchImpl: mockFetch,
    });

    const results = await brave.search('context browser');
    expect(results).toHaveLength(2);
    expect(results[0]?.url).toBe('https://example.com/article-1');
    expect(results[1]?.url).toBe('https://docs.example.org/guide');
  });

  it('falls back from rate-limited Brave provider to configured SearXNG provider', async () => {
    const braveFetch: FetchLike = vi.fn(() => Promise.resolve(jsonResponse({}, 429)));
    const searxFetch: FetchLike = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          results: [
            {
              title: 'SearXNG Fallback Hit',
              url: 'https://searx-hit.example.org/doc',
              content: 'Recovered via SearXNG instance',
            },
          ],
        }),
      ),
    );

    const brave = new BraveSearchProvider({
      getApiKey: () => 'key-1',
      fetchImpl: braveFetch,
    });
    const searxng = new SearxngSearchProvider({
      getBaseUrl: () => 'https://searx.example.org',
      fetchImpl: searxFetch,
    });
    const serpapi = new SerpApiSearchProvider({
      getApiKey: () => null, // unconfigured
    });

    const chain = new SearchProviderChain([brave, searxng, serpapi]);
    const results = await chain.search('fallback query');

    expect(results).toHaveLength(1);
    expect(results[0]?.title).toBe('SearXNG Fallback Hit');
    expect(braveFetch).toHaveBeenCalledTimes(1);
    expect(searxFetch).toHaveBeenCalledTimes(1);
  });
});

describe('Privacy-bounded Cloud LLM, Ollama, and TF-IDF fallback clustering', () => {
  const sampleSources: Source[] = [
    {
      id: 'src_1',
      title: 'Electron Context Isolation Security',
      url: 'https://private-host.example.com/sec?session_hint=123',
      snippet: 'Process sandboxing and contextBridge best practices.',
    },
    {
      id: 'src_2',
      title: 'Cytoscape Graph Layout Optimization',
      url: 'https://graph.example.com/perf',
      snippet: '60 FPS canvas pan and zoom batch updates.',
    },
    {
      id: 'src_3',
      title: 'SQLite WAL Persistence Mode',
      url: 'https://db.example.com/sqlite',
      snippet: 'Local relational storage and atomic transactions.',
    },
    {
      id: 'src_4',
      title: 'TF-IDF Offline Text Clustering',
      url: 'https://nlp.example.com/tfidf',
      snippet: 'Cosine similarity and vector space retrieval.',
    },
    {
      id: 'src_5',
      title: 'WCAG 2.1 AA Keyboard Navigation',
      url: 'https://a11y.example.com/wcag',
      snippet: 'Screen reader accessibility and focus management.',
    },
  ];

  it('never transmits source URLs to Cloud LLM and enforces user consent', async () => {
    let consentGranted = false;
    let capturedBody = '';

    const llmFetch: FetchLike = vi.fn((_input: string | URL, init?: RequestInit) => {
      capturedBody = typeof init?.body === 'string' ? init.body : '';
      return Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  nodes: [
                    {
                      label: 'Güvenlik & İzolasyon',
                      description: 'Electron güvenlik sınırları',
                      subquery: 'browser electron security',
                      resultIds: ['src_1'],
                    },
                    {
                      label: 'Grafik & Arayüz',
                      description: 'Cytoscape ve WCAG erişilebilirlik',
                      subquery: 'browser graph accessibility',
                      resultIds: ['src_2', 'src_5'],
                    },
                    // Intentionally omit src_3 and src_4 to test automatic coverage repair!
                  ],
                }),
              },
            },
          ],
        }),
      );
    });

    const cloudLlm = new CloudLlmClusterer({
      getApiKey: () => 'sk-test-secret',
      isConsentGranted: () => consentGranted,
      fetchImpl: llmFetch,
    });

    // Without consent, Cloud LLM is unconfigured and refuses network transmission
    expect(cloudLlm.isConfigured()).toBe(false);
    await expect(cloudLlm.cluster('browser', sampleSources)).rejects.toThrow();
    expect(llmFetch).not.toHaveBeenCalled();

    // Grant consent and run clustering
    consentGranted = true;
    const nodes = await cloudLlm.cluster('browser', sampleSources);

    expect(llmFetch).toHaveBeenCalledTimes(1);
    // Privacy check: outbound body must NOT contain any URL or query string from sampleSources
    expect(capturedBody).not.toContain('private-host.example.com');
    expect(capturedBody).not.toContain('session_hint=123');

    // All 5 results must be covered even though LLM omitted src_3 and src_4
    const covered = new Set(nodes.flatMap((n) => n.resultIds));
    expect(covered.size).toBe(5);
  });

  it('repairs markdown-fenced model JSON and strips unknown resultIds', () => {
    const fenced = [
      '```json',
      JSON.stringify({
        nodes: [
          {
            label: 'Çekirdek Güvenlik',
            description: 'İzolasyon',
            subquery: 'electron security',
            resultIds: ['src_1', 'src_invented_999'],
          },
        ],
      }),
      '```',
    ].join('\n');

    const nodes = repairAndValidateModelNodes(fenced, 'electron', sampleSources);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.resultIds).not.toContain('src_invented_999');
    expect(new Set(nodes[0]?.resultIds).size).toBe(sampleSources.length);
  });

  it('falls back cleanly from failing Cloud LLM -> failing Ollama -> local TF-IDF', async () => {
    const failingFetch: FetchLike = vi.fn(() => Promise.resolve(jsonResponse({}, 503)));

    const cloudLlm = new CloudLlmClusterer({
      getApiKey: () => 'sk-key',
      isConsentGranted: () => true,
      fetchImpl: failingFetch,
    });
    const ollama = new OllamaClusterer({
      getBaseUrl: () => 'http://localhost:11434',
      fetchImpl: failingFetch,
    });
    const tfidf = new TfIdfContextClusterer();

    const orchestrator = new FallbackClusteringOrchestrator({
      preferredMode: 'llm',
      cloudLlm,
      ollama,
      tfidf,
    });

    const output = await orchestrator.clusterWithFallback('browser architecture', sampleSources);
    expect(output.mode).toBe('tfidf');
    expect(output.nodes).toHaveLength(5);
    const covered = new Set(output.nodes.flatMap((n) => n.resultIds));
    expect(covered.size).toBe(5);
  });
});
