import type { ContextMap } from '../../../shared/context-contracts';
import { filterNodes, filterSources, MAX_SOURCE_FILTER_LENGTH } from './map-model';
import { mountNetwork } from './network-view';
import type {
  ContextWorkspaceController,
  SourceOpenResult,
  WorkspaceState,
} from './workspace-controller';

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

  let graphMode: 'results' | 'contexts' = controller.getState().selectedNodeId
    ? 'contexts'
    : 'results';
  let selectedSourceId: string | null = null;
  let opening = false;
  const header = el('div', 'cb-graph-toolbar');
  const viewControls = el('div', 'cb-graph-switch');
  viewControls.setAttribute('role', 'group');
  viewControls.setAttribute('aria-label', 'Grafik görünümü');
  const resultMode = btn('cb-r04-nav-button', 'Sonuç grafiği');
  const contextMode = btn('cb-r04-nav-button', 'Bağlam grafiği');
  viewControls.append(resultMode, contextMode);

  const filter = el('input', 'cb-map-filter');
  filter.type = 'search';
  filter.maxLength = MAX_SOURCE_FILTER_LENGTH;
  filter.placeholder = 'Sonuçlarda filtrele…';
  filter.setAttribute('aria-label', 'Kaynaklarda filtrele');
  filter.addEventListener('input', () => controller.setSourceFilter(map.id, filter.value));
  const derive = btn('cb-map-action', 'Bu bağlamı araştır');
  derive.hidden = true;
  derive.addEventListener('click', () => {
    const id = controller.getState().selectedNodeId;
    if (id) void controller.derive(map.id, id);
  });
  const count = el('span', 'cb-graph-count');
  count.setAttribute('role', 'status');
  header.append(viewControls, filter, derive, count);
  const graphHost = el('div', 'cb-graph-host');
  const openStatus = el('p', 'cb-map-open-status');
  openStatus.setAttribute('role', 'status');
  const contextDetail = el('p', 'cb-graph-context-detail');
  contextDetail.hidden = true;
  const footer = el('div', 'cb-graph-footer');
  footer.append(
    el('span', 'cb-graph-legend', '● Kaynak · Tek tıklamayla yeni sekmede aç'),
    openStatus,
  );
  host.replaceChildren(header, graphHost, contextDetail, footer);

  let network: ReturnType<typeof mountNetwork>;
  function refresh(state: WorkspaceState) {
    const contexts = filterNodes(map, state.nodeFilter);
    const visible = filterSources(map, state.selectedNodeId, state.sourceFilter);
    if (filter.value !== state.sourceFilter) filter.value = state.sourceFilter;
    count.textContent = `${visible.length} / ${map.results.length} sonuç`;
    const node = map.nodes.find((n) => n.id === state.selectedNodeId);
    derive.hidden = graphMode !== 'contexts' || !node;
    derive.disabled = !state.canDerive || !node;
    contextDetail.hidden = graphMode !== 'contexts' || !node;
    contextDetail.textContent = node ? `${node.label} · ${node.description}` : '';
    network.update({
      nodeIds: new Set(contexts.map((n) => n.id)),
      sourceIds: new Set(visible.map((s) => s.id)),
      selectedNodeId: state.selectedNodeId,
      selectedSourceId,
    });
  }
  function mountGraph() {
    resultMode.setAttribute('aria-pressed', String(graphMode === 'results'));
    contextMode.setAttribute('aria-pressed', String(graphMode === 'contexts'));
    network = mountNetwork(map, {
      resultsOnly: graphMode === 'results',
      selectContext(id) {
        selectedSourceId = null;
        controller.selectNode(map.id, id);
        refresh(controller.getState());
      },
      selectSource(id) {
        if (opening) return;
        selectedSourceId = id;
        refresh(controller.getState());
        opening = true;
        openStatus.textContent = 'Kaynak açılıyor…';
        void controller
          .openSource(map.id, id)
          .then((result) => {
            openStatus.textContent = messageForOpen(result);
          })
          .finally(() => {
            opening = false;
          });
      },
    });
    graphHost.replaceChildren(network.element);
    refresh(controller.getState());
  }
  resultMode.addEventListener('click', () => {
    if (graphMode === 'results') return;
    graphMode = 'results';
    controller.selectNode(map.id, null);
    mountGraph();
  });
  contextMode.addEventListener('click', () => {
    if (graphMode === 'contexts') return;
    graphMode = 'contexts';
    mountGraph();
  });
  mountGraph();
  return { update: refresh };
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
