import type { IpcRenderer, IpcRendererEvent } from 'electron';
import { IPC_EVENT_CHANNELS, IPC_INVOKE_CHANNELS } from '../shared/ipc-contracts';
import type {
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

    onUpdated(callback: (state: TabsStateSnapshot) => void): () => void {
      if (typeof callback !== 'function') {
        return () => {};
      }

      const listener = (_event: IpcRendererEvent, payload: unknown): void => {
        if (isValidTabsStateSnapshot(payload)) {
          callback(payload);
        }
      };

      ipc.on(IPC_EVENT_CHANNELS.TABS_UPDATED, listener);

      let unsubscribed = false;
      return () => {
        if (!unsubscribed) {
          unsubscribed = true;
          ipc.removeListener(IPC_EVENT_CHANNELS.TABS_UPDATED, listener);
        }
      };
    },
  });

  const layoutApi = Object.freeze({
    setChromeHeight(height: number): Promise<IpcResult<{ height: number }>> {
      return ipc.invoke(IPC_INVOKE_CHANNELS.LAYOUT_SET_CHROME_HEIGHT, { height }) as Promise<
        IpcResult<{ height: number }>
      >;
    },
  });

  return Object.freeze({
    tabs: tabsApi,
    layout: layoutApi,
  });
}
