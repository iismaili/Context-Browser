import type { ContextMap } from '../../../shared/context-contracts';

export const NETWORK_WIDTH = 1000;
export const NETWORK_HEIGHT = 650;
export const MIN_NETWORK_ZOOM = 0.75;
export const MAX_NETWORK_ZOOM = 2.6;

export type VertexKind = 'query' | 'context' | 'source';
export interface NetworkVertex {
  key: string;
  id: string | null;
  kind: VertexKind;
  label: string;
  x: number;
  y: number;
  radius: number;
}
export interface NetworkEdge {
  from: string;
  to: string;
  kind: 'query' | 'source';
}
export interface NetworkModel {
  vertices: NetworkVertex[];
  edges: NetworkEdge[];
}
export interface NetworkViewport {
  x: number;
  y: number;
  zoom: number;
}
export const HOME_VIEW: NetworkViewport = { x: 0, y: 0, zoom: 1 };
const center = { x: NETWORK_WIDTH / 2, y: NETWORK_HEIGHT / 2 };
export const ROOT_KEY = 'query';
export const contextKey = (id: string) => `context:${id}`;
export const sourceKey = (id: string) => `source:${id}`;

const rounded = (num: number) => Math.round(num * 100) / 100;
const clamp = (value: number, min: number, max: number) =>
  Number.isNaN(value) ? min : Math.max(min, Math.min(max, value));

/** Every vertex/edge is derived from the validated map. A shared source is one vertex, not a duplicate.
 * Placement clusters each result at its first owning context; all other memberships retain their edges.
 */
export function buildNetwork(map: ContextMap): NetworkModel {
  const vertices: NetworkVertex[] = [
    { key: ROOT_KEY, id: null, kind: 'query', label: map.query, ...center, radius: 29 },
  ];
  const edges: NetworkEdge[] = [];
  const angleStep = (2 * Math.PI) / Math.max(map.nodes.length, 1);
  const validSources = new Set(map.results.map((source) => source.id));
  const assigned = new Set<string>();
  const sourceLookup = new Map(map.results.map((source) => [source.id, source]));
  for (const [index, node] of map.nodes.entries()) {
    const key = contextKey(node.id);
    const angle = -Math.PI / 2 + angleStep * index;
    const variation = index % 2 === 0 ? 1.04 : 0.94;
    vertices.push({
      key,
      id: node.id,
      kind: 'context',
      label: node.label,
      x: rounded(center.x + Math.cos(angle) * 238 * variation),
      y: rounded(center.y + Math.sin(angle) * 158 * variation),
      radius: 14 + Math.min(8, Math.sqrt(node.resultIds.length) * 2.4),
    });
    edges.push({ from: ROOT_KEY, to: key, kind: 'query' });
    const owned = node.resultIds.filter((id) => validSources.has(id) && !assigned.has(id));
    const sector = Math.min(angleStep * 0.74, Math.PI * 0.92);
    for (const [sourceIndex, id] of owned.entries()) {
      const source = sourceLookup.get(id);
      if (!source) continue;
      assigned.add(id);
      const fraction = owned.length === 1 ? 0 : sourceIndex / (owned.length - 1) - 0.5;
      const a = angle + fraction * sector;
      // Stagger large clusters to leave dots separable within their sector.
      const ring = sourceIndex % 2 === 0 ? 1 : 0.88;
      vertices.push({
        key: sourceKey(id),
        id,
        kind: 'source',
        label: source.title,
        x: rounded(center.x + Math.cos(a) * 404 * ring),
        y: rounded(center.y + Math.sin(a) * 267 * ring),
        radius: 6.5,
      });
    }
    for (const id of node.resultIds) {
      if (validSources.has(id)) edges.push({ from: key, to: sourceKey(id), kind: 'source' });
    }
  }
  return { vertices, edges };
}

export function clampPosition(
  x: number,
  y: number,
  width = NETWORK_WIDTH,
  height = NETWORK_HEIGHT,
): { x: number; y: number } {
  return {
    x: rounded(clamp(x, 42, width - 42)),
    y: rounded(clamp(y, 42, height - 42)),
  };
}
export function clampViewport(
  view: NetworkViewport,
  width = NETWORK_WIDTH,
  height = NETWORK_HEIGHT,
): NetworkViewport {
  const zoom = Number.isFinite(view.zoom)
    ? clamp(view.zoom, MIN_NETWORK_ZOOM, MAX_NETWORK_ZOOM)
    : HOME_VIEW.zoom;
  const w = width / zoom;
  const h = height / zoom;
  return {
    x: rounded(clamp(view.x, -width * 0.45, width * 1.45 - w)),
    y: rounded(clamp(view.y, -height * 0.45, height * 1.45 - h)),
    zoom,
  };
}
export function zoomNetwork(
  view: NetworkViewport,
  zoom: number,
  anchor: { x: number; y: number },
  width = NETWORK_WIDTH,
  height = NETWORK_HEIGHT,
): NetworkViewport {
  const next = Number.isNaN(zoom)
    ? clampViewport(view, width, height).zoom
    : clamp(zoom, MIN_NETWORK_ZOOM, MAX_NETWORK_ZOOM);
  const current = clampViewport(view, width, height);
  const ratio = current.zoom / next;
  return clampViewport(
    {
      zoom: next,
      x: anchor.x - (anchor.x - current.x) * ratio,
      y: anchor.y - (anchor.y - current.y) * ratio,
    },
    width,
    height,
  );
}

export const RESULT_NETWORK_WIDTH = 1200;
export const RESULT_NETWORK_HEIGHT = 540;
export const RESULT_NODE_WIDTH = 194;
export const RESULT_NODE_HEIGHT = 64;

/**
 * The primary search graph connects the query directly to every returned source.
 * Twenty perimeter slots leave a clear central query and non-overlapping labels.
 * Fewer sources sample the same clockwise perimeter, preserving provider order.
 */
export function buildResultNetwork(map: ContextMap): NetworkModel {
  const vertices: NetworkVertex[] = [
    {
      key: ROOT_KEY,
      id: null,
      kind: 'query',
      label: map.query,
      x: RESULT_NETWORK_WIDTH / 2,
      y: RESULT_NETWORK_HEIGHT / 2,
      radius: 45,
    },
  ];
  const edges: NetworkEdge[] = [];
  const columns = [105, 353, 600, 847, 1095];
  const rows = [116, 193, 270, 347, 424];
  const slots = [
    ...columns.map((x) => ({ x, y: 39 })),
    ...rows.map((y) => ({ x: 1095, y })),
    ...[...columns].reverse().map((x) => ({ x, y: 501 })),
    ...[...rows].reverse().map((y) => ({ x: 105, y })),
  ];
  const sources = map.results.slice(0, 20);
  for (const [index, source] of sources.entries()) {
    const point = slots[(2 + Math.floor((index * slots.length) / sources.length)) % slots.length]!;
    const key = sourceKey(source.id);
    vertices.push({ key, id: source.id, kind: 'source', label: source.title, ...point, radius: 8 });
    edges.push({ from: ROOT_KEY, to: key, kind: 'source' });
  }
  return { vertices, edges };
}
