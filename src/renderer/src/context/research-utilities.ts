import { foldTurkish } from '../../../main/context-engine/query-relevance';
import type { ContextMap } from '../../../shared/context-contracts';
import {
  ENTITY_ID_PATTERN,
  MIN_CROSS_LINK_SIMILARITY,
  type CacheStatsSnapshot,
  type ConnectionTestResult,
  type CrossLinksPage,
  type CrossLinksRequest,
  type Failure,
  type ProviderId,
} from '../../../shared/context-contracts';
import type { ContextClient } from './context-client';

export const CROSS_LINK_PAGE_SIZE = 5;
const MAX_PAGES = 40;
export const PROVIDERS = [
  { id: 'brave', label: 'Brave Search', kind: 'Arama' },
  { id: 'searxng', label: 'SearXNG', kind: 'Arama' },
  { id: 'serpapi', label: 'SerpApi', kind: 'Arama' },
  { id: 'cloud-llm', label: 'Cloud LLM', kind: 'Model' },
  { id: 'ollama', label: 'Ollama', kind: 'Model' },
  { id: 'tfidf', label: 'TF-IDF', kind: 'Yerel model' },
] as const satisfies readonly { id: ProviderId; label: string; kind: string }[];

export interface CrossLinkState {
  mapId: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  page: CrossLinksPage | null;
  pageNumber: number;
  canPrevious: boolean;
  canNext: boolean;
  limitReached: boolean;
  error: string | null;
}

/** Opaque cursor navigation. Keeps at most 40 pages, never guesses cursors or leaks errors. */
export class CrossLinkPager {
  private mapId: string | null = null;
  private pages: { cursor: string | undefined; result: CrossLinksPage }[] = [];
  private index = 0;
  private status: CrossLinkState['status'] = 'idle';
  private error: string | null = null;
  private generation = 0;
  private disposed = false;

  constructor(
    private readonly client: Pick<ContextClient, 'crossLinks'>,
    private readonly onChange: (state: CrossLinkState) => void,
  ) {}

  public getState(): CrossLinkState {
    const page = this.pages[this.index]?.result ?? null;
    const remaining = (page?.nextCursor ?? null) !== null;
    return {
      mapId: this.mapId,
      status: this.status,
      page,
      pageNumber: page ? this.index + 1 : 0,
      canPrevious: this.status !== 'loading' && this.index > 0,
      canNext: this.status !== 'loading' && remaining && this.index < MAX_PAGES - 1,
      limitReached: remaining && this.index === MAX_PAGES - 1,
      error: this.error,
    };
  }

  public select(mapId: string | null): void {
    const next = mapId && ENTITY_ID_PATTERN.test(mapId) ? mapId : null;
    if (this.disposed || next === this.mapId) return;
    this.generation++;
    this.mapId = next;
    this.pages = [];
    this.index = 0;
    this.status = 'idle';
    this.error = null;
    this.publish();
  }

  public refresh(): Promise<void> {
    if (this.disposed || !this.mapId || this.status === 'loading') return Promise.resolve();
    this.pages = [];
    this.index = 0;
    return this.load(undefined);
  }

  public next(): Promise<void> {
    if (this.disposed || !this.getState().canNext) return Promise.resolve();
    if (this.pages[this.index + 1]) {
      this.index++;
      this.status = 'ready';
      this.error = null;
      this.publish();
      return Promise.resolve();
    }
    const cursor = this.pages[this.index]?.result.nextCursor;
    return cursor ? this.load(cursor) : Promise.resolve();
  }

  public previous(): void {
    if (this.disposed || !this.getState().canPrevious) return;
    this.index--;
    this.status = 'ready';
    this.error = null;
    this.publish();
  }

  public dispose(): void {
    this.disposed = true;
    this.generation++;
    this.pages = [];
    this.mapId = null;
  }

  private async load(cursor: string | undefined): Promise<void> {
    const mapId = this.mapId;
    if (!mapId || this.disposed) return;
    const generation = ++this.generation;
    this.status = 'loading';
    this.error = null;
    this.publish();
    const request: CrossLinksRequest = { mapId, limit: CROSS_LINK_PAGE_SIZE };
    if (cursor !== undefined) request.cursor = cursor;
    const result = await this.client.crossLinks(request);
    if (this.disposed || generation !== this.generation) return;
    if (!result.ok) {
      this.status = 'error';
      this.error = result.error.message;
    } else if (
      result.data.nextCursor !== null &&
      (result.data.nextCursor === cursor ||
        this.pages.some((candidate) => candidate.cursor === result.data.nextCursor))
    ) {
      this.status = 'error';
      this.error = 'Motor geçersiz bir sayfalama imleci döndürdü. Bağlantıları yenileyin.';
    } else {
      this.pages.push({ cursor, result: result.data });
      this.index = this.pages.length - 1;
      this.status = 'ready';
    }
    this.publish();
  }

  private publish(): void {
    this.onChange(this.getState());
  }
}

export type ProbeState =
  | { status: 'idle' }
  | { status: 'loading'; providerId: ProviderId }
  | { status: 'ready'; result: ConnectionTestResult }
  | { status: 'error'; providerId: ProviderId; error: Failure };

/** Explicit, single-flight tests; no automatic provider traffic and no credentials in the UI. */
export class ProviderProbe {
  private state: ProbeState = { status: 'idle' };
  private disposed = false;
  constructor(
    private readonly client: Pick<ContextClient, 'testConnection'>,
    private readonly publish: (state: ProbeState) => void,
  ) {}

  public getState(): ProbeState {
    return this.state;
  }

  public async test(providerId: ProviderId): Promise<void> {
    if (
      this.disposed ||
      this.state.status === 'loading' ||
      !PROVIDERS.some((provider) => provider.id === providerId)
    )
      return;
    this.state = { status: 'loading', providerId };
    this.publish(this.state);
    const result = await this.client.testConnection({ providerId });
    if (this.disposed) return;
    this.state = result.ok
      ? { status: 'ready', result: result.data }
      : { status: 'error', providerId, error: result.error };
    this.publish(this.state);
  }

  public dispose(): void {
    this.disposed = true;
  }
}

export function formatSimilarity(score: number): string {
  return new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 }).format(
    Math.max(MIN_CROSS_LINK_SIMILARITY, Math.min(1, score)),
  );
}

/** Useful for preview fixtures and a future agreed cache-read adapter; never invents a bridge. */
export function isValidCacheSnapshot(stats: CacheStatsSnapshot): boolean {
  const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const validDate = (date: string | null) =>
    date === null || (typeof date === 'string' && Number.isFinite(Date.parse(date)));
  return (
    integer(stats.entries) &&
    integer(stats.maxEntries) &&
    stats.maxEntries > 0 &&
    stats.entries <= stats.maxEntries &&
    integer(stats.ttlMs) &&
    stats.ttlMs > 0 &&
    integer(stats.hits) &&
    integer(stats.misses) &&
    Number.isFinite(stats.hitRate) &&
    stats.hitRate >= 0 &&
    stats.hitRate <= 1 &&
    validDate(stats.oldestEntryAt) &&
    validDate(stats.newestEntryAt) &&
    (stats.entries === 0
      ? stats.oldestEntryAt === null && stats.newestEntryAt === null
      : stats.oldestEntryAt !== null &&
        stats.newestEntryAt !== null &&
        Date.parse(stats.oldestEntryAt) <= Date.parse(stats.newestEntryAt)) &&
    Math.abs(
      stats.hitRate - (stats.hits + stats.misses ? stats.hits / (stats.hits + stats.misses) : 0),
    ) <= 0.0001
  );
}

/** Every typed word must appear in the search or in one of its topics. */
export function matchesHistory(map: ContextMap, text: string): boolean {
  const content = foldTurkish([map.query, ...map.nodes.map((node) => node.label)].join(' '));
  return foldTurkish(text)
    .split(/\s+/)
    .every((word) => content.includes(word));
}
