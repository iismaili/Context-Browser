import { EventEmitter } from 'node:events';
import type { Event, HandlerDetails } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import {
  attachMainWindowNavigationPolicy,
  attachTabNavigationPolicy,
  type NavigationPolicyTarget,
} from '../src/main/browser/navigation-policy';

class FakeWebContents extends EventEmitter implements NavigationPolicyTarget {
  public windowOpenHandler: ((details: HandlerDetails) => { action: 'deny' }) | null = null;

  public setWindowOpenHandler(handler: (details: HandlerDetails) => { action: 'deny' }): void {
    this.windowOpenHandler = handler;
  }
}

function createFakeEvent(): { event: Event; isPrevented: () => boolean } {
  let prevented = false;
  const event = {
    preventDefault: () => {
      prevented = true;
    },
  } as unknown as Event;
  return { event, isPrevented: () => prevented };
}

describe('attachMainWindowNavigationPolicy', () => {
  const allowedRendererUrl = 'file:///app/dist/renderer/index.html';

  it('blocks navigation away from allowlisted renderer URL, redirects, popups, and webviews', () => {
    const wc = new FakeWebContents();
    const detach = attachMainWindowNavigationPolicy(wc, allowedRendererUrl);

    const sameUrlEvent = createFakeEvent();
    wc.emit('will-navigate', sameUrlEvent.event, allowedRendererUrl);
    expect(sameUrlEvent.isPrevented()).toBe(false);

    const externalNavEvent = createFakeEvent();
    wc.emit('will-navigate', externalNavEvent.event, 'https://evil.example/');
    expect(externalNavEvent.isPrevented()).toBe(true);

    const redirectEvent = createFakeEvent();
    wc.emit('will-redirect', redirectEvent.event, 'https://evil.example/');
    expect(redirectEvent.isPrevented()).toBe(true);

    const webviewEvent = createFakeEvent();
    wc.emit('will-attach-webview', webviewEvent.event);
    expect(webviewEvent.isPrevented()).toBe(true);

    expect(wc.windowOpenHandler).not.toBeNull();
    const popupDecision = wc.windowOpenHandler?.({
      url: 'https://example.com/',
    } as HandlerDetails);
    expect(popupDecision).toEqual({ action: 'deny' });

    detach();
    expect(wc.listenerCount('will-navigate')).toBe(0);
    expect(wc.listenerCount('will-redirect')).toBe(0);
    expect(wc.listenerCount('will-attach-webview')).toBe(0);
  });
});

describe('attachTabNavigationPolicy', () => {
  it('allows http(s) navigations and blocks dangerous schemes on navigate and redirect', () => {
    const wc = new FakeWebContents();
    const onBlocked = vi.fn();
    const detach = attachTabNavigationPolicy(wc, { onBlockedNavigation: onBlocked });

    const okNav = createFakeEvent();
    wc.emit('will-navigate', okNav.event, 'https://example.com/page');
    expect(okNav.isPrevented()).toBe(false);

    const jsNav = createFakeEvent();
    wc.emit('will-navigate', jsNav.event, 'javascript:alert(1)');
    expect(jsNav.isPrevented()).toBe(true);

    const fileRedirect = createFakeEvent();
    wc.emit('will-redirect', fileRedirect.event, 'file:///etc/passwd');
    expect(fileRedirect.isPrevented()).toBe(true);

    const dataRedirect = createFakeEvent();
    wc.emit('will-redirect', dataRedirect.event, 'data:text/html,<h1>x</h1>');
    expect(dataRedirect.isPrevented()).toBe(true);

    expect(onBlocked).toHaveBeenCalledTimes(3);

    detach();
    expect(wc.listenerCount('will-navigate')).toBe(0);
    expect(wc.listenerCount('will-redirect')).toBe(0);
    expect(wc.listenerCount('will-attach-webview')).toBe(0);
  });

  it('denies native popups and converts valid http(s) popups into controlled tabs', () => {
    const wc = new FakeWebContents();
    const onOpenInNewTab = vi.fn();
    const onBlocked = vi.fn();

    attachTabNavigationPolicy(wc, {
      onOpenInNewTab,
      onBlockedNavigation: onBlocked,
    });

    const validPopup = wc.windowOpenHandler?.({
      url: 'https://example.org/article',
    } as HandlerDetails);
    expect(validPopup).toEqual({ action: 'deny' });
    expect(onOpenInNewTab).toHaveBeenCalledWith('https://example.org/article', false);

    const unsafePopup = wc.windowOpenHandler?.({
      url: 'javascript:alert(1)',
    } as HandlerDetails);
    expect(unsafePopup).toEqual({ action: 'deny' });
    expect(onOpenInNewTab).toHaveBeenCalledTimes(1);
    expect(onBlocked).toHaveBeenCalledWith('javascript:alert(1)', 'BLOCKED_POPUP');
  });
});
