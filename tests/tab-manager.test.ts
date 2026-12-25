import { EventEmitter } from 'node:events';
import type { Rectangle } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHROME_HEIGHT,
  TabManager,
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

  public destroy(): void {
    this.destroyed = true;
    this.webContents.close({ waitForBeforeUnload: false });
  }
}

function createHarness(initialSize: [number, number] = [1200, 800]) {
  let contentSize = initialSize;
  const attachedViews = new Set<TabViewAdapter>();
  const createdViews: MockView[] = [];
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

  const manager = new TabManager({
    host,
    createView: () => {
      const view = new MockView();
      createdViews.push(view);
      return view;
    },
    onStateChange: stateUpdates,
  });

  return {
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
