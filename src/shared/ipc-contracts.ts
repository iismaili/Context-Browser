import type { ContextIntegrationApi } from './context-ipc';
import type { ReaderStyle } from './reader';

export const IPC_INVOKE_CHANNELS = {
  TABS_CREATE: 'tabs:create',
  TABS_CLOSE: 'tabs:close',
  TABS_ACTIVATE: 'tabs:activate',
  TABS_REORDER: 'tabs:reorder',
  TABS_GET_ALL: 'tabs:getAll',
  TABS_NAVIGATE: 'tabs:navigate',
  TABS_GO_BACK: 'tabs:goBack',
  TABS_GO_FORWARD: 'tabs:goForward',
  TABS_RELOAD: 'tabs:reload',
  TABS_FIND: 'tabs:find',
  TABS_TOGGLE_MUTE: 'tabs:toggleMute',
  TABS_RESET_ZOOM: 'tabs:resetZoom',
  TABS_SHOW_MENU: 'tabs:showMenu',
  TABS_TOGGLE_READER: 'tabs:toggleReader',
  READER_SET_STYLE: 'reader:setStyle',
  DOWNLOADS_ACT: 'downloads:act',
  SITE_DATA_CLEAR: 'siteData:clear',
  REPORT_SAVE: 'report:save',
  REPORT_SAVE_IMAGE: 'report:saveImage',
  BOOKMARKS_LIST: 'bookmarks:list',
  BOOKMARKS_TOGGLE: 'bookmarks:toggle',
  BOOKMARKS_REMOVE: 'bookmarks:remove',
  LAYOUT_SET_CHROME_HEIGHT: 'layout:setChromeHeight',
  LAYOUT_SET_CONTEXT_MODE: 'layout:setContextMode',
  LAYOUT_OPEN_BESIDE: 'layout:openBeside',
  LAYOUT_CLOSE_BESIDE: 'layout:closeBeside',
} as const;

export const IPC_EVENT_CHANNELS = {
  TABS_UPDATED: 'tabs:updated',
  DOWNLOADS_UPDATED: 'downloads:updated',
  SEARCH_REQUESTED: 'app:searchRequested',
  LINK_HOVERED: 'tabs:linkHovered',
  NOTEBOOK_CLIPPED: 'notebook:clipped',
} as const;

export type IpcInvokeChannel = (typeof IPC_INVOKE_CHANNELS)[keyof typeof IPC_INVOKE_CHANNELS];
export type IpcEventChannel = (typeof IPC_EVENT_CHANNELS)[keyof typeof IPC_EVENT_CHANNELS];

export const ALLOWED_INVOKE_CHANNELS: ReadonlySet<string> = new Set<string>(
  Object.values(IPC_INVOKE_CHANNELS),
);

export const ALLOWED_EVENT_CHANNELS: ReadonlySet<string> = new Set<string>(
  Object.values(IPC_EVENT_CHANNELS),
);

export interface TabSnapshot {
  id: string;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  loadError: string | null;
  /** Matches of the running in-page search. */
  find?: { active: number; total: number } | null;
  /** Site icon as an image data URL. */
  icon?: string | null;
  /** The page is playing sound; stays true while muted. */
  audible?: boolean;
  muted?: boolean;
  /** Page zoom in percent; 100 is the normal size. */
  zoom?: number;
  /** Set while the page is shown in the reading mode. */
  reader?: { minutes: number; style: ReaderStyle } | null;
}

export interface TabsStateSnapshot {
  tabs: TabSnapshot[];
  activeTabId: string | null;
  /** Tab whose page belongs next to the active research, if any. */
  besideTabId?: string | null;
}

/** Height of the strip the UI draws above a page shown beside the graph. */
export const BESIDE_HEADER_HEIGHT = 40;

export type IpcErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_URL'
  | 'UNAUTHORIZED_SENDER'
  | 'TAB_NOT_FOUND'
  | 'TAB_LIMIT_REACHED'
  | 'NAVIGATION_FAILED'
  | 'NOT_READABLE'
  | 'INTERNAL_ERROR';

export interface IpcError {
  code: IpcErrorCode;
  message: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };

export interface CreateTabRequest {
  url?: string;
}

export interface TabIdRequest {
  tabId: string;
}

export interface NavigateTabRequest {
  tabId: string;
  url: string;
}

export interface FindInTabRequest {
  tabId: string;
  text: string;
  forward: boolean;
}

export interface ReorderTabRequest {
  tabId: string;
  toIndex: number;
}

export interface SetChromeHeightRequest {
  height: number;
}

export interface BrowserTabsApi {
  create(url?: string): Promise<IpcResult<TabSnapshot>>;
  close(tabId: string): Promise<IpcResult<TabsStateSnapshot>>;
  activate(tabId: string): Promise<IpcResult<TabsStateSnapshot>>;
  reorder(tabId: string, toIndex: number): Promise<IpcResult<TabsStateSnapshot>>;
  getAll(): Promise<IpcResult<TabsStateSnapshot>>;
  navigate(tabId: string, url: string): Promise<IpcResult<TabSnapshot>>;
  goBack(tabId: string): Promise<IpcResult<TabSnapshot>>;
  goForward(tabId: string): Promise<IpcResult<TabSnapshot>>;
  reload(tabId: string): Promise<IpcResult<TabSnapshot>>;
  find(tabId: string, text: string, forward: boolean): Promise<IpcResult<TabSnapshot>>;
  toggleMute(tabId: string): Promise<IpcResult<TabSnapshot>>;
  resetZoom(tabId: string): Promise<IpcResult<TabSnapshot>>;
  /** Show only the text of the page, or the page again. */
  toggleReader(tabId: string): Promise<IpcResult<TabSnapshot>>;
  setReaderStyle(style: ReaderStyle): Promise<IpcResult<ReaderStyle>>;
  /** Address of the link under the pointer in the visible page; empty when there is none. */
  onLinkHovered(callback: (url: string) => void): () => void;
  /** Open the native right-click menu of a tab. */
  showMenu(tabId: string): Promise<IpcResult<null>>;
  onUpdated(callback: (state: TabsStateSnapshot) => void): () => void;
  /** Remove cookies, sign-ins and storage of all websites. */
  clearSiteData(): Promise<IpcResult<null>>;
  /** The user picked "search" for selected page text. */
  onSearchRequested(callback: (query: string) => void): () => void;
}

export interface Bookmark {
  url: string;
  title: string;
}

/** Every call returns the full list after the change. */
export interface BookmarksApi {
  list(): Promise<IpcResult<readonly Bookmark[]>>;
  /** Add the page of a tab, or remove it when it is already saved. */
  toggle(tabId: string): Promise<IpcResult<readonly Bookmark[]>>;
  remove(url: string): Promise<IpcResult<readonly Bookmark[]>>;
}

export interface DownloadSnapshot {
  id: string;
  name: string;
  state: 'progressing' | 'completed' | 'failed';
  received: number;
  /** 0 when the server does not tell the size. */
  total: number;
}

export type DownloadAction = 'cancel' | 'dismiss' | 'reveal';

export interface DownloadActionRequest {
  id: string;
  action: DownloadAction;
}

export interface DownloadsApi {
  act(id: string, action: DownloadAction): Promise<IpcResult<null>>;
  onUpdated(callback: (downloads: DownloadSnapshot[]) => void): () => void;
}

export interface SaveReportRequest {
  query: string;
  html: string;
}

export interface SaveImageRequest {
  query: string;
  png: Uint8Array;
}

export interface ReportApi {
  saveImage(request: SaveImageRequest): Promise<IpcResult<{ fileName: string | null }>>;
  /** The user picks the place; fileName is null when they cancel. */
  save(request: SaveReportRequest): Promise<IpcResult<{ fileName: string | null }>>;
}

export interface BrowserLayoutApi {
  setContextMode?(enabled: boolean): Promise<IpcResult<{ enabled: boolean }>>;
  /** Show a web page to the right of the active tab's research. */
  openBeside(url: string): Promise<IpcResult<TabsStateSnapshot>>;
  /** Show the research alone again; the page stays open as a tab. */
  closeBeside(): Promise<IpcResult<TabsStateSnapshot>>;
  setChromeHeight(height: number): Promise<IpcResult<{ height: number }>>;
}

export interface ContextBrowserApi extends Partial<ContextIntegrationApi> {
  tabs: BrowserTabsApi;
  layout: BrowserLayoutApi;
  bookmarks: BookmarksApi;
  report: ReportApi;
  downloads: DownloadsApi;
}

declare global {
  interface Window {
    contextBrowser: ContextBrowserApi;
  }
}
