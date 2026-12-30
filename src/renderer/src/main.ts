import {
  MAX_READER_SIZE,
  MIN_READER_SIZE,
  READER_FONTS,
  READER_THEMES,
  resizeReader,
  type ReaderStyle,
} from '../../shared/reader';
import { SERVICE_NAMES } from './context/research-panels';
import type {
  Bookmark,
  IpcResult,
  DownloadAction,
  DownloadSnapshot,
  TabSnapshot,
  TabsStateSnapshot,
} from '../../shared/ipc-contracts';
import { createContextClient, type ContextRendererBridge } from './context';
import { mountContextWorkspace, type MountedContextWorkspace } from './context/workspace-view';
import { classifyOmnibox } from './context/omnibox';
import { suggest, type Suggestion, isInsecurePage } from './context/omnibox-suggestions';
import type { WorkspaceState } from './context/workspace-controller';

const chromeEl = document.getElementById('browser-chrome');
const tabListEl = document.getElementById('tab-list');
const newTabBtn = document.getElementById('new-tab-btn');
const navToolbarEl = document.getElementById('nav-toolbar');
const backBtn = document.getElementById('back-btn');
const forwardBtn = document.getElementById('forward-btn');
const reloadBtn = document.getElementById('reload-btn');
const besidePane = document.getElementById('beside');
const besideTitle = document.getElementById('beside-title');
const besideStatus = document.getElementById('beside-status');
const bookmarkBtn = document.getElementById('bookmark-btn');
const readerBtn = document.getElementById('reader-btn');
const readerBar = document.getElementById('reader-bar');
const readerInfo = document.getElementById('reader-info');
const besideReader = document.getElementById('beside-reader');
const addressForm = document.getElementById('address-form');
const addressInput = document.getElementById('address-input') as HTMLInputElement | null;
const zoomBadge = document.getElementById('zoom-badge');
const linkTarget = document.getElementById('link-target');
let hoveredPage = '';
const insecureBadge = document.getElementById('insecure-badge');
const loadingBar = document.getElementById('loading-bar');
const feedbackBanner = document.getElementById('feedback-banner');
const feedbackText = document.getElementById('feedback-text');
const findBar = document.getElementById('find-bar');
const findInput = document.querySelector<HTMLInputElement>('#find-input');
const findCount = document.getElementById('find-count');
let findTabId: string | null = null;
const downloadsBar = document.getElementById('downloads');
const suggestionList = document.getElementById('address-suggestions');
const errorState = document.getElementById('error-state');
const errorMessage = document.getElementById('error-message');
const errorAddress = document.getElementById('error-address');
const feedbackDismiss = document.getElementById('feedback-dismiss');
const emptyState = document.getElementById('empty-state');
const emptyNewTabBtn = document.getElementById('empty-new-tab-btn');
const contextToggle = document.getElementById('context-toggle');
const contextDock = document.getElementById('context-dock');
const controlToggle = document.getElementById('control-toggle');
let contextWorkspace: MountedContextWorkspace | null = null;

let currentState: TabsStateSnapshot = { tabs: [], activeTabId: null };
let localValidationError: string | null = null;
let lastSyncedTabId: string | null = null;
let lastSyncedUrl = '';
let draggedTabId: string | null = null;
let lastReportedChromeHeight = 0;
let shuttingDown = false;
let chromeObserver: ResizeObserver | null = null;
let fullscreenContext = false;
let visibilityQueue: Promise<boolean> = Promise.resolve(true);
const tabSurfaces = new Map<string, 'graph' | 'web'>();
const graphTitles = new Map<string, string>();
let initialTab = true;
let shownSuggestions: Suggestion[] = [];
let suggestionIndex = -1;
const SUGGESTION_KINDS = { tab: 'Açık sekme', bookmark: 'Yer imi', search: 'Eski arama' } as const;
let bookmarks: readonly Bookmark[] = [];
interface AppNotice {
  kind: 'info' | 'error';
  message: string;
}
let notice: AppNotice | null = null;
let noticeTimer: number | undefined;
const NOTICE_MS = 8000;

function showNotice(next: AppNotice | null): void {
  window.clearTimeout(noticeTimer);
  notice = next;
  if (next) noticeTimer = window.setTimeout(() => showNotice(null), NOTICE_MS);
  renderControls();
}

function applyBookmarks(result: IpcResult<readonly Bookmark[]>): boolean {
  if (!result.ok) {
    showNotice({ kind: 'error', message: 'Yer imleri kaydedilemedi.' });
    return false;
  }
  bookmarks = result.data;
  contextWorkspace?.setBookmarks(bookmarks);
  renderControls();
  return true;
}

function isBookmarked(tab: TabSnapshot | undefined): boolean {
  return Boolean(tab && bookmarks.some((item) => item.url === tab.url));
}

async function toggleBookmark(): Promise<void> {
  const tab = getActiveTab();
  if (!tab || graphTab()) return;
  const before = bookmarks.length;
  if (applyBookmarks(await window.contextBrowser.bookmarks.toggle(tab.id)))
    showNotice({
      kind: 'info',
      message:
        bookmarks.length > before
          ? 'Yer imlerine eklendi. Yeni sekmede görünür.'
          : 'Yer imi kaldırıldı.',
    });
}

async function openBookmark(url: string): Promise<void> {
  const tabId = currentState.activeTabId;
  if (!tabId) return;
  const result = await window.contextBrowser.tabs.navigate(tabId, url);
  if (!result.ok) {
    showNotice({ kind: 'error', message: result.error.message });
    return;
  }
  tabSurfaces.set(tabId, 'web');
  if (tabId === currentState.activeTabId) openWeb();
  renderTabs();
}

function suggestionEntries(): Suggestion[] {
  const active = currentState.activeTabId;
  const web = currentState.tabs.filter(
    (tab) => tab.id !== active && tabSurfaces.get(tab.id) === 'web',
  );
  const maps = contextWorkspace?.controller.getRecentMaps() ?? [];
  return [
    ...web.map((tab) => ({ kind: 'tab', target: tab.id, label: tab.title, detail: tab.url })),
    ...bookmarks.map(({ url, title }) => ({
      kind: 'bookmark',
      target: url,
      label: title,
      detail: url,
    })),
    ...maps.map((map) => ({ kind: 'search', target: map.id, label: map.query, detail: '' })),
  ] as Suggestion[];
}

function closeSuggestions(): void {
  shownSuggestions = [];
  suggestionIndex = -1;
  if (!suggestionList || suggestionList.hidden) return;
  suggestionList.hidden = true;
  suggestionList.replaceChildren();
  addressInput?.setAttribute('aria-expanded', 'false');
  addressInput?.removeAttribute('aria-activedescendant');
  syncChromeHeight();
}

function highlightSuggestion(index: number): void {
  suggestionIndex = index;
  [...(suggestionList?.children ?? [])].forEach((row, i) =>
    row.setAttribute('aria-selected', String(i === index)),
  );
  if (index < 0) addressInput?.removeAttribute('aria-activedescendant');
  else addressInput?.setAttribute('aria-activedescendant', `suggestion-${index}`);
}

function renderSuggestions(): void {
  if (!suggestionList || !addressInput) return;
  const next = suggest(addressInput.value, suggestionEntries());
  if (next.length === 0) {
    closeSuggestions();
    return;
  }
  shownSuggestions = next;
  suggestionList.replaceChildren(
    ...next.map((item, index) => {
      const row = document.createElement('li');
      row.id = `suggestion-${index}`;
      row.className = 'suggestion';
      row.setAttribute('role', 'option');
      const kind = document.createElement('span');
      kind.className = 'suggestion-kind';
      kind.textContent = SUGGESTION_KINDS[item.kind];
      const label = document.createElement('span');
      label.className = 'suggestion-label';
      label.textContent = item.label;
      const detail = document.createElement('span');
      detail.className = 'suggestion-detail';
      detail.textContent = item.detail.replace(/^https?:\/\/(?:www\.)?/, '');
      row.append(kind, label, detail);
      // Keep the focus in the input, so its blur does not remove the row before the click.
      row.addEventListener('mousedown', (event) => event.preventDefault());
      row.addEventListener('click', () => pickSuggestion(item));
      return row;
    }),
  );
  suggestionList.hidden = false;
  addressInput.setAttribute('aria-expanded', 'true');
  highlightSuggestion(-1);
  syncChromeHeight();
}

function pickSuggestion(item: Suggestion): void {
  closeSuggestions();
  localValidationError = null;
  lastSyncedTabId = null;
  addressInput?.blur();
  if (item.kind === 'tab') void window.contextBrowser.tabs.activate(item.target);
  else if (item.kind === 'bookmark') void openBookmark(item.target);
  else if (contextWorkspace?.controller.reopenRecentMap(item.target)) openGraph();
}

function handleSuggestionKey(event: KeyboardEvent): void {
  if (shownSuggestions.length === 0) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    // One extra position stands for the typed text itself.
    const positions = shownSuggestions.length + 1;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    highlightSuggestion(((suggestionIndex + 1 + step + positions) % positions) - 1);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeSuggestions();
  } else if (event.key === 'Enter') {
    const item = shownSuggestions[suggestionIndex];
    if (item) {
      event.preventDefault();
      pickSuggestion(item);
    } else closeSuggestions();
  }
}

/** Shown in place of a page that could not be loaded; the native view is hidden meanwhile. */
function renderLoadError(page: TabSnapshot | undefined): void {
  if (!errorState) return;
  const message = page?.loadError ?? null;
  errorState.hidden = !message || Boolean(contextDock && !contextDock.hidden);
  if (!page || !message) return;
  if (errorMessage) errorMessage.textContent = message;
  if (errorAddress) errorAddress.textContent = page.url;
}

function failedSiteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').replace(/\.[a-z]{2,}(?:\.[a-z]{2})?$/i, '');
  } catch {
    return '';
  }
}

async function searchFor(query: string): Promise<void> {
  if (!query) return;
  await newResearchTab();
  if (!graphTab()) return;
  await contextWorkspace?.submitQuery(query);
  renderTabs();
  syncOmnibox();
}

function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1
    ? `${mb.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`
    : `${Math.ceil(bytes / 1024)} KB`;
}

function downloadText({ state, received, total }: DownloadSnapshot): string {
  if (state === 'completed') return `tamamlandı · ${formatSize(received)}`;
  if (state === 'failed') return 'tamamlanamadı';
  if (total <= 0) return formatSize(received);
  return `%${Math.floor((received / total) * 100)} · ${formatSize(received)} / ${formatSize(total)}`;
}

function renderDownloads(list: readonly DownloadSnapshot[]): void {
  if (!downloadsBar) return;
  // The newest three fit in one row.
  const rows = list.slice(-3).map((download) => {
    const row = document.createElement('div');
    row.className = 'download';
    row.dataset['state'] = download.state;
    const name = document.createElement('span');
    name.className = 'download-name';
    name.textContent = download.name;
    name.title = download.name;
    const status = document.createElement('span');
    status.className = 'download-status';
    status.textContent = downloadText(download);
    row.append(name, status);
    const add = (text: string, action: DownloadAction, label = text): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'download-btn';
      button.textContent = text;
      button.setAttribute('aria-label', `${download.name}: ${label}`);
      button.addEventListener(
        'click',
        () => void window.contextBrowser.downloads.act(download.id, action),
      );
      row.append(button);
    };
    if (download.state === 'progressing') add('İptal', 'cancel');
    else {
      if (download.state === 'completed') add('Klasörde göster', 'reveal');
      add('×', 'dismiss', 'listeden kaldır');
    }
    return row;
  });
  downloadsBar.replaceChildren(...rows);
  downloadsBar.hidden = rows.length === 0;
  syncChromeHeight();
}

/** The web page the user sees: the active one, or the one beside the graph. */
function shownPage(): TabSnapshot | undefined {
  if (!graphTab()) return getActiveTab();
  if (besidePane?.hidden !== false) return undefined;
  return currentState.tabs.find((tab) => tab.id === currentState.besideTabId);
}

let readerBusy = false;
async function toggleReader(): Promise<void> {
  const page = shownPage();
  if (!page || readerBusy) return;
  readerBusy = true;
  // What was said about the page before no longer holds.
  showNotice(null);
  readerBtn?.setAttribute('aria-busy', 'true');
  try {
    const result = await window.contextBrowser.tabs.toggleReader(page.id);
    if (!result.ok) showNotice({ kind: 'info', message: result.error.message });
  } finally {
    readerBusy = false;
    readerBtn?.removeAttribute('aria-busy');
  }
}

function changeReader(change: Partial<ReaderStyle>): void {
  const style = getActiveTab()?.reader?.style;
  if (style) void window.contextBrowser.tabs.setReaderStyle({ ...style, ...change });
}

function renderReader(page: TabSnapshot | undefined): void {
  const reader = page?.reader ?? null;
  setAriaDisabled(readerBtn, !page || Boolean(page.loadError));
  readerBtn?.setAttribute('aria-pressed', String(Boolean(reader)));
  if (readerBtn) readerBtn.title = `${reader ? 'Okuma modundan çık' : 'Okuma modu'} (F9)`;
  if (!readerBar) return;
  if (readerBar.hidden === Boolean(reader)) {
    readerBar.hidden = !reader;
    syncChromeHeight();
  }
  if (!reader) return;
  const { size, theme, font } = reader.style;
  if (readerInfo) readerInfo.textContent = `Okuma modu · yaklaşık ${reader.minutes} dk`;
  setAriaDisabled(document.getElementById('reader-smaller'), size <= MIN_READER_SIZE);
  setAriaDisabled(document.getElementById('reader-larger'), size >= MAX_READER_SIZE);
  for (const button of readerBar.querySelectorAll<HTMLElement>('.reader-choice')) {
    const { readerFont, readerTheme } = button.dataset;
    if (readerFont) button.setAttribute('aria-pressed', String(readerFont === font));
    if (readerTheme) button.setAttribute('aria-pressed', String(readerTheme === theme));
  }
}

function wireReader(): void {
  readerBtn?.addEventListener('click', () => {
    if (!isAriaDisabled(readerBtn)) void toggleReader();
  });
  besideReader?.addEventListener('click', () => void toggleReader());
  document.getElementById('reader-close')?.addEventListener('click', () => void toggleReader());
  const resize = (direction: 1 | -1) => () => {
    const style = getActiveTab()?.reader?.style;
    if (style) changeReader(resizeReader(style, direction));
  };
  document.getElementById('reader-smaller')?.addEventListener('click', resize(-1));
  document.getElementById('reader-larger')?.addEventListener('click', resize(1));
  for (const theme of READER_THEMES)
    readerBar
      ?.querySelector(`[data-reader-theme="${theme}"]`)
      ?.addEventListener('click', () => changeReader({ theme }));
  for (const font of READER_FONTS)
    readerBar
      ?.querySelector(`[data-reader-font="${font}"]`)
      ?.addEventListener('click', () => changeReader({ font }));
}

function openFind(): void {
  if (graphTab()) {
    contextDock?.querySelector<HTMLInputElement>('.cb-map-filter')?.focus();
    return;
  }
  if (!findBar || !findInput || !currentState.activeTabId) return;
  findBar.hidden = false;
  findTabId = currentState.activeTabId;
  syncChromeHeight();
  findInput.focus();
  findInput.select();
  if (findInput.value) runFind(true);
}

function closeFind(): void {
  if (!findBar || findBar.hidden) return;
  findBar.hidden = true;
  if (findTabId) void window.contextBrowser.tabs.find(findTabId, '', true);
  findTabId = null;
  syncChromeHeight();
}

function runFind(forward: boolean): void {
  if (findTabId && findInput)
    void window.contextBrowser.tabs.find(findTabId, findInput.value, forward);
}

function renderFind(): void {
  if (!findBar || findBar.hidden) return;
  // The search belongs to one page; it ends when the user leaves that page.
  if (findTabId !== currentState.activeTabId || graphTab()) {
    closeFind();
    return;
  }
  const found = getActiveTab()?.find;
  if (findCount)
    findCount.textContent =
      !findInput?.value || !found
        ? ''
        : found.total
          ? `${found.active} / ${found.total}`
          : 'Bulunamadı';
}

function graphTab(): boolean {
  return Boolean(currentState.activeTabId && tabSurfaces.get(currentState.activeTabId) === 'graph');
}
function setTabSurface(mode: 'graph' | 'web'): void {
  if (currentState.activeTabId) tabSurfaces.set(currentState.activeTabId, mode);
}
function syncOmnibox(state?: WorkspaceState): void {
  const tab = getActiveTab();
  if (!addressInput) return;
  const changed = tab?.id !== lastSyncedTabId;
  if (!tab) {
    if (document.activeElement !== addressInput) addressInput.value = '';
    lastSyncedTabId = null;
    lastSyncedUrl = '';
    return;
  }
  const value = graphTab()
    ? ((state ?? contextWorkspace?.controller.getState())?.query ?? '')
    : tab.url;
  if (changed || (document.activeElement !== addressInput && value !== lastSyncedUrl)) {
    addressInput.value = value;
    lastSyncedTabId = tab.id;
    lastSyncedUrl = value;
  }
}

function openGraph(focus = false): void {
  setTabSurface('graph');
  contextWorkspace?.showResearch();
  controlToggle?.setAttribute('aria-expanded', 'false');
  void setContextVisible(true).then((ok) => {
    if (!ok) showFeedback('Grafik çalışma alanı açılamadı.');
    syncOmnibox();
    if (ok && focus) addressInput?.focus();
  });
}

function openWeb(): void {
  setTabSurface('web');
  contextWorkspace?.showResearch();
  controlToggle?.setAttribute('aria-expanded', 'false');
  void setContextVisible(false).then((ok) => {
    if (!ok) showFeedback('Web görünümü açılamadı.');
    syncOmnibox();
  });
}
function closeControl(): void {
  controlToggle?.setAttribute('aria-expanded', 'false');
  if (graphTab()) openGraph();
  else openWeb();
  controlToggle?.focus();
}
function openControl(page: 'appearance' | 'shortcuts' = 'appearance'): void {
  const targetId = currentState.activeTabId;
  void setContextVisible(true).then((ok) => {
    if (currentState.activeTabId !== targetId) return;
    if (!ok) {
      showFeedback('Kontrol merkezi açılamadı.');
      return;
    }
    contextWorkspace?.showControl(page);
    controlToggle?.setAttribute('aria-expanded', 'true');
  });
}

function setContextVisible(visible: boolean): Promise<boolean> {
  const request = visibilityQueue.then(() => applyContextVisible(visible));
  visibilityQueue = request.catch(() => false);
  return request;
}

async function applyContextVisible(visible: boolean): Promise<boolean> {
  if (!contextDock || !contextToggle || shuttingDown) return false;
  contextToggle.setAttribute('aria-busy', 'true');
  try {
    if (fullscreenContext) {
      const result = await window.contextBrowser.layout.setContextMode?.(visible);
      if (!result?.ok || result.data.enabled !== visible) return false;
    }
    contextDock.hidden = !visible;
    document.body.classList.toggle('context-mode', visible && fullscreenContext);
    contextToggle.setAttribute('aria-expanded', String(visible));
    contextToggle.setAttribute('title', visible ? 'Web görünümüne dön' : 'Grafik görünümüne geç');
    contextToggle.setAttribute(
      'aria-label',
      visible ? 'Web görünümüne dön' : 'Grafik görünümüne geç',
    );
    document.body.dataset['surface'] = visible ? 'graph' : 'web';
    if (emptyState) emptyState.hidden = visible || Boolean(getActiveTab());
    syncChromeHeight();
    return true;
  } catch {
    return false;
  } finally {
    contextToggle.removeAttribute('aria-busy');
    renderControls();
  }
}

function getActiveTab(): TabSnapshot | undefined {
  if (!currentState.activeTabId) {
    return undefined;
  }
  return currentState.tabs.find((tab) => tab.id === currentState.activeTabId);
}

function setAriaDisabled(element: HTMLElement | null, disabled: boolean): void {
  if (!element) {
    return;
  }
  element.setAttribute('aria-disabled', disabled ? 'true' : 'false');
}

function isAriaDisabled(element: HTMLElement | null): boolean {
  return element?.getAttribute('aria-disabled') === 'true';
}

function syncChromeHeight(): void {
  if (shuttingDown || !chromeEl || !window.contextBrowser) {
    return;
  }
  let height = Math.round(chromeEl.getBoundingClientRect().height);
  // Do not leave the dock hidden behind native WebContentsView if chrome overflows.
  if (!fullscreenContext && height > 240 && contextDock && !contextDock.hidden) {
    contextDock.hidden = true;
    contextToggle?.setAttribute('aria-expanded', 'false');
    contextToggle?.setAttribute('aria-label', 'Grafik görünümüne geç');
    contextToggle?.focus();
    height = Math.round(chromeEl.getBoundingClientRect().height);
  }
  besidePane?.style.setProperty('top', `${height}px`);
  if (height >= 48 && height <= 400 && height !== lastReportedChromeHeight) {
    lastReportedChromeHeight = height;
    void window.contextBrowser.layout
      .setChromeHeight(height)
      .then((result) => {
        if (!result.ok && lastReportedChromeHeight === height) lastReportedChromeHeight = 0;
      })
      .catch(() => {
        // IPC can disappear during close; do not leave an unhandled rejection.
        if (lastReportedChromeHeight === height) lastReportedChromeHeight = 0;
      });
  }
}

function showFeedback(message: string | null, kind: AppNotice['kind'] = 'error'): void {
  if (!feedbackBanner || !feedbackText || !addressInput) {
    return;
  }
  if (!message) {
    feedbackBanner.hidden = true;
    feedbackText.textContent = '';
    addressInput.removeAttribute('aria-invalid');
  } else {
    feedbackText.textContent = message;
    feedbackBanner.dataset['kind'] = kind;
    feedbackBanner.hidden = false;
    if (kind === 'error') addressInput.setAttribute('aria-invalid', 'true');
    else addressInput.removeAttribute('aria-invalid');
  }
  syncChromeHeight();
}

function renderTabs(): void {
  if (!tabListEl) {
    return;
  }

  const focusedTabId =
    document.activeElement instanceof HTMLElement
      ? (document.activeElement.dataset['tabSelectId'] ?? null)
      : null;

  tabListEl.replaceChildren();

  currentState.tabs.forEach((tab, index) => {
    const isActive = tab.id === currentState.activeTabId;

    const tabItem = document.createElement('div');
    tabItem.className = 'tab-item';
    tabItem.dataset['active'] = isActive ? 'true' : 'false';
    tabItem.dataset['tabId'] = tab.id;
    tabItem.draggable = true;

    tabItem.addEventListener('dragstart', (event) => {
      draggedTabId = tab.id;
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', tab.id);
      }
    });

    tabItem.addEventListener('dragover', (event) => {
      if (!draggedTabId || draggedTabId === tab.id) {
        return;
      }
      event.preventDefault();
      tabItem.classList.add('drag-over');
    });

    tabItem.addEventListener('dragleave', () => {
      tabItem.classList.remove('drag-over');
    });

    tabItem.addEventListener('drop', (event) => {
      event.preventDefault();
      tabItem.classList.remove('drag-over');
      if (draggedTabId && draggedTabId !== tab.id) {
        const sourceId = draggedTabId;
        draggedTabId = null;
        void window.contextBrowser.tabs.reorder(sourceId, index);
      }
    });

    tabItem.addEventListener('dragend', () => {
      draggedTabId = null;
      tabItem.classList.remove('drag-over');
    });

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'tab-select-btn';
    selectBtn.setAttribute('role', 'tab');
    selectBtn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    selectBtn.tabIndex = isActive ? 0 : -1;
    selectBtn.dataset['tabSelectId'] = tab.id;
    selectBtn.title = tab.title;

    if (tab.isLoading) {
      const spinner = document.createElement('span');
      spinner.className = 'tab-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      selectBtn.append(spinner);
    }

    if (!tab.isLoading && tab.icon && tabSurfaces.get(tab.id) !== 'graph') {
      const icon = document.createElement('img');
      icon.className = 'tab-icon';
      icon.alt = '';
      icon.src = tab.icon;
      icon.addEventListener('error', () => icon.remove());
      selectBtn.append(icon);
    }

    const titleSpan = document.createElement('span');
    titleSpan.className = 'tab-title';
    const surfaceTitle =
      tabSurfaces.get(tab.id) === 'graph'
        ? graphTitles.get(tab.id) || 'Bağlam araştırması'
        : tab.title;
    selectBtn.title = surfaceTitle;
    titleSpan.textContent = surfaceTitle;
    selectBtn.append(titleSpan);

    selectBtn.addEventListener('click', () => {
      localValidationError = null;
      void window.contextBrowser.tabs.activate(tab.id);
    });

    selectBtn.addEventListener('keydown', (event) => {
      handleTabKeydown(event, index, tab.id);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tab-close-btn';
    closeBtn.setAttribute('aria-label', `${tab.title} sekmesini kapat`);
    closeBtn.title = 'Sekmeyi kapat';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      localValidationError = null;
      void window.contextBrowser.tabs.close(tab.id);
    });

    tabItem.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void window.contextBrowser.tabs.showMenu(tab.id);
    });
    tabItem.addEventListener('auxclick', (event) => {
      if (event.button === 1) void window.contextBrowser.tabs.close(tab.id);
    });

    tabItem.append(selectBtn);
    if (tab.audible || tab.muted) {
      const soundBtn = document.createElement('button');
      soundBtn.type = 'button';
      soundBtn.className = 'tab-close-btn tab-sound-btn';
      soundBtn.dataset['muted'] = String(tab.muted === true);
      soundBtn.title = tab.muted ? 'Sesi aç' : 'Sesi kapat';
      soundBtn.setAttribute('aria-label', `${surfaceTitle}: ${soundBtn.title}`);
      soundBtn.addEventListener('click', () => void window.contextBrowser.tabs.toggleMute(tab.id));
      tabItem.append(soundBtn);
    }
    tabItem.append(closeBtn);
    tabListEl.append(tabItem);

    if (isActive) {
      selectBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (focusedTabId && focusedTabId === tab.id) {
      selectBtn.focus();
    }
  });
}

function handleTabKeydown(event: KeyboardEvent, index: number, tabId: string): void {
  const count = currentState.tabs.length;
  if (count === 0) {
    return;
  }

  if (event.altKey && event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault();
    const targetIndex =
      event.key === 'ArrowLeft' ? Math.max(0, index - 1) : Math.min(count - 1, index + 1);
    if (targetIndex !== index) {
      void window.contextBrowser.tabs.reorder(tabId, targetIndex);
    }
    return;
  }

  let nextIndex: number | null = null;
  if (event.key === 'ArrowRight') {
    nextIndex = (index + 1) % count;
  } else if (event.key === 'ArrowLeft') {
    nextIndex = (index - 1 + count) % count;
  } else if (event.key === 'Home') {
    nextIndex = 0;
  } else if (event.key === 'End') {
    nextIndex = count - 1;
  } else if (event.key === 'Delete') {
    event.preventDefault();
    void window.contextBrowser.tabs.close(tabId);
    return;
  }

  if (nextIndex !== null) {
    event.preventDefault();
    const targetTab = currentState.tabs[nextIndex];
    if (targetTab) {
      const targetBtn = tabListEl?.querySelector<HTMLButtonElement>(
        `[data-tab-select-id="${CSS.escape(targetTab.id)}"]`,
      );
      targetBtn?.focus();
      void window.contextBrowser.tabs.activate(targetTab.id);
    }
  }
}

function showLinkTarget(url: string): void {
  if (!linkTarget) return;
  linkTarget.hidden = !url;
  linkTarget.textContent = url;
}

/** Say so when a program the research needs could not be started with the app. */
async function reportServices(): Promise<void> {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const result = await window.contextBrowser.settings?.services();
    if (!result?.ok) return;
    if (!result.data.some(({ state }) => state === 'starting')) {
      const broken = result.data.filter(({ state }) => state === 'missing' || state === 'failed');
      if (broken.length > 0)
        showNotice({
          kind: 'error',
          message: `Çalışmıyor: ${broken.map(({ id }) => SERVICE_NAMES[id]).join(', ')}. Ayrıntı: Kontrol merkezi → Ayarlar → Yerel servisler.`,
        });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** Strip above the page next to the graph; the page itself is a native view below it. */
function renderBeside(): void {
  if (!besidePane) return;
  const page = currentState.tabs.find((tab) => tab.id === currentState.besideTabId);
  const visible = Boolean(fullscreenContext && page && contextDock && !contextDock.hidden);
  besidePane.hidden = !visible;
  document.body.classList.toggle('split', visible);
  if (!visible || !page) return;
  if (besideTitle) {
    besideTitle.textContent = page.title;
    besideTitle.title = `${page.title}\n${page.url}`;
  }
  besideReader?.setAttribute('aria-pressed', String(Boolean(page.reader)));
  if (besideStatus)
    besideStatus.textContent = page.loadError ?? (page.isLoading ? 'Sayfa yükleniyor…' : '');
}

/** In the research view the button repeats the shown search. */
function renderReload(): void {
  const graph = graphTab();
  setAriaDisabled(reloadBtn, graph ? !contextWorkspace?.controller.canRefresh() : !getActiveTab());
  if (reloadBtn) reloadBtn.title = `${graph ? 'Aramayı yeniden yap' : 'Yenile'} (Ctrl+R)`;
}

function reloadShown(): void {
  if (!currentState.activeTabId || isAriaDisabled(reloadBtn)) return;
  localValidationError = null;
  if (graphTab()) {
    if (!contextWorkspace?.isControlOpen()) void contextWorkspace?.controller.refresh();
  } else void window.contextBrowser.tabs.reload(currentState.activeTabId);
}

function renderControls(): void {
  const activeTab = getActiveTab();
  const hasActiveTab = Boolean(activeTab);

  // These act on the web page, which is not visible in the research view.
  const page = graphTab() ? undefined : activeTab;
  setAriaDisabled(backBtn, !page?.canGoBack);
  setAriaDisabled(forwardBtn, !page?.canGoForward);
  renderReload();
  renderBeside();
  renderReader(page);
  setAriaDisabled(bookmarkBtn, !page);
  const saved = isBookmarked(page);
  bookmarkBtn?.setAttribute('aria-pressed', String(saved));
  if (bookmarkBtn)
    bookmarkBtn.title = `${saved ? 'Yer imini kaldır' : 'Yer imlerine ekle'} (Ctrl+D)`;
  renderFind();

  const zoom = page?.zoom ?? 100;
  if (zoomBadge) {
    zoomBadge.hidden = zoom === 100;
    zoomBadge.textContent = `%${zoom}`;
    zoomBadge.setAttribute('aria-label', `Yakınlaştırma yüzde ${zoom}. Normal boyuta dön`);
  }
  // A link address must not outlive the page it was on.
  const pageKey = page ? `${page.id} ${page.url} ${page.reader ? 'reader' : ''}` : '';
  if (pageKey !== hoveredPage) showLinkTarget('');
  hoveredPage = pageKey;
  if (insecureBadge) insecureBadge.hidden = !page || !isInsecurePage(page.url);

  if (loadingBar) {
    loadingBar.hidden = !page?.isLoading;
  }

  if (emptyState) {
    emptyState.hidden = hasActiveTab || Boolean(contextDock && !contextDock.hidden);
  }

  syncOmnibox();

  renderLoadError(page);
  const effectiveError = localValidationError;
  if (effectiveError || !notice) showFeedback(effectiveError);
  else showFeedback(notice.message, notice.kind);
}

function applyState(state: TabsStateSnapshot): void {
  const previous = currentState.activeTabId;
  const ids = new Set(state.tabs.map((tab) => tab.id));
  for (const id of tabSurfaces.keys()) {
    if (!ids.has(id)) {
      tabSurfaces.delete(id);
      graphTitles.delete(id);
    }
  }
  state.tabs.forEach((tab, index) => {
    // The first tab is the research home; tabs restored after it are web pages.
    if (!tabSurfaces.has(tab.id))
      tabSurfaces.set(tab.id, initialTab && index === 0 ? 'graph' : 'web');
  });
  if (state.tabs.length) initialTab = false;
  currentState = state;
  contextWorkspace?.controller.syncTabs(state);
  renderTabs();
  renderControls();
  if (fullscreenContext && previous !== state.activeTabId) {
    contextWorkspace?.showResearch();
    controlToggle?.setAttribute('aria-expanded', 'false');
    void setContextVisible(graphTab() || !state.activeTabId).then(() => syncOmnibox());
  }
}

async function newResearchTab(): Promise<void> {
  const result = await window.contextBrowser.tabs.create();
  if (!result.ok) {
    localValidationError = result.error.message;
    renderControls();
    return;
  }
  tabSurfaces.set(result.data.id, 'graph');
  if (currentState.activeTabId === result.data.id) {
    openGraph(true);
    renderTabs();
  }
}

function installToolbarKeyboardFallback(): void {
  if (!navToolbarEl || 'focusGroup' in HTMLElement.prototype) {
    return;
  }
  const items = Array.from(navToolbarEl.querySelectorAll<HTMLButtonElement>('button'));
  items.forEach((btn, i) => {
    btn.tabIndex = i === 0 ? 0 : -1;
  });

  navToolbarEl.addEventListener('focusin', (event) => {
    const target = event.target;
    if (target instanceof HTMLButtonElement && items.includes(target)) {
      items.forEach((btn) => {
        btn.tabIndex = btn === target ? 0 : -1;
      });
    }
  });

  navToolbarEl.addEventListener('keydown', (event) => {
    const activeIndex = items.findIndex((btn) => btn === document.activeElement);
    if (activeIndex === -1) {
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (activeIndex + 1) % items.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (activeIndex - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      items[nextIndex]?.focus();
    }
  });
}

function wireEvents(): void {
  newTabBtn?.addEventListener('click', () => {
    localValidationError = null;
    void newResearchTab();
  });

  emptyNewTabBtn?.addEventListener('click', () => {
    localValidationError = null;
    void newResearchTab();
  });

  backBtn?.addEventListener('click', () => {
    if (isAriaDisabled(backBtn) || !currentState.activeTabId) {
      return;
    }
    localValidationError = null;
    void window.contextBrowser.tabs.goBack(currentState.activeTabId);
  });

  forwardBtn?.addEventListener('click', () => {
    if (isAriaDisabled(forwardBtn) || !currentState.activeTabId) {
      return;
    }
    localValidationError = null;
    void window.contextBrowser.tabs.goForward(currentState.activeTabId);
  });

  reloadBtn?.addEventListener('click', reloadShown);

  bookmarkBtn?.addEventListener('click', () => void toggleBookmark());
  wireReader();

  feedbackDismiss?.addEventListener('click', () => {
    localValidationError = null;
    showNotice(null);
    showFeedback(null);
  });

  findInput?.addEventListener('input', () => runFind(true));
  findInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runFind(!event.shiftKey);
    }
  });
  findBar?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeFind();
  });
  document.getElementById('find-prev')?.addEventListener('click', () => runFind(false));
  document.getElementById('find-next')?.addEventListener('click', () => runFind(true));
  document.getElementById('find-close')?.addEventListener('click', closeFind);

  addressInput?.addEventListener('focus', () => {
    addressInput.select();
  });

  addressInput?.addEventListener('input', renderSuggestions);
  addressInput?.addEventListener('keydown', handleSuggestionKey);
  addressInput?.addEventListener('blur', closeSuggestions);

  document.getElementById('error-retry')?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (tab) void window.contextBrowser.tabs.navigate(tab.id, tab.url);
  });
  document.getElementById('error-search')?.addEventListener('click', () => {
    void searchFor(failedSiteName(getActiveTab()?.url ?? ''));
  });

  addressForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    closeSuggestions();
    if (!addressInput) return;
    localValidationError = null;
    const intent = classifyOmnibox(addressInput.value);
    if (intent.kind === 'invalid') {
      localValidationError = intent.message;
      showFeedback(intent.message);
      return;
    }
    if (intent.kind === 'search') {
      void (async () => {
        if (!currentState.activeTabId) await newResearchTab();
        const state = contextWorkspace?.controller.getState();
        if (!state?.tabId || !state.available) {
          showFeedback('Arama motoru bağlantısı hazır değil.');
          return;
        }
        if (state.search.status === 'loading' || state.search.status === 'cancelling') {
          showFeedback('Devam eden aramayı tamamlayın veya iptal edin.');
          return;
        }
        showFeedback(null);
        setTabSurface('graph');
        controlToggle?.setAttribute('aria-expanded', 'false');
        addressInput.blur();
        if ((await setContextVisible(true)) && currentState.activeTabId === state.tabId) {
          await contextWorkspace?.submitQuery(intent.query);
          renderTabs();
          syncOmnibox();
        }
      })();
      return;
    }
    const tabId = currentState.activeTabId;
    void (async () => {
      const result = tabId
        ? await window.contextBrowser.tabs.navigate(tabId, intent.url)
        : await window.contextBrowser.tabs.create(intent.url);
      if (!result.ok) {
        localValidationError = result.error.message;
        renderControls();
        return;
      }
      // A navigation reply belongs to its original tab, not whichever tab became active.
      const targetId = tabId ?? ('id' in result.data ? result.data.id : currentState.activeTabId);
      if (targetId) tabSurfaces.set(targetId, 'web');
      if (targetId !== currentState.activeTabId) {
        renderTabs();
        return;
      }
      addressInput.value = intent.url;
      addressInput.blur();
      openWeb();
      renderTabs();
    })();
  });

  window.addEventListener('keydown', (event) => {
    const primaryMod = event.ctrlKey || event.metaKey;

    if (event.key === 'F1') {
      event.preventDefault();
      void openControl('shortcuts');
    } else if (event.key === 'F9') {
      event.preventDefault();
      void toggleReader();
    } else if (primaryMod && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      addressInput?.focus();
      addressInput?.select();
    } else if (primaryMod && !event.shiftKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      void toggleBookmark();
    } else if (primaryMod && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      openFind();
    } else if (primaryMod && event.key.toLowerCase() === 't') {
      event.preventDefault();
      localValidationError = null;
      void newResearchTab();
    } else if (primaryMod && event.key.toLowerCase() === 'w') {
      if (currentState.activeTabId) {
        event.preventDefault();
        localValidationError = null;
        void window.contextBrowser.tabs.close(currentState.activeTabId);
      }
    } else if ((primaryMod && event.key.toLowerCase() === 'r') || event.key === 'F5') {
      event.preventDefault();
      reloadShown();
    } else if (event.altKey && !event.shiftKey && event.key === 'ArrowLeft') {
      if (currentState.activeTabId && !isAriaDisabled(backBtn)) {
        event.preventDefault();
        void window.contextBrowser.tabs.goBack(currentState.activeTabId);
      }
    } else if (event.altKey && !event.shiftKey && event.key === 'ArrowRight') {
      if (currentState.activeTabId && !isAriaDisabled(forwardBtn)) {
        event.preventDefault();
        void window.contextBrowser.tabs.goForward(currentState.activeTabId);
      }
    }
  });
}

function bootstrap(): void {
  if (!window.contextBrowser) {
    showFeedback('Tarayıcı arayüz köprüsü başlatılamadı.');
    return;
  }

  if (contextDock && contextToggle) {
    // Compatible with the old shell, but the integrated shell exposes the native workspace mode.
    const bridge = window.contextBrowser as typeof window.contextBrowser & ContextRendererBridge;
    fullscreenContext = typeof bridge.layout.setContextMode === 'function';
    if (fullscreenContext) {
      document.body.append(contextDock);
      contextDock.classList.add('native-workspace');
    }
    contextWorkspace = mountContextWorkspace(contextDock, {
      client: createContextClient(bridge),
      available:
        typeof bridge.search?.run === 'function' && typeof bridge.search.cancel === 'function',
      compact: !fullscreenContext,
      onStateChange: (state) => {
        syncOmnibox(state);
        renderReload();
        if (!state.tabId) return;
        graphTitles.set(state.tabId, state.query);
        if (tabSurfaces.get(state.tabId) === 'graph') {
          const select = tabListEl?.querySelector<HTMLElement>(
            `[data-tab-select-id="${CSS.escape(state.tabId)}"]`,
          );
          const title = state.query || 'Bağlam araştırması';
          if (select) select.title = title;
          const text = select?.querySelector('.tab-title');
          if (text && text.textContent !== title) text.textContent = title;
        }
      },
      onResearch: () => openGraph(),
      onCloseControl: closeControl,
      focusOmnibox: () => addressInput?.focus(),
      crossLinksAvailable: typeof bridge.history?.crossLinks === 'function',
      bookmarks: {
        open: (url) => void openBookmark(url),
        remove: (url) => void window.contextBrowser.bookmarks.remove(url).then(applyBookmarks),
      },
      clearSiteData: async () => (await window.contextBrowser.tabs.clearSiteData()).ok,
      testAvailable: typeof bridge.settings?.testConnection === 'function',
      capabilities: {
        derive: typeof bridge.search?.derive === 'function',
        readAnswers: fullscreenContext && typeof bridge.search?.answers === 'function',
        ...(fullscreenContext
          ? {
              saveImage: async (query: string, png: Uint8Array) => {
                const result = await window.contextBrowser.report.saveImage({ query, png });
                if (!result.ok) showNotice({ kind: 'error', message: 'Resim kaydedilemedi.' });
              },
              saveReport: async (query: string, html: string) => {
                const result = await window.contextBrowser.report.save({ query, html });
                if (!result.ok) showNotice({ kind: 'error', message: 'Rapor kaydedilemedi.' });
              },
            }
          : {}),
        research: (query: string) => void searchFor(query),
        copyText: async (text: string) => {
          try {
            await navigator.clipboard.writeText(text);
            return true;
          } catch {
            return false;
          }
        },
        ...(fullscreenContext
          ? {
              closeBeside: async () => {
                await window.contextBrowser.layout.closeBeside();
              },
            }
          : {}),
        openSource: async (url, beside) => {
          if (beside && fullscreenContext)
            return (await window.contextBrowser.layout.openBeside(url)).ok ? 'beside' : 'failed';
          const result = await window.contextBrowser.tabs.create(url);
          if (!result.ok) return 'failed';
          tabSurfaces.set(result.data.id, 'web');
          if (fullscreenContext) {
            contextWorkspace?.showResearch();
            controlToggle?.setAttribute('aria-expanded', 'false');
            if (!(await setContextVisible(false))) return 'failed';
          }
          return 'opened';
        },
      },
    });
    contextToggle.addEventListener('click', () => {
      if (contextWorkspace?.isControlOpen() || contextDock.hidden) openGraph(true);
      else openWeb();
      renderTabs();
    });
    controlToggle?.addEventListener('click', () => {
      if (contextWorkspace?.isControlOpen()) closeControl();
      else openControl();
    });
    // Graph search is the native home screen, not a secondary results dock.
    if (fullscreenContext) void setContextVisible(true);
  }
  installToolbarKeyboardFallback();
  wireEvents();

  if (chromeEl && typeof ResizeObserver !== 'undefined') {
    chromeObserver = new ResizeObserver(() => {
      syncChromeHeight();
    });
    chromeObserver.observe(chromeEl);
  }
  syncChromeHeight();
  // Recent searches are shown on the research home.
  if (fullscreenContext) void contextWorkspace?.controller.loadHistory();
  void reportServices();
  void contextWorkspace?.controller.loadSites();
  void contextWorkspace?.controller.loadNotebook();
  document.getElementById('beside-close')?.addEventListener('click', () => {
    void contextWorkspace?.controller.setSplit(false);
  });
  document.getElementById('beside-expand')?.addEventListener('click', () => {
    if (currentState.besideTabId)
      void window.contextBrowser.tabs.activate(currentState.besideTabId);
  });
  void window.contextBrowser.bookmarks.list().then(applyBookmarks);
  const unsubscribeDownloads = window.contextBrowser.downloads.onUpdated(renderDownloads);
  zoomBadge?.addEventListener('click', () => {
    if (currentState.activeTabId)
      void window.contextBrowser.tabs.resetZoom(currentState.activeTabId);
  });
  const unsubscribeHover = window.contextBrowser.tabs.onLinkHovered((url) =>
    showLinkTarget(graphTab() ? '' : url),
  );
  const unsubscribeSearch = window.contextBrowser.tabs.onSearchRequested((query) => {
    void searchFor(query);
  });

  const unsubscribeClips = window.contextBrowser.notebook?.onClipped((saved) => {
    showNotice(
      saved
        ? { kind: 'info', message: 'Seçilen metin deftere eklendi.' }
        : { kind: 'error', message: 'Deftere eklenemedi. Defter dolu veya açılamıyor olabilir.' },
    );
    void contextWorkspace?.controller.loadNotebook();
  });

  const unsubscribe = window.contextBrowser.tabs.onUpdated((state) => {
    applyState(state);
  });

  window.addEventListener('beforeunload', () => {
    shuttingDown = true;
    chromeObserver?.disconnect();
    chromeObserver = null;
    unsubscribe();
    unsubscribeDownloads();
    unsubscribeSearch();
    unsubscribeHover();
    unsubscribeClips?.();
    window.clearTimeout(noticeTimer);
    contextWorkspace?.destroy();
  });

  void window.contextBrowser.tabs.getAll().then((result) => {
    if (result.ok) {
      applyState(result.data);
    } else {
      localValidationError = result.error.message;
      renderControls();
    }
  });
}

bootstrap();
