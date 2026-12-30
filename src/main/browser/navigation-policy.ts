import type { Event, HandlerDetails, WebContents } from 'electron';
import { createLogger, sanitizeUrlForLog } from '../../shared/logger';
import { isAllowedNavigationUrl, isAllowedRendererUrl } from './url';

const logger = createLogger('navigation-policy');

export interface NavigationPolicyTarget {
  on(event: 'will-navigate', listener: (event: Event, url: string) => void): unknown;
  on(event: 'will-redirect', listener: (event: Event, url: string) => void): unknown;
  on(event: 'will-attach-webview', listener: (event: Event) => void): unknown;
  removeListener?(event: 'will-navigate', listener: (event: Event, url: string) => void): unknown;
  removeListener?(event: 'will-redirect', listener: (event: Event, url: string) => void): unknown;
  removeListener?(event: 'will-attach-webview', listener: (event: Event) => void): unknown;
  setWindowOpenHandler(handler: (details: HandlerDetails) => { action: 'deny' }): void;
}

export interface TabNavigationPolicyOptions {
  onOpenInNewTab?: (url: string, background: boolean) => void;
  onBlockedNavigation?: (url: string, reason: string) => void;
}

/**
 * Enforces strict navigation and popup restrictions on the trusted application UI window.
 * The UI window may only display its allowlisted local renderer document and can never
 * navigate to external origins, redirect, embed <webview>, or open popups.
 */
export function attachMainWindowNavigationPolicy(
  webContents: NavigationPolicyTarget | WebContents,
  allowedRendererUrl: string,
): () => void {
  const onWillNavigate = (event: Event, url: string): void => {
    if (!isAllowedRendererUrl(url, allowedRendererUrl)) {
      event.preventDefault();
      logger.warn('Blocked main window navigation attempt', {
        target: sanitizeUrlForLog(url),
      });
    }
  };

  const onWillRedirect = (event: Event, url: string): void => {
    event.preventDefault();
    logger.warn('Blocked main window redirect attempt', {
      target: sanitizeUrlForLog(url),
    });
  };

  const onWillAttachWebview = (event: Event): void => {
    event.preventDefault();
    logger.warn('Blocked webview attachment in main window');
  };

  webContents.on('will-navigate', onWillNavigate);
  webContents.on('will-redirect', onWillRedirect);
  webContents.on('will-attach-webview', onWillAttachWebview);
  webContents.setWindowOpenHandler((details) => {
    logger.warn('Blocked window.open in main window', {
      target: sanitizeUrlForLog(details.url),
    });
    return { action: 'deny' };
  });

  return () => {
    webContents.removeListener?.('will-navigate', onWillNavigate);
    webContents.removeListener?.('will-redirect', onWillRedirect);
    webContents.removeListener?.('will-attach-webview', onWillAttachWebview);
  };
}

/**
 * Enforces URL scheme restrictions and popup handling on untrusted remote web tabs.
 * Popups are always denied as native windows; valid HTTP(S) popup URLs may optionally
 * be converted into controlled tabs via onOpenInNewTab.
 */
export function attachTabNavigationPolicy(
  webContents: NavigationPolicyTarget | WebContents,
  options: TabNavigationPolicyOptions = {},
): () => void {
  const onWillNavigate = (event: Event, url: string): void => {
    if (!isAllowedNavigationUrl(url)) {
      event.preventDefault();
      logger.warn('Blocked disallowed tab navigation', {
        target: sanitizeUrlForLog(url),
      });
      options.onBlockedNavigation?.(url, 'DISALLOWED_PROTOCOL');
    }
  };

  const onWillRedirect = (event: Event, url: string): void => {
    if (!isAllowedNavigationUrl(url)) {
      event.preventDefault();
      logger.warn('Blocked disallowed tab redirect', {
        target: sanitizeUrlForLog(url),
      });
      options.onBlockedNavigation?.(url, 'DISALLOWED_PROTOCOL');
    }
  };

  const onWillAttachWebview = (event: Event): void => {
    event.preventDefault();
    logger.warn('Blocked webview attachment in tab');
  };

  webContents.on('will-navigate', onWillNavigate);
  webContents.on('will-redirect', onWillRedirect);
  webContents.on('will-attach-webview', onWillAttachWebview);

  webContents.setWindowOpenHandler((details) => {
    const targetUrl = details.url;
    if (isAllowedNavigationUrl(targetUrl)) {
      logger.info('Converted popup request to controlled tab', {
        target: sanitizeUrlForLog(targetUrl),
      });
      // Ctrl+click and middle click keep the current page in front.
      options.onOpenInNewTab?.(targetUrl, details.disposition === 'background-tab');
    } else {
      logger.warn('Blocked unsafe popup request', {
        target: sanitizeUrlForLog(targetUrl),
      });
      options.onBlockedNavigation?.(targetUrl, 'BLOCKED_POPUP');
    }
    return { action: 'deny' };
  });

  return () => {
    webContents.removeListener?.('will-navigate', onWillNavigate);
    webContents.removeListener?.('will-redirect', onWillRedirect);
    webContents.removeListener?.('will-attach-webview', onWillAttachWebview);
  };
}
