import crypto from 'node:crypto';
import type { Rectangle, WebContents } from 'electron';
import {
  BESIDE_HEADER_HEIGHT,
  type IpcResult,
  type TabSnapshot,
  type TabsStateSnapshot,
} from '../../shared/ipc-contracts';
import { createLogger, sanitizeErrorMessage, sanitizeUrlForLog } from '../../shared/logger';
import { DEFAULT_READER_STYLE, resizeReader, type ReaderStyle } from '../../shared/reader';
import { withoutPassage } from '../../shared/text-fragment';
import { sanitizeTitle } from '../../shared/validation';
import { attachTabNavigationPolicy } from './navigation-policy';
import { parseArticle, type ReaderArticle } from './reader-page';
import { DEFAULT_INITIAL_URL, isAllowedNavigationUrl, parseAndValidateWebUrl } from './url';

const logger = createLogger('tab-manager');

export const MAX_TABS = 50;
const MAX_CLOSED_TABS = 10;
const ZOOM_STEP = 0.5;
const MIN_ZOOM_LEVEL = -3;
const MAX_ZOOM_LEVEL = 5;
/** Each zoom level of Chromium is 20% larger than the one before. */
const ZOOM_BASE = 1.2;
const MAX_HOVER_LENGTH = 300;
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
  findInPage(text: string, options?: { forward?: boolean; findNext?: boolean }): number;
  stopFindInPage(action: 'clearSelection'): void;
  getZoomLevel(): number;
  setZoomLevel(level: number): void;
  isAudioMuted(): boolean;
  setAudioMuted(muted: boolean): void;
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
  /** Ask the page to leave full screen. */
  exitFullscreen(): void;
  /** End the page's process, even while a script keeps it busy. False when there is none. */
  killPage(): boolean;
  toPdf(): Promise<Uint8Array>;
  /** Untrusted answer of the page about its main text; rejects when the page is stuck. */
  readArticle(): Promise<unknown>;
  focus(): void;
  destroy(): void;
}

/** Plain copy of an article, shown in place of the page it came from. */
export interface ReaderViewAdapter extends TabViewAdapter {
  show(article: ReaderArticle, address: string, style: ReaderStyle): Promise<void>;
  setStyle(style: ReaderStyle): void;
}

export interface TabHostAdapter {
  getContentSize(): [number, number];
  addChildView(view: TabViewAdapter): void;
  removeChildView(view: TabViewAdapter): void;
}

export type TabViewFactory = () => TabViewAdapter;

interface OpenReader {
  view: ReaderViewAdapter;
  /** Address of the page the text was taken from. */
  url: string;
  minutes: number;
  disposeListeners: () => void;
}

interface ManagedTab {
  id: string;
  view: TabViewAdapter;
  reader: OpenReader | null;
  /** The text is being taken from the page. */
  reading: boolean;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  loadError: string | null;
  /** Restored tab whose page is loaded only when it is first shown. */
  deferred: boolean;
  icon: string | null;
  /** Addresses of the wanted icon; a slower answer for an older page is ignored. */
  iconUrl: string | null;
  audible: boolean;
  /** The frozen page process is being replaced on purpose. */
  restarting: boolean;
  findText: string;
  find: { active: number; total: number } | null;
  disposeListeners: () => void;
}

export interface CreateTabOptions {
  /** Keep the current tab in front. */
  background?: boolean;
  /** Load the page when the tab is first activated. Implies background. */
  deferred?: boolean;
  title?: string;
}

export interface TabManagerOptions {
  host: TabHostAdapter;
  createView: TabViewFactory;
  createReader?: () => ReaderViewAdapter;
  readerStyle?: ReaderStyle;
  onReaderStyle?: (style: ReaderStyle) => void;
  defaultUrl?: string;
  maxTabs?: number;
  initialChromeHeight?: number;
  onStateChange?: (state: TabsStateSnapshot) => void;
  loadIcon?: (url: string) => Promise<string | null>;
  /** A page entered or left full screen, for example a video. */
  onPageFullscreen?: (enabled: boolean) => void;
  /** The pointer moved onto a link of the visible page, or off it (empty address). */
  onLinkHover?: (url: string) => void;
  /** The visible page stopped reacting to the user. */
  onUnresponsive?: (tabId: string, title: string) => void;
  onResponsive?: (tabId: string) => void;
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

/** Same page, whatever part of it is shown. */
function samePage(a: string, b: string): boolean {
  return a.split('#')[0] === b.split('#')[0];
}

export class TabManager {
  private readonly host: TabHostAdapter;
  private readonly createView: TabViewFactory;
  private readonly createReader: TabManagerOptions['createReader'];
  private readonly onReaderStyle: TabManagerOptions['onReaderStyle'];
  private readerStyle: ReaderStyle;
  private readonly defaultUrl: string;
  private readonly maxTabs: number;
  private readonly loadIcon: TabManagerOptions['loadIcon'];
  private readonly onPageFullscreen: TabManagerOptions['onPageFullscreen'];
  private readonly onLinkHover: TabManagerOptions['onLinkHover'];
  private readonly onUnresponsive: TabManagerOptions['onUnresponsive'];
  private readonly onResponsive: TabManagerOptions['onResponsive'];
  private fullscreenTabId: string | null = null;
  private readonly onStateChange: ((state: TabsStateSnapshot) => void) | undefined;

  private readonly tabs = new Map<string, ManagedTab>();
  private readonly tabOrder: string[] = [];
  private readonly closedTabs: { url: string; title: string }[] = [];
  private activeTabId: string | null = null;
  private chromeHeight: number;
  private disposed = false;
  private contextMode = false;
  /** Page tab shown to the right of a research tab, by research tab. */
  private readonly beside = new Map<string, string>();

  constructor(options: TabManagerOptions) {
    this.host = options.host;
    this.createView = options.createView;
    this.createReader = options.createReader;
    this.onReaderStyle = options.onReaderStyle;
    this.readerStyle = options.readerStyle ?? DEFAULT_READER_STYLE;
    this.defaultUrl = options.defaultUrl ?? DEFAULT_INITIAL_URL;
    this.maxTabs = options.maxTabs ?? MAX_TABS;
    this.chromeHeight = options.initialChromeHeight ?? DEFAULT_CHROME_HEIGHT;
    this.onStateChange = options.onStateChange;
    this.loadIcon = options.loadIcon;
    this.onPageFullscreen = options.onPageFullscreen;
    this.onLinkHover = options.onLinkHover;
    this.onUnresponsive = options.onUnresponsive;
    this.onResponsive = options.onResponsive;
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
      besideTabId: (this.activeTabId && this.beside.get(this.activeTabId)) ?? null,
    };
  }

  public createTab(rawUrl?: string, options: CreateTabOptions = {}): IpcResult<TabSnapshot> {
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
      reader: null,
      reading: false,
      url: withoutPassage(targetUrl),
      title: options.title ?? 'Yeni Sekme',
      isLoading: !options.deferred,
      canGoBack: false,
      canGoForward: false,
      loadError: null,
      deferred: options.deferred ?? false,
      icon: null,
      iconUrl: null,
      audible: false,
      restarting: false,
      findText: '',
      find: null,
      disposeListeners: () => {},
    };

    tab.disposeListeners = this.attachListeners(tab);

    this.tabs.set(id, tab);
    this.tabOrder.push(id);
    this.host.addChildView(view);

    if (this.activeTabId === null || !(options.background || options.deferred)) {
      this.activeTabId = id;
      tab.deferred = false;
    }
    this.syncViewsVisibilityAndBounds();
    if (!tab.deferred) this.loadUrlIntoTab(tab, targetUrl);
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
    this.loadDeferred(tab);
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
    this.beside.delete(tabId);
    for (const [research, page] of this.beside) if (page === tabId) this.beside.delete(research);
    this.cleanupTabResources(tab);
    if (tab.url !== this.defaultUrl) {
      this.closedTabs.push({ url: tab.url, title: tab.title });
      if (this.closedTabs.length > MAX_CLOSED_TABS) this.closedTabs.shift();
    }

    if (this.activeTabId === tabId) {
      const nextId = this.tabOrder[index] ?? this.tabOrder[index - 1] ?? null;
      this.activeTabId = nextId;
      const next = nextId ? this.tabs.get(nextId) : undefined;
      if (next) this.loadDeferred(next);
    }

    this.syncViewsVisibilityAndBounds();
    this.emitStateChange();
    logger.info('Closed tab', { tabId });
    return { ok: true, data: this.getState() };
  }

  /** Open a page next to the active research, in the page tab already there when there is one. */
  public openBeside(rawUrl: string): IpcResult<TabsStateSnapshot> {
    const research = this.activeTabId;
    if (!research) {
      return { ok: false, error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' } };
    }
    const known = this.beside.get(research);
    const opened = known
      ? this.navigate(known, rawUrl)
      : this.createTab(rawUrl, { background: true });
    if (!opened.ok) return opened;
    this.beside.set(research, opened.data.id);
    if (!known) this.reorderTab(opened.data.id, this.tabOrder.indexOf(research) + 1);
    this.updateLayout();
    this.emitStateChange();
    return { ok: true, data: this.getState() };
  }

  public closeBeside(): IpcResult<TabsStateSnapshot> {
    if (this.activeTabId) this.beside.delete(this.activeTabId);
    this.updateLayout();
    this.emitStateChange();
    return { ok: true, data: this.getState() };
  }

  /** Whether the user can see this tab's page now, alone or beside the research. */
  private isShown(tab: ManagedTab): boolean {
    if (!this.contextMode) return tab.id === this.activeTabId;
    return this.activeTabId !== null && this.beside.get(this.activeTabId) === tab.id;
  }

  public toggleMute(tabId: string): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }
    const contents = tab.view.webContents;
    if (!contents.isDestroyed()) contents.setAudioMuted(!contents.isAudioMuted());
    this.emitStateChange();
    return { ok: true, data: this.toSnapshot(tab) };
  }

  /** The web page in front, or null in the research view and on the error screen. */
  public getVisiblePage(): { title: string; toPdf: () => Promise<Uint8Array> } | null {
    const tab = this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;
    if (!tab || this.contextMode || tab.loadError || tab.view.webContents.isDestroyed())
      return null;
    const { view } = tab.reader ?? tab;
    return { title: tab.title, toPdf: () => view.toPdf() };
  }

  /** A tab whose web page was never used holds only a research view. */
  public hasWebPage(tabId: string): boolean {
    const tab = this.tabs.get(tabId);
    return tab !== undefined && tab.url !== this.defaultUrl;
  }

  public duplicateTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || !this.hasWebPage(tabId)) return;
    const copy = this.createTab(tab.url, { title: tab.title });
    if (copy.ok) this.reorderTab(copy.data.id, this.tabOrder.indexOf(tabId) + 1);
  }

  /** Close every other tab, or only those to the right. */
  public closeOtherTabs(tabId: string, onlyRight = false): void {
    const index = this.tabOrder.indexOf(tabId);
    if (index === -1) return;
    const closing = this.tabOrder.filter((id, i) => id !== tabId && (!onlyRight || i > index));
    // Move first, so closing the active tab does not load a neighbour that closes next.
    if (this.activeTabId && closing.includes(this.activeTabId)) this.activateTab(tabId);
    for (const id of closing) this.closeTab(id);
  }

  public reopenClosedTab(): void {
    const closed = this.closedTabs.pop();
    if (closed) this.createTab(closed.url, { title: closed.title });
  }

  /** Move to the next (1) or previous (-1) tab, wrapping at the ends. */
  public activateRelative(step: 1 | -1): void {
    const index = this.activeTabId ? this.tabOrder.indexOf(this.activeTabId) : -1;
    const target = this.tabOrder[(index + step + this.tabOrder.length) % this.tabOrder.length];
    if (target && target !== this.activeTabId) this.activateTab(target);
  }

  /** Nothing happens when there is no tab at that place; -1 is the last one. */
  public activateAt(index: number): void {
    const target = this.tabOrder.at(index);
    if (target && target !== this.activeTabId) this.activateTab(target);
  }

  /** Web pages worth reopening after a restart; untouched research tabs are left out. */
  public getSavedTabs(): { url: string; title: string }[] {
    return this.tabOrder.flatMap((id) => {
      const tab = this.tabs.get(id);
      return tab && tab.url !== this.defaultUrl ? [{ url: tab.url, title: tab.title }] : [];
    });
  }

  /** Tab and real address of the page a view shows, also when it shows the reading mode. */
  public pageOf(view: TabViewAdapter): TabSnapshot | null {
    for (const tab of this.tabs.values())
      if (tab.view === view || tab.reader?.view === view) return this.toSnapshot(tab);
    return null;
  }

  /** Show the text of the page without the page around it, or the page again. */
  public async toggleReader(tabId: string): Promise<IpcResult<TabSnapshot>> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }
    if (tab.reader) {
      this.closeReader(tab);
      tab.view.focus();
      this.emitStateChange();
      return { ok: true, data: this.toSnapshot(tab) };
    }
    const unreadable = (message: string): IpcResult<TabSnapshot> => ({
      ok: false,
      error: { code: 'NOT_READABLE', message },
    });
    if (!this.createReader || tab.loadError || tab.deferred || tab.view.webContents.isDestroyed())
      return unreadable('Okuma modu için önce bir web sayfası aç.');
    if (tab.reading) return { ok: true, data: this.toSnapshot(tab) };

    const { url } = tab;
    // The user may close the tab or go to another page while the text is prepared.
    const isCurrent = (): boolean => this.tabs.get(tabId) === tab && samePage(tab.url, url);
    tab.reading = true;
    let view: ReaderViewAdapter | null = null;
    try {
      const article = parseArticle(await tab.view.readArticle());
      if (!isCurrent()) return { ok: true, data: this.toSnapshot(tab) };
      if (!article)
        return unreadable(
          tab.isLoading
            ? 'Sayfa henüz yükleniyor. Yazı görününce yeniden dene.'
            : 'Bu sayfada okuma moduna uygun bir yazı bulunamadı.',
        );
      const style = this.readerStyle;
      view = this.createReader();
      this.host.addChildView(view);
      view.setVisible(false);
      await view.show(article, url, style);
      if (!isCurrent()) return { ok: true, data: this.toSnapshot(tab) };
      const disposeListeners = this.attachReaderListeners(tab, view);
      tab.reader = { view, url, minutes: article.minutes, disposeListeners };
      tab.find = null;
      tab.findText = '';
      // Other tabs may have changed the look while this one was loading.
      if (style !== this.readerStyle) view.setStyle(this.readerStyle);
      this.emitStateChange();
      if (this.isShown(tab)) view.focus();
      view = null;
      return { ok: true, data: this.toSnapshot(tab) };
    } catch (error) {
      logger.warn('Could not open reading mode', { reason: sanitizeErrorMessage(error) });
      return unreadable('Sayfa yanıt vermediği için okuma modu açılamadı. Birazdan yeniden dene.');
    } finally {
      tab.reading = false;
      if (view) {
        this.host.removeChildView(view);
        view.destroy();
      }
    }
  }

  /** One look for all articles. */
  public setReaderStyle(style: ReaderStyle): IpcResult<ReaderStyle> {
    this.readerStyle = style;
    for (const tab of this.tabs.values()) tab.reader?.view.setStyle(style);
    this.onReaderStyle?.(style);
    this.emitStateChange();
    return { ok: true, data: style };
  }

  private closeReader(tab: ManagedTab): void {
    const { reader } = tab;
    if (!reader) return;
    tab.reader = null;
    tab.find = null;
    tab.findText = '';
    reader.disposeListeners();
    this.host.removeChildView(reader.view);
    reader.view.destroy();
  }

  private attachReaderListeners(tab: ManagedTab, view: ReaderViewAdapter): () => void {
    const wc = view.webContents;
    const detachPolicy = attachTabNavigationPolicy(wc as unknown as WebContents, {
      onOpenInNewTab: (url, background) => {
        if (!this.disposed) this.createTab(url, { background });
      },
    });
    // The reading view never leaves its article; links open in the page of the tab.
    const onWillNavigate = (event: unknown, url: unknown): void => {
      (event as { preventDefault(): void }).preventDefault();
      if (typeof url !== 'string' || !isAllowedNavigationUrl(url)) return;
      // Navigating destroys this view, so leave its event first.
      setImmediate(() => {
        if (this.tabs.get(tab.id) === tab) this.navigate(tab.id, url);
      });
    };
    const onGone = (): void => {
      setImmediate(() => {
        if (tab.reader?.view !== view) return;
        this.closeReader(tab);
        this.emitStateChange();
      });
    };
    const onFound = this.findListener(tab);
    const onHover = this.hoverListener(tab);
    wc.on('will-navigate', onWillNavigate);
    wc.on('render-process-gone', onGone);
    wc.on('found-in-page', onFound);
    wc.on('update-target-url', onHover);
    return () => {
      detachPolicy();
      wc.removeListener('will-navigate', onWillNavigate);
      wc.removeListener('render-process-gone', onGone);
      wc.removeListener('found-in-page', onFound);
      wc.removeListener('update-target-url', onHover);
    };
  }

  private hoverListener(tab: ManagedTab): (_event: unknown, url: unknown) => void {
    return (_event, url) => {
      if (tab.id !== this.activeTabId || this.contextMode || typeof url !== 'string') return;
      this.onLinkHover?.(url.slice(0, MAX_HOVER_LENGTH));
    };
  }

  private findListener(tab: ManagedTab): (_event: unknown, result: unknown) => void {
    return (_event, result) => {
      if (!this.tabs.has(tab.id) || !tab.findText) return;
      const { activeMatchOrdinal, matches } = result as Record<string, unknown>;
      if (typeof activeMatchOrdinal !== 'number' || typeof matches !== 'number') return;
      tab.find = { active: activeMatchOrdinal, total: matches };
      this.emitStateChange();
    };
  }

  /**
   * Zoom the visible page; in the reading mode this is the text size.
   * The research view has its own zoom, so nothing happens there.
   */
  public zoom(direction: 1 | -1 | 0): void {
    const tab = this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;
    if (tab?.reader && !this.contextMode) {
      this.setReaderStyle(resizeReader(this.readerStyle, direction));
      return;
    }
    const contents = tab?.view.webContents;
    if (!contents || this.contextMode || contents.isDestroyed()) return;
    const level = direction ? contents.getZoomLevel() + direction * ZOOM_STEP : 0;
    contents.setZoomLevel(Math.max(MIN_ZOOM_LEVEL, Math.min(MAX_ZOOM_LEVEL, level)));
    this.emitStateChange();
  }

  public resetZoom(tabId: string): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.setZoomLevel(0);
    this.emitStateChange();
    return { ok: true, data: this.toSnapshot(tab) };
  }

  /** Search inside a page; an empty text ends the search. */
  public find(tabId: string, text: string, forward: boolean): IpcResult<TabSnapshot> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      return {
        ok: false,
        error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' },
      };
    }
    const { webContents } = (tab.reader ?? tab).view;
    if (!webContents.isDestroyed()) {
      if (text) {
        // Electron's "findNext" means "start a new search session".
        webContents.findInPage(text, { forward, findNext: text !== tab.findText });
      } else {
        webContents.stopFindInPage('clearSelection');
        tab.find = null;
        this.emitStateChange();
      }
      tab.findText = text;
    }
    return { ok: true, data: this.toSnapshot(tab) };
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

    this.closeReader(tab);
    tab.loadError = null;
    tab.deferred = false;
    tab.url = withoutPassage(validated.url);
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
      this.closeReader(tab);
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
      this.closeReader(tab);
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
      this.closeReader(tab);
      tab.loadError = null;
      tab.isLoading = true;
      tab.view.webContents.reload();
      this.emitStateChange();
    }
    return { ok: true, data: this.toSnapshot(tab) };
  }

  /** Replace the process of a frozen page; a plain reload would wait for it. */
  public restartPage(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.view.webContents.isDestroyed()) return;
    // The page is loaded again once its old process is really gone.
    tab.restarting = tab.view.killPage();
    if (!tab.restarting) this.reload(tabId);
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
      onOpenInNewTab: (popupUrl, background) => {
        if (!this.disposed) {
          this.createTab(popupUrl, { background });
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
        if (new URL(url).origin !== new URL(tab.url).origin) tab.icon = tab.iconUrl = null;
        tab.url = withoutPassage(url);
      }
      tab.loadError = null;
      // News pages load themselves again now and then; that must not end the reading.
      if (tab.reader && !samePage(tab.reader.url, tab.url)) this.closeReader(tab);
      if (!tab.reader) {
        tab.find = null;
        tab.findText = '';
      }
      this.refreshNavigationFlags(tab);
      this.emitStateChange();
    };

    const onFavicon = (_event: unknown, icons: unknown): void => {
      const { loadIcon } = this;
      const urls = (Array.isArray(icons) ? icons : [])
        .filter((icon): icon is string => typeof icon === 'string')
        .slice(0, 4);
      const wanted = urls.join(' ');
      if (!loadIcon || !wanted || wanted === tab.iconUrl) return;
      tab.iconUrl = wanted;
      void (async () => {
        let icon: string | null = null;
        // Sites list several sizes; take the first one that is small enough.
        for (const url of urls) icon ??= await loadIcon(url);
        if (!this.tabs.has(tab.id) || tab.iconUrl !== wanted || tab.icon === icon) return;
        tab.icon = icon;
        this.emitStateChange();
      })();
    };

    const onAudioStateChanged = (event: unknown): void => {
      if (!this.tabs.has(tab.id)) return;
      tab.audible = (event as { audible?: unknown } | null)?.audible === true;
      this.emitStateChange();
    };

    const onTargetUrl = this.hoverListener(tab);

    const onHang = (): void => {
      if (this.isShown(tab)) this.onUnresponsive?.(tab.id, tab.title);
    };
    const onRecover = (): void => this.onResponsive?.(tab.id);

    const onEnterFullscreen = (): void => {
      // Only the page the user is looking at may cover the toolbar.
      if (tab.id !== this.activeTabId || this.contextMode) {
        tab.view.exitFullscreen();
        return;
      }
      this.fullscreenTabId = tab.id;
      this.onPageFullscreen?.(true);
      this.updateLayout();
    };

    const onLeaveFullscreen = (): void => {
      if (this.fullscreenTabId === tab.id) this.endFullscreen();
    };

    const onFoundInPage = this.findListener(tab);

    const onDidNavigateInPage = (_event: unknown, url: unknown, isMainFrame: unknown): void => {
      if (!this.tabs.has(tab.id) || isMainFrame === false) {
        return;
      }
      if (typeof url === 'string' && isAllowedNavigationUrl(url)) {
        tab.url = withoutPassage(url);
      }
      if (tab.reader && !samePage(tab.reader.url, tab.url)) this.closeReader(tab);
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
      // Show and retry the address that failed, not the page the user came from.
      if (typeof validatedURL === 'string' && isAllowedNavigationUrl(validatedURL))
        tab.url = withoutPassage(validatedURL);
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
      if (tab.restarting) {
        tab.restarting = false;
        this.reload(tab.id);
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
    wc.on('page-favicon-updated', onFavicon);
    wc.on('audio-state-changed', onAudioStateChanged);
    wc.on('update-target-url', onTargetUrl);
    wc.on('unresponsive', onHang);
    wc.on('responsive', onRecover);
    wc.on('enter-html-full-screen', onEnterFullscreen);
    wc.on('leave-html-full-screen', onLeaveFullscreen);
    wc.on('found-in-page', onFoundInPage);
    wc.on('did-fail-load', onDidFailLoad);
    wc.on('render-process-gone', onRenderProcessGone);

    return () => {
      detachPolicy();
      wc.removeListener('did-start-loading', onStartLoading);
      wc.removeListener('did-stop-loading', onStopLoading);
      wc.removeListener('page-title-updated', onTitleUpdated);
      wc.removeListener('did-navigate', onDidNavigate);
      wc.removeListener('did-navigate-in-page', onDidNavigateInPage);
      wc.removeListener('page-favicon-updated', onFavicon);
      wc.removeListener('audio-state-changed', onAudioStateChanged);
      this.onResponsive?.(tab.id);
      wc.removeListener('unresponsive', onHang);
      wc.removeListener('responsive', onRecover);
      wc.removeListener('update-target-url', onTargetUrl);
      wc.removeListener('enter-html-full-screen', onEnterFullscreen);
      wc.removeListener('leave-html-full-screen', onLeaveFullscreen);
      wc.removeListener('found-in-page', onFoundInPage);
      wc.removeListener('did-fail-load', onDidFailLoad);
      wc.removeListener('render-process-gone', onRenderProcessGone);
    };
  }

  private endFullscreen(): void {
    if (this.fullscreenTabId === null) return;
    const view = this.tabs.get(this.fullscreenTabId)?.view;
    this.fullscreenTabId = null;
    if (view && !view.webContents.isDestroyed()) view.exitFullscreen();
    this.onPageFullscreen?.(false);
    this.updateLayout();
  }

  private loadDeferred(tab: ManagedTab): void {
    if (!tab.deferred) return;
    tab.deferred = false;
    tab.isLoading = true;
    this.loadUrlIntoTab(tab, tab.url);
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
    this.closeReader(tab);
    tab.disposeListeners();
    this.host.removeChildView(tab.view);
    tab.view.destroy();
  }

  private syncViewsVisibilityAndBounds(): void {
    if (this.fullscreenTabId && (this.fullscreenTabId !== this.activeTabId || this.contextMode))
      this.endFullscreen();
    const [contentWidth, contentHeight] = this.host.getContentSize();
    const top = this.fullscreenTabId ? 0 : this.chromeHeight;
    const activeBounds: Rectangle = {
      x: 0,
      y: top,
      width: Math.max(0, contentWidth),
      height: Math.max(0, contentHeight - top),
    };
    const hiddenBounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 };

    // The UI keeps the left half and draws a strip above the page.
    const left = Math.floor(contentWidth / 2);
    const besideBounds: Rectangle = {
      x: left,
      y: this.chromeHeight + BESIDE_HEADER_HEIGHT,
      width: Math.max(0, contentWidth - left),
      height: Math.max(0, contentHeight - this.chromeHeight - BESIDE_HEADER_HEIGHT),
    };
    for (const tab of this.tabs.values()) {
      // The UI shows its own explanation in place of a page that failed to load.
      const shown = this.isShown(tab) && !tab.loadError ? (tab.reader ?? tab).view : null;
      for (const view of [tab.view, tab.reader?.view]) {
        if (!view) continue;
        if (view === shown) {
          view.setBounds(this.contextMode ? besideBounds : activeBounds);
          view.setVisible(true);
        } else {
          view.setVisible(false);
          view.setBounds(hiddenBounds);
        }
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
      find: tab.find,
      icon: tab.icon,
      audible: tab.audible,
      muted: !tab.view.webContents.isDestroyed() && tab.view.webContents.isAudioMuted(),
      reader: tab.reader ? { minutes: tab.reader.minutes, style: this.readerStyle } : null,
      zoom:
        tab.reader || tab.view.webContents.isDestroyed()
          ? 100
          : Math.round(100 * ZOOM_BASE ** tab.view.webContents.getZoomLevel()),
    };
  }

  private emitStateChange(): void {
    this.updateLayout();
    this.onStateChange?.(this.getState());
  }
}
