import type { ContextMap, Source } from '../../../shared/context-contracts';
import {
  filterNodes,
  filterSources,
  MAX_SOURCE_FILTER_LENGTH,
  sharedSourceEdges,
} from './map-model';
import { mountNetwork } from './network-view';
import { ROOT_KEY } from './network-model';
import type {
  ContextWorkspaceController,
  SourceOpenResult,
  WorkspaceState,
} from './workspace-controller';

const modes: Record<ContextMap['mode'], string> = {
  tfidf: 'Yerel · TF-IDF',
  ollama: 'Yerel · Ollama',
  llm: 'Bulut modeli',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function btn(className: string, text: string): HTMLButtonElement {
  const button = el('button', className, text);
  button.type = 'button';
  return button;
}
function opt(value: string, text: string): HTMLOptionElement {
  const option = el('option', '', text);
  option.value = value;
  return option;
}
function messageForOpen(result: SourceOpenResult): string {
  switch (result) {
    case 'opened':
      return 'Kaynak yeni sekmede açıldı.';
    case 'preview':
      return 'Çevrimdışı önizleme: örnek kaynak dışarıya açılmaz.';
    case 'unavailable':
      return 'Kaynak açma bağlantısı hazır değil.';
    case 'invalid':
      return 'Bu kaynak artık geçerli seçim içinde değil.';
    case 'failed':
      return 'Kaynak açılamadı. Tekrar deneyin.';
  }
}

interface MountedMap {
  update(state: WorkspaceState): void;
}

/** UI uses only text nodes and known IDs. Source buttons never carry arbitrary href targets. */
export function mountMapView(
  host: HTMLElement,
  map: ContextMap,
  controller: ContextWorkspaceController,
  compact = false,
): MountedMap {
  if (compact) return mountCompactMap(host, map, controller);

  const heading = el('div', 'cb-results-heading');
  const title = el('div', 'cb-results-heading-text');
  title.append(
    el('p', 'cb-eyebrow', map.parentMapId ? 'Türetilmiş arama' : 'Araştırma alanı'),
    el('h2', 'cb-result-title', map.query),
  );
  const badges = el('div', 'cb-tags');
  badges.append(el('span', 'cb-tag', modes[map.mode]));
  if (map.cached) badges.append(el('span', 'cb-tag cb-tag-cache', 'Önbellekten'));
  heading.append(title, badges);
  const columns = el('div', 'cb-map-columns');
  const contexts = el('section', 'cb-map-section');
  const sectionHeading = el('div', 'cb-section-heading');
  const nodeCount = el('span', 'cb-section-count', String(map.nodes.length));
  const headActions = el('div', 'cb-map-heading-actions');
  headActions.append(nodeCount);
  sectionHeading.append(el('h3', '', 'Bağlam haritası'), headActions);
  const nodeFilters = el('div', 'cb-map-filters cb-node-filters');
  const nodeLabel = el('label', 'visually-hidden', 'Bağlamlarda filtrele');
  const nodeInput = el('input', 'cb-map-filter');
  nodeInput.type = 'search';
  nodeInput.id = `node-filter-${crypto.randomUUID()}`;
  nodeInput.maxLength = MAX_SOURCE_FILTER_LENGTH;
  nodeInput.placeholder = 'Bağlamlarda ara…';
  nodeLabel.htmlFor = nodeInput.id;
  const nodeReset = btn('cb-text-button', 'Temizle');
  nodeReset.setAttribute('aria-label', 'Bağlam filtresini temizle');
  nodeReset.addEventListener('click', () => {
    controller.setNodeFilter(map.id, '');
    nodeInput.focus();
  });
  nodeInput.addEventListener('input', () => controller.setNodeFilter(map.id, nodeInput.value));
  nodeFilters.append(nodeLabel, nodeInput, nodeReset);
  const nodeStatus = el('p', 'cb-node-filter-status');
  nodeStatus.setAttribute('role', 'status');
  const edges = sharedSourceEdges(map);
  let selectedSourceId: string | null = null;
  const network = mountNetwork(map, {
    selectContext(id) {
      selectedSourceId = null;
      controller.selectNode(map.id, id);
      updateNetwork(controller.getState(), true);
    },
    selectSource(id) {
      selectedSourceId = id;
      updateNetwork(controller.getState(), true);
      const item = sourceItems.get(id);
      item?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
  });
  const caption = el('div', 'cb-network-legend');
  const legend = (className: string, text: string) => {
    const item = el('span', 'cb-network-legend-item');
    const dot = el('span', className);
    dot.setAttribute('aria-hidden', 'true');
    item.append(dot, el('span', '', text));
    return item;
  };
  caption.append(
    legend('cb-legend-context', 'Bağlam'),
    legend('cb-legend-source', 'Kaynak'),
    legend('cb-legend-edge', 'Bağlantı'),
    el('span', 'cb-network-total', `${map.results.length + map.nodes.length + 1} düğüm`),
  );
  const mobileSelect = el('select', 'cb-map-select cb-network-mobile-select');
  mobileSelect.setAttribute('aria-label', 'Harita bağlamı seç');
  mobileSelect.append(
    opt('', 'Tüm bağlamlar'),
    ...map.nodes.map((node) => opt(node.id, node.label)),
  );
  mobileSelect.addEventListener('change', () => {
    selectedSourceId = null;
    controller.selectNode(map.id, mobileSelect.value || null);
  });
  const detail = el('section', 'cb-map-detail');
  const detailTitle = el('h4', 'cb-map-detail-title');
  const detailLabel = el('p', 'cb-inspector-label', 'Seçili bağlam');
  const description = el('p', 'cb-map-description');
  const links = el('p', 'cb-map-related');
  const derive = btn('cb-map-action', 'Bu bağlamı araştır');
  const clear = btn('cb-text-button', 'Tüm kaynaklar');
  clear.addEventListener('click', () => {
    selectedSourceId = null;
    controller.selectNode(map.id, null);
    updateNetwork(controller.getState(), true);
    network.focusVertex(ROOT_KEY);
  });
  derive.addEventListener('click', () => {
    const state = controller.getState();
    if (state.selectedNodeId) void controller.derive(map.id, state.selectedNodeId);
  });
  const actions = el('div', 'cb-map-actions');
  headActions.append(derive);
  actions.append(clear);
  detail.append(detailLabel, detailTitle, description, links, actions);
  contexts.append(sectionHeading, nodeFilters, nodeStatus, mobileSelect, network.element, caption);

  const sources = el('section', 'cb-source-results cb-network-inspector');
  const sourceHeading = el('div', 'cb-section-heading');
  const sourceTitle = el('h3', '', 'Kaynaklar');
  const count = el('span', 'cb-section-count');
  sourceHeading.append(sourceTitle, count);
  const filters = el('div', 'cb-map-filters');
  const filterLabel = el('label', 'visually-hidden', 'Kaynaklarda filtrele');
  const input = el('input', 'cb-map-filter');
  input.type = 'search';
  input.id = `source-filter-${crypto.randomUUID()}`;
  input.maxLength = MAX_SOURCE_FILTER_LENGTH;
  input.placeholder = 'Kaynaklarda ara…';
  filterLabel.htmlFor = input.id;
  input.addEventListener('input', () => controller.setSourceFilter(map.id, input.value));
  const reset = btn('cb-text-button', 'Temizle');
  reset.addEventListener('click', () => {
    controller.setSourceFilter(map.id, '');
    input.focus();
  });
  filters.append(filterLabel, input, reset);
  const info = el('p', 'cb-source-filter-status');
  info.setAttribute('role', 'status');
  const openStatus = el('p', 'cb-map-open-status');
  openStatus.setAttribute('role', 'status');
  const list = el('div', 'cb-source-list cb-map-source-list');
  const sourceItems = new Map<string, HTMLElement>();
  const sourceButtons: HTMLButtonElement[] = [];
  function addSource(source: Source): void {
    const item = el('article', 'cb-source-item');
    const open = btn('cb-map-source-open', 'Yeni sekmede aç');
    open.setAttribute('aria-label', `${source.title} — yeni sekmede aç`);
    open.addEventListener('click', () => {
      if (open.disabled) return;
      open.disabled = true;
      openStatus.textContent = '';
      void controller.openSource(map.id, source.id).then((result) => {
        openStatus.textContent = messageForOpen(result);
        open.disabled = !controller.getState().canOpenSource;
      });
    });
    sourceButtons.push(open);
    item.append(
      el('p', 'cb-source-domain', new URL(source.url).hostname),
      el('h4', '', source.title),
      el('p', 'cb-source-snippet', source.snippet),
      open,
    );
    sourceItems.set(source.id, item);
    item.dataset['sourceId'] = source.id;
    list.append(item);
  }
  map.results.forEach(addSource);
  const noResults = el('p', 'cb-map-no-results', 'Filtreye uyan kaynak bulunamadı.');
  list.append(noResults);
  sources.append(detail, sourceHeading, filters, info, openStatus, list);
  columns.append(contexts, sources);
  host.replaceChildren(heading, columns);

  let selected: string | null | undefined;
  let previousFilter: string | undefined;
  let previousNodeFilter: string | undefined;
  function updateNetwork(state: WorkspaceState, force = false): void {
    if (
      !force &&
      selected === state.selectedNodeId &&
      previousFilter === state.sourceFilter &&
      previousNodeFilter === state.nodeFilter
    )
      return;
    const selectionChanged = selected !== state.selectedNodeId;
    selected = state.selectedNodeId;
    previousFilter = state.sourceFilter;
    previousNodeFilter = state.nodeFilter;
    const selectedNode = map.nodes.find((item) => item.id === selected);
    const visibleNodes = new Set(filterNodes(map, state.nodeFilter).map((node) => node.id));
    const visible = filterSources(map, selected ?? null, state.sourceFilter);
    const visibleIds = new Set(visible.map((source) => source.id));
    if (selectionChanged || (selectedSourceId && !visibleIds.has(selectedSourceId)))
      selectedSourceId = null;
    if (
      selectedSourceId &&
      !map.nodes.some((n) => visibleNodes.has(n.id) && n.resultIds.includes(selectedSourceId!))
    )
      selectedSourceId = null;
    network.update({
      nodeIds: visibleNodes,
      sourceIds: visibleIds,
      selectedNodeId: selected ?? null,
      selectedSourceId,
    });
    mobileSelect.value = selected ?? '';
    for (const option of Array.from(mobileSelect.options))
      option.disabled = Boolean(option.value && !visibleNodes.has(option.value));
    nodeCount.textContent = state.nodeFilter
      ? `${visibleNodes.size}/${map.nodes.length}`
      : String(map.nodes.length);
    nodeStatus.textContent = state.nodeFilter ? `${visibleNodes.size} bağlam eşleşti.` : '';
    openStatus.textContent = '';
    const activeSource = selectedSourceId
      ? map.results.find((source) => source.id === selectedSourceId)
      : undefined;
    clear.hidden = !selectedNode && !activeSource;
    detailLabel.textContent = activeSource
      ? 'Seçili kaynak'
      : selectedNode
        ? 'Seçili bağlam'
        : 'Keşif';
    detailTitle.textContent = activeSource?.title ?? selectedNode?.label ?? 'Tüm bağlamlar';
    description.textContent =
      activeSource?.snippet ??
      selectedNode?.description ??
      'Ağdaki bir kavrama veya kaynak noktasına tıklayarak ilişkileri inceleyin.';
    const related = edges.filter((edge) => edge.from === selected || edge.to === selected);
    links.textContent = activeSource
      ? new URL(activeSource.url).hostname
      : selectedNode && related.length
        ? related
            .map(
              (edge) =>
                `${map.nodes.find((n) => n.id === (edge.from === selected ? edge.to : edge.from))?.label ?? ''}: ${edge.count} ortak kaynak`,
            )
            .join(' · ')
        : '';
    links.hidden = !links.textContent;
    for (const [id, item] of sourceItems) {
      item.hidden = !visibleIds.has(id);
      item.dataset['active'] = String(id === selectedSourceId);
    }
    noResults.hidden = visible.length > 0;
    count.textContent = String(visible.length);
    info.textContent = `${visible.length} / ${map.results.length} kaynak${selectedNode ? ` · ${selectedNode.label}` : ''}`;
  }
  return {
    update(state) {
      if (input.value !== state.sourceFilter) input.value = state.sourceFilter;
      reset.hidden = !state.sourceFilter;
      if (nodeInput.value !== state.nodeFilter) nodeInput.value = state.nodeFilter;
      nodeReset.hidden = !state.nodeFilter;
      const selectedNode = map.nodes.find((item) => item.id === state.selectedNodeId);
      derive.disabled = !selectedNode || !state.canDerive;
      derive.title = !selectedNode
        ? 'Önce haritadan bir bağlam seçin'
        : state.canDerive
          ? ''
          : 'Türetilmiş arama bağlantısı veya keşif sınırı';
      clear.hidden = !selectedNode && !selectedSourceId;
      for (const button of sourceButtons) if (!state.canOpenSource) button.disabled = true;
      updateNetwork(state);
    },
  };
}

/** Real Electron chrome retains the same interaction model, without conflicting with WebContentsView. */
function mountCompactMap(
  host: HTMLElement,
  map: ContextMap,
  controller: ContextWorkspaceController,
): MountedMap {
  const row = el('div', 'cb-compact-map');
  const nodeSelect = el('select', 'cb-map-select');
  nodeSelect.setAttribute('aria-label', 'Bağlam seç');
  nodeSelect.append(opt('', 'Tüm bağlamlar'), ...map.nodes.map((node) => opt(node.id, node.label)));
  nodeSelect.addEventListener('change', () =>
    controller.selectNode(map.id, nodeSelect.value || null),
  );
  const derive = btn('cb-map-action', 'Alt arama');
  derive.addEventListener('click', () => {
    if (nodeSelect.value) void controller.derive(map.id, nodeSelect.value);
  });
  const sourceSelect = el('select', 'cb-map-select');
  sourceSelect.setAttribute('aria-label', 'Kaynak seç');
  const open = btn('cb-map-action', 'Aç');
  open.setAttribute('aria-label', 'Seçili kaynağı yeni sekmede aç');
  const status = el('span', 'cb-map-open-status');
  status.setAttribute('role', 'status');
  let opening = false;
  let lastNode: string | null | undefined;
  let lastFilter: string | undefined;
  open.addEventListener('click', () => {
    if (!sourceSelect.value || opening) return;
    opening = true;
    open.disabled = true;
    void controller.openSource(map.id, sourceSelect.value).then((result) => {
      status.textContent = messageForOpen(result);
      opening = false;
      open.disabled = !controller.getState().canOpenSource || !sourceSelect.value;
    });
  });
  row.append(nodeSelect, derive, sourceSelect, open, status);
  host.replaceChildren(row);
  return {
    update(state) {
      nodeSelect.value = state.selectedNodeId ?? '';
      derive.disabled = !state.selectedNodeId || !state.canDerive;
      if (lastNode !== state.selectedNodeId || lastFilter !== state.sourceFilter) {
        lastNode = state.selectedNodeId;
        lastFilter = state.sourceFilter;
        status.textContent = '';
        sourceSelect.replaceChildren(
          ...filterSources(map, state.selectedNodeId, state.sourceFilter).map((source) =>
            opt(source.id, source.title),
          ),
        );
      }
      open.disabled = opening || !state.canOpenSource || !sourceSelect.value;
    },
  };
}
