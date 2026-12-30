import { CONTEXT_CHANNELS, type ContextIntegrationApi } from '../shared/context-ipc';
import type { ContextMap, Outcome } from '../shared/context-contracts';
import type { ReaderStyle } from '../shared/reader';
import type { IpcRenderer, IpcRendererEvent } from 'electron';
import { IPC_EVENT_CHANNELS, IPC_INVOKE_CHANNELS } from '../shared/ipc-contracts';
import type {
  BookmarksApi,
  DownloadsApi,
  DownloadSnapshot,
  ReportApi,
  ContextBrowserApi,
  IpcResult,
  TabSnapshot,
  TabsStateSnapshot,
} from '../shared/ipc-contracts';

function isValidTabsStateSnapshot(value: unknown): value is TabsStateSnapshot {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    Array.isArray(candidate['tabs']) &&
    (candidate['activeTabId'] === null || typeof candidate['activeTabId'] === 'string')
  );
}

function isDownloadList(value: unknown): value is DownloadSnapshot[] {
  return Array.isArray(value);
}

function isQuery(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Forward only validated payloads, never the IPC event itself. */
function subscribe<T>(
  ipc: Pick<IpcRenderer, 'on' | 'removeListener'>,
  channel: string,
  isValid: (value: unknown) => value is T,
  callback: (value: T) => void,
): () => void {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event: IpcRendererEvent, payload: unknown): void => {
    if (isValid(payload)) callback(payload);
  };
  ipc.on(channel, listener);
  let unsubscribed = false;
  return () => {
    if (unsubscribed) return;
    unsubscribed = true;
    ipc.removeListener(channel, listener);
  };
}

/**
 * Builds the narrow, typed browser API exposed to the trusted UI renderer via contextBridge.
 * Never exposes ipcRenderer, raw channel names, or Node.js primitives.
 */
export function createBrowserApi(
  ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>,
): ContextBrowserApi {
  const tabsApi = Object.freeze({
    create(url?: string): Promise<IpcResult<TabSnapshot>> {
      const payload = url === undefined ? {} : { url };
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_CREATE, payload) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    close(tabId: string): Promise<IpcResult<TabsStateSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_CLOSE, { tabId }) as Promise<
        IpcResult<TabsStateSnapshot>
      >;
    },

    activate(tabId: string): Promise<IpcResult<TabsStateSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_ACTIVATE, { tabId }) as Promise<
        IpcResult<TabsStateSnapshot>
      >;
    },

    reorder(tabId: string, toIndex: number): Promise<IpcResult<TabsStateSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_REORDER, { tabId, toIndex }) as Promise<
        IpcResult<TabsStateSnapshot>
      >;
    },

    getAll(): Promise<IpcResult<TabsStateSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_GET_ALL) as Promise<IpcResult<TabsStateSnapshot>>;
    },

    navigate(tabId: string, url: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_NAVIGATE, { tabId, url }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    goBack(tabId: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_GO_BACK, { tabId }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    goForward(tabId: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_GO_FORWARD, { tabId }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    reload(tabId: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_RELOAD, { tabId }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    find(tabId: string, text: string, forward: boolean): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_FIND, { tabId, text, forward }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    toggleMute(tabId: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_TOGGLE_MUTE, { tabId }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    resetZoom(tabId: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_RESET_ZOOM, { tabId }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    toggleReader(tabId: string): Promise<IpcResult<TabSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_TOGGLE_READER, { tabId }) as Promise<
        IpcResult<TabSnapshot>
      >;
    },

    setReaderStyle({ size, theme, font }: ReaderStyle): Promise<IpcResult<ReaderStyle>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.READER_SET_STYLE, { size, theme, font }) as Promise<
        IpcResult<ReaderStyle>
      >;
    },

    showMenu(tabId: string): Promise<IpcResult<null>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.TABS_SHOW_MENU, { tabId }) as Promise<IpcResult<null>>;
    },

    clearSiteData(): Promise<IpcResult<null>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.SITE_DATA_CLEAR) as Promise<IpcResult<null>>;
    },

    onUpdated: (callback: (state: TabsStateSnapshot) => void) =>
      subscribe(ipc, IPC_EVENT_CHANNELS.TABS_UPDATED, isValidTabsStateSnapshot, callback),

    onSearchRequested: (callback: (query: string) => void) =>
      subscribe(ipc, IPC_EVENT_CHANNELS.SEARCH_REQUESTED, isQuery, callback),

    onLinkHovered: (callback: (url: string) => void) =>
      subscribe(
        ipc,
        IPC_EVENT_CHANNELS.LINK_HOVERED,
        (value): value is string => typeof value === 'string' && value.length <= 500,
        callback,
      ),
  });

  const contextApi: ContextIntegrationApi = {
    cache: Object.freeze({
      stats: () =>
        ipc.invoke(CONTEXT_CHANNELS.CACHE_STATS, null) as ReturnType<
          ContextIntegrationApi['cache']['stats']
        >,
      clear: () =>
        ipc.invoke(CONTEXT_CHANNELS.CACHE_CLEAR, null) as ReturnType<
          ContextIntegrationApi['cache']['clear']
        >,
    }),
    search: Object.freeze({
      run: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.RUN, request) as ReturnType<
          ContextIntegrationApi['search']['run']
        >,
      derive: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.DERIVE, request) as ReturnType<
          ContextIntegrationApi['search']['derive']
        >,
      cancel: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.CANCEL, request) as ReturnType<
          ContextIntegrationApi['search']['cancel']
        >,
      answers: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.ANSWERS, request) as ReturnType<
          ContextIntegrationApi['search']['answers']
        >,
      summary: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.SUMMARY, request) as ReturnType<
          ContextIntegrationApi['search']['summary']
        >,
      relevance: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.RELEVANCE, request) as ReturnType<
          ContextIntegrationApi['search']['relevance']
        >,
      compare: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.COMPARE, request) as ReturnType<
          ContextIntegrationApi['search']['compare']
        >,
      ask: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.ASK, request) as ReturnType<
          ContextIntegrationApi['search']['ask']
        >,
    }),
    history: Object.freeze({
      list: () => ipc.invoke(CONTEXT_CHANNELS.HISTORY_LIST, null) as Promise<Outcome<ContextMap[]>>,
      delete: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.HISTORY_DELETE, request) as ReturnType<
          ContextIntegrationApi['history']['delete']
        >,
      crossLinks: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.CROSS_LINKS, request) as ReturnType<
          ContextIntegrationApi['history']['crossLinks']
        >,
    }),
    settings: Object.freeze({
      testConnection: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.TEST_CONNECTION, request) as ReturnType<
          ContextIntegrationApi['settings']['testConnection']
        >,
      answersStatus: () =>
        ipc.invoke(CONTEXT_CHANNELS.ANSWERS_STATUS, null) as ReturnType<
          ContextIntegrationApi['settings']['answersStatus']
        >,
      services: () =>
        ipc.invoke(CONTEXT_CHANNELS.SERVICES_LIST, null) as ReturnType<
          ContextIntegrationApi['settings']['services']
        >,
      restartService: (id) =>
        ipc.invoke(CONTEXT_CHANNELS.SERVICES_RESTART, id) as ReturnType<
          ContextIntegrationApi['settings']['restartService']
        >,
      sites: () =>
        ipc.invoke(CONTEXT_CHANNELS.SITES_LIST, null) as ReturnType<
          ContextIntegrationApi['settings']['sites']
        >,
      setSite: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.SITES_SET, request) as ReturnType<
          ContextIntegrationApi['settings']['setSite']
        >,
    }),
    notebook: Object.freeze({
      list: () =>
        ipc.invoke(CONTEXT_CHANNELS.NOTEBOOK_LIST, null) as ReturnType<
          ContextIntegrationApi['notebook']['list']
        >,
      add: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.NOTEBOOK_ADD, request) as ReturnType<
          ContextIntegrationApi['notebook']['add']
        >,
      setNote: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.NOTEBOOK_NOTE, request) as ReturnType<
          ContextIntegrationApi['notebook']['setNote']
        >,
      remove: (request) =>
        ipc.invoke(CONTEXT_CHANNELS.NOTEBOOK_REMOVE, request) as ReturnType<
          ContextIntegrationApi['notebook']['remove']
        >,
      onClipped: (callback) =>
        subscribe(
          ipc,
          IPC_EVENT_CHANNELS.NOTEBOOK_CLIPPED,
          (value): value is boolean => typeof value === 'boolean',
          callback,
        ),
    }),
  };
  const bookmarksApi: BookmarksApi = Object.freeze({
    list: () => ipc.invoke(IPC_INVOKE_CHANNELS.BOOKMARKS_LIST) as ReturnType<BookmarksApi['list']>,
    toggle: (tabId: string) =>
      ipc.invoke(IPC_INVOKE_CHANNELS.BOOKMARKS_TOGGLE, { tabId }) as ReturnType<
        BookmarksApi['toggle']
      >,
    remove: (url: string) =>
      ipc.invoke(IPC_INVOKE_CHANNELS.BOOKMARKS_REMOVE, { url }) as ReturnType<
        BookmarksApi['remove']
      >,
  });
  const reportApi: ReportApi = Object.freeze({
    saveImage: ({ query, png }: Parameters<ReportApi['saveImage']>[0]) =>
      ipc.invoke(IPC_INVOKE_CHANNELS.REPORT_SAVE_IMAGE, { query, png }) as ReturnType<
        ReportApi['saveImage']
      >,
    save: ({ query, html }: Parameters<ReportApi['save']>[0]) =>
      ipc.invoke(IPC_INVOKE_CHANNELS.REPORT_SAVE, { query, html }) as ReturnType<ReportApi['save']>,
  });
  const downloadsApi: DownloadsApi = Object.freeze({
    act: (id: string, action: Parameters<DownloadsApi['act']>[1]) =>
      ipc.invoke(IPC_INVOKE_CHANNELS.DOWNLOADS_ACT, { id, action }) as ReturnType<
        DownloadsApi['act']
      >,
    onUpdated: (callback: (downloads: DownloadSnapshot[]) => void) =>
      subscribe(ipc, IPC_EVENT_CHANNELS.DOWNLOADS_UPDATED, isDownloadList, callback),
  });
  const layoutApi = Object.freeze({
    setContextMode(enabled: boolean): Promise<IpcResult<{ enabled: boolean }>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.LAYOUT_SET_CONTEXT_MODE, enabled) as Promise<
        IpcResult<{ enabled: boolean }>
      >;
    },
    openBeside(url: string): Promise<IpcResult<TabsStateSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.LAYOUT_OPEN_BESIDE, { url }) as Promise<
        IpcResult<TabsStateSnapshot>
      >;
    },
    closeBeside(): Promise<IpcResult<TabsStateSnapshot>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.LAYOUT_CLOSE_BESIDE) as Promise<
        IpcResult<TabsStateSnapshot>
      >;
    },
    setChromeHeight(height: number): Promise<IpcResult<{ height: number }>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.LAYOUT_SET_CHROME_HEIGHT, { height }) as Promise<
        IpcResult<{ height: number }>
      >;
    },
  });

  return Object.freeze({
    tabs: tabsApi,
    layout: layoutApi,
    bookmarks: bookmarksApi,
    report: reportApi,
    downloads: downloadsApi,
    ...contextApi,
  });
}
