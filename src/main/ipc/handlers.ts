import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import type { IpcResult } from '../../shared/ipc-contracts';
import { createLogger, sanitizeErrorMessage, sanitizeUrlForLog } from '../../shared/logger';
import {
  validateChromeHeightPayload,
  validateCreateTabPayload,
  validateNavigatePayload,
  validateReorderPayload,
  validateTabIdPayload,
} from '../../shared/validation';
import type { TabManager } from '../browser/tab-manager';
import { isAllowedRendererUrl } from '../browser/url';
import { IPC_INVOKE_CHANNELS } from './channels';

const logger = createLogger('ipc-handlers');

export interface SenderVerificationContext {
  expectedSenderId: number;
  allowedRendererUrl: string;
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
): () => void {
  const registeredChannels: string[] = [];

  const register = <T>(channel: string, handler: (payload: unknown) => IpcResult<T>): void => {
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
        return handler(payload);
      } catch (error: unknown) {
        logger.error('Unhandled error in IPC handler', {
          channel,
          reason: sanitizeErrorMessage(error),
        });
        return internalError<T>();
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

  register(IPC_INVOKE_CHANNELS.LAYOUT_SET_CHROME_HEIGHT, (payload) => {
    const validated = validateChromeHeightPayload(payload);
    if (!validated.ok) {
      return invalidArgError(validated.message);
    }
    return tabManager.setChromeHeight(validated.value.height);
  });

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
