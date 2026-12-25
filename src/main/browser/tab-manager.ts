import crypto from 'node:crypto';
import type { Rectangle, WebContents } from 'electron';
import type { IpcResult, TabSnapshot, TabsStateSnapshot } from '../../shared/ipc-contracts';
import { createLogger, sanitizeErrorMessage, sanitizeUrlForLog } from '../../shared/logger';
import { sanitizeTitle } from '../../shared/validation';
import { attachTabNavigationPolicy } from './navigation-policy';
import { DEFAULT_INITIAL_URL, isAllowedNavigationUrl, parseAndValidateWebUrl } from './url';

const logger = createLogger('tab-manager');

export const MAX_TABS = 50;
export const DEFAULT_CHROME_HEIGHT = 92;

export interface TabWebContentsAdapter {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener(event: string, listener: (...args: unknown[]) => void): unknown;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
  loadURL(url: string): Promise<void>;
  reload(): void;
  getURL(): string;
  getTitle(): string;
  isDestroyed(): boolean;
  close(opts?: { waitForBeforeUnload?: boolean }): void;
  navigationHistory: {
    canGoBack(): boolean;
    canGoForward(): boolean;
    goBack(): void;
    goForward(): void;
  };
}

export interface TabViewAdapter {
  readonly webContents: TabWebContentsAdapter;
  setBounds(bounds: Rectangle): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

export interface TabHostAdapter {
  getContentSize(): [number, number];
  addChildView(view: TabViewAdapter): void;
  removeChildView(view: TabViewAdapter): void;
}

export type TabViewFactory = () => TabViewAdapter;

interface ManagedTab {
  id: string;
  view: TabViewAdapter;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  loadError: string | null;
  disposeListeners: () => void;
}

export interface TabManagerOptions {
  host: TabHostAdapter;
  createView: TabViewFactory;
  defaultUrl?: string;
  maxTabs?: number;
  initialChromeHeight?: number;
  onStateChange?: (state: TabsStateSnapshot) => void;
}

function formatLoadErrorMessage(errorCode: number, errorDescription: string): string {
  switch (errorCode) {
    case -105:
      return 'Alan adı çözümlenemedi (DNS hatası).';
    case -106:
      return 'İnternet bağlantısı bulunamadı.';
    case -102:
      return 'Sunucu bağlantıyı reddetti.';
    case -118:
      return 'Bağlantı zaman aşımına uğradı.';
    case -200:
    case -201:
    case -202:
      return 'Güvenli bağlantı (TLS/sertifika) doğrulanamadı.';
    default: {
      const cleanDesc = errorDescription.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      return cleanDesc ? `Sayfa yüklenemedi (${cleanDesc}).` : 'Sayfa yüklenemedi.';
    }
  }
}

export class TabManager {
  private readonly host: TabHostAdapter;
  private readonly createView: TabViewFactory;
  private readonly defaultUrl: string;
  private readonly maxTabs: number;
  private readonly onStateChange: ((state: TabsStateSnapshot) => void) | undefined;

  private readonly tabs = new Map<string, ManagedTab>();
  private readonly tabOrder: string[] = [];
  private activeTabId: string | null = null;
  private chromeHeight: number;
  private disposed = false;
  private contextMode = false;

  constructor(options: TabManagerOptions) {
    this.host = options.host;
    this.createView = options.createView;
    this.defaultUrl = options.defaultUrl ?? DEFAULT_INITIAL_URL;
    this.maxTabs = options.maxTabs ?? MAX_TABS;
    this.chromeHeight = options.initialChromeHeight ?? DEFAULT_CHROME_HEIGHT;
    this.onStateChange = options.onStateChange;
  }

  public getState(): TabsStateSnapshot {
    const snapshots: TabSnapshot[] = [];
    for (const id of this.tabOrder) {
      const tab = this.tabs.get(id);
      if (tab) {
        snapshots.push(this.toSnapshot(tab));
      }
    }
    return {
      tabs: snapshots,
      activeTabId: this.activeTabId,
    };
  }

  public createTab(rawUrl?: string): IpcResult<TabSnapshot> {
    if (this.disposed) {
      return {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Sekme yöneticisi kapatıldı.' },
      };
    }

    if (this.tabs.size >= this.maxTabs) {
      return {
        ok: false,
        error: {
          code: 'TAB_LIMIT_REACHED',
          message: `En fazla ${this.maxTabs} sekme açılabilir.`,
        },
      };
    }

    let targetUrl = this.defaultUrl;
    if (rawUrl !== undefined) {
      const validated = parseAndValidateWebUrl(rawUrl);
      if (!validated.ok) {
        return {
          ok: false,
          error: { code: 'INVALID_URL', message: validated.message },
        };
      }
      targetUrl = validated.url;
    }

    const id = `tab_${crypto.randomUUID()}`;
    const view = this.createView();
    const tab: ManagedTab = {
      id,
      view,
      url: targetUrl,
      title: 'Yeni Sekme',
      isLoading: true,
      canGoBack: false,
      canGoForward: false,
      loadError: null,
      disposeListeners: () => {},
    };

    tab.disposeListeners = this.attachListeners(tab);

    this.tabs.set(id, tab);
    this.tabOrder.push(id);
    this.host.addChildView(view);

    this.activeTabId = id;
    this.syncViewsVisibilityAndBounds();
    this.loadUrlIntoTab(tab, targetUrl);
    this.emitStateChange();

    logger.info('Created tab', { tabId: id, target: sanitizeUrlForLog(targetUrl) });
    return { ok: true, data: this.toSnapshot(tab) };
  }

  public activateTab(tabId: string): IpcResult<TabsStateSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    this.activeTabId = tabId;
    this.syncViewsVisibilityAndBounds();
    this.emitStateChange();
    return { ok: true, data: this.getState() };
  }

  public reorderTab(tabId: string, toIndex: number): IpcResult<TabsStateSnapshot> {
    const fromIndex = this.tabOrder.indexOf(tabId);
    if (fromIndex === -1) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    const boundedTarget = Math.max(0, Math.min(toIndex, this.tabOrder.length - 1));
    if (fromIndex !== boundedTarget) {
      this.tabOrder.splice(fromIndex, 1);
      this.tabOrder.splice(boundedTarget, 0, tabId);
      this.emitStateChange();
    }

    return { ok: true, data: this.getState() };
  }

  public closeTab(tabId: string): IpcResult<TabsStateSnapshot> {
    const index = this.tabOrder.indexOf(tabId);
    const tab = this.tabs.get(tabId);
    if (index === -1 || !tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    this.tabOrder.splice(index, 1);
    this.tabs.delete(tabId);
    this.cleanupTabResources(tab);

    if (this.activeTabId === tabId) {
      const nextId = this.tabOrder[index] ?? this.tabOrder[index - 1] ?? null;
      this.activeTabId = nextId;
    }

    this.syncViewsVisibilityAndBounds();
    this.emitStateChange();
    logger.info('Closed tab', { tabId });
    return { ok: true, data: this.getState() };
  }

  public navigate(tabId: string, rawUrl: string): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    const validated = parseAndValidateWebUrl(rawUrl);
    if (!validated.ok) {
      return {
        ok: false,
        error: { code: 'INVALID_URL', message: validated.message },
      };
    }

    tab.loadError = null;
    tab.url = validated.url;
    tab.isLoading = true;
    this.loadUrlIntoTab(tab, validated.url);
    this.emitStateChange();
    return { ok: true, data: this.toSnapshot(tab) };
  }

  public goBack(tabId: string): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    if (!tab.view.webContents.isDestroyed() && tab.view.webContents.navigationHistory.canGoBack()) {
      tab.loadError = null;
      tab.view.webContents.navigationHistory.goBack();
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    }
    return { ok: true, data: this.toSnapshot(tab) };
  }

  public goForward(tabId: string): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    if (
      !tab.view.webContents.isDestroyed() &&
      tab.view.webContents.navigationHistory.canGoForward()
    ) {
      tab.loadError = null;
      tab.view.webContents.navigationHistory.goForward();
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    }
    return { ok: true, data: this.toSnapshot(tab) };
  }

  public reload(tabId: string): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }

    if (!tab.view.webContents.isDestroyed()) {
      tab.loadError = null;
      tab.isLoading = true;
      tab.view.webContents.reload();
      this.emitStateChange();
    }
    return { ok: true, data: this.toSnapshot(tab) };
  }

  public setChromeHeight(height: number): IpcResult<{ height: number }> {
    if (this.disposed)
      return {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Sekme yöneticisi kapatıldı.' },
      };
    this.chromeHeight = height;
    this.updateLayout();
    return { ok: true, data: { height: this.chromeHeight } };
  }

  public setContextMode(enabled: boolean): IpcResult<{ enabled: boolean }> {
    if (this.disposed)
      return {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Sekme yöneticisi kapatıldı.' },
      };
    this.contextMode = enabled;
    this.updateLayout();
    return { ok: true, data: { enabled } };
  }

  public updateLayout(): void {
    if (!this.disposed) this.syncViewsVisibilityAndBounds();
  }

  public disposeAll(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const id of [...this.tabOrder]) {
      const tab = this.tabs.get(id);
      if (tab) {
        this.cleanupTabResources(tab);
      }
    }
    this.tabs.clear();
    this.tabOrder.length = 0;
    this.activeTabId = null;
  }

  private attachListeners(tab: ManagedTab): () => void {
    const wc = tab.view.webContents;

    const detachPolicy = attachTabNavigationPolicy(wc as unknown as WebContents, {
      onOpenInNewTab: (popupUrl) => {
        if (!this.disposed) {
          this.createTab(popupUrl);
        }
      },
    });

    const onStartLoading = (): void => {
      if (!this.tabs.has(tab.id)) {
        return;
      }
      tab.isLoading = true;
      tab.loadError = null;
      this.emitStateChange();
    };

    const onStopLoading = (): void => {
      if (!this.tabs.has(tab.id)) {
        return;
      }
      tab.isLoading = false;
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    };

    const onTitleUpdated = (_event: unknown, title: unknown): void => {
      if (!this.tabs.has(tab.id)) {
        return;
      }
      tab.title = sanitizeTitle(title);
      this.emitStateChange();
    };

    const onDidNavigate = (_event: unknown, url: unknown): void => {
      if (!this.tabs.has(tab.id)) {
        return;
      }
      if (typeof url === 'string' && isAllowedNavigationUrl(url)) {
        tab.url = url;
      }
      tab.loadError = null;
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    };

    const onDidNavigateInPage = (_event: unknown, url: unknown, isMainFrame: unknown): void => {
      if (!this.tabs.has(tab.id) || isMainFrame === false) {
        return;
      }
      if (typeof url === 'string' && isAllowedNavigationUrl(url)) {
        tab.url = url;
      }
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    };

    const onDidFailLoad = (
      _event: unknown,
      errorCode: unknown,
      errorDescription: unknown,
      validatedURL: unknown,
      isMainFrame: unknown,
    ): void => {
      if (!this.tabs.has(tab.id) || isMainFrame === false) {
        return;
      }
      // ERR_ABORTED (-3) occurs normally on redirects or superseding navigations.
      if (errorCode === -3) {
        return;
      }
      const code = typeof errorCode === 'number' ? errorCode : -1;
      const desc = typeof errorDescription === 'string' ? errorDescription : '';
      tab.isLoading = false;
      tab.loadError = formatLoadErrorMessage(code, desc);
      logger.warn('Tab failed to load', {
        tabId: tab.id,
        errorCode: code,
        target: typeof validatedURL === 'string' ? sanitizeUrlForLog(validatedURL) : '<unknown>',
      });
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    };

    const onRenderProcessGone = (_event: unknown, details: unknown): void => {
      if (!this.tabs.has(tab.id)) {
        return;
      }
      const reason =
        typeof details === 'object' && details !== null && 'reason' in details
          ? String(details.reason)
          : 'unknown';
      tab.isLoading = false;
      tab.loadError = 'Sayfa süreci beklenmedik şekilde sonlandı. Yeniden yüklemeyi deneyin.';
      logger.error('Tab render process gone', { tabId: tab.id, reason });
      this.emitStateChange();
    };

    wc.on('did-start-loading', onStartLoading);
    wc.on('did-stop-loading', onStopLoading);
    wc.on('page-title-updated', onTitleUpdated);
    wc.on('did-navigate', onDidNavigate);
    wc.on('did-navigate-in-page', onDidNavigateInPage);
    wc.on('did-fail-load', onDidFailLoad);
    wc.on('render-process-gone', onRenderProcessGone);

    return () => {
      detachPolicy();
      wc.removeListener('did-start-loading', onStartLoading);
      wc.removeListener('did-stop-loading', onStopLoading);
      wc.removeListener('page-title-updated', onTitleUpdated);
      wc.removeListener('did-navigate', onDidNavigate);
      wc.removeListener('did-navigate-in-page', onDidNavigateInPage);
      wc.removeListener('did-fail-load', onDidFailLoad);
      wc.removeListener('render-process-gone', onRenderProcessGone);
    };
  }

  private loadUrlIntoTab(tab: ManagedTab, url: string): void {
    if (tab.view.webContents.isDestroyed()) {
      return;
    }

    void tab.view.webContents.loadURL(url).catch((error: unknown) => {
      if (!this.tabs.has(tab.id)) {
        return;
      }
      const code =
        typeof error === 'object' && error !== null && 'errno' in error
          ? Number(error.errno)
          : undefined;
      if (code === -3) {
        return;
      }
      tab.isLoading = false;
      if (!tab.loadError) {
        tab.loadError = 'Sayfa yüklenirken bir hata oluştu.';
      }
      logger.warn('loadURL rejected', {
        tabId: tab.id,
        reason: sanitizeErrorMessage(error),
      });
      this.emitStateChange();
    });
  }

  private refreshNavigationFlags(tab: ManagedTab): void {
    if (tab.view.webContents.isDestroyed()) {
      tab.canGoBack = false;
      tab.canGoForward = false;
      return;
    }
    tab.canGoBack = tab.view.webContents.navigationHistory.canGoBack();
    tab.canGoForward = tab.view.webContents.navigationHistory.canGoForward();
  }

  private cleanupTabResources(tab: ManagedTab): void {
    tab.disposeListeners();
    this.host.removeChildView(tab.view);
    tab.view.destroy();
  }

  private syncViewsVisibilityAndBounds(): void {
    const [contentWidth, contentHeight] = this.host.getContentSize();
    const activeBounds: Rectangle = {
      x: 0,
      y: this.chromeHeight,
      width: Math.max(0, contentWidth),
      height: Math.max(0, contentHeight - this.chromeHeight),
    };
    const hiddenBounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 };

    for (const [id, tab] of this.tabs) {
      if (id === this.activeTabId && !this.contextMode) {
        tab.view.setBounds(activeBounds);
        tab.view.setVisible(true);
      } else {
        tab.view.setVisible(false);
        tab.view.setBounds(hiddenBounds);
      }
    }
  }

  private toSnapshot(tab: ManagedTab): TabSnapshot {
    return {
      id: tab.id,
      url: tab.url,
      title: tab.title,
      isLoading: tab.isLoading,
      canGoBack: tab.canGoBack,
      canGoForward: tab.canGoForward,
      loadError: tab.loadError,
    };
  }

  private emitStateChange(): void {
    this.onStateChange?.(this.getState());
  }
}
