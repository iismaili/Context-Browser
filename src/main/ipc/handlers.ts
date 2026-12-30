import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import type { IpcResult } from '../../shared/ipc-contracts';
import { createLogger, sanitizeErrorMessage, sanitizeUrlForLog } from '../../shared/logger';
import { parseReaderStyle } from '../../shared/reader';
import {
  validateBookmarkUrlPayload,
  validateChromeHeightPayload,
  validateCreateTabPayload,
  validateDownloadPayload,
  validateFindPayload,
  validateNavigatePayload,
  validateReorderPayload,
  validateImagePayload,
  validateReportPayload,
  validateTabIdPayload,
} from '../../shared/validation';
import type { BookmarkStore } from '../browser/session-store';
import type { DownloadTracker } from '../browser/downloads';
import type { TabManager } from '../browser/tab-manager';
import { isAllowedRendererUrl } from '../browser/url';
import { IPC_INVOKE_CHANNELS } from './channels';

const logger = createLogger('ipc-handlers');

export interface SenderVerificationContext {
  expectedSenderId: number;
  allowedRendererUrl: string;
}

export interface BrowserServices {
  clearSiteData(): Promise<void>;
  /** Resolves to the chosen file name, or null when the user cancels. */
  saveReport(query: string, html: string): Promise<string | null>;
  saveImage(query: string, png: Uint8Array): Promise<string | null>;
  showTabMenu(tabId: string): void;
  downloads: Pick<DownloadTracker, 'act'>;
  bookmarks: Pick<BookmarkStore, 'list' | 'toggle' | 'remove'>;
}

export interface IpcMainLike {
  handle(
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ): void;
  removeHandler(channel: string): void;
}

export function isAuthorizedSender(
  event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>,
  context: SenderVerificationContext,
): boolean {
  if (!event.sender || event.sender.id !== context.expectedSenderId) {
    return false;
  }

  const frame = event.senderFrame;
  if (!frame || frame.parent || typeof frame.url !== 'string') {
    return false;
  }

  return isAllowedRendererUrl(frame.url, context.allowedRendererUrl);
}

function unauthorizedError<T>(): IpcResult<T> {
  return {
    ok: false,
    error: {
      code: 'UNAUTHORIZED_SENDER',
      message: 'Yetkisiz IPC isteği reddedildi.',
    },
  };
}

function invalidArgError<T>(message: string): IpcResult<T> {
  return {
    ok: false,
    error: {
      code: 'INVALID_ARGUMENT',
      message,
    },
  };
}

function internalError<T>(): IpcResult<T> {
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'İstek işlenirken beklenmeyen bir hata oluştu.',
    },
  };
}

export function registerIpcHandlers(
  ipcMainInstance: IpcMainLike | IpcMain,
  tabManager: TabManager,
  senderContext: SenderVerificationContext,
  services: BrowserServices,
): () => void {
  const registeredChannels: string[] = [];

  const register = <T>(
    channel: string,
    handler: (payload: unknown) => IpcResult<T> | Promise<IpcResult<T>>,
  ): void => {
    const fail = (error: unknown): IpcResult<T> => {
      logger.error('Unhandled error in IPC handler', {
        channel,
        reason: sanitizeErrorMessage(error),
      });
      return internalError<T>();
    };
    registeredChannels.push(channel);
    ipcMainInstance.handle(channel, (event: IpcMainInvokeEvent, payload?: unknown) => {
      if (!isAuthorizedSender(event, senderContext)) {
        logger.warn('Rejected unauthorized IPC call', {
          channel,
          senderId: event.sender?.id ?? -1,
          frameUrl: event.senderFrame?.url ? sanitizeUrlForLog(event.senderFrame.url) : '<missing>',
        });
        return unauthorizedError<T>();
      }

      try {
        const result = handler(payload);
        return result instanceof Promise ? result.catch(fail) : result;
      } catch (error: unknown) {
        return fail(error);
      }
    });
  };

  register(IPC_INVOKE_CHANNELS.TABS_CREATE, (payload) => {
    const validated = validateCreateTabPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.createTab(validated.value.url);
  });

  register(IPC_INVOKE_CHANNELS.TABS_CLOSE, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.closeTab(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_ACTIVATE, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.activateTab(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_REORDER, (payload) => {
    const validated = validateReorderPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.reorderTab(validated.value.tabId, validated.value.toIndex);
  });

  register(IPC_INVOKE_CHANNELS.TABS_GET_ALL, () => {
    return { ok: true, data: tabManager.getState() };
  });

  register(IPC_INVOKE_CHANNELS.TABS_NAVIGATE, (payload) => {
    const validated = validateNavigatePayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.navigate(validated.value.tabId, validated.value.url);
  });

  register(IPC_INVOKE_CHANNELS.TABS_GO_BACK, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.goBack(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_GO_FORWARD, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.goForward(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_RELOAD, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.reload(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_FIND, (payload) => {
    const validated = validateFindPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    const { tabId, text, forward } = validated.value;
    return tabManager.find(tabId, text, forward);
  });

  register(IPC_INVOKE_CHANNELS.TABS_TOGGLE_MUTE, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.toggleMute(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_RESET_ZOOM, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.resetZoom(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.TABS_TOGGLE_READER, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.toggleReader(validated.value.tabId);
  });

  register(IPC_INVOKE_CHANNELS.READER_SET_STYLE, (payload) => {
    const style = parseReaderStyle(payload);
    return style ? tabManager.setReaderStyle(style) : invalidArgError('Geçersiz okuma ayarı.');
  });

  register(IPC_INVOKE_CHANNELS.TABS_SHOW_MENU, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    services.showTabMenu(validated.value.tabId);
    return { ok: true, data: null };
  });

  register(IPC_INVOKE_CHANNELS.DOWNLOADS_ACT, (payload) => {
    const validated = validateDownloadPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    const { id, action } = validated.value;
    return services.downloads.act(id, action)
      ? { ok: true, data: null }
      : invalidArgError('İndirme bulunamadı.');
  });

  let savingReport = false;
  register<{ fileName: string | null }>(IPC_INVOKE_CHANNELS.REPORT_SAVE, async (payload) => {
    const validated = validateReportPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    if (savingReport) return invalidArgError('Kaydetme penceresi zaten açık.');
    savingReport = true;
    try {
      const { query, html } = validated.value;
      return { ok: true, data: { fileName: await services.saveReport(query, html) } };
    } finally {
      savingReport = false;
    }
  });

  register<{ fileName: string | null }>(IPC_INVOKE_CHANNELS.REPORT_SAVE_IMAGE, async (payload) => {
    const validated = validateImagePayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    if (savingReport) return invalidArgError('Kaydetme penceresi zaten açık.');
    savingReport = true;
    try {
      const { query, png } = validated.value;
      return { ok: true, data: { fileName: await services.saveImage(query, png) } };
    } finally {
      savingReport = false;
    }
  });

  register(IPC_INVOKE_CHANNELS.BOOKMARKS_LIST, () => ({
    ok: true,
    data: services.bookmarks.list(),
  }));

  register(IPC_INVOKE_CHANNELS.BOOKMARKS_TOGGLE, (payload) => {
    const validated = validateTabIdPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    const tab = tabManager.getState().tabs.find((item) => item.id === validated.value.tabId);
    if (!tab) {
      return { ok: false, error: { code: 'TAB_NOT_FOUND', message: 'Sekme bulunamadı.' } };
    }
    return { ok: true, data: services.bookmarks.toggle(tab) };
  });

  register(IPC_INVOKE_CHANNELS.BOOKMARKS_REMOVE, (payload) => {
    const validated = validateBookmarkUrlPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return { ok: true, data: services.bookmarks.remove(validated.value.url) };
  });

  register(IPC_INVOKE_CHANNELS.SITE_DATA_CLEAR, async () => {
    await services.clearSiteData();
    return { ok: true, data: null };
  });

  register(IPC_INVOKE_CHANNELS.LAYOUT_SET_CHROME_HEIGHT, (payload) => {
    const validated = validateChromeHeightPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.setChromeHeight(validated.value.height);
  });

  register(IPC_INVOKE_CHANNELS.LAYOUT_OPEN_BESIDE, (payload) => {
    const validated = validateBookmarkUrlPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.openBeside(validated.value.url);
  });

  register(IPC_INVOKE_CHANNELS.LAYOUT_CLOSE_BESIDE, () => tabManager.closeBeside());

  register(IPC_INVOKE_CHANNELS.LAYOUT_SET_CONTEXT_MODE, (payload) => {
    if (typeof payload !== 'boolean') return invalidArgError('Geçersiz çalışma alanı modu.');
    return tabManager.setContextMode(payload);
  });

  return () => {
    for (const channel of registeredChannels) {
      ipcMainInstance.removeHandler(channel);
    }
  };
}
