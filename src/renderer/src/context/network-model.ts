import type { ContextMap, MapNode } from '../../../shared/context-contracts';
import { MAX_SHOWN_ANSWERS, type TopicAnswer } from './answer-model';

export const NETWORK_WIDTH = 1000;
export const NETWORK_HEIGHT = 650;
export const MIN_NETWORK_ZOOM = 0.75;
export const MAX_NETWORK_ZOOM = 2.6;

export type VertexKind = 'query' | 'context' | 'source' | 'answer';
export interface NetworkVertex {
  key: string;
  id: string | null;
  kind: VertexKind;
  label: string;
  /** Second line of an answer: where it was found. */
  detail?: string;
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

const CONTEXT_OFFSET = 165;
const SOURCE_OFFSET = 236;
const ANSWER_OFFSET = 200;
const VERTICAL_MARGIN = 26;
const MAX_ROW = 58;
/** A context with a single source still needs room for its own two-line label. */
const MIN_ROWS = 1.5;

/** Every vertex/edge is derived from the validated map. A shared source is one vertex, not a duplicate.
 * Contexts sit left and right of the query and own a column of rows, so every source title has a
 * line of its own. A shared source is placed at its first owning context and keeps all its edges.
 */
export function buildNetwork(map: ContextMap): NetworkModel {
  const vertices: NetworkVertex[] = [
    { key: ROOT_KEY, id: null, kind: 'query', label: map.query, ...center, radius: 29 },
  ];
  const edges: NetworkEdge[] = [];
  const sourceLookup = new Map(map.results.map((source) => [source.id, source]));
  const assigned = new Set<string>();
  const groups = map.nodes.map((node) => {
    const owned = [...new Set(node.resultIds)].filter(
      (id) => sourceLookup.has(id) && !assigned.has(id),
    );
    for (const id of owned) assigned.add(id);
    return { node, owned, rows: Math.max(owned.length, MIN_ROWS) };
  });

  const sides = [1, -1].map((direction) => ({ direction, rows: 0, groups: [] as typeof groups }));
  const [right, left] = sides as [(typeof sides)[number], (typeof sides)[number]];
  for (const group of groups) {
    const side = right.rows <= left.rows ? right : left;
    side.groups.push(group);
    side.rows += group.rows;
  }

  for (const side of sides) {
    const row = Math.min(MAX_ROW, (NETWORK_HEIGHT - 2 * VERTICAL_MARGIN) / Math.max(side.rows, 1));
    let top = center.y - (side.rows * row) / 2;
    for (const { node, owned, rows } of side.groups) {
      const middle = top + (rows * row) / 2;
      const key = contextKey(node.id);
      vertices.push({
        key,
        id: node.id,
        kind: 'context',
        label: node.label,
        x: rounded(center.x + side.direction * CONTEXT_OFFSET),
        y: rounded(middle),
        radius: 12 + Math.min(6, Math.sqrt(owned.length) * 2),
      });
      edges.push({ from: ROOT_KEY, to: key, kind: 'query' });
      for (const [index, id] of owned.entries()) {
        vertices.push({
          key: sourceKey(id),
          id,
          kind: 'source',
          label: sourceLookup.get(id)?.title ?? '',
          x: rounded(center.x + side.direction * SOURCE_OFFSET),
          y: rounded(middle + (index - (owned.length - 1) / 2) * row),
          radius: 5.5,
        });
      }
      for (const id of node.resultIds) {
        if (sourceLookup.has(id)) edges.push({ from: key, to: sourceKey(id), kind: 'source' });
      }
      top += rows * row;
    }
  }
  return { vertices, edges };
}

export const answerKey = (id: string) => `answer:${id}`;
const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** One context opened up: its answers around it, with the query as the way back. */
export function buildAnswerNetwork(
  map: ContextMap,
  node: MapNode,
  answers: readonly TopicAnswer[],
): NetworkModel {
  const key = contextKey(node.id);
  const shown = answers.slice(0, MAX_SHOWN_ANSWERS);
  const vertices: NetworkVertex[] = [
    { key: ROOT_KEY, id: null, kind: 'query', label: map.query, x: center.x, y: 62, radius: 20 },
    { key, id: node.id, kind: 'context', label: node.label, ...center, radius: 26 },
  ];
  const edges: NetworkEdge[] = [{ from: ROOT_KEY, to: key, kind: 'query' }];
  const perSide = Math.ceil(shown.length / 2);
  const row = Math.min(MAX_ROW, (NETWORK_HEIGHT - 2 * VERTICAL_MARGIN) / Math.max(perSide, 1));
  for (const [index, answer] of shown.entries()) {
    // Alternate sides so the best supported answers share the top rows.
    const direction = index % 2 === 0 ? 1 : -1;
    const count = direction === 1 ? perSide : shown.length - perSide;
    const first = map.results.find((source) => source.id === answer.sourceIds[0]);
    vertices.push({
      key: answerKey(answer.id),
      id: answer.id,
      kind: 'answer',
      label: answer.label,
      detail:
        answer.sourceIds.length > 1
          ? `${answer.sourceIds.length} kaynak`
          : first
            ? siteOf(first.url)
            : '',
      x: rounded(center.x + direction * ANSWER_OFFSET),
      y: rounded(center.y + (Math.floor(index / 2) - (count - 1) / 2) * row),
      radius: answer.sourceIds.length > 1 ? 8.5 : 6,
    });
    edges.push({ from: key, to: answerKey(answer.id), kind: 'source' });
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
