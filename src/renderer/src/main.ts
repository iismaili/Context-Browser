import type { TabSnapshot, TabsStateSnapshot } from '../../shared/ipc-contracts';
import { createContextClient, type ContextRendererBridge } from './context';
import { mountContextWorkspace, type MountedContextWorkspace } from './context/workspace-view';
import { classifyOmnibox } from './context/omnibox';
import type { WorkspaceState } from './context/workspace-controller';

const chromeEl = document.getElementById('browser-chrome');
const tabListEl = document.getElementById('tab-list');
const newTabBtn = document.getElementById('new-tab-btn');
const navToolbarEl = document.getElementById('nav-toolbar');
const backBtn = document.getElementById('back-btn');
const forwardBtn = document.getElementById('forward-btn');
const reloadBtn = document.getElementById('reload-btn');
const addressForm = document.getElementById('address-form');
const addressInput = document.getElementById('address-input') as HTMLInputElement | null;
const loadingBar = document.getElementById('loading-bar');
const feedbackBanner = document.getElementById('feedback-banner');
const feedbackText = document.getElementById('feedback-text');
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
function openControl(): void {
  const targetId = currentState.activeTabId;
  void setContextVisible(true).then((ok) => {
    if (currentState.activeTabId !== targetId) return;
    if (!ok) {
      showFeedback('Kontrol merkezi açılamadı.');
      return;
    }
    contextWorkspace?.showControl();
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
  if (height >= 48 && height <= 240 && height !== lastReportedChromeHeight) {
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

function showFeedback(message: string | null): void {
  if (!feedbackBanner || !feedbackText || !addressInput) {
    return;
  }
  if (!message) {
    feedbackBanner.hidden = true;
    feedbackText.textContent = '';
    addressInput.removeAttribute('aria-invalid');
  } else {
    feedbackText.textContent = message;
    feedbackBanner.hidden = false;
    addressInput.setAttribute('aria-invalid', 'true');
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

    tabItem.append(selectBtn, closeBtn);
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

function renderControls(): void {
  const activeTab = getActiveTab();
  const hasActiveTab = Boolean(activeTab);

  setAriaDisabled(backBtn, !activeTab?.canGoBack);
  setAriaDisabled(forwardBtn, !activeTab?.canGoForward);
  setAriaDisabled(reloadBtn, !hasActiveTab);

  if (loadingBar) {
    loadingBar.hidden = !activeTab?.isLoading;
  }

  if (emptyState) {
    emptyState.hidden = hasActiveTab || Boolean(contextDock && !contextDock.hidden);
  }

  syncOmnibox();

  const effectiveError = localValidationError ?? activeTab?.loadError ?? null;
  showFeedback(effectiveError);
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
  for (const tab of state.tabs) {
    if (!tabSurfaces.has(tab.id)) tabSurfaces.set(tab.id, initialTab ? 'graph' : 'web');
  }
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

  reloadBtn?.addEventListener('click', () => {
    if (isAriaDisabled(reloadBtn) || !currentState.activeTabId) {
      return;
    }
    localValidationError = null;
    void window.contextBrowser.tabs.reload(currentState.activeTabId);
  });

  feedbackDismiss?.addEventListener('click', () => {
    localValidationError = null;
    showFeedback(null);
  });

  addressInput?.addEventListener('focus', () => {
    addressInput.select();
  });

  addressForm?.addEventListener('submit', (event) => {
    event.preventDefault();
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

    if (primaryMod && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      addressInput?.focus();
      addressInput?.select();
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
      if (currentState.activeTabId) {
        event.preventDefault();
        localValidationError = null;
        void window.contextBrowser.tabs.reload(currentState.activeTabId);
      }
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
      testAvailable: typeof bridge.settings?.testConnection === 'function',
      capabilities: {
        derive: typeof bridge.search?.derive === 'function',
        openSource: async (url) => {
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

  const unsubscribe = window.contextBrowser.tabs.onUpdated((state) => {
    applyState(state);
  });

  window.addEventListener('beforeunload', () => {
    shuttingDown = true;
    chromeObserver?.disconnect();
    chromeObserver = null;
    unsubscribe();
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
