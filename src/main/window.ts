import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain } from 'electron';
import { createLogger, sanitizeErrorMessage } from '../shared/logger';
import {
  configureTabWebSession,
  createElectronTabHost,
  createElectronTabView,
} from './browser/electron-tab-adapter';
import { attachMainWindowNavigationPolicy } from './browser/navigation-policy';
import { TabManager } from './browser/tab-manager';
import { DEFAULT_INITIAL_URL, parseAndValidateWebUrl } from './browser/url';
import { IPC_EVENT_CHANNELS } from './ipc/channels';
import { registerIpcHandlers } from './ipc/handlers';
import { createContextRuntime } from './context-integration/runtime';
import { registerContextIpc } from './context-integration/ipc';

const logger = createLogger('main-window');

export const APP_PRODUCT_NAME = 'Context Browser';
export const APP_ID = 'com.contextbrowser.desktop';
export const INITIAL_WINDOW_WIDTH = 1280;
export const INITIAL_WINDOW_HEIGHT = 800;
export const MIN_WINDOW_WIDTH = 800;
export const MIN_WINDOW_HEIGHT = 600;

const UI_CSP_HEADER = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function resolveInitialTabUrl(): string {
  const envUrl = process.env['CONTEXT_BROWSER_DEFAULT_URL'];
  if (!envUrl) {
    return DEFAULT_INITIAL_URL;
  }
  const validated = parseAndValidateWebUrl(envUrl);
  if (!validated.ok) {
    logger.warn('Ignoring invalid CONTEXT_BROWSER_DEFAULT_URL env override');
    return DEFAULT_INITIAL_URL;
  }
  return validated.url;
}

export interface MainWindowHandle {
  window: BrowserWindow;
  tabManager: TabManager;
}

export function createMainWindow(): MainWindowHandle {
  configureTabWebSession();

  const rendererHtmlPath = path.resolve(__dirname, '../renderer/index.html');
  const preloadScriptPath = path.resolve(__dirname, '../preload/index.js');
  const allowedRendererUrl = pathToFileURL(rendererHtmlPath).toString();

  const window = new BrowserWindow({
    width: INITIAL_WINDOW_WIDTH,
    height: INITIAL_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    title: APP_PRODUCT_NAME,
    show: false,
    backgroundColor: '#111318',
    webPreferences: {
      preload: preloadScriptPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      devTools: process.env['NODE_ENV'] === 'development',
    },
  });

  // Enforce strict CSP on the trusted local UI document.
  window.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    if (details.url === allowedRendererUrl) {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [UI_CSP_HEADER],
        },
      });
      return;
    }
    callback(details.responseHeaders ? { responseHeaders: details.responseHeaders } : {});
  });

  const uiContents = window.webContents;
  const detachNavPolicy = attachMainWindowNavigationPolicy(uiContents, allowedRendererUrl);

  const tabManager = new TabManager({
    host: createElectronTabHost(window),
    createView: createElectronTabView,
    defaultUrl: resolveInitialTabUrl(),
    onStateChange: (state) => {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send(IPC_EVENT_CHANNELS.TABS_UPDATED, state);
      }
    },
  });

  // Start in graph mode so the native web surface cannot cover the graph home during bootstrap.
  tabManager.setContextMode(true);

  const disposeIpc = registerIpcHandlers(ipcMain, tabManager, {
    expectedSenderId: window.webContents.id,
    allowedRendererUrl,
  });

  const disposeContext = registerContextIpc(
    ipcMain,
    tabManager,
    {
      expectedSenderId: uiContents.id,
      allowedRendererUrl,
    },
    createContextRuntime(app.getPath('userData')),
  );

  let resourcesReleased = false;
  const onLayoutTrigger = (): void => {
    if (!resourcesReleased) tabManager.updateLayout();
  };

  window.on('resize', onLayoutTrigger);
  window.on('maximize', onLayoutTrigger);
  window.on('unmaximize', onLayoutTrigger);
  window.on('enter-full-screen', onLayoutTrigger);
  window.on('leave-full-screen', onLayoutTrigger);

  window.once('ready-to-show', () => {
    if (!resourcesReleased) {
      window.show();
      tabManager.updateLayout();
    }
  });

  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    logger.error('Failed to load application UI renderer', {
      errorCode,
      errorDescription,
    });
  });

  window.webContents.on('render-process-gone', (_event, details) => {
    logger.error('Application UI renderer process exited unexpectedly', {
      reason: details.reason,
      exitCode: details.exitCode,
    });
  });

  // Detach owned WebContentsViews while their native parent still exists. Waiting
  // until "closed" can access a destroyed native view during window teardown.
  const releaseResources = (): void => {
    if (resourcesReleased) return;
    resourcesReleased = true;
    window.removeListener('resize', onLayoutTrigger);
    window.removeListener('maximize', onLayoutTrigger);
    window.removeListener('unmaximize', onLayoutTrigger);
    window.removeListener('enter-full-screen', onLayoutTrigger);
    window.removeListener('leave-full-screen', onLayoutTrigger);
    disposeContext();
    tabManager.disposeAll();
    logger.info('Main window resources released');
  };
  window.on('close', releaseResources);
  window.once('closed', () => {
    releaseResources(); // Defensive fallback for forced destruction.
    disposeIpc();
    if (!uiContents.isDestroyed()) detachNavPolicy();
  });

  void window
    .loadFile(rendererHtmlPath)
    .then(() => {
      if (!resourcesReleased && !window.isDestroyed()) {
        tabManager.createTab();
      }
    })
    .catch((error: unknown) => {
      logger.error('Failed to initialize application window', {
        reason: sanitizeErrorMessage(error),
      });
    });

  return { window, tabManager };
}
