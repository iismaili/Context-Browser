import { EventEmitter } from 'node:events';
import type { Rectangle } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHROME_HEIGHT,
  TabManager,
  type ReaderViewAdapter,
  type TabHostAdapter,
  type TabViewAdapter,
  type TabWebContentsAdapter,
} from '../src/main/browser/tab-manager';

class MockWebContents extends EventEmitter implements TabWebContentsAdapter {
  public currentUrl = '';
  public destroyed = false;
  public canBack = false;
  public canForward = false;
  public windowOpenHandler: ((details: { url: string }) => { action: 'deny' }) | null = null;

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
  public close = vi.fn((_opts?: { waitForBeforeUnload?: boolean }) => {
    this.destroyed = true;
  });

  public navigationHistory = {
    canGoBack: () => this.canBack,
    canGoForward: () => this.canForward,
    goBack: vi.fn(),
    goForward: vi.fn(),
  };

  public setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void {
    this.windowOpenHandler = handler;
  }

  public getURL(): string {
    return this.currentUrl;
  }

  public getTitle(): string {
    return 'Mock Page';
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }
}

const ARTICLE = {
  title: 'Kahve',
  blocks: [{ t: 'p', runs: [{ s: 'Kahve çekirdekleri kavrulur. '.repeat(20) }] }],
};

class MockView implements TabViewAdapter {
  public readonly webContents = new MockWebContents();
  public bounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 };
  public visible = false;
  public destroyed = false;

  public setBounds(bounds: Rectangle): void {
    this.bounds = bounds;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
  }

  public exitFullscreen = vi.fn();
  public killPage = vi.fn(() => true);
  public toPdf = vi.fn(() => Promise.resolve(new Uint8Array([1])));
  public focus = vi.fn();
  public readArticle = vi.fn((): Promise<unknown> => Promise.resolve(ARTICLE));

  public destroy(): void {
    this.destroyed = true;
    this.webContents.close({ waitForBeforeUnload: false });
  }
}

class MockReader extends MockView implements ReaderViewAdapter {
  public show = vi.fn(() => Promise.resolve());
  public setStyle = vi.fn();
}

function createHarness(initialSize: [number, number] = [1200, 800]) {
  let contentSize = initialSize;
  const attachedViews = new Set<TabViewAdapter>();
  const createdViews: MockView[] = [];
  const readers: MockReader[] = [];
  const readerStyle = vi.fn();
  const stateUpdates = vi.fn();

  const host: TabHostAdapter = {
    getContentSize: () => contentSize,
    addChildView: vi.fn((view: TabViewAdapter) => {
      attachedViews.add(view);
    }),
    removeChildView: vi.fn((view: TabViewAdapter) => {
      attachedViews.delete(view);
    }),
  };

  const pageFullscreen = vi.fn();
  const linkHover = vi.fn();
  const hang = vi.fn();
  const recover = vi.fn();
  const loadIcon = vi.fn((_url: string) => Promise.resolve<string | null>(null));
  const manager = new TabManager({
    loadIcon,
    onPageFullscreen: pageFullscreen,
    onLinkHover: linkHover,
    onUnresponsive: hang,
    onResponsive: recover,
    host,
    createView: () => {
      const view = new MockView();
      createdViews.push(view);
      return view;
    },
    createReader: () => {
      const view = new MockReader();
      readers.push(view);
      return view;
    },
    onReaderStyle: readerStyle,
    onStateChange: stateUpdates,
  });

  return {
    linkHover,
    hang,
    recover,
    pageFullscreen,
    loadIcon,
    readers,
    readerStyle,
    manager,
    host,
    attachedViews,
    createdViews,
    stateUpdates,
    setWindowSize: (width: number, height: number) => {
      contentSize = [width, height];
      manager.updateLayout();
    },
  };
}

describe('TabManager lifecycle and layout', () => {
  it('creates tabs, activates them, hides inactive tabs, and updates bounds on resize', () => {
    const { manager, createdViews, setWindowSize } = createHarness([1200, 800]);

    const first = manager.createTab('https://example.com');
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(createdViews[0]?.visible).toBe(true);
    expect(createdViews[0]?.bounds).toEqual({
      x: 0,
      y: DEFAULT_CHROME_HEIGHT,
      width: 1200,
      height: 800 - DEFAULT_CHROME_HEIGHT,
    });

    const second = manager.createTab('https://example.org');
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(createdViews[0]?.visible).toBe(false);
    expect(createdViews[1]?.visible).toBe(true);

    manager.activateTab(first.data.id);
    expect(createdViews[0]?.visible).toBe(true);
    expect(createdViews[1]?.visible).toBe(false);

    setWindowSize(1440, 900);
    expect(createdViews[0]?.bounds).toEqual({
      x: 0,
      y: DEFAULT_CHROME_HEIGHT,
      width: 1440,
      height: 900 - DEFAULT_CHROME_HEIGHT,
    });

    manager.setChromeHeight(110);
    expect(createdViews[0]?.bounds).toEqual({
      x: 0,
      y: 110,
      width: 1440,
      height: 790,
    });
  });

  it('reorders tabs cleanly without changing active tab', () => {
    const { manager } = createHarness();
    const t1 = manager.createTab('https://one.example');
    const t2 = manager.createTab('https://two.example');
    const t3 = manager.createTab('https://three.example');
    if (!t1.ok || !t2.ok || !t3.ok) throw new Error('Tab creation failed');

    const reordered = manager.reorderTab(t3.data.id, 0);
    expect(reordered.ok).toBe(true);
    if (!reordered.ok) return;

    expect(reordered.data.tabs.map((t) => t.id)).toEqual([t3.data.id, t1.data.id, t2.data.id]);
    expect(reordered.data.activeTabId).toBe(t3.data.id);
  });

  it('cleans up view, webContents, and all event listeners when a tab is closed', () => {
    const { manager, attachedViews, createdViews } = createHarness();
    const tabRes = manager.createTab('https://example.com');
    if (!tabRes.ok) throw new Error('Tab creation failed');

    const view = createdViews[0]!;
    expect(attachedViews.has(view)).toBe(true);
    expect(view.webContents.eventNames().length).toBeGreaterThan(0);

    const closeRes = manager.closeTab(tabRes.data.id);
    expect(closeRes.ok).toBe(true);
    expect(attachedViews.has(view)).toBe(false);
    expect(view.destroyed).toBe(true);
    expect(view.webContents.isDestroyed()).toBe(true);
    expect(view.webContents.eventNames()).toEqual([]);
  });

  it('handles multiple tabs and rapid closing safely', () => {
    const { manager, createdViews } = createHarness();
    const ids: string[] = [];

    for (let i = 0; i < 6; i += 1) {
      const created = manager.createTab(`https://site${i}.example`);
      if (created.ok) {
        ids.push(created.data.id);
      }
    }
    expect(manager.getState().tabs).toHaveLength(6);

    // Close active and non-active tabs rapidly, including duplicate close attempt
    for (const id of [ids[5]!, ids[2]!, ids[0]!, ids[2]!]) {
      manager.closeTab(id);
    }

    const state = manager.getState();
    expect(state.tabs.map((t) => t.id)).toEqual([ids[1], ids[3], ids[4]]);
    expect(state.activeTabId).toBe(ids[4]);

    // Closed tab's late events must not mutate state or throw
    createdViews[5]?.webContents.emit('page-title-updated', {}, 'Ghost Title');
    expect(manager.getState().tabs.some((t) => t.title === 'Ghost Title')).toBe(false);
  });

  it('updates title, loading, history flags, and handles load errors safely', () => {
    const { manager, createdViews } = createHarness();
    const tabRes = manager.createTab('https://example.com');
    if (!tabRes.ok) throw new Error('Tab creation failed');

    const wc = createdViews[0]!.webContents;
    wc.canBack = true;
    wc.canForward = false;

    wc.emit('page-title-updated', {}, '  Example Domain\u0007  ');
    wc.emit('did-navigate', {}, 'https://example.com/articles');
    wc.emit('did-stop-loading');

    let tab = manager.getState().tabs[0]!;
    expect(tab.title).toBe('Example Domain');
    expect(tab.url).toBe('https://example.com/articles');
    expect(tab.isLoading).toBe(false);
    expect(tab.canGoBack).toBe(true);
    expect(tab.canGoForward).toBe(false);

    manager.goBack(tab.id);
    expect(wc.navigationHistory.goBack).toHaveBeenCalledTimes(1);

    manager.reload(tab.id);
    expect(wc.reload).toHaveBeenCalledTimes(1);

    // ERR_ABORTED (-3) should not display an error banner
    wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://example.com/', true);
    expect(manager.getState().tabs[0]?.loadError).toBeNull();

    // Real DNS failure should set a user-friendly error message
    wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://bad.invalid/', true);
    tab = manager.getState().tabs[0]!;
    expect(tab.isLoading).toBe(false);
    expect(tab.loadError).toContain('DNS');
  });

  it('converts valid popup requests into controlled tabs and blocks unsafe popups', () => {
    const { manager, createdViews } = createHarness();
    manager.createTab('https://example.com');

    const firstWc = createdViews[0]!.webContents;
    const allowPopupResult = firstWc.windowOpenHandler?.({ url: 'https://docs.example.com/' });
    expect(allowPopupResult).toEqual({ action: 'deny' });
    expect(manager.getState().tabs).toHaveLength(2);
    expect(manager.getState().tabs[1]?.url).toBe('https://docs.example.com/');

    const blockedPopupResult = firstWc.windowOpenHandler?.({ url: 'javascript:alert(1)' });
    expect(blockedPopupResult).toEqual({ action: 'deny' });
    expect(manager.getState().tabs).toHaveLength(2);
  });

  it('rejects late layout IPC without touching the closed native host', () => {
    const { manager, host } = createHarness();
    manager.createTab('https://example.org');
    manager.disposeAll();
    const size = vi.spyOn(host, 'getContentSize').mockImplementation(() => {
      throw new Error('Native window destroyed');
    });
    expect(manager.setChromeHeight(100)).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
    expect(() => manager.updateLayout()).not.toThrow();
    expect(size).not.toHaveBeenCalled();
    expect(manager.createTab('https://example.org').ok).toBe(false);
  });

  it('releases all tab resources on disposeAll', () => {
    const { manager, createdViews, attachedViews } = createHarness();
    manager.createTab('https://one.example');
    manager.createTab('https://two.example');

    manager.disposeAll();
    expect(manager.getState().tabs).toHaveLength(0);
    expect(attachedViews.size).toBe(0);
    expect(createdViews.every((v) => v.destroyed && v.webContents.eventNames().length === 0)).toBe(
      true,
    );
  });
});

describe('restored, closed and background tabs', () => {
  const url = 'https://a.example/';

  it('loads a restored tab only when it is shown', () => {
    const { manager, createdViews } = createHarness();
    manager.createTab();
    const restored = manager.createTab(url, { deferred: true, title: 'Kayıtlı' });
    if (!restored.ok) throw new Error('tab expected');
    expect(restored.data).toMatchObject({ title: 'Kayıtlı', isLoading: false });
    expect(manager.getState().activeTabId).not.toBe(restored.data.id);
    expect(createdViews[1]?.webContents.loadURL).not.toHaveBeenCalled();
    manager.activateRelative(1);
    expect(createdViews[1]?.webContents.loadURL).toHaveBeenCalledWith(url);
    manager.activateRelative(1);
    manager.activateTab(restored.data.id);
    expect(createdViews[1]?.webContents.loadURL).toHaveBeenCalledTimes(1);
    expect(manager.getSavedTabs()).toEqual([{ url, title: 'Kayıtlı' }]);
  });

  it('reopens closed pages, latest first, but not empty tabs', () => {
    const { manager } = createHarness();
    const home = manager.createTab();
    const page = manager.createTab(url);
    if (!home.ok || !page.ok) throw new Error('tabs expected');
    manager.closeTab(page.data.id);
    manager.closeTab(home.data.id);
    manager.reopenClosedTab();
    manager.reopenClosedTab();
    expect(manager.getState().tabs.map((tab) => tab.url)).toEqual([url]);
  });

  it('opens Ctrl+click links behind the current page', () => {
    const { manager, createdViews } = createHarness();
    const page = manager.createTab(url);
    if (!page.ok) throw new Error('tab expected');
    const open = createdViews[0]!.webContents.windowOpenHandler as unknown as (details: {
      url: string;
      disposition: string;
    }) => void;
    open({ url: 'https://b.example/', disposition: 'background-tab' });
    expect(manager.getState().activeTabId).toBe(page.data.id);
    open({ url: 'https://c.example/', disposition: 'foreground-tab' });
    expect(manager.getState().activeTabId).not.toBe(page.data.id);
  });

  it('finds text, reports matches and zooms only a visible page', () => {
    const { manager, createdViews } = createHarness();
    const page = manager.createTab(url);
    if (!page.ok) throw new Error('tab expected');
    const contents = createdViews[0]!.webContents;
    manager.find(page.data.id, 'bir', true);
    manager.find(page.data.id, 'bir', false);
    expect(contents.findInPage.mock.calls).toEqual([
      ['bir', { forward: true, findNext: true }],
      ['bir', { forward: false, findNext: false }],
    ]);
    contents.emit('found-in-page', {}, { activeMatchOrdinal: 1, matches: 3 });
    expect(manager.getState().tabs[0]?.find).toEqual({ active: 1, total: 3 });
    manager.find(page.data.id, '', true);
    expect(manager.getState().tabs[0]?.find).toBeNull();
    manager.zoom(1);
    expect(contents.setZoomLevel).toHaveBeenLastCalledWith(0.5);
    manager.setContextMode(true);
    manager.zoom(1);
    expect(contents.setZoomLevel).toHaveBeenCalledTimes(1);
  });

  it('gives a full-screen page the whole window until it or the user leaves', () => {
    const { manager, createdViews, pageFullscreen } = createHarness([1200, 800]);
    const page = manager.createTab(url);
    if (!page.ok) throw new Error('tab expected');
    const view = createdViews[0]!;
    view.webContents.emit('enter-html-full-screen');
    expect(view.bounds).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
    view.webContents.emit('leave-html-full-screen');
    expect(view.bounds.y).toBe(DEFAULT_CHROME_HEIGHT);
    expect(pageFullscreen.mock.calls).toEqual([[true], [false]]);

    view.webContents.emit('enter-html-full-screen');
    manager.createTab('https://b.example/');
    expect(view.exitFullscreen).toHaveBeenCalled();
    expect(createdViews[1]?.bounds.y).toBe(DEFAULT_CHROME_HEIGHT);
    expect(pageFullscreen).toHaveBeenLastCalledWith(false);

    pageFullscreen.mockClear();
    view.webContents.emit('enter-html-full-screen');
    expect(pageFullscreen).not.toHaveBeenCalled();
  });

  it('hides a page that failed and shows it again after a successful load', () => {
    const { manager, createdViews } = createHarness();
    manager.createTab(url);
    const { webContents } = createdViews[0]!;
    webContents.emit('did-fail-load', {}, -105, 'X', 'https://bad.invalid/a', true);
    expect(createdViews[0]?.visible).toBe(false);
    expect(manager.getState().tabs[0]?.url).toBe('https://bad.invalid/a');
    webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }, url);
    webContents.emit('did-navigate', {}, url);
    expect(manager.getState().tabs[0]?.loadError).toBeNull();
    expect(createdViews[0]?.visible).toBe(true);
  });

  it('shows the first usable icon and drops it on another site', async () => {
    const { manager, createdViews, loadIcon } = createHarness();
    manager.createTab(url);
    const { webContents } = createdViews[0]!;
    loadIcon.mockResolvedValueOnce(null).mockResolvedValueOnce('data:image/png;base64,AA');
    webContents.emit('page-favicon-updated', {}, ['https://a.example/1', 'https://a.example/2']);
    await vi.waitFor(() =>
      expect(manager.getState().tabs[0]?.icon).toBe('data:image/png;base64,AA'),
    );
    webContents.emit('did-navigate', {}, 'https://other.example/');
    expect(manager.getState().tabs[0]?.icon).toBeNull();
  });

  it('offers only a visible, loaded page for saving', () => {
    const { manager, createdViews } = createHarness();
    expect(manager.getVisiblePage()).toBeNull();
    manager.createTab(url);
    expect(manager.getVisiblePage()).not.toBeNull();
    manager.setContextMode(true);
    expect(manager.getVisiblePage()).toBeNull();
    manager.setContextMode(false);
    createdViews[0]!.webContents.emit('did-fail-load', {}, -105, 'X', url, true);
    expect(manager.getVisiblePage()).toBeNull();
  });

  it('activates a tab by its place and ignores an empty place', () => {
    const { manager } = createHarness();
    const ids = [1, 2, 3].map(() => {
      const created = manager.createTab(url);
      return created.ok ? created.data.id : '';
    });
    manager.activateAt(0);
    expect(manager.getState().activeTabId).toBe(ids[0]);
    manager.activateAt(6);
    expect(manager.getState().activeTabId).toBe(ids[0]);
    manager.activateAt(-1);
    expect(manager.getState().activeTabId).toBe(ids[2]);
  });

  it('reports zoom in percent and resets it', () => {
    const { manager, createdViews, stateUpdates } = createHarness();
    const page = manager.createTab(url);
    if (!page.ok) throw new Error('tab expected');
    const contents = createdViews[0]!.webContents;
    expect(manager.getState().tabs[0]?.zoom).toBe(100);
    contents.getZoomLevel.mockReturnValue(1);
    stateUpdates.mockClear();
    manager.zoom(1);
    expect(stateUpdates).toHaveBeenCalled();
    expect(manager.getState().tabs[0]?.zoom).toBe(120);
    manager.resetZoom(page.data.id);
    expect(contents.setZoomLevel).toHaveBeenLastCalledWith(0);
    expect(manager.resetZoom('tab_missing')).toMatchObject({ ok: false });
  });

  it('reports the hovered link of the visible page only', () => {
    const { manager, createdViews, linkHover } = createHarness();
    manager.createTab(url);
    manager.createTab(url);
    createdViews[0]!.webContents.emit('update-target-url', {}, 'https://hidden.example/');
    expect(linkHover).not.toHaveBeenCalled();
    const contents = createdViews[1]!.webContents;
    contents.emit('update-target-url', {}, `https://a.example/${'x'.repeat(900)}`);
    expect((linkHover.mock.calls[0]?.[0] as string).length).toBe(300);
    contents.emit('update-target-url', {}, '');
    expect(linkHover).toHaveBeenLastCalledWith('');
    manager.setContextMode(true);
    contents.emit('update-target-url', {}, 'https://a.example/');
    expect(linkHover).toHaveBeenCalledTimes(2);
  });

  it('reports a frozen visible page and restarts it without an error screen', () => {
    const { manager, createdViews, hang, recover } = createHarness();
    manager.createTab(url);
    const page = manager.createTab(url);
    if (!page.ok) throw new Error('tab expected');
    createdViews[0]!.webContents.emit('unresponsive');
    expect(hang).not.toHaveBeenCalled();
    const contents = createdViews[1]!.webContents;
    contents.emit('unresponsive');
    expect(hang).toHaveBeenCalledWith(page.data.id, expect.any(String));
    manager.restartPage(page.data.id);
    expect(createdViews[1]!.killPage).toHaveBeenCalledOnce();
    const reload = vi.spyOn(contents, 'reload');
    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(reload).toHaveBeenCalledOnce();
    expect(manager.getState().tabs[1]?.loadError).toBeNull();
    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(manager.getState().tabs[1]?.loadError).not.toBeNull();
    manager.closeTab(page.data.id);
    expect(recover).toHaveBeenCalledWith(page.data.id);
  });

  it('shows a page beside the research, reuses it and keeps it as a tab', () => {
    const { manager, createdViews } = createHarness();
    const research = manager.createTab();
    if (!research.ok) throw new Error('tab expected');
    manager.setContextMode(true);
    const first = manager.openBeside(`${url}#:~:text=abc`);
    if (!first.ok) throw new Error('page expected');
    const page = first.data.besideTabId;
    expect(first.data.activeTabId).toBe(research.data.id);
    expect(first.data.tabs[1]).toMatchObject({ id: page, url });
    const bounds = createdViews[1]!.bounds;
    expect(bounds.x).toBeGreaterThan(0);
    expect(createdViews[1]!.visible).toBe(true);
    expect(createdViews[0]!.visible).toBe(false);
    const again = manager.openBeside('https://other.example/');
    expect(again.ok && again.data.tabs).toHaveLength(2);
    manager.activateTab(page!);
    expect(manager.getState().besideTabId).toBeNull();
    manager.activateTab(research.data.id);
    manager.setContextMode(false);
    expect(createdViews[1]!.visible).toBe(false);
    manager.setContextMode(true);
    expect(createdViews[1]!.visible).toBe(true);
    manager.closeBeside();
    expect(createdViews[1]!.visible).toBe(false);
    expect(manager.getState().tabs).toHaveLength(2);
    manager.openBeside(url);
    manager.closeTab(manager.getState().besideTabId!);
    expect(manager.getState().besideTabId).toBeNull();
    expect(manager.openBeside('file:///etc/passwd').ok).toBe(false);
  });

  it('mutes, duplicates next to the original and closes other tabs', () => {
    const { manager, createdViews } = createHarness();
    const ids = ['a', 'b', 'c'].map((name) => {
      const tab = manager.createTab(
        `https://${name}.example/`,
        name === 'c' ? { deferred: true } : {},
      );
      if (!tab.ok) throw new Error('tab expected');
      return tab.data.id;
    });
    createdViews[0]!.webContents.emit('audio-state-changed', { audible: true });
    manager.toggleMute(ids[0]!);
    expect(manager.getState().tabs[0]).toMatchObject({ audible: true, muted: true });
    manager.toggleMute(ids[0]!);
    expect(manager.getState().tabs[0]?.muted).toBe(false);
    manager.duplicateTab(ids[0]!);
    expect(
      manager
        .getState()
        .tabs.map((tab) => new URL(tab.url).hostname[0])
        .join(''),
    ).toBe('aabc');
    manager.closeOtherTabs(ids[1]!, true);
    expect(manager.getState().tabs).toHaveLength(3);
    manager.closeOtherTabs(ids[0]!);
    expect(manager.getState()).toMatchObject({ activeTabId: ids[0], tabs: [{ id: ids[0] }] });
    expect(createdViews[2]!.webContents.loadURL).not.toHaveBeenCalled();
    const research = manager.createTab();
    if (!research.ok) throw new Error('tab expected');
    manager.duplicateTab(research.data.id);
    expect(manager.getState().tabs).toHaveLength(2);
  });
});

describe('reading mode', () => {
  const open = async (harness = createHarness()) => {
    const tab = harness.manager.createTab('https://news.example/a');
    if (!tab.ok) throw new Error('tab');
    const { id } = tab.data;
    const result = await harness.manager.toggleReader(id);
    return { ...harness, id, result, page: harness.createdViews[0]!, reader: harness.readers[0]! };
  };

  it('covers the page and gives it back', async () => {
    const { manager, id, result, page, reader, attachedViews } = await open();
    expect(result).toMatchObject({ ok: true, data: { reader: { minutes: 1 } } });
    expect([reader.visible, page.visible]).toEqual([true, false]);
    expect(reader.bounds).toMatchObject({ y: DEFAULT_CHROME_HEIGHT, width: 1200 });
    expect(manager.pageOf(reader)).toMatchObject({ id, url: 'https://news.example/a' });

    await manager.toggleReader(id);
    expect([reader.destroyed, page.visible, attachedViews.has(reader)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(manager.getState().tabs[0]?.reader).toBeNull();
  });

  it('explains when there is nothing to read or the page is stuck', async () => {
    const { manager, createdViews, readers } = createHarness();
    const tab = manager.createTab('https://news.example/');
    if (!tab.ok) return;
    createdViews[0]!.webContents.emit('did-stop-loading');
    createdViews[0]!.readArticle.mockResolvedValueOnce(null);
    expect(await manager.toggleReader(tab.data.id)).toMatchObject({
      ok: false,
      error: { code: 'NOT_READABLE', message: expect.stringContaining('bulunamadı') as string },
    });
    createdViews[0]!.readArticle.mockRejectedValueOnce(new Error('late'));
    expect(await manager.toggleReader(tab.data.id)).toMatchObject({ ok: false });
    expect(readers).toHaveLength(0);
    expect(await manager.toggleReader('tab_missing')).toMatchObject({ ok: false });
    // A failed try must not block the next one.
    expect(await manager.toggleReader(tab.data.id)).toMatchObject({ ok: true });
  });

  it('is dropped when the user left the page while it was prepared', async () => {
    const { manager, createdViews, readers, attachedViews } = createHarness();
    const tab = manager.createTab('https://news.example/a');
    if (!tab.ok) return;
    const waiting = manager.toggleReader(tab.data.id);
    manager.navigate(tab.data.id, 'https://news.example/b');
    await waiting;
    expect(manager.getState().tabs[0]?.reader).toBeNull();
    const closing = manager.toggleReader(tab.data.id);
    manager.closeTab(tab.data.id);
    await closing;
    expect(readers.every((view) => view.destroyed)).toBe(true);
    expect(attachedViews.size).toBe(0);
    expect(createdViews[0]!.destroyed).toBe(true);
  });

  it('opens links in the page and never leaves the article itself', async () => {
    const { manager, page, reader } = await open();
    const preventDefault = vi.fn();
    reader.webContents.emit('will-navigate', { preventDefault }, 'https://other.example/');
    await new Promise((resolve) => setImmediate(resolve));
    expect(preventDefault).toHaveBeenCalled();
    expect(reader.destroyed).toBe(true);
    expect(page.webContents.loadURL).toHaveBeenLastCalledWith('https://other.example/');
    expect(manager.getState().tabs[0]).toMatchObject({ url: 'https://other.example/' });
  });

  it('stays open when the page loads itself again, not when it moves on', async () => {
    const { page, reader } = await open();
    page.webContents.emit('did-navigate', {}, 'https://news.example/a');
    page.webContents.emit('did-navigate-in-page', {}, 'https://news.example/a#part', true);
    expect(reader.destroyed).toBe(false);
    page.webContents.emit('did-navigate-in-page', {}, 'https://news.example/b', true);
    expect(reader.destroyed).toBe(true);
  });

  it('searches, prints and resizes the text instead of the page', async () => {
    const { manager, id, page, reader, readerStyle } = await open();
    manager.find(id, 'kahve', true);
    expect(reader.webContents.findInPage).toHaveBeenCalled();
    expect(page.webContents.findInPage).not.toHaveBeenCalled();
    reader.webContents.emit('found-in-page', {}, { activeMatchOrdinal: 1, matches: 20 });
    expect(manager.getState().tabs[0]?.find).toEqual({ active: 1, total: 20 });
    await manager.getVisiblePage()?.toPdf();
    expect(reader.toPdf).toHaveBeenCalled();
    manager.zoom(1);
    expect(page.webContents.setZoomLevel).not.toHaveBeenCalled();
    expect(reader.setStyle).toHaveBeenCalledWith(expect.objectContaining({ size: 22 }));
    expect(readerStyle).toHaveBeenCalledWith(expect.objectContaining({ size: 22 }));
  });

  it('closes with its tab', async () => {
    const { manager, id, reader, attachedViews } = await open();
    manager.closeTab(id);
    expect(reader.destroyed).toBe(true);
    expect(attachedViews.size).toBe(0);
  });
});
