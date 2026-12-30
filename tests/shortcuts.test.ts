import { describe, expect, it, vi } from 'vitest';
import { matchBrowserShortcut, runBrowserShortcut } from '../src/main/browser/shortcuts';
import type { TabsStateSnapshot } from '../src/shared/ipc-contracts';

const press = (key: string, extra = {}) =>
  matchBrowserShortcut({
    type: 'keyDown',
    key,
    control: false,
    meta: false,
    alt: false,
    shift: false,
    ...extra,
  });

describe('browser shortcuts from remote pages', () => {
  it('matches only the documented shortcuts', () => {
    expect(press('t', { control: true })).toBe('new-tab');
    expect(press('L', { meta: true })).toBe('focus-address');
    expect(press('w', { control: true })).toBe('close-tab');
    expect(press('r', { control: true })).toBe('reload');
    expect(press('F5')).toBe('reload');
    expect(press('F11')).toBe('fullscreen');
    expect(press('F1')).toBe('help');
    expect(press('F9')).toBe('reader');
    expect(press('p', { control: true })).toBe('save-pdf');
    expect(press('ArrowLeft', { alt: true })).toBe('back');
    expect(press('ArrowRight', { alt: true })).toBe('forward');
    expect(press('f', { control: true })).toBe('find');
    expect(press('d', { control: true })).toBe('bookmark');
    expect(press('T', { control: true, shift: true })).toBe('reopen-tab');
    expect(press('Tab', { control: true })).toBe('next-tab');
    expect(press('Tab', { control: true, shift: true })).toBe('previous-tab');
    expect(press('+', { control: true, shift: true })).toBe('zoom-in');
    expect(press('-', { control: true })).toBe('zoom-out');
    expect(press('0', { control: true })).toBe('zoom-reset');
    expect(press('1', { control: true })).toBe('tab-1');
    expect(press('9', { control: true })).toBe('tab-9');
    expect(press('1')).toBeNull();
    expect(press('1', { control: true, alt: true })).toBeNull();
    expect(press('t')).toBeNull();
    expect(press('c', { control: true })).toBeNull();
    expect(press('t', { control: true, type: 'keyUp' })).toBeNull();
  });

  it('leaves AltGr characters and shifted combinations to the page', () => {
    expect(press('t', { control: true, alt: true })).toBeNull();
    expect(press('ArrowLeft', { alt: true, shift: true })).toBeNull();
  });

  it('runs tab commands on the active tab and forwards UI commands', () => {
    const tabs = {
      getState: vi.fn((): TabsStateSnapshot => ({ tabs: [], activeTabId: 'tab_1' })),
      closeTab: vi.fn(),
      reload: vi.fn(),
      goBack: vi.fn(),
      goForward: vi.fn(),
      reopenClosedTab: vi.fn(),
      activateRelative: vi.fn(),
      activateAt: vi.fn(),
      zoom: vi.fn(),
    };
    const ui = { focus: vi.fn(), sendInputEvent: vi.fn() };
    const run = (name: Parameters<typeof runBrowserShortcut>[0]) =>
      runBrowserShortcut(name, tabs, ui);
    run('close-tab');
    expect(tabs.closeTab).toHaveBeenCalledWith('tab_1');
    expect(ui.focus).not.toHaveBeenCalled();
    run('focus-address');
    expect(ui.focus).toHaveBeenCalledOnce();
    expect(ui.sendInputEvent).toHaveBeenCalledWith({
      type: 'keyDown',
      keyCode: 'L',
      modifiers: ['control'],
    });
    run('find');
    expect(ui.sendInputEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'keyDown', keyCode: 'F' }),
    );
    run('previous-tab');
    expect(tabs.activateRelative).toHaveBeenCalledWith(-1);
    run('tab-3');
    expect(tabs.activateAt).toHaveBeenLastCalledWith(2);
    run('tab-9');
    expect(tabs.activateAt).toHaveBeenLastCalledWith(-1);
    run('zoom-reset');
    expect(tabs.zoom).toHaveBeenCalledWith(0);
    run('reopen-tab');
    expect(tabs.reopenClosedTab).toHaveBeenCalledOnce();
    tabs.getState.mockReturnValue({ tabs: [], activeTabId: null });
    run('reload');
    expect(tabs.reload).not.toHaveBeenCalled();
  });
});
