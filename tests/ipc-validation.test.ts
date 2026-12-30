import { describe, expect, it, vi } from 'vitest';
import { createBrowserApi } from '../src/preload/browser-api';
import { IPC_EVENT_CHANNELS, IPC_INVOKE_CHANNELS } from '../src/shared/ipc-contracts';
import {
  sanitizeTitle,
  validateChromeHeightPayload,
  validateCreateTabPayload,
  validateNavigatePayload,
  validateReorderPayload,
  validateTabId,
  validateTabIdPayload,
} from '../src/shared/validation';

const VALID_TAB_ID = 'tab_123e4567-e89b-12d3-a456-426614174000';

describe('IPC payload validators', () => {
  it('validates tab IDs strictly', () => {
    expect(validateTabId(VALID_TAB_ID)).toEqual({ ok: true, value: VALID_TAB_ID });
    expect(validateTabId('tab_1')).toMatchObject({ ok: false });
    expect(validateTabId('../etc/passwd')).toMatchObject({ ok: false });
    expect(validateTabId(123)).toMatchObject({ ok: false });
    expect(validateTabId(null)).toMatchObject({ ok: false });
  });

  it('validates createTab payloads and rejects extra fields', () => {
    expect(validateCreateTabPayload(undefined)).toEqual({ ok: true, value: {} });
    expect(validateCreateTabPayload({})).toEqual({ ok: true, value: {} });
    expect(validateCreateTabPayload({ url: 'https://example.com' })).toEqual({
      ok: true,
      value: { url: 'https://example.com' },
    });
    expect(validateCreateTabPayload({ url: 42 })).toMatchObject({ ok: false });
    expect(validateCreateTabPayload({ url: 'https://a.com', extra: true })).toMatchObject({
      ok: false,
    });
    expect(validateCreateTabPayload(['https://a.com'])).toMatchObject({ ok: false });
  });

  it('validates tabId, navigate, reorder, and chromeHeight payloads', () => {
    expect(validateTabIdPayload({ tabId: VALID_TAB_ID })).toEqual({
      ok: true,
      value: { tabId: VALID_TAB_ID },
    });
    expect(validateTabIdPayload({ tabId: VALID_TAB_ID, injected: 1 })).toMatchObject({
      ok: false,
    });

    expect(validateNavigatePayload({ tabId: VALID_TAB_ID, url: 'https://example.com' })).toEqual({
      ok: true,
      value: { tabId: VALID_TAB_ID, url: 'https://example.com' },
    });
    expect(validateNavigatePayload({ tabId: 'bad', url: 'https://example.com' })).toMatchObject({
      ok: false,
    });

    expect(validateReorderPayload({ tabId: VALID_TAB_ID, toIndex: 2 })).toEqual({
      ok: true,
      value: { tabId: VALID_TAB_ID, toIndex: 2 },
    });
    expect(validateReorderPayload({ tabId: VALID_TAB_ID, toIndex: -1 })).toMatchObject({
      ok: false,
    });
    expect(validateReorderPayload({ tabId: VALID_TAB_ID, toIndex: 1.5 })).toMatchObject({
      ok: false,
    });

    expect(validateChromeHeightPayload({ height: 92 })).toEqual({
      ok: true,
      value: { height: 92 },
    });
    expect(validateChromeHeightPayload({ height: 10 })).toMatchObject({ ok: false });
    expect(validateChromeHeightPayload({ height: 999 })).toMatchObject({ ok: false });
  });

  it('sanitizes and bounds tab titles', () => {
    expect(sanitizeTitle('  Example\n\tTitle  ')).toBe('Example Title');
    expect(sanitizeTitle('')).toBe('Yeni Sekme');
    expect(sanitizeTitle(undefined)).toBe('Yeni Sekme');
    expect(sanitizeTitle('a'.repeat(300)).length).toBe(200);
  });
});

describe('preload createBrowserApi', () => {
  it('exposes only narrow frozen API methods without raw ipcRenderer access', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true, data: { tabs: [], activeTabId: null } });
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const on = vi.fn((channel: string, listener: (...args: unknown[]) => void) => {
      listeners.set(channel, listener);
    });
    const removeListener = vi.fn((channel: string) => {
      listeners.delete(channel);
    });

    const api = createBrowserApi({
      invoke,
      on: on as never,
      removeListener: removeListener as never,
    });

    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.isFrozen(api.tabs)).toBe(true);
    expect(Object.keys(api)).toEqual([
      'tabs',
      'layout',
      'bookmarks',
      'report',
      'downloads',
      'cache',
      'search',
      'history',
      'settings',
      'notebook',
    ]);
    expect(Object.isFrozen(api.search)).toBe(true);
    expect(Object.keys(api.search ?? {}).sort()).toEqual([
      'answers',
      'ask',
      'cancel',
      'compare',
      'derive',
      'relevance',
      'run',
      'summary',
    ]);
    await api.history?.list();
    expect(invoke).toHaveBeenCalledWith('history:list', null);
    expect('send' in api).toBe(false);
    expect('invoke' in api).toBe(false);
    expect('ipcRenderer' in api).toBe(false);

    await api.tabs.getAll();
    expect(invoke).toHaveBeenCalledWith(IPC_INVOKE_CHANNELS.TABS_GET_ALL);

    await api.tabs.navigate(VALID_TAB_ID, 'https://example.com');
    expect(invoke).toHaveBeenCalledWith(IPC_INVOKE_CHANNELS.TABS_NAVIGATE, {
      tabId: VALID_TAB_ID,
      url: 'https://example.com',
    });

    const received = vi.fn();
    const unsubscribe = api.tabs.onUpdated(received);
    expect(on).toHaveBeenCalledWith(IPC_EVENT_CHANNELS.TABS_UPDATED, expect.any(Function));

    const registered = listeners.get(IPC_EVENT_CHANNELS.TABS_UPDATED);
    registered?.({}, { tabs: [], activeTabId: null });
    expect(received).toHaveBeenCalledTimes(1);

    // Invalid event payloads are ignored defensively
    registered?.({}, 'corrupted-payload');
    expect(received).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(removeListener).toHaveBeenCalledWith(
      IPC_EVENT_CHANNELS.TABS_UPDATED,
      expect.any(Function),
    );
  });
});
