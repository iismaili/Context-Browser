import { MAX_QUERY_LENGTH, type CacheStatsSnapshot } from '../../../shared/context-contracts';
import type { Bookmark } from '../../../shared/ipc-contracts';
import { mentionsQuery } from '../../../main/context-engine/query-relevance';
import type { ContextClient } from './context-client';
import {
  ContextWorkspaceController,
  type WorkspaceState,
  type WorkspaceCapabilities,
} from './workspace-controller';
import { mountMapView } from './map-view';
import { SHORTCUT_GROUPS } from './shortcut-list';
import { mountNotebookPanel } from './notebook-panel';
import { mountHistoryPanel, mountSettingsPanel } from './research-panels';

const MAX_LAUNCH_SEARCHES = 6;

interface WorkspaceOptions {
  client: ContextClient;
  available: boolean;
  compact?: boolean;
  preview?: boolean;
  capabilities?: WorkspaceCapabilities;
  crossLinksAvailable?: boolean;
  testAvailable?: boolean;
  clearSiteData?: () => Promise<boolean>;
  previewCache?: CacheStatsSnapshot;
  bookmarks?: { open: (url: string) => void; remove: (url: string) => void };
  onStateChange?: (state: WorkspaceState) => void;
  onResearch?: () => void;
  onCloseControl?: () => void;
  focusOmnibox?: () => void;
}

export interface MountedContextWorkspace {
  controller: ContextWorkspaceController;
  focusSearch(): void;
  setBookmarks(items: readonly Bookmark[]): void;
  showResearch(): void;
  showControl(page?: 'appearance' | 'shortcuts'): void;
  isControlOpen(): boolean;
  submitQuery(query: string): Promise<void>;
  destroy(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function button(className: string, text: string, type: 'button' | 'submit' = 'button') {
  const node = element('button', className, text);
  node.type = type;
  return node;
}

function statusText(state: WorkspaceState): string {
  if (!state.tabId) return 'Arama yapmak için bir sekme açın.';
  if (!state.available) return 'Bağlam motoru bağlantısı henüz hazır değil.';
  switch (state.search.status) {
    case 'idle':
      return 'Bir konu yazarak bağlamları keşfedin.';
    case 'loading':
      return 'Kaynaklar aranıyor ve bağlamlar gruplanıyor…';
    case 'cancelling':
      return 'Arama iptal ediliyor…';
    case 'cancelled':
      return state.search.acknowledged
        ? 'Arama iptal edildi.'
        : 'Arama kapatıldı; motor aktif bir istek bildirmedi.';
    case 'error':
      return state.search.error.message;
    case 'success':
      if (!state.search.map.results.length) return 'Sonuç bulunamadı. Farklı bir sorgu deneyin.';
      if (!mentionsQuery(state.search.map.query, state.search.map.results))
        return 'Aradığınız sözcükler bu sonuçların hiçbirinde geçmiyor. Yazımı kontrol edin.';
      return `${state.search.map.nodes.length} bağlam · ${state.search.map.results.length} kaynak`;
  }
}

/** One DOM surface shared by the bounded native chrome dock and offline demo. */
export function mountContextWorkspace(
  root: HTMLElement,
  options: WorkspaceOptions,
): MountedContextWorkspace {
  root.classList.add('cb-workspace');
  if (options.compact) root.classList.add('cb-workspace-compact');
  else {
    root.classList.add('cb-graph-workspace');
    let theme = 'dark';
    try {
      if (localStorage.getItem('context-browser-theme') === 'light') theme = 'light';
    } catch {
      /* Storage may be unavailable in a file preview. */
    }
    root.dataset['theme'] = theme;
    document.documentElement.dataset['contextTheme'] = theme;
  }
  const header = element('div', 'cb-workspace-header');
  const brand = element('div', 'cb-workspace-brand');
  const mark = element('span', 'cb-brand-mark');
  mark.setAttribute('aria-hidden', 'true');
  const brandCopy = element('div', '');
  brandCopy.append(element('h1', 'cb-workspace-title', 'Kontrol merkezi'));

  brand.append(mark, brandCopy);
  const connection = element('span', 'cb-connection');
  connection.setAttribute('role', 'status');
  if (options.preview) {
    connection.textContent = 'Yerel önizleme · 2 adım örnek keşif';
    connection.dataset['status'] = 'preview';
  } else {
    connection.textContent = options.available
      ? 'Motor köprüsü bağlı'
      : 'Motor bağlantısı bekleniyor';
    connection.dataset['status'] = options.available ? 'online' : 'offline';
  }
  // The browser toolbar opens this full-size control center, not inline research navigation.
  const control = element('section', 'cb-control-center');
  control.setAttribute('aria-label', 'Kontrol merkezi');
  const headerActions = element('div', 'cb-header-actions');
  const closeControl = button('cb-control-close', 'Kapat');
  closeControl.setAttribute('aria-label', 'Kontrol merkezini kapat');
  headerActions.append(connection, closeControl);
  header.append(brand, headerActions);
  const nav = element('nav', 'cb-control-nav');
  nav.setAttribute('aria-label', 'Kontrol merkezi sayfaları');
  const researchButton = button('cb-control-link', 'Araştırmaya dön');
  const appearanceButton = button('cb-control-link', 'Görünüm');
  const historyButton = button('cb-control-link', 'Geçmiş');
  const notebookButton = button('cb-control-link', 'Defter');
  notebookButton.hidden = !options.client.notebook;
  const settingsButton = button('cb-control-link', 'Ayarlar');
  const shortcutsButton = button('cb-control-link', 'Kısayollar');
  nav.append(
    researchButton,
    notebookButton,
    appearanceButton,
    historyButton,
    settingsButton,
    shortcutsButton,
  );
  const controlBody = element('div', 'cb-control-body');
  const controlContent = element('div', 'cb-control-content');
  const appearance = element('section', 'cb-control-appearance');
  appearance.append(
    element('h2', '', 'Görünüm'),
    element('p', 'cb-control-description', 'Tarayıcı ve grafik çalışma alanının temasını seçin.'),
  );
  const themeChoices = element('div', 'cb-theme-choices');
  themeChoices.setAttribute('role', 'group');
  themeChoices.setAttribute('aria-label', 'Tarayıcı teması');
  const themeButtons = (['dark', 'light'] as const).map((theme) => {
    const choice = button('cb-theme-choice', '');
    choice.dataset['choice'] = theme;
    choice.setAttribute('aria-label', theme === 'dark' ? 'Koyu tema' : 'Açık tema');
    const swatch = element('span', 'cb-theme-swatch');
    swatch.setAttribute('aria-hidden', 'true');
    swatch.append(
      element('span', 'cb-theme-swatch-bar'),
      element('span', 'cb-theme-swatch-node'),
      element('span', 'cb-theme-swatch-node'),
    );
    choice.append(
      swatch,
      element('span', 'cb-theme-choice-name', theme === 'dark' ? 'Koyu' : 'Açık'),
    );
    choice.addEventListener('click', () => applyTheme(theme));
    themeChoices.append(choice);
    return choice;
  });
  function applyTheme(theme: 'dark' | 'light'): void {
    root.dataset['theme'] = theme;
    document.documentElement.dataset['contextTheme'] = theme;
    try {
      localStorage.setItem('context-browser-theme', theme);
    } catch {
      // Theme works for this session even without storage.
    }
    for (const choice of themeButtons)
      choice.setAttribute('aria-pressed', String(choice.dataset['choice'] === theme));
  }
  if (!options.compact) applyTheme(root.dataset['theme'] === 'light' ? 'light' : 'dark');
  appearance.append(themeChoices);
  controlBody.append(nav, controlContent);
  const shortcuts = element('section', 'cb-control-appearance');
  shortcuts.append(element('h2', '', 'Kısayollar'));
  const shortcutGrid = element('div', 'cb-shortcuts');
  for (const { title, items } of SHORTCUT_GROUPS) {
    const list = element('dl', '');
    for (const [keys, action] of items) {
      const term = element('dt', '');
      term.append(element('kbd', '', keys));
      list.append(term, element('dd', '', action));
    }
    const group = element('div', '');
    group.append(element('h3', '', title), list);
    shortcutGrid.append(group);
  }
  shortcuts.append(shortcutGrid);
  controlContent.append(appearance, shortcuts);
  control.append(header, controlBody);

  const form = element('form', 'cb-search-form');
  form.setAttribute('role', 'search');
  const label = element('label', 'visually-hidden', 'Bağlam arama sorgusu');
  const id = `context-query-${crypto.randomUUID()}`;
  label.htmlFor = id;
  const input = element('input', 'cb-search-input');
  input.id = id;
  input.type = 'search';
  input.placeholder = 'Bir konu, kavram veya soru yazın';
  input.autocomplete = 'off';
  input.maxLength = MAX_QUERY_LENGTH;
  input.spellcheck = true;
  const searchButton = button('cb-search-button', 'Ara', 'submit');
  const cancelButton = button('cb-cancel-button', 'İptal et');
  cancelButton.hidden = true;
  form.append(label, input, searchButton, cancelButton);

  const status = element('div', 'cb-workspace-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const stateText = element('span', 'cb-state-message');
  const retry = button('cb-text-button', 'Tekrar dene');
  retry.hidden = true;
  const back = button('cb-text-button', 'Önceki haritaya dön');
  back.hidden = true;
  status.append(stateText, retry, back);
  const results = element('div', 'cb-results');
  const empty = element('div', options.compact ? 'cb-empty' : 'cb-graph-launch');
  const emptyTitle = element('h2', '');
  const emptyCopy = element('p', '');
  if (!options.compact) {
    // Decorative geometry, not fabricated search results; only real provider data creates result nodes.
    const ns = 'http://www.w3.org/2000/svg';
    const background = document.createElementNS(ns, 'svg');
    background.setAttribute('viewBox', '0 0 1000 650');
    background.setAttribute('class', 'cb-launch-network');
    background.setAttribute('aria-hidden', 'true');
    const points = [
      [100, 124],
      [260, 52],
      [474, 85],
      [748, 54],
      [900, 160],
      [815, 275],
      [927, 480],
      [737, 574],
      [520, 543],
      [277, 596],
      [75, 453],
      [185, 316],
      [340, 188],
      [665, 180],
      [710, 450],
      [337, 466],
    ];
    const edges = [
      [0, 1],
      [0, 11],
      [1, 2],
      [1, 12],
      [2, 3],
      [2, 12],
      [3, 4],
      [3, 13],
      [4, 5],
      [5, 6],
      [5, 13],
      [6, 7],
      [6, 14],
      [7, 8],
      [7, 14],
      [8, 9],
      [8, 15],
      [9, 10],
      [9, 15],
      [10, 11],
      [11, 12],
      [11, 15],
      [12, 15],
      [13, 14],
    ];
    for (const [from, to] of edges) {
      const a = points[from!],
        b = points[to!];
      if (!a || !b) continue;
      const line = document.createElementNS(ns, 'line');
      for (const [key, value] of [
        ['x1', a[0]],
        ['y1', a[1]],
        ['x2', b[0]],
        ['y2', b[1]],
      ])
        line.setAttribute(String(key), String(value));
      background.append(line);
    }
    points.forEach(([x, y], i) => {
      const circle = document.createElementNS(ns, 'circle');
      circle.setAttribute('cx', String(x));
      circle.setAttribute('cy', String(y));
      circle.setAttribute('r', i % 4 === 0 ? '7' : '4');
      background.append(circle);
    });
    empty.append(background);
  }
  const launchCenter = element('div', 'cb-launch-center');
  const launchBrand = element('div', 'cb-launch-brand', 'Context Browser');
  const recent = element('div', 'cb-launch-recent');
  recent.setAttribute('role', 'group');
  recent.setAttribute('aria-label', 'Son aramalar');
  recent.hidden = true;
  let recentKey = '';
  const bookmarks = element('div', 'cb-launch-recent');
  bookmarks.setAttribute('role', 'group');
  bookmarks.setAttribute('aria-label', 'Yer imleri');
  bookmarks.hidden = true;
  function setBookmarks(items: readonly Bookmark[]): void {
    bookmarks.hidden = items.length === 0;
    bookmarks.replaceChildren(
      element('span', 'cb-launch-recent-title', 'Yer imleri'),
      ...items.map(({ url, title }) => {
        const chip = element('span', 'cb-launch-recent-item cb-launch-bookmark');
        const open = button('cb-launch-bookmark-open', title);
        open.title = `${title}\n${url}`;
        open.addEventListener('click', () => options.bookmarks?.open(url));
        const remove = button('cb-launch-bookmark-remove', '×');
        remove.setAttribute('aria-label', `${title} yer imini kaldır`);
        remove.title = 'Yer imini kaldır';
        remove.addEventListener('click', () => options.bookmarks?.remove(url));
        chip.append(open, remove);
        return chip;
      }),
    );
  }
  launchCenter.append(launchBrand, emptyTitle, emptyCopy, bookmarks, recent);
  empty.append(launchCenter);
  results.hidden = true;
  empty.hidden = true;

  const research = element('div', 'cb-r04-research');
  research.append(form, status, empty, results);
  root.replaceChildren(research, control);
  let page: 'research' | 'appearance' | 'notebook' | 'history' | 'settings' | 'shortcuts' =
    'research';
  let renderedSearch: WorkspaceState['search'] | null = null;
  let renderedTab: string | null = null;
  let mapView: ReturnType<typeof mountMapView> | null = null;

  /** Stored maps open without a new search. */
  function renderRecent(): void {
    const maps = new Map<string, string>();
    for (const map of controller.getRecentMaps()) {
      const key = map.query.toLocaleLowerCase('tr');
      if (maps.size < MAX_LAUNCH_SEARCHES && !maps.has(key)) maps.set(key, map.id);
    }
    const key = [...maps.values()].join();
    if (key === recentKey) return;
    recentKey = key;
    recent.hidden = maps.size === 0;
    recent.replaceChildren(
      element('span', 'cb-launch-recent-title', 'Son aramalar'),
      ...controller
        .getRecentMaps()
        .filter((map) => maps.get(map.query.toLocaleLowerCase('tr')) === map.id)
        .map((map) => {
          const chip = button('cb-launch-recent-item', map.query);
          chip.title = map.query;
          chip.addEventListener('click', () => controller.reopenRecentMap(map.id));
          return chip;
        }),
    );
  }

  function render(state: WorkspaceState): void {
    options.onStateChange?.(state);
    if (!options.compact && !options.preview) renderRecent();
    if (page === 'history') historyPanel?.update();
    if (page === 'notebook') notebookPanel?.update();
    if (input.value !== state.query) input.value = state.query;
    input.disabled = !state.tabId;
    const running = state.search.status === 'loading';
    const cancelling = state.search.status === 'cancelling';
    searchButton.disabled =
      !state.tabId || !state.available || !state.query.trim() || running || cancelling;
    cancelButton.hidden = !running && !cancelling;
    cancelButton.disabled = cancelling;
    cancelButton.textContent = cancelling ? 'İptal ediliyor' : 'İptal et';
    retry.hidden =
      state.search.status !== 'error' || !state.search.error.retryable || !state.available;
    retry.disabled = !state.canRetry;
    back.hidden = !state.canGoBack;
    status.dataset['state'] = state.search.status;
    form.setAttribute('aria-busy', running || cancelling ? 'true' : 'false');
    const message = statusText(state);
    if (stateText.textContent !== message) stateText.textContent = message;

    if (renderedSearch === state.search && renderedTab === state.tabId) {
      mapView?.update(state);
      return;
    }
    renderedTab = state.tabId;
    renderedSearch = state.search;
    const map = state.search.status === 'success' ? state.search.map : null;
    results.hidden = !map || map.results.length === 0;
    empty.hidden = Boolean(options.compact) || !results.hidden;
    if (!options.compact) {
      form.hidden = !results.hidden;
      const target = results.hidden ? launchCenter : research;
      if (form.parentElement !== target) {
        if (results.hidden) launchCenter.insertBefore(form, emptyCopy);
        else research.insertBefore(form, empty);
      }
      if (status.parentElement !== target) {
        if (results.hidden) launchCenter.append(status);
        else research.insertBefore(status, empty);
      }
      research.dataset['graphState'] = results.hidden ? 'launch' : 'results';
    }
    mapView = null;
    if (map && map.results.length > 0) {
      mapView = mountMapView(results, map, controller, options.compact);
      mapView.update(state);
    } else {
      results.replaceChildren();
      const unavailable = !state.available;
      emptyTitle.textContent = unavailable
        ? 'Bağlantı bekleniyor'
        : map
          ? 'Sonuç yok'
          : state.search.status === 'error'
            ? 'Arama tamamlanamadı'
            : 'Ne araştırmak istersin?';
      emptyCopy.textContent = unavailable
        ? 'Güvenli uygulama köprüsü bağlandığında arama kullanılabilir olacak.'
        : map
          ? 'Daha geniş veya farklı bir arama sorgusu deneyin.'
          : state.search.status === 'error'
            ? 'Tekrar deneyin veya önceki haritaya dönün.'
            : '';
    }
  }

  const controller = new ContextWorkspaceController(
    options.client,
    options.available,
    render,
    options.capabilities,
  );
  function showPage(next: typeof page): void {
    page = next;
    research.hidden = next !== 'research';
    control.hidden = next === 'research';
    appearance.hidden = next !== 'appearance';
    shortcuts.hidden = next !== 'shortcuts';
    shortcutsButton.setAttribute('aria-pressed', String(next === 'shortcuts'));
    appearanceButton.setAttribute('aria-pressed', String(next === 'appearance'));
    root.dataset['page'] = next;
    if (historyPanel) historyPanel.element.hidden = next !== 'history';
    if (settingsPanel) settingsPanel.element.hidden = next !== 'settings';
    if (notebookPanel) notebookPanel.element.hidden = next !== 'notebook';
    notebookButton.setAttribute('aria-pressed', String(next === 'notebook'));
    researchButton.setAttribute('aria-pressed', String(next === 'research'));
    historyButton.setAttribute('aria-pressed', String(next === 'history'));
    settingsButton.setAttribute('aria-pressed', String(next === 'settings'));
    if (next === 'history') historyPanel?.show();
    if (next === 'notebook') notebookPanel?.show();
    if (next === 'settings') settingsPanel?.show();
  }
  const historyPanel = mountHistoryPanel({
    client: options.client,
    controller,
    crossLinksAvailable: options.crossLinksAvailable === true,
    onOpenMap: () => {
      showPage('research');
      options.onResearch?.();
      options.focusOmnibox?.();
    },
  });
  const notebookPanel = mountNotebookPanel({
    controller,
    onOpenMap: () => {
      showPage('research');
      options.onResearch?.();
    },
  });
  const settingsPanel = mountSettingsPanel({
    client: options.client,
    testAvailable: options.testAvailable === true,
    preview: options.preview === true,
    setSite: (request) => controller.setSite(request),
    ...(options.clearSiteData ? { clearSiteData: options.clearSiteData } : {}),
    ...(options.preview && options.previewCache ? { previewCache: options.previewCache } : {}),
  });
  controlContent.append(notebookPanel.element, historyPanel.element, settingsPanel.element);
  researchButton.addEventListener('click', () => {
    showPage('research');
    options.onResearch?.();
    options.focusOmnibox?.();
  });
  closeControl.addEventListener('click', () => {
    showPage('research');
    options.onCloseControl?.();
  });
  appearanceButton.addEventListener('click', () => showPage('appearance'));
  historyButton.addEventListener('click', () => showPage('history'));
  settingsButton.addEventListener('click', () => showPage('settings'));
  notebookButton.addEventListener('click', () => showPage('notebook'));
  shortcutsButton.addEventListener('click', () => showPage('shortcuts'));
  if (options.compact) {
    const compactMenu = button('cb-map-action', 'Kontrol merkezi');
    compactMenu.addEventListener('click', () => showPage('appearance'));
    root.prepend(compactMenu);
  }
  showPage('research');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!searchButton.disabled) void controller.run();
  });
  input.addEventListener('input', () => controller.setQuery(input.value));
  cancelButton.addEventListener('click', () => void controller.cancel());
  retry.addEventListener('click', () => void controller.retry());
  back.addEventListener('click', () => controller.goBack());
  render(controller.getState());

  return {
    setBookmarks,
    controller,
    focusSearch: () => {
      showPage('research');
      if (!form.hidden) input.focus();
      else options.focusOmnibox?.();
    },
    showResearch: () => showPage('research'),
    showControl: (target = 'appearance') => {
      showPage(target);
      (target === 'shortcuts' ? shortcutsButton : appearanceButton).focus();
    },
    isControlOpen: () => page !== 'research',
    submitQuery: async (query) => {
      const current = controller.getState();
      if (
        !current.tabId ||
        !current.available ||
        !query.trim() ||
        current.search.status === 'loading' ||
        current.search.status === 'cancelling'
      )
        return;
      showPage('research');
      controller.setQuery(query);
      await controller.run();
    },
    destroy: () => {
      historyPanel?.destroy();
      settingsPanel?.destroy();
      notebookPanel?.destroy();
      controller.dispose();
      root.replaceChildren();
    },
  };
}
