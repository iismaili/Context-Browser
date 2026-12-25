import type { ContextIntegrationApi } from './context-ipc';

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
  LAYOUT_SET_CHROME_HEIGHT: 'layout:setChromeHeight',
  LAYOUT_SET_CONTEXT_MODE: 'layout:setContextMode',
} as const;

export const IPC_EVENT_CHANNELS = {
  TABS_UPDATED: 'tabs:updated',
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
}

export interface TabsStateSnapshot {
  tabs: TabSnapshot[];
  activeTabId: string | null;
}

export type IpcErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_URL'
  | 'UNAUTHORIZED_SENDER'
  | 'TAB_NOT_FOUND'
  | 'TAB_LIMIT_REACHED'
  | 'NAVIGATION_FAILED'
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
  onUpdated(callback: (state: TabsStateSnapshot) => void): () => void;
}

export interface BrowserLayoutApi {
  setContextMode?(enabled: boolean): Promise<IpcResult<{ enabled: boolean }>>;
  setChromeHeight(height: number): Promise<IpcResult<{ height: number }>>;
}

export interface ContextBrowserApi extends Partial<ContextIntegrationApi> {
  tabs: BrowserTabsApi;
  layout: BrowserLayoutApi;
}

declare global {
  interface Window {
    contextBrowser: ContextBrowserApi;
  }
}
