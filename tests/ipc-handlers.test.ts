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
  public findInPage = vi.fn(() => 1);
  public stopFindInPage = vi.fn();
  public getZoomLevel = vi.fn(() => 0);
  public setZoomLevel = vi.fn();
  public muted = false;
  public isAudioMuted = (): boolean => this.muted;
  public setAudioMuted = (muted: boolean): void => {
    this.muted = muted;
  };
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
        exitFullscreen: () => {},
        toPdf: () => Promise.resolve(new Uint8Array()),
        readArticle: () => Promise.resolve(null),
        focus: () => {},
        killPage: () => true,
        destroy: () => wc.close(),
      };
    },
  });

  const allowedRendererUrl = 'file:///app/dist/renderer/index.html';
  const expectedSenderId = 10;
  const clearSiteData = vi.fn(() => Promise.resolve());
  let saved: { url: string; title: string }[] = [];
  const saveImage = vi.fn((_query: string, _png: Uint8Array) =>
    Promise.resolve<string | null>('a.png'),
  );
  const saveReport = vi.fn((_query: string, _html: string) =>
    Promise.resolve<string | null>('a.html'),
  );
  const showTabMenu = vi.fn();
  const act = vi.fn((id: string) => id === 'download_1');
  const bookmarks = {
    list: () => saved,
    toggle: vi.fn((page: { url: string; title: string }) => (saved = [page])),
    remove: vi.fn((url: string) => (saved = saved.filter((item) => item.url !== url))),
  };
  const dispose = registerIpcHandlers(
    fakeIpcMain,
    tabManager,
    { expectedSenderId, allowedRendererUrl },
    { clearSiteData, bookmarks, saveReport, saveImage, showTabMenu, downloads: { act } },
  );

  const trustedEvent = {
    sender: { id: expectedSenderId },
    senderFrame: { url: allowedRendererUrl },
  } as unknown as IpcMainInvokeEvent;

  return {
    handlers,
    tabManager,
    trustedEvent,
    allowedRendererUrl,
    dispose,
    clearSiteData,
    bookmarks,
    saveReport,
    saveImage,
    showTabMenu,
    act,
  };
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

  it('clears site data only for the trusted UI and reports a failure', async () => {
    const { handlers, trustedEvent, clearSiteData } = createTestEnvironment();
    const clear = handlers.get(IPC_INVOKE_CHANNELS.SITE_DATA_CLEAR)!;
    const remote = { sender: { id: 999 } } as unknown as IpcMainInvokeEvent;
    expect(clear(remote)).toMatchObject({ ok: false });
    expect(clearSiteData).not.toHaveBeenCalled();
    expect(await clear(trustedEvent)).toEqual({ ok: true, data: null });
    clearSiteData.mockRejectedValueOnce(new Error('disk'));
    expect(await clear(trustedEvent)).toMatchObject({ ok: false });
  });

  it('passes only known download actions and tab ids', () => {
    const { handlers, trustedEvent, act, showTabMenu } = createTestEnvironment();
    const download = handlers.get(IPC_INVOKE_CHANNELS.DOWNLOADS_ACT)!;
    for (const bad of [
      { id: '../x', action: 'reveal' },
      { id: 'download_1', action: 'open' },
      null,
    ])
      expect(download(trustedEvent, bad)).toMatchObject({ ok: false });
    expect(act).not.toHaveBeenCalled();
    expect(download(trustedEvent, { id: 'download_1', action: 'reveal' })).toMatchObject({
      ok: true,
    });
    expect(download(trustedEvent, { id: 'download_2', action: 'reveal' })).toMatchObject({
      ok: false,
    });
    const menu = handlers.get(IPC_INVOKE_CHANNELS.TABS_SHOW_MENU)!;
    expect(menu(trustedEvent, {})).toMatchObject({ ok: false });
    expect(showTabMenu).not.toHaveBeenCalled();
  });

  it('saves a report only through the dialog and one at a time', async () => {
    const { handlers, trustedEvent, saveReport } = createTestEnvironment();
    const save = handlers.get(IPC_INVOKE_CHANNELS.REPORT_SAVE)!;
    const request = { query: 'q', html: '<p>x</p>' };
    expect(await save(trustedEvent, { ...request, path: '/etc/x' })).toMatchObject({ ok: false });
    expect(
      await save(trustedEvent, { query: 'q', html: 'x'.repeat(1024 * 1024 + 1) }),
    ).toMatchObject({ ok: false });
    expect(saveReport).not.toHaveBeenCalled();
    const first = save(trustedEvent, request);
    expect(await save(trustedEvent, request)).toMatchObject({ ok: false });
    expect(await first).toEqual({ ok: true, data: { fileName: 'a.html' } });
    saveReport.mockRejectedValueOnce(new Error('disk full'));
    expect(await save(trustedEvent, request)).toMatchObject({ ok: false });
    saveReport.mockResolvedValueOnce(null);
    expect(await save(trustedEvent, request)).toEqual({ ok: true, data: { fileName: null } });
  });

  it('saves only real PNG data as an image', async () => {
    const { handlers, trustedEvent, saveImage } = createTestEnvironment();
    const save = handlers.get(IPC_INVOKE_CHANNELS.REPORT_SAVE_IMAGE)!;
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const large = new Uint8Array(10 * 1024 * 1024 + 1);
    large.set(png);
    for (const bad of [new Uint8Array(20), large, 'png', [...png], null])
      expect(await save(trustedEvent, { query: 'q', png: bad })).toMatchObject({ ok: false });
    expect(await save(trustedEvent, { query: 'q', png, path: '/x' })).toMatchObject({ ok: false });
    expect(saveImage).not.toHaveBeenCalled();
    expect(await save(trustedEvent, { query: 'q', png })).toEqual({
      ok: true,
      data: { fileName: 'a.png' },
    });
  });

  it('bookmarks the page a tab really shows, not an address from the caller', () => {
    const { handlers, trustedEvent, tabManager, bookmarks } = createTestEnvironment();
    const page = tabManager.createTab('https://a.example/');
    if (!page.ok) throw new Error('tab expected');
    const toggle = handlers.get(IPC_INVOKE_CHANNELS.BOOKMARKS_TOGGLE)!;
    expect(toggle(trustedEvent, { tabId: page.data.id, url: 'https://b.example/' })).toMatchObject({
      ok: false,
    });
    expect(toggle(trustedEvent, { tabId: page.data.id })).toMatchObject({
      ok: true,
      data: [{ url: 'https://a.example/' }],
    });
    bookmarks.toggle.mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    expect(toggle(trustedEvent, { tabId: page.data.id })).toMatchObject({ ok: false });
    const remove = handlers.get(IPC_INVOKE_CHANNELS.BOOKMARKS_REMOVE)!;
    expect(remove(trustedEvent, { url: 5 })).toMatchObject({ ok: false });
    expect(remove(trustedEvent, { url: 'https://a.example/' })).toEqual({ ok: true, data: [] });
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
