import type { ContextMap, MapNode, Source } from '../../../shared/context-contracts';

export const MAX_SOURCE_FILTER_LENGTH = 200;
export const MAX_MAP_HISTORY = 12;

export interface SharedSourceEdge {
  from: string;
  to: string;
  count: number;
}

/** Only explicit common result IDs produce an edge. No inferred semantic links. */
export function sharedSourceEdges(map: ContextMap): SharedSourceEdge[] {
  const edges: SharedSourceEdge[] = [];
  for (let i = 0; i < map.nodes.length; i++) {
    const left = map.nodes[i];
    if (!left) continue;
    const ids = new Set(left.resultIds);
    for (const right of map.nodes.slice(i + 1)) {
      const count = right.resultIds.filter((id) => ids.has(id)).length;
      if (count > 0) edges.push({ from: left.id, to: right.id, count });
    }
  }
  return edges;
}

function normalize(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i');
}

// Weak keys allow maps to be garbage-collected. Guard cached text by its raw value
// so accidental object mutation cannot make the filter stale.
const normalizedText = new WeakMap<object, { raw: string; value: string }>();
function cachedText(key: object, raw: string): string {
  const cached = normalizedText.get(key);
  if (cached?.raw === raw) return cached.value;
  const value = normalize(raw);
  normalizedText.set(key, { raw, value });
  return value;
}
function searchTerms(filter: string): string[] {
  return normalize(filter.slice(0, MAX_SOURCE_FILTER_LENGTH)).trim().split(/\s+/).filter(Boolean);
}

/** Stable source order, no duplicates, selected node intersection and local text filtering. */
export function filterSources(map: ContextMap, nodeId: string | null, filter: string): Source[] {
  const node = nodeId ? map.nodes.find((entry) => entry.id === nodeId) : undefined;
  if (nodeId && !node) return [];
  const allowed = node ? new Set(node.resultIds) : null;
  const terms = searchTerms(filter);
  return map.results.filter((source) => {
    if (allowed && !allowed.has(source.id)) return false;
    if (terms.length === 0) return true;
    const text = cachedText(source, `${source.title} ${source.snippet} ${source.url}`);
    return terms.every((term) => text.includes(term));
  });
}

/** Filter graph nodes without moving the remaining nodes or inventing new relationships. */
export function filterNodes(map: ContextMap, filter: string): MapNode[] {
  const terms = searchTerms(filter);
  return map.nodes.filter((node) => {
    if (terms.length === 0) return true;
    const text = cachedText(node, `${node.label} ${node.description} ${node.subquery}`);
    return terms.every((term) => text.includes(term));
  });
}
