import type { ContextMap, MapNode } from '../../../shared/context-contracts';
import type { TopicAnswer } from './answer-model';
import { graphImage } from './graph-image';
import {
  buildAnswerNetwork,
  buildNetwork,
  buildResultNetwork,
  RESULT_NODE_WIDTH,
  RESULT_NETWORK_WIDTH,
  RESULT_NETWORK_HEIGHT,
  RESULT_NODE_HEIGHT,
  clampPosition,
  clampViewport,
  contextKey,
  HOME_VIEW,
  MAX_NETWORK_ZOOM,
  MIN_NETWORK_ZOOM,
  NETWORK_HEIGHT,
  NETWORK_WIDTH,
  ROOT_KEY,
  sourceKey,
  zoomNetwork,
  type NetworkVertex,
  type NetworkViewport,
} from './network-model';

const NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}
function htmlButton(text: string, label: string): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'cb-network-tool';
  node.textContent = text;
  node.setAttribute('aria-label', label);
  node.title = label;
  return node;
}
function linesOf(label: string, width = 25): string[] {
  const words = label.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? '';
    const next = line ? `${line} ${word}` : word;
    if (next.length <= width) {
      line = next;
      continue;
    }
    if (!line) {
      lines.push(word.slice(0, width - 2) + '…');
      line = '';
    } else {
      lines.push(line);
      line = word.length > width ? word.slice(0, width - 2) + '…' : word;
    }
    if (lines.length >= 2) {
      if (i < words.length - 1 || line) lines[1] = (lines[1]?.slice(0, width - 2) ?? '') + '…';
      return lines;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}
interface NetworkSelection {
  nodeIds: ReadonlySet<string>;
  sourceIds: ReadonlySet<string>;
  selectedNodeId: string | null;
  selectedSourceId: string | null;
}
interface NetworkOptions {
  resultsOnly?: boolean;
  selectContext(id: string | null): void;
  /** The answer is given when its branch was chosen instead of the page itself. */
  selectSource(id: string, answer?: TopicAnswer): void;
  /** Offer choices about the site of a page. */
  aboutSource?: (id: string) => void;
  /** Offer the graph as a picture; null when it could not be drawn. */
  saveImage?: (png: Uint8Array | null) => Promise<void>;
  /** Let the graph fill the window. */
  large?: { isOn(): boolean; toggle(): void };
  /** Keep the parent query above the selected context and its sites or answers. */
  focus?: { node: MapNode; answers: readonly TopicAnswer[] | null };
}

export interface MountedNetwork {
  element: HTMLElement;
  update(selection: NetworkSelection): void;
  focusVertex(key: string): void;
}

/** Bounded SVG network and native DOM controls; no external library, timers or generated HTML. */
export function mountNetwork(map: ContextMap, actions: NetworkOptions): MountedNetwork {
  const direct = actions.resultsOnly === true;
  const { focus } = actions;
  const model = direct
    ? buildResultNetwork(map)
    : focus
      ? buildAnswerNetwork(map, focus.node, focus.answers)
      : buildNetwork(map);
  const answers = new Map(focus?.answers?.map((answer) => [answer.id, answer]));
  const width = direct ? RESULT_NETWORK_WIDTH : NETWORK_WIDTH;
  const height = direct ? RESULT_NETWORK_HEIGHT : NETWORK_HEIGHT;
  // Labels of the outer points reach past the drawing when the graph is as narrow as its height.
  const margin = direct ? 0 : 90;
  const positions = new Map(model.vertices.map((v) => [v.key, { ...v }]));
  const container = document.createElement('div');
  container.className = 'cb-network';
  if (direct) container.classList.add('cb-network-results');
  else if (focus?.answers === null) container.classList.add('cb-network-branch');
  const canvas = svg('svg', {
    class: 'cb-network-canvas',
    viewBox: `${-margin} 0 ${width + 2 * margin} ${height}`,
    role: 'group',
    'aria-label': direct ? 'Etkileşimli arama sonuçları grafiği' : 'Etkileşimli bağlam haritası',
  });
  const edgeLayer = svg('g', { class: 'cb-network-edges', 'aria-hidden': 'true' });
  const vertexLayer = svg('g', { class: 'cb-network-vertices' });
  canvas.append(edgeLayer, vertexLayer);
  container.append(canvas);

  const edgeEls = model.edges.map((edge) => {
    const line = svg('line', { class: 'cb-network-edge', 'data-kind': edge.kind });
    edgeLayer.append(line);
    return { ...edge, line };
  });
  const vertices = new Map<string, SVGGElement>();
  const incidentEdges = new Map<string, typeof edgeEls>();
  for (const edge of edgeEls) {
    for (const key of [edge.from, edge.to]) {
      const adjacent = incidentEdges.get(key) ?? [];
      adjacent.push(edge);
      incidentEdges.set(key, adjacent);
    }
  }
  const sourceOwners = new Map<string, Set<string>>();
  for (const node of map.nodes) {
    for (const id of node.resultIds) {
      const owners = sourceOwners.get(id) ?? new Set<string>();
      owners.add(node.id);
      sourceOwners.set(id, owners);
    }
  }
  let selection: NetworkSelection = {
    nodeIds: new Set(map.nodes.map((n) => n.id)),
    sourceIds: new Set(map.results.map((s) => s.id)),
    selectedNodeId: null,
    selectedSourceId: null,
  };
  let viewport: NetworkViewport = { ...HOME_VIEW };

  const tools = document.createElement('div');
  tools.className = 'cb-network-tools';
  tools.setAttribute('role', 'group');
  tools.setAttribute('aria-label', 'Harita görüntüleme kontrolleri');
  const zoomOut = htmlButton('−', 'Uzaklaştır');
  const zoomIn = htmlButton('+', 'Yakınlaştır');
  const scale = document.createElement('span');
  scale.className = 'cb-network-scale';
  scale.setAttribute('aria-live', 'polite');
  const home = htmlButton('Ortala', 'Haritayı ortala');
  const reset = htmlButton('Düzeni sıfırla', 'Düğüm konumlarını sıfırla');
  tools.append(zoomOut, scale, zoomIn, home, reset);
  const { saveImage, large } = actions;
  if (large) {
    const enlarge = htmlButton('', 'Grafiği büyüt veya küçült (Esc ile küçülür)');
    enlarge.classList.add('cb-network-large');
    enlarge.textContent = large.isOn() ? 'Küçült' : 'Büyüt';
    enlarge.addEventListener('click', () => large.toggle());
    tools.append(enlarge);
  }
  if (saveImage) {
    const picture = htmlButton('Resim olarak kaydet', 'Grafiğin tamamını PNG olarak kaydet');
    picture.addEventListener('click', () => {
      picture.disabled = true;
      void graphImage(canvas, getComputedStyle(container).backgroundColor)
        .catch(() => null)
        .then(saveImage)
        .finally(() => (picture.disabled = false));
    });
    tools.append(picture);
  }
  container.append(tools);
  const hint = document.createElement('div');
  hint.className = 'cb-network-hint';
  hint.textContent = 'Sürükle · Tekerlekle yakınlaştır';
  container.append(hint);

  function showViewport() {
    canvas.setAttribute(
      'viewBox',
      `${viewport.x - margin / viewport.zoom} ${viewport.y} ${(width + 2 * margin) / viewport.zoom} ${height / viewport.zoom}`,
    );
    scale.textContent = `${Math.round(viewport.zoom * 100)}%`;
    zoomIn.disabled = viewport.zoom >= MAX_NETWORK_ZOOM;
    zoomOut.disabled = viewport.zoom <= MIN_NETWORK_ZOOM;
  }
  function pointAt(clientX: number, clientY: number) {
    const screen = canvas.getScreenCTM();
    if (!screen) return { x: width / 2, y: height / 2 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(screen.inverse());
    return Number.isFinite(point.x) && Number.isFinite(point.y)
      ? { x: point.x, y: point.y }
      : { x: width / 2, y: height / 2 };
  }
  function basicZoom(factor: number) {
    viewport = zoomNetwork(
      viewport,
      viewport.zoom * factor,
      {
        x: viewport.x + width / (2 * viewport.zoom),
        y: viewport.y + height / (2 * viewport.zoom),
      },
      width,
      height,
    );
    showViewport();
  }
  zoomIn.addEventListener('click', () => basicZoom(1.2));
  zoomOut.addEventListener('click', () => basicZoom(1 / 1.2));
  home.addEventListener('click', () => {
    viewport = { ...HOME_VIEW };
    showViewport();
  });
  reset.addEventListener('click', () => {
    for (const item of model.vertices) positions.set(item.key, { ...item });
    viewport = { ...HOME_VIEW };
    drawPositions();
    showViewport();
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const anchor = pointAt(event.clientX, event.clientY);
      viewport = zoomNetwork(
        viewport,
        viewport.zoom * Math.exp(-event.deltaY * 0.0015),
        anchor,
        width,
        height,
      );
      showViewport();
    },
    { passive: false },
  );

  function enabled(vertex: NetworkVertex): boolean {
    if (vertex.kind === 'query') return true;
    if (!vertex.id) return false;
    if (vertex.kind === 'answer') return true;
    if (direct && vertex.kind === 'source') return selection.sourceIds.has(vertex.id);
    return vertex.kind === 'context'
      ? selection.nodeIds.has(vertex.id)
      : selection.sourceIds.has(vertex.id) &&
          [...(sourceOwners.get(vertex.id) ?? [])].some((id) => selection.nodeIds.has(id));
  }
  function activate(vertex: NetworkVertex) {
    if (!enabled(vertex)) return;
    const answer = vertex.kind === 'answer' ? answers.get(vertex.id ?? '') : undefined;
    const page = vertex.kind === 'answer' ? answer?.sourceIds[0] : vertex.id;
    if (vertex.kind === 'source' || vertex.kind === 'answer') {
      if (page) actions.selectSource(page, answer);
    } else actions.selectContext(vertex.id);
  }

  for (const vertex of model.vertices) {
    const group = svg('g', {
      class: 'cb-network-vertex cb-network-' + vertex.kind,
      'data-key': vertex.key,
      role: vertex.kind === 'source' || vertex.kind === 'answer' ? 'link' : 'button',
      tabindex: 0,
      'aria-label':
        vertex.kind === 'query'
          ? direct
            ? 'Arama sorgusu: ' + vertex.label
            : 'Tüm bağlamlar ve kaynaklar'
          : vertex.kind === 'source'
            ? `Kaynak: ${vertex.label} — yeni sekmede aç`
            : vertex.kind === 'answer'
              ? `Cevap: ${vertex.label}, ${vertex.detail ?? ''} — kaynağını yeni sekmede aç`
              : `${vertex.label} — ${map.nodes.find((n) => n.id === vertex.id)?.resultIds.length ?? 0} kaynak`,
    });
    const title = svg('title');
    title.textContent = answers.get(vertex.id ?? '')?.quote || vertex.label;
    group.append(title);
    if (direct) {
      if (vertex.kind === 'query') {
        group.append(
          svg('rect', {
            class: 'cb-result-rootplate',
            x: -110,
            y: -42,
            width: 220,
            height: 84,
            rx: 28,
          }),
        );
        const eyebrow = svg('text', {
          class: 'cb-result-root-caption',
          'text-anchor': 'middle',
          y: -18,
        });
        eyebrow.textContent = 'Arama sorgusu';
        group.append(eyebrow);
        const text = svg('text', { class: 'cb-result-root-title', 'text-anchor': 'middle', y: 5 });
        for (const [index, line] of linesOf(vertex.label, 19).entries()) {
          const tspan = svg('tspan', { x: 0, dy: index === 0 ? 0 : 21 });
          tspan.textContent = line;
          text.append(tspan);
        }
        group.append(text);
      } else {
        group.append(
          svg('rect', {
            class: 'cb-result-nodeplate',
            x: -RESULT_NODE_WIDTH / 2,
            y: -RESULT_NODE_HEIGHT / 2,
            width: RESULT_NODE_WIDTH,
            height: RESULT_NODE_HEIGHT,
            rx: 12,
          }),
        );
        group.append(svg('circle', { class: 'cb-result-node-dot', cx: -81, cy: -7, r: 4 }));
        const text = svg('text', { class: 'cb-result-node-title', x: -69, y: -10 });
        for (const [index, line] of linesOf(vertex.label, 21).entries()) {
          const tspan = svg('tspan', { x: -69, dy: index === 0 ? 0 : 15 });
          tspan.textContent = line;
          text.append(tspan);
        }
        const source = map.results.find((item) => item.id === vertex.id);
        const domain = svg('text', { class: 'cb-result-node-domain', x: -69, y: 19 });
        const hostname = source ? new URL(source.url).hostname : '';
        domain.textContent = hostname.length > 24 ? hostname.slice(0, 23) + '…' : hostname;
        const arrow = svg('text', {
          class: 'cb-result-node-arrow',
          x: 81,
          y: 19,
          'text-anchor': 'middle',
        });
        arrow.textContent = '↗';
        group.append(text, domain, arrow);
      }
    } else {
      // A transparent hit area improves pointer selection without increasing the visual dot radius.
      group.append(svg('circle', { class: 'cb-network-hit', r: Math.max(vertex.radius + 8, 16) }));
      group.append(svg('circle', { class: 'cb-network-ring', r: vertex.radius + 5 }));
      group.append(svg('circle', { class: 'cb-network-dot', r: vertex.radius }));
      if (vertex.kind === 'query' || vertex.kind === 'context') {
        const text = svg('text', {
          class: 'cb-network-label',
          'text-anchor': 'middle',
          y: vertex.radius + 20,
        });
        for (const [index, line] of linesOf(
          vertex.label,
          vertex.kind === 'query' ? 25 : 18,
        ).entries()) {
          const tspan = svg('tspan', { x: 0, dy: index === 0 ? 0 : 16 });
          tspan.textContent = line;
          text.append(tspan);
        }
        group.append(text);
        if (vertex.kind === 'query') {
          const marker = svg('text', {
            class: 'cb-network-root-mark',
            'text-anchor': 'middle',
            y: 7,
          });
          marker.textContent = '◎';
          group.append(marker);
        }
      } else {
        const outward = vertex.x < NETWORK_WIDTH / 2 ? -1 : 1;
        const place = { x: outward * 13, 'text-anchor': outward < 0 ? 'end' : 'start' };
        const name = svg('text', { class: 'cb-network-source-title', ...place, y: 0 });
        name.textContent =
          vertex.label.length > 44 ? `${vertex.label.slice(0, 43).trimEnd()}…` : vertex.label;
        const source = map.results.find((item) => item.id === vertex.id);
        const site = svg('text', { class: 'cb-network-source-domain', ...place, y: 14 });
        site.textContent =
          vertex.detail ?? (source ? new URL(source.url).hostname.replace(/^www\./, '') : '');
        group.append(name, site);
      }
    }
    group.addEventListener('click', () => {
      if (suppressedClick === vertex.key) {
        suppressedClick = null;
        return;
      }
      activate(vertex);
    });
    const { aboutSource } = actions;
    if (aboutSource && (vertex.kind === 'source' || vertex.kind === 'answer'))
      group.addEventListener('contextmenu', (event) => {
        const page =
          vertex.kind === 'answer' ? answers.get(vertex.id ?? '')?.sourceIds[0] : vertex.id;
        if (!page || !enabled(vertex)) return;
        event.preventDefault();
        aboutSource(page);
      });
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate(vertex);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        actions.selectContext(null);
        vertices.get(ROOT_KEY)?.focus();
        return;
      }
      const choices = model.vertices.filter(enabled);
      const index = choices.findIndex((v) => v.key === vertex.key);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? choices.length - 1
            : ['ArrowRight', 'ArrowDown'].includes(event.key)
              ? (index + 1) % choices.length
              : ['ArrowLeft', 'ArrowUp'].includes(event.key)
                ? (index - 1 + choices.length) % choices.length
                : -1;
      if (next >= 0) {
        event.preventDefault();
        const item = choices[next];
        if (item) vertices.get(item.key)?.focus();
      }
    });
    vertexLayer.append(group);
    vertices.set(vertex.key, group);
  }
  function drawPosition(key: string) {
    const vertex = positions.get(key);
    if (!vertex) return;
    vertices.get(key)?.setAttribute('transform', `translate(${vertex.x} ${vertex.y})`);
    // Only changed endpoints are written. Other vertices and edges remain untouched.
    for (const edge of incidentEdges.get(key) ?? []) {
      const endpoint = edge.from === key ? '1' : '2';
      edge.line.setAttribute(`x${endpoint}`, String(vertex.x));
      edge.line.setAttribute(`y${endpoint}`, String(vertex.y));
    }
  }
  function drawPositions() {
    for (const key of positions.keys()) drawPosition(key);
  }

  let drag: {
    pointerId: number;
    key: string | null;
    startX: number;
    startY: number;
    initial: { x: number; y: number };
    moved: boolean;
    units: number;
  } | null = null;
  let suppressedClick: string | null = null;
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    const target =
      event.target instanceof Element
        ? event.target.closest<SVGGElement>('.cb-network-vertex')
        : null;
    const key = target?.dataset['key'] ?? null;
    const vertex = key ? positions.get(key) : undefined;
    if (vertex && !enabled(vertex)) return;
    const matrix = canvas.getScreenCTM();
    if (!matrix || !Number.isFinite(matrix.a) || Math.abs(matrix.a) < 0.000001) return;
    suppressedClick = null;
    drag = {
      pointerId: event.pointerId,
      key: key === ROOT_KEY ? null : key,
      startX: event.clientX,
      startY: event.clientY,
      initial:
        vertex && key !== ROOT_KEY
          ? { x: vertex.x, y: vertex.y }
          : { x: viewport.x, y: viewport.y },
      moved: false,
      units: 1 / Math.abs(matrix.a),
    };
    // Do not capture on pointerdown: a simple click must still reach the vertex.
  });
  canvas.addEventListener('pointermove', (event) => {
    const active = drag;
    if (!active || event.pointerId !== active.pointerId) return;
    const dx = event.clientX - active.startX,
      dy = event.clientY - active.startY;
    if (!active.moved && Math.hypot(dx, dy) < 5) return;
    if (!active.moved) {
      active.moved = true;
      canvas.setPointerCapture(event.pointerId);
      container.dataset['dragging'] = 'true';
    }
    if (active.key) {
      const vertex = positions.get(active.key);
      if (vertex) {
        const next = clampPosition(
          active.initial.x + dx * active.units,
          active.initial.y + dy * active.units,
          width,
          height,
        );
        if (vertex.x !== next.x || vertex.y !== next.y) {
          Object.assign(vertex, next);
          drawPosition(active.key);
        }
      }
    } else {
      viewport = clampViewport(
        {
          ...viewport,
          x: active.initial.x - dx * active.units,
          y: active.initial.y - dy * active.units,
        },
        width,
        height,
      );
      showViewport();
    }
  });
  function endDrag(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.moved && drag.key) suppressedClick = drag.key;
    drag = null;
    delete container.dataset['dragging'];
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', (event) => {
    if (drag && !drag.moved) endDrag(event);
  });
  canvas.addEventListener('lostpointercapture', endDrag);

  drawPositions();
  showViewport();
  return {
    element: container,
    focusVertex(key) {
      vertices.get(key)?.focus();
    },
    update(next) {
      selection = next;
      const selectedKey = next.selectedNodeId ? contextKey(next.selectedNodeId) : ROOT_KEY;
      const selectedSource = next.selectedSourceId ? sourceKey(next.selectedSourceId) : null;
      const visibleKeys = new Set(model.vertices.filter(enabled).map((vertex) => vertex.key));
      for (const vertex of model.vertices) {
        const group = vertices.get(vertex.key);
        if (!group) continue;
        const visible = visibleKeys.has(vertex.key);
        const active = vertex.key === selectedKey || vertex.key === selectedSource;
        group.dataset['visible'] = String(visible);
        group.dataset['active'] = String(active);
        group.dataset['dimmed'] = String(
          vertex.kind === 'context' && Boolean(next.selectedNodeId) && !active,
        );
        if (vertex.kind === 'query' || vertex.kind === 'context')
          group.setAttribute('aria-pressed', String(active));
        if (!visible && document.activeElement === group) vertices.get(ROOT_KEY)?.focus();
        group.setAttribute('aria-hidden', String(!visible));
        group.setAttribute('aria-disabled', String(!visible));
        group.setAttribute('tabindex', visible ? '0' : '-1');
      }
      for (const edge of edgeEls) {
        const visible = visibleKeys.has(edge.from) && visibleKeys.has(edge.to);
        const active =
          Boolean(next.selectedNodeId || selectedSource) &&
          (edge.from === selectedKey || edge.to === selectedKey || edge.to === selectedSource);
        edge.line.dataset['visible'] = String(visible);
        edge.line.dataset['active'] = String(active);
      }
    },
  };
}
