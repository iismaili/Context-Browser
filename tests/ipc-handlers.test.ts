import { EventEmitter } from 'node:events';
import type { IpcMainInvokeEvent, Rectangle } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import {
  TabManager,
  type TabHostAdapter,
  type TabViewAdapter,
  type TabWebContentsAdapter,
} from '../src/main/browser/tab-manager';
import { IPC_INVOKE_CHANNELS } from '../src/main/ipc/channels';
import { registerIpcHandlers, type IpcMainLike } from '../src/main/ipc/handlers';

class StubWebContents extends EventEmitter implements TabWebContentsAdapter {
  public currentUrl = '';
  public destroyed = false;
  public loadURL = vi.fn((url: string) => {
    this.currentUrl = url;
    return Promise.resolve();
  });
  public reload = vi.fn();
  public close = vi.fn(() => {
    this.destroyed = true;
  });
  public navigationHistory = {
    canGoBack: vi.fn(() => false),
    canGoForward: vi.fn(() => false),
    goBack: vi.fn(),
    goForward: vi.fn(),
  };

  public setWindowOpenHandler(): void {}
  public getURL(): string {
    return this.currentUrl;
  }
  public getTitle(): string {
    return 'Stub';
  }
  public isDestroyed(): boolean {
    return this.destroyed;
  }
}

function createTestEnvironment() {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
  const fakeIpcMain: IpcMainLike = {
    handle(channel, listener) {
      handlers.set(channel, listener);
    },
    removeHandler(channel) {
      handlers.delete(channel);
    },
  };

  const host: TabHostAdapter = {
    getContentSize: () => [1280, 800],
    addChildView: vi.fn(),
    removeChildView: vi.fn(),
  };

  const tabManager = new TabManager({
    host,
    createView: (): TabViewAdapter => {
      const wc = new StubWebContents();
      return {
        webContents: wc,
        setBounds: (_b: Rectangle) => {},
        setVisible: () => {},
        destroy: () => wc.close(),
      };
    },
  });

  const allowedRendererUrl = 'file:///app/dist/renderer/index.html';
  const expectedSenderId = 10;
  const dispose = registerIpcHandlers(fakeIpcMain, tabManager, {
    expectedSenderId,
    allowedRendererUrl,
  });

  const trustedEvent = {
    sender: { id: expectedSenderId },
    senderFrame: { url: allowedRendererUrl },
  } as unknown as IpcMainInvokeEvent;

  return { handlers, tabManager, trustedEvent, allowedRendererUrl, dispose };
}

describe('registerIpcHandlers', () => {
  it('registers every allowlisted invoke channel and cleans them up on dispose', () => {
    const { handlers, dispose } = createTestEnvironment();
    for (const channel of Object.values(IPC_INVOKE_CHANNELS)) {
      expect(handlers.has(channel)).toBe(true);
    }

    dispose();
    expect(handlers.size).toBe(0);
  });

  it('rejects calls from untrusted sender IDs or non-allowlisted frames', () => {
    const { handlers, allowedRendererUrl } = createTestEnvironment();
    const createHandler = handlers.get(IPC_INVOKE_CHANNELS.TABS_CREATE)!;

    const wrongSenderIdEvent = {
      sender: { id: 999 },
      senderFrame: { url: allowedRendererUrl },
    } as unknown as IpcMainInvokeEvent;

    expect(createHandler(wrongSenderIdEvent, {})).toEqual({
      ok: false,
      error: {
        code: 'UNAUTHORIZED_SENDER',
        message: 'Yetkisiz IPC isteği reddedildi.',
      },
    });

    const remoteFrameEvent = {
      sender: { id: 10 },
      senderFrame: { url: 'https://malicious.example/' },
    } as unknown as IpcMainInvokeEvent;

    expect(createHandler(remoteFrameEvent, {})).toEqual({
      ok: false,
      error: {
        code: 'UNAUTHORIZED_SENDER',
        message: 'Yetkisiz IPC isteği reddedildi.',
      },
    });
  });

  it('validates IPC arguments and blocks dangerous URLs on navigate', () => {
    const { handlers, trustedEvent } = createTestEnvironment();
    const createHandler = handlers.get(IPC_INVOKE_CHANNELS.TABS_CREATE)!;
    const navigateHandler = handlers.get(IPC_INVOKE_CHANNELS.TABS_NAVIGATE)!;

    const created = createHandler(trustedEvent, { url: 'https://example.com' }) as {
      ok: true;
      data: { id: string };
    };
    expect(created.ok).toBe(true);

    expect(
      navigateHandler(trustedEvent, { tabId: 'invalid-id', url: 'https://example.com' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });

    expect(
      navigateHandler(trustedEvent, { tabId: created.data.id, url: 'javascript:alert(1)' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'INVALID_URL' },
    });
  });
});
