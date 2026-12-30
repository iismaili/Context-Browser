import { ENTITY_ID_PATTERN } from './context-contracts';
import type { ValidationResult } from './validation';

export interface RelevanceRequest {
  mapId: string;
}
/** Results of a map that are about another subject; they are hidden, never deleted. */
export interface RelevanceVerdict {
  off: string[];
}

/** The research engine judges this many results at once (MAX_RESULTS in relevance.py). */
export const MAX_JUDGED_RESULTS = 20;

export function validateRelevanceRequest(payload: unknown): ValidationResult<RelevanceRequest> {
  if (typeof payload === 'object' && payload !== null && Object.keys(payload).join() === 'mapId') {
    const { mapId } = payload as Record<string, unknown>;
    if (typeof mapId === 'string' && ENTITY_ID_PATTERN.test(mapId))
      return { ok: true, value: { mapId } };
  }
  return { ok: false, message: 'Geçersiz eleme isteği.' };
}

/** Result ids for the positions the engine named; null when the reply cannot be trusted. */
export function parseRelevance(value: unknown, ids: readonly string[]): RelevanceVerdict | null {
  if (typeof value !== 'object' || value === null) return null;
  const { off } = value as Record<string, unknown>;
  if (!Array.isArray(off)) return null;
  const named = new Set(
    off.flatMap((index: unknown) => (Number.isInteger(index) ? (ids[index as number] ?? []) : [])),
  );
  return named.size === off.length && named.size < ids.length ? { off: [...named] } : null;
}

export function isRelevanceVerdict(value: unknown): value is RelevanceVerdict {
  const off = (value as RelevanceVerdict | null)?.off as unknown;
  return (
    Array.isArray(off) &&
    off.length < MAX_JUDGED_RESULTS &&
    off.every((id) => typeof id === 'string' && ENTITY_ID_PATTERN.test(id))
  );
}
