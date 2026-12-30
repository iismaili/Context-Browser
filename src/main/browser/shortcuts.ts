import type { Input, WebContents } from 'electron';
import type { TabManager } from './tab-manager';

type TabNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
const TAB_NUMBERS: readonly TabNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export type BrowserShortcut =
  | `tab-${TabNumber}`
  | 'new-tab'
  | 'focus-address'
  | 'find'
  | 'bookmark'
  | 'close-tab'
  | 'reload'
  | 'back'
  | 'forward'
  | 'reopen-tab'
  | 'next-tab'
  | 'previous-tab'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'fullscreen'
  | 'save-pdf'
  | 'reader'
  | 'help';

/** Handled here even when the UI has focus; the UI document does not implement them. */
export const MAIN_SHORTCUTS: ReadonlySet<BrowserShortcut> = new Set<BrowserShortcut>([
  'reopen-tab',
  'next-tab',
  'previous-tab',
  'zoom-in',
  'zoom-out',
  'zoom-reset',
  'fullscreen',
  'save-pdf',
  ...TAB_NUMBERS.map((number) => `tab-${number}` as const),
]);

const UI_KEYS: Partial<Record<BrowserShortcut, string>> = {
  'new-tab': 'T',
  'focus-address': 'L',
  find: 'F',
  bookmark: 'D',
  help: 'F1',
  reader: 'F9',
};

type ShortcutInput = Pick<Input, 'type' | 'key' | 'control' | 'meta' | 'alt' | 'shift'>;

/** Ctrl+Alt is excluded because AltGr reports it on Turkish and other layouts. */
export function matchBrowserShortcut(input: ShortcutInput): BrowserShortcut | null {
  if (input.type !== 'keyDown') return null;
  const primary = input.control || input.meta;
  // "+" needs Shift on Turkish and US layouts, so zoom ignores it.
  if (primary && !input.alt && (input.key === '+' || input.key === '=')) return 'zoom-in';
  if (input.control && !input.alt && input.key === 'Tab')
    return input.shift ? 'previous-tab' : 'next-tab';
  if (input.shift)
    return primary && !input.alt && input.key.toLowerCase() === 't' ? 'reopen-tab' : null;
  if (primary && !input.alt) {
    const number = TAB_NUMBERS.find((item) => String(item) === input.key);
    if (number) return `tab-${number}`;
    switch (input.key.toLowerCase()) {
      case 't':
        return 'new-tab';
      case 'l':
        return 'focus-address';
      case 'd':
        return 'bookmark';
      case 'p':
        return 'save-pdf';
      case 'f':
        return 'find';
      case '-':
        return 'zoom-out';
      case '0':
        return 'zoom-reset';
      case 'w':
        return 'close-tab';
      case 'r':
        return 'reload';
    }
  }
  if (primary) return null;
  if (input.key === 'F5' && !input.alt) return 'reload';
  if (input.key === 'F1' && !input.alt) return 'help';
  if (input.key === 'F9' && !input.alt) return 'reader';
  if (input.key === 'F11' && !input.alt) return 'fullscreen';
  if (input.alt && input.key === 'ArrowLeft') return 'back';
  if (input.alt && input.key === 'ArrowRight') return 'forward';
  return null;
}

/**
 * Keys pressed inside a remote page never reach the UI document. Tab commands run here;
 * new tab, address focus, find, bookmark and reading mode belong to the UI, which already handles the same keys.
 */
export function runBrowserShortcut(
  shortcut: Exclude<BrowserShortcut, 'fullscreen' | 'save-pdf'>,
  tabManager: Pick<
    TabManager,
    | 'getState'
    | 'closeTab'
    | 'reload'
    | 'goBack'
    | 'goForward'
    | 'reopenClosedTab'
    | 'activateRelative'
    | 'activateAt'
    | 'zoom'
  >,
  ui: Pick<WebContents, 'focus' | 'sendInputEvent'>,
): void {
  const keyCode = UI_KEYS[shortcut];
  if (keyCode) {
    ui.focus();
    const modifiers: 'control'[] = /^F\d/.test(keyCode) ? [] : ['control'];
    ui.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    ui.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    return;
  }
  if (shortcut === 'reopen-tab') return tabManager.reopenClosedTab();
  if (shortcut === 'next-tab') return tabManager.activateRelative(1);
  if (shortcut === 'previous-tab') return tabManager.activateRelative(-1);
  // Ctrl+9 is always the last tab, as in other browsers.
  if (shortcut === 'tab-9') return tabManager.activateAt(-1);
  if (shortcut.startsWith('tab-')) return tabManager.activateAt(Number(shortcut.slice(4)) - 1);
  if (shortcut === 'zoom-in') return tabManager.zoom(1);
  if (shortcut === 'zoom-out') return tabManager.zoom(-1);
  if (shortcut === 'zoom-reset') return tabManager.zoom(0);
  const { activeTabId } = tabManager.getState();
  if (!activeTabId) return;
  if (shortcut === 'close-tab') tabManager.closeTab(activeTabId);
  else if (shortcut === 'reload') tabManager.reload(activeTabId);
  else if (shortcut === 'back') tabManager.goBack(activeTabId);
  else if (shortcut === 'forward') tabManager.goForward(activeTabId);
}
