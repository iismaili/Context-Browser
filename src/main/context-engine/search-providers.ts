import { siteOf } from '../../shared/site-preferences';
import { TOPICS_WITHOUT_ANSWERS } from '../../shared/page-answers';
import { groupByTopic, matchesBroadTopic } from './topics';
import {
  queryTerms,
  mentionsQuery,
  foldTurkish,
  planQuery,
  rankByRelevance,
} from './query-relevance';
import { createHash } from 'node:crypto';
import {
  MAX_SEARCH_RESULTS,
  MAX_CONTEXT_NODES,
  sanitizeSourceCandidate,
  type ConnectionStatus,
  type FailureCode,
  type SearchProviderId,
  type Source,
} from '../../shared/context-contracts';
import { createLogger } from '../../shared/logger';
import { createR13SourceScorer, createSourceScorer, sourceIdentityKey } from './source-quality';
import { isAllowedNavigationUrl } from '../browser/url';

const logger = createLogger('search-providers');

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface SearchQueryOptions {
  branch?: { query: string; label: string };
  maxResults?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class SearchProviderError extends Error {
  public readonly code: FailureCode;
  public readonly retryable: boolean;

  public constructor(code: FailureCode, message: string, retryable: boolean) {
    super(message);
    this.name = 'SearchProviderError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface SearchProvider {
  readonly id: SearchProviderId;
  isConfigured(): boolean;
  search(query: string, options?: SearchQueryOptions): Promise<Source[]>;
  testConnection(signal?: AbortSignal): Promise<{ status: ConnectionStatus; latencyMs: number }>;
}

export interface RawProviderResultItem {
  title: unknown;
  url: unknown;
  snippet: unknown;
}

// Bound local scoring work independently of the provider response size.
const MAX_RANKING_CANDIDATES = MAX_SEARCH_RESULTS * 5;

export function normalizeProviderResults(
  items: readonly RawProviderResultItem[],
  maxResults = MAX_SEARCH_RESULTS,
  query = '',
  rankingVersion: 'r13' | 'r15' = 'r15',
): Source[] {
  const cap = Math.min(
    MAX_SEARCH_RESULTS,
    Math.max(1, Number.isFinite(maxResults) ? Math.floor(maxResults) : MAX_SEARCH_RESULTS),
  );
  const score = rankingVersion === 'r13' ? createR13SourceScorer(query) : createSourceScorer(query);
  const byIdentity = new Map<string, { source: Source; relevance: number; rank: number }>();

  for (const [rank, item] of items.slice(0, MAX_RANKING_CANDIDATES).entries()) {
    const candidate = sanitizeSourceCandidate(item, 'src_temp');
    if (!candidate) {
      continue;
    }
    const key = sourceIdentityKey(candidate.url);
    const relevance = score(candidate);
    const existing = byIdentity.get(key);
    // Keep the stronger representation of duplicates, or the original provider order on ties.
    if (!existing || relevance > existing.relevance) {
      byIdentity.set(key, { source: candidate, relevance, rank: existing?.rank ?? rank });
    }
  }

  return [...byIdentity.entries()]
    .sort((a, b) => b[1].relevance - a[1].relevance || a[1].rank - b[1].rank)
    .slice(0, cap)
    .map(([key, entry], index) => ({
      ...entry.source,
      id: `src_${index + 1}_${createHash('sha256').update(key).digest('hex').slice(0, 10)}`,
    }));
}

export async function executeBoundedFetch(
  fetchImpl: FetchLike,
  url: URL,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw new SearchProviderError('CANCELLED', 'Arama isteği iptal edildi.', false);
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = (): void => {
    controller.abort();
  };
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    Math.max(250, timeoutMs),
  );

  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch {
    if (externalSignal?.aborted) {
      throw new SearchProviderError('CANCELLED', 'Arama isteği iptal edildi.', false);
    }
    if (timedOut) {
      throw new SearchProviderError('TIMEOUT', 'Arama sağlayıcısı zaman aşımına uğradı.', true);
    }
    logger.warn('Search provider network request failed');
    throw new SearchProviderError('OFFLINE', 'Arama sağlayıcısına ağ bağlantısı kurulamadı.', true);
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function mapHttpErrorStatus(status: number): SearchProviderError {
  if (status === 401 || status === 403) {
    return new SearchProviderError(
      'PROVIDER_AUTH',
      'Arama sağlayıcısı kimlik doğrulaması başarısız oldu.',
      false,
    );
  }
  if (status === 429) {
    return new SearchProviderError(
      'RATE_LIMIT',
      'Arama sağlayıcısı istek sınırına ulaşıldı.',
      true,
    );
  }
  if (status >= 500) {
    return new SearchProviderError(
      'UNAVAILABLE',
      'Arama sağlayıcısı geçici olarak hizmet veremiyor.',
      true,
    );
  }
  return new SearchProviderError(
    'UNAVAILABLE',
    'Arama sağlayıcısı beklenmeyen bir yanıt döndürdü.',
    false,
  );
}

function statusFromProviderError(error: unknown): ConnectionStatus {
  if (error instanceof SearchProviderError) {
    if (error.code === 'PROVIDER_AUTH') {
      return 'auth_error';
    }
    if (error.code === 'RATE_LIMIT') {
      return 'rate_limited';
    }
    if (error.code === 'TIMEOUT') {
      return 'degraded';
    }
  }
  return 'unavailable';
}

export interface BraveSearchProviderOptions {
  getApiKey: () => string | null | undefined;
  endpoint?: string;
  fetchImpl?: FetchLike;
  defaultTimeoutMs?: number;
}

export class BraveSearchProvider implements SearchProvider {
  public readonly id: SearchProviderId = 'brave';
  private readonly getApiKey: () => string | null | undefined;
  private readonly endpoint: string;
  private readonly fetchImpl: FetchLike;
  private readonly defaultTimeoutMs: number;

  public constructor(options: BraveSearchProviderOptions) {
    this.getApiKey = options.getApiKey;
    this.endpoint = options.endpoint ?? 'https://api.search.brave.com/res/v1/web/search';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;
  }

  public isConfigured(): boolean {
    const key = this.getApiKey();
    return (
      typeof key === 'string' && key.trim().length > 0 && isAllowedNavigationUrl(this.endpoint)
    );
  }

  public async search(query: string, options: SearchQueryOptions = {}): Promise<Source[]> {
    const apiKey = this.getApiKey()?.trim();
    if (!apiKey) {
      throw new SearchProviderError(
        'PROVIDER_AUTH',
        'Brave Search API anahtarı yapılandırılmamış.',
        false,
      );
    }
    if (!isAllowedNavigationUrl(this.endpoint)) {
      throw new SearchProviderError('INVALID_INPUT', 'Brave Search uç noktası geçersiz.', false);
    }

    const maxResults = Math.min(MAX_SEARCH_RESULTS, options.maxResults ?? MAX_SEARCH_RESULTS);
    const url = new URL(this.endpoint);
    url.searchParams.set('q', query);
    url.searchParams.set('count', String(maxResults));

    const response = await executeBoundedFetch(
      this.fetchImpl,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': apiKey,
        },
      },
      options.timeoutMs ?? this.defaultTimeoutMs,
      options.signal,
    );

    if (!response.ok) {
      throw mapHttpErrorStatus(response.status);
    }

    const body: unknown = await response.json();
    const rawResults = extractNestedArray(body, ['web', 'results']);
    const candidates: RawProviderResultItem[] = rawResults.map((entry) => ({
      title: entry['title'],
      url: entry['url'],
      snippet: entry['description'] ?? entry['snippet'] ?? '',
    }));

    return normalizeProviderResults(candidates, maxResults, query);
  }

  public async testConnection(
    signal?: AbortSignal,
  ): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    const started = performance.now();
    if (!this.isConfigured()) {
      return { status: 'unavailable', latencyMs: 0 };
    }
    try {
      const searchOpts: SearchQueryOptions = { maxResults: 1, timeoutMs: 3500 };
      if (signal) {
        searchOpts.signal = signal;
      }
      await this.search('context browser health check', searchOpts);
      return { status: 'ok', latencyMs: Math.round(performance.now() - started) };
    } catch (error: unknown) {
      return {
        status: statusFromProviderError(error),
        latencyMs: Math.round(performance.now() - started),
      };
    }
  }
}

export interface SearxngSearchProviderOptions {
  getBaseUrl: () => string | null | undefined;
  fetchImpl?: FetchLike;
  defaultTimeoutMs?: number;
}

export class SearxngSearchProvider implements SearchProvider {
  public readonly id: SearchProviderId = 'searxng';
  private readonly getBaseUrl: () => string | null | undefined;
  private readonly fetchImpl: FetchLike;
  private readonly defaultTimeoutMs: number;

  public constructor(options: SearxngSearchProviderOptions) {
    this.getBaseUrl = options.getBaseUrl;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;
  }

  public isConfigured(): boolean {
    const baseUrl = this.getBaseUrl()?.trim();
    return typeof baseUrl === 'string' && isAllowedNavigationUrl(baseUrl);
  }

  public async search(query: string, options: SearchQueryOptions = {}): Promise<Source[]> {
    const baseUrl = this.getBaseUrl()?.trim();
    if (!baseUrl || !isAllowedNavigationUrl(baseUrl)) {
      throw new SearchProviderError(
        'UNAVAILABLE',
        'SearXNG sunucu adresi yapılandırılmamış veya geçersiz.',
        false,
      );
    }

    const maxResults = Math.min(MAX_SEARCH_RESULTS, options.maxResults ?? MAX_SEARCH_RESULTS);
    const branch = options.branch;
    const plan = planQuery(branch?.query ?? query);
    const subject = plan.subject;
    const name = subject
      ? plan.queries[0]
          ?.split(/\s+/)
          .map((w) => w.split("'")[0])
          .find((w) => w && foldTurkish(w) === plan.subject)
      : null;
    const scope = name ?? branch?.query ?? query;
    const label = branch?.label.toLocaleLowerCase('tr') ?? '';
    const stem = label.replace(/(lar|ler)$/u, '');
    const queries = branch
      ? [...new Set([label, stem, stem + ' siteleri'])].map((term) => scope + ' ' + term)
      : plan.queries;
    const settled = await Promise.allSettled(
      queries.map((text) =>
        this.fetchCandidates(
          baseUrl,
          text,
          branch
            ? { ...options, timeoutMs: Math.min(options.timeoutMs ?? this.defaultTimeoutMs, 3500) }
            : options,
        ),
      ),
    );
    const lists = settled.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []));
    const failed = settled.find((entry) => entry.status === 'rejected');
    // One successful wording is enough, but cancellation always wins.
    if (failed && (lists.length === 0 || options.signal?.aborted)) throw failed.reason;

    // Interleave the wordings so that neither one fills the result limit alone.
    const longest = Math.max(0, ...lists.map((list) => list.length));
    const merged = Array.from({ length: longest }, (_, i) =>
      lists.flatMap((list) => list.slice(i, i + 1)),
    ).flat();
    if (branch) {
      const sites = new Map<string, Source>();
      for (const item of merged) {
        const page = sanitizeSourceCandidate(item, 'src_temp');
        if (!page || !mentionsQuery(scope, [page])) continue;
        const site = siteOf(page.url);
        const category = groupByTopic(branch.query, [page], MAX_CONTEXT_NODES).groups[0]?.label;
        if (
          !site ||
          !(
            category === branch.label ||
            (!category && matchesBroadTopic(scope, branch.label, page.title)) ||
            (!category &&
              (branch.label === 'Diğer sonuçlar' ||
                (queryTerms(stem).length > 0 && mentionsQuery(stem, [page]))))
          )
        )
          continue;
        if (!sites.has(site) || new URL(page.url).pathname === '/') sites.set(site, page);
      }
      const priority = (s: Source) =>
        Number(new URL(s.url).pathname === '/') * 2 +
        Number(matchesBroadTopic(scope, branch.label, s.title));
      return normalizeProviderResults(
        [...sites.values()].sort((a, b) => priority(b) - priority(a)),
        maxResults,
      );
    }
    const ranked = rankByRelevance(plan, merged);
    // Exact phrasing can crowd out the alternate wording. Preserve the combined
    // shortlist before applying lexical ranking to multi-query searches.
    const candidates =
      plan.queries.length > 1 ? normalizeProviderResults(ranked, MAX_SEARCH_RESULTS) : ranked;
    const sources = normalizeProviderResults(candidates, maxResults, query);
    if (!plan.subject && /^[\p{L}\p{N}]{3,}$/u.test(query.trim()) && sources.length >= 6) {
      return this.expandBroadTopic(baseUrl, query.trim(), sources, options);
    }
    if (!subject || !name || sources.length < 6 || options.signal?.aborted) return sources;
    // Only one follow-up, using the user's own subject and a built-in topic.
    const { groups, rest } = groupByTopic(query, sources, MAX_CONTEXT_NODES);
    const siteCount = (members: readonly number[]) =>
      new Set(members.map((i) => siteOf(sources[i]?.url ?? ''))).size;
    // Focus the single follow-up on the least diverse eligible branch.
    for (const group of [...groups].sort((a, b) => siteCount(a.members) - siteCount(b.members))) {
      if (TOPICS_WITHOUT_ANSWERS.has(group.label) || group.label.endsWith(' siteleri')) continue;
      const hosts = new Set<string>();
      const repeated = group.members.filter((i) => {
        const host = siteOf(sources[i]?.url ?? '');
        if (hosts.has(host)) return true;
        hosts.add(host);
        return false;
      });
      // A second page from a publisher already covering another branch
      // also reduces independent coverage, even if its URL is unique.
      const shared = sources.some((s, i) => !group.members.includes(i) && hosts.has(siteOf(s.url)));
      if (hosts.size >= 5 || (!repeated.length && (!shared || hosts.size < 3 || rest.length < 2)))
        continue;
      const slots = [...repeated.reverse(), ...rest.slice(1).reverse()].slice(
        0,
        Math.min(3, 6 - hosts.size),
      );
      const followup = name + ' ' + group.label.split(' ve ')[0]?.toLocaleLowerCase('tr');
      let extra: RawProviderResultItem[];
      try {
        extra = await this.fetchCandidates(baseUrl, followup, {
          ...options,
          timeoutMs: Math.min(3500, options.timeoutMs ?? this.defaultTimeoutMs),
        });
      } catch (error) {
        if (options.signal?.aborted) throw error;
        return sources;
      }
      const existing = new Set(sources.map((s) => siteOf(s.url)));
      // Prefer pages whose excerpt confirms the same topic as their title.
      const stem = foldTurkish(group.label).split(' ')[0]?.slice(0, 5) ?? '';
      const confirmed = (s: Source) =>
        Number(stem.length >= 4 && foldTurkish(s.title).split(stem).length > 2) +
        Number(
          groupByTopic(query, [{ title: s.snippet, url: '' }], MAX_CONTEXT_NODES).groups[0]
            ?.label === group.label,
        );
      const optionsByTopic = normalizeProviderResults(extra, MAX_SEARCH_RESULTS, followup).sort(
        (a, b) => confirmed(b) - confirmed(a),
      );
      for (const candidate of optionsByTopic) {
        const host = siteOf(candidate.url);
        if (
          !host ||
          existing.has(host) ||
          !foldTurkish(candidate.title)
            .split(/[^\p{L}\p{N}]+/u)
            .includes(subject)
        )
          continue;
        if (groupByTopic(query, [candidate], MAX_CONTEXT_NODES).groups[0]?.label !== group.label)
          continue;
        const slot = slots.shift();
        if (slot === undefined) break;
        sources[slot] = candidate;
        existing.add(host);
      }
      return normalizeProviderResults(sources, maxResults);
    }
    return sources;
  }

  /** A single bounded follow-up for a branch dominated by repeated sites.
   * Use only the query and a built-in topic, never text supplied by a page. */
  private async expandBroadTopic(
    baseUrl: string,
    query: string,
    sources: Source[],
    options: SearchQueryOptions,
  ): Promise<Source[]> {
    const { groups } = groupByTopic(query, sources, MAX_CONTEXT_NODES);
    const repeats = (members: readonly number[]) => {
      const seen = new Set<string>();
      return members.filter((i) => {
        const host = siteOf(sources[i]?.url ?? '');
        if (seen.has(host)) return true;
        seen.add(host);
        return false;
      });
    };
    const topic = groups
      .filter((g) =>
        g.members.some((i) => matchesBroadTopic(query, g.label, sources[i]?.title ?? '')),
      )
      .sort((a, b) => repeats(b.members).length - repeats(a.members).length)[0];
    if (!topic) return sources;
    const slots = repeats(topic.members).reverse();

    // Reclaim only repeated sites, keeping at least one page in every group.
    const unique = topic.members.length - slots.length;
    for (const g of groups) {
      if (g !== topic) slots.push(...repeats(g.members).reverse());
    }
    const limit = Math.min(slots.length, 8 - unique);
    if (limit <= 0) return sources;
    let raw: RawProviderResultItem[];
    try {
      raw = await this.fetchCandidates(baseUrl, query + ' ' + topic.label.toLocaleLowerCase('tr'), {
        ...options,
        timeoutMs: Math.min(options.timeoutMs ?? this.defaultTimeoutMs, 3000),
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return sources;
    }
    const sites = new Set(sources.map((s) => siteOf(s.url)));
    const additions = normalizeProviderResults(raw, MAX_SEARCH_RESULTS, query)
      .filter(
        (s) =>
          matchesBroadTopic(query, topic.label, s.title) &&
          groupByTopic(query, [s], MAX_CONTEXT_NODES).groups[0]?.label === topic.label,
      )
      .sort(
        (a, b) => Number(new URL(b.url).pathname === '/') - Number(new URL(a.url).pathname === '/'),
      );
    let index = 0;
    for (const item of additions) {
      const host = siteOf(item.url);
      if (!host || sites.has(host)) continue;
      const slot = slots[index];
      if (index >= limit || slot === undefined) break;
      sources[slot] = item;
      sites.add(host);
      index++;
    }
    return index ? normalizeProviderResults(sources, sources.length) : sources;
  }

  private async fetchCandidates(
    baseUrl: string,
    query: string,
    options: SearchQueryOptions,
  ): Promise<RawProviderResultItem[]> {
    const url = new URL('/search', baseUrl);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('safesearch', '1');

    const response = await executeBoundedFetch(
      this.fetchImpl,
      url,
      { method: 'GET', headers: { Accept: 'application/json' } },
      options.timeoutMs ?? this.defaultTimeoutMs,
      options.signal,
    );
    if (!response.ok) {
      throw mapHttpErrorStatus(response.status);
    }

    const body: unknown = await response.json();
    const results = extractNestedArray(body, ['results']);
    const silent = (body as Record<string, unknown> | null)?.['unresponsive_engines'];
    // Without internet SearXNG itself still answers, with an empty list.
    if (results.length === 0 && Array.isArray(silent) && silent.length > 1) {
      throw new SearchProviderError(
        'UNAVAILABLE',
        'Arama motorlarına ulaşılamadı. İnternet bağlantını denetleyip yeniden dene.',
        true,
      );
    }
    return results.map((entry) => ({
      title: entry['title'],
      url: entry['url'],
      snippet: entry['content'] ?? entry['snippet'] ?? '',
    }));
  }

  public async testConnection(
    signal?: AbortSignal,
  ): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    const started = performance.now();
    if (!this.isConfigured()) {
      return { status: 'unavailable', latencyMs: 0 };
    }
    try {
      const searchOpts: SearchQueryOptions = { maxResults: 1, timeoutMs: 3500 };
      if (signal) {
        searchOpts.signal = signal;
      }
      await this.search('context browser health check', searchOpts);
      return { status: 'ok', latencyMs: Math.round(performance.now() - started) };
    } catch (error: unknown) {
      return {
        status: statusFromProviderError(error),
        latencyMs: Math.round(performance.now() - started),
      };
    }
  }
}

export interface SerpApiSearchProviderOptions {
  getApiKey: () => string | null | undefined;
  endpoint?: string;
  fetchImpl?: FetchLike;
  defaultTimeoutMs?: number;
}

export class SerpApiSearchProvider implements SearchProvider {
  public readonly id: SearchProviderId = 'serpapi';
  private readonly getApiKey: () => string | null | undefined;
  private readonly endpoint: string;
  private readonly fetchImpl: FetchLike;
  private readonly defaultTimeoutMs: number;

  public constructor(options: SerpApiSearchProviderOptions) {
    this.getApiKey = options.getApiKey;
    this.endpoint = options.endpoint ?? 'https://serpapi.com/search.json';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 5500;
  }

  public isConfigured(): boolean {
    const key = this.getApiKey();
    return (
      typeof key === 'string' && key.trim().length > 0 && isAllowedNavigationUrl(this.endpoint)
    );
  }

  public async search(query: string, options: SearchQueryOptions = {}): Promise<Source[]> {
    const apiKey = this.getApiKey()?.trim();
    if (!apiKey) {
      throw new SearchProviderError('PROVIDER_AUTH', 'SerpApi anahtarı yapılandırılmamış.', false);
    }
    if (!isAllowedNavigationUrl(this.endpoint)) {
      throw new SearchProviderError('INVALID_INPUT', 'SerpApi uç noktası geçersiz.', false);
    }

    const maxResults = Math.min(MAX_SEARCH_RESULTS, options.maxResults ?? MAX_SEARCH_RESULTS);
    const url = new URL(this.endpoint);
    url.searchParams.set('q', query);
    url.searchParams.set('num', String(maxResults));
    url.searchParams.set('api_key', apiKey);

    const response = await executeBoundedFetch(
      this.fetchImpl,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
      },
      options.timeoutMs ?? this.defaultTimeoutMs,
      options.signal,
    );

    if (!response.ok) {
      throw mapHttpErrorStatus(response.status);
    }

    const body: unknown = await response.json();
    const rawResults = extractNestedArray(body, ['organic_results']);
    const candidates: RawProviderResultItem[] = rawResults.map((entry) => ({
      title: entry['title'],
      url: entry['link'] ?? entry['url'],
      snippet: entry['snippet'] ?? '',
    }));

    return normalizeProviderResults(candidates, maxResults, query);
  }

  public async testConnection(
    signal?: AbortSignal,
  ): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    const started = performance.now();
    if (!this.isConfigured()) {
      return { status: 'unavailable', latencyMs: 0 };
    }
    try {
      const searchOpts: SearchQueryOptions = { maxResults: 1, timeoutMs: 3500 };
      if (signal) {
        searchOpts.signal = signal;
      }
      await this.search('context browser health check', searchOpts);
      return { status: 'ok', latencyMs: Math.round(performance.now() - started) };
    } catch (error: unknown) {
      return {
        status: statusFromProviderError(error),
        latencyMs: Math.round(performance.now() - started),
      };
    }
  }
}

export class SearchProviderChain {
  private readonly providers = new Map<SearchProviderId, SearchProvider>();
  private priorityOrder: SearchProviderId[];

  public constructor(providers: readonly SearchProvider[], priorityOrder?: SearchProviderId[]) {
    for (const provider of providers) {
      this.providers.set(provider.id, provider);
    }
    this.priorityOrder = priorityOrder
      ? [...priorityOrder]
      : providers.map((provider) => provider.id);
  }

  public setPriorityOrder(order: readonly SearchProviderId[]): void {
    this.priorityOrder = [...order];
  }

  public getProvider(id: SearchProviderId): SearchProvider | undefined {
    return this.providers.get(id);
  }

  public hasConfiguredProvider(): boolean {
    return this.getOrderedConfiguredProviders().length > 0;
  }

  public async search(query: string, options: SearchQueryOptions = {}): Promise<Source[]> {
    const activeProviders = this.getOrderedConfiguredProviders();
    if (activeProviders.length === 0) {
      throw new SearchProviderError(
        'UNAVAILABLE',
        'Etkinleştirilmiş bir arama sağlayıcısı bulunamadı.',
        false,
      );
    }

    let lastError: SearchProviderError | null = null;
    for (const provider of activeProviders) {
      try {
        return await provider.search(query, options);
      } catch (error: unknown) {
        if (error instanceof SearchProviderError && error.code === 'CANCELLED') {
          throw error;
        }
        lastError =
          error instanceof SearchProviderError
            ? error
            : new SearchProviderError(
                'INTERNAL',
                'Arama sağlayıcısı işlenirken beklenmeyen bir hata oluştu.',
                false,
              );
        logger.warn('Search provider failed, attempting next fallback provider if available', {
          providerId: provider.id,
          code: lastError.code,
        });
      }
    }

    throw (
      lastError ??
      new SearchProviderError('UNAVAILABLE', 'Arama sağlayıcıları yanıt vermedi.', true)
    );
  }

  private getOrderedConfiguredProviders(): SearchProvider[] {
    const result: SearchProvider[] = [];
    for (const id of this.priorityOrder) {
      const provider = this.providers.get(id);
      if (provider && provider.isConfigured()) {
        result.push(provider);
      }
    }
    return result;
  }
}

function extractNestedArray(
  root: unknown,
  pathSegments: readonly string[],
): Record<string, unknown>[] {
  let cursor: unknown = root;
  for (const key of pathSegments) {
    if (typeof cursor !== 'object' || cursor === null || Array.isArray(cursor)) {
      return [];
    }
    cursor = (cursor as Record<string, unknown>)[key];
  }
  if (!Array.isArray(cursor)) {
    return [];
  }
  return cursor
    .slice(0, MAX_RANKING_CANDIDATES)
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    );
}
