import { createHash } from 'node:crypto';
import {
  DEFAULT_CACHE_TTL_MS,
  type CacheStatsSnapshot,
  type ContextMap,
  type Id,
  type QuotaSnapshot,
} from '../../shared/context-contracts';

export interface QueryCacheOptions {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

interface CacheRecord {
  map: ContextMap;
  createdAtMs: number;
  expiresAtMs: number;
}

function cloneContextMap(map: ContextMap, cachedFlag: boolean): ContextMap {
  const cloned: ContextMap = {
    id: map.id,
    query: map.query,
    nodes: map.nodes.map((node) => {
      const clonedNode = {
        id: node.id,
        label: node.label,
        description: node.description,
        subquery: node.subquery,
        resultIds: [...node.resultIds],
      };
      return node.position
        ? { ...clonedNode, position: { x: node.position.x, y: node.position.y } }
        : clonedNode;
    }),
    results: map.results.map((source) => ({
      id: source.id,
      title: source.title,
      url: source.url,
      snippet: source.snippet,
    })),
    revision: map.revision,
    createdAt: map.createdAt,
    mode: map.mode,
    cached: cachedFlag,
  };

  if (map.parentMapId !== undefined) {
    cloned.parentMapId = map.parentMapId;
  }
  if (map.parentNodeId !== undefined) {
    cloned.parentNodeId = map.parentNodeId;
  }
  if (map.name !== undefined) {
    cloned.name = map.name;
  }
  if (map.tags !== undefined) {
    cloned.tags = [...map.tags];
  }

  return cloned;
}

export function buildQueryCacheKey(
  query: string,
  parentContext?: { parentMapId: Id; parentNodeId: Id },
): string {
  const normalizedQuery = query.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
  const scope = parentContext
    ? `derive:${parentContext.parentMapId}:${parentContext.parentNodeId}:${normalizedQuery}`
    : `root:${normalizedQuery}`;
  return createHash('sha256').update(scope).digest('hex').slice(0, 32);
}

export class QueryCache {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly store = new Map<string, CacheRecord>();
  private hits = 0;
  private misses = 0;

  public constructor(options: QueryCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
    this.now = options.now ?? (() => Date.now());
  }

  public get(key: string): ContextMap | null {
    const currentMs = this.now();
    this.pruneExpired(currentMs);

    const record = this.store.get(key);
    if (!record) {
      this.misses += 1;
      return null;
    }

    // Refresh insertion order for LRU eviction.
    this.store.delete(key);
    this.store.set(key, record);
    this.hits += 1;
    return cloneContextMap(record.map, true);
  }

  public set(key: string, map: ContextMap): void {
    const currentMs = this.now();
    this.pruneExpired(currentMs);

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      map: cloneContextMap(map, false),
      createdAtMs: currentMs,
      expiresAtMs: currentMs + this.ttlMs,
    });
  }

  /** Remove every stored answer to a query. */
  public forgetQuery(query: string): void {
    for (const [key, record] of this.store) if (record.map.query === query) this.store.delete(key);
  }

  public clear(): void {
    this.store.clear();
  }

  public resetStats(): void {
    this.hits = 0;
    this.misses = 0;
  }

  public getStats(): CacheStatsSnapshot {
    const currentMs = this.now();
    this.pruneExpired(currentMs);

    let oldestMs: number | null = null;
    let newestMs: number | null = null;
    for (const record of this.store.values()) {
      if (oldestMs === null || record.createdAtMs < oldestMs) {
        oldestMs = record.createdAtMs;
      }
      if (newestMs === null || record.createdAtMs > newestMs) {
        newestMs = record.createdAtMs;
      }
    }

    const totalLookups = this.hits + this.misses;
    const hitRate = totalLookups === 0 ? 0 : Number((this.hits / totalLookups).toFixed(4));

    return {
      entries: this.store.size,
      maxEntries: this.maxEntries,
      ttlMs: this.ttlMs,
      hits: this.hits,
      misses: this.misses,
      hitRate,
      oldestEntryAt: oldestMs !== null ? new Date(oldestMs).toISOString() : null,
      newestEntryAt: newestMs !== null ? new Date(newestMs).toISOString() : null,
    };
  }

  private pruneExpired(currentMs: number): void {
    for (const [key, record] of this.store.entries()) {
      if (record.expiresAtMs <= currentMs) {
        this.store.delete(key);
      }
    }
  }
}

export interface DailyQuotaOptions {
  dailyLimit?: number;
  now?: () => number;
}

function getUtcDayStamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(ms: number): string {
  const date = new Date(ms);
  const nextMidnight = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  return new Date(nextMidnight).toISOString();
}

export class DailyQuotaTracker {
  private dailyLimit: number;
  private readonly now: () => number;
  private currentDayStamp: string;
  private usedToday = 0;

  public constructor(options: DailyQuotaOptions = {}) {
    this.dailyLimit = Math.max(0, Math.floor(options.dailyLimit ?? 150));
    this.now = options.now ?? (() => Date.now());
    this.currentDayStamp = getUtcDayStamp(this.now());
  }

  public setDailyLimit(limit: number): void {
    if (!Number.isFinite(limit) || limit < 0) {
      return;
    }
    this.dailyLimit = Math.floor(limit);
  }

  public canConsume(units = 1): boolean {
    this.rolloverIfNeeded();
    if (units <= 0) {
      return true;
    }
    return this.usedToday + units <= this.dailyLimit;
  }

  public tryConsume(units = 1): boolean {
    this.rolloverIfNeeded();
    if (units <= 0) {
      return true;
    }
    if (this.usedToday + units > this.dailyLimit) {
      return false;
    }
    this.usedToday += units;
    return true;
  }

  public getSnapshot(): QuotaSnapshot {
    const currentMs = this.now();
    this.rolloverIfNeeded(currentMs);
    return {
      dailyLimit: this.dailyLimit,
      usedToday: this.usedToday,
      remainingToday: Math.max(0, this.dailyLimit - this.usedToday),
      resetAtUtc: getNextUtcMidnightIso(currentMs),
    };
  }

  private rolloverIfNeeded(currentMs = this.now()): void {
    const dayStamp = getUtcDayStamp(currentMs);
    if (dayStamp !== this.currentDayStamp) {
      this.currentDayStamp = dayStamp;
      this.usedToday = 0;
    }
  }
}
