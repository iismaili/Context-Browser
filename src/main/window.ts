import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, screen } from 'electron';
import { reportFileName } from '../shared/report';
import { withoutPassage } from '../shared/text-fragment';
import { createLogger, sanitizeErrorMessage } from '../shared/logger';
import {
  clearSiteData,
  configureTabWebSession,
  createElectronTabHost,
  createElectronReaderView,
  createElectronTabView,
  downloads,
  downloadUrl,
  flushSiteData,
  loadSiteIcon,
  type TabViewHooks,
} from './browser/electron-tab-adapter';
import { attachMainWindowNavigationPolicy } from './browser/navigation-policy';
import { printReport } from './browser/report-pdf';
import { buildPageMenu, buildTabMenu } from './browser/page-menu';
import {
  BookmarkStore,
  loadReaderStyle,
  loadWindowState,
  saveReaderStyle,
  saveWindowState,
  SessionStore,
} from './browser/session-store';
import {
  MAIN_SHORTCUTS,
  matchBrowserShortcut,
  runBrowserShortcut,
  type BrowserShortcut,
} from './browser/shortcuts';
import { TabManager } from './browser/tab-manager';
import { DEFAULT_INITIAL_URL, parseAndValidateWebUrl } from './browser/url';
import { IPC_EVENT_CHANNELS } from './ipc/channels';
import { registerIpcHandlers } from './ipc/handlers';
import { createContextRuntime } from './context-integration/runtime';
import { registerContextIpc } from './context-integration/ipc';
import { localServices, researchEnvironment } from './services';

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
  const rendererHtmlPath = path.resolve(__dirname, '../renderer/index.html');
  const preloadScriptPath = path.resolve(__dirname, '../preload/index.js');
  const allowedRendererUrl = pathToFileURL(rendererHtmlPath).toString();

  const windowStatePath = path.join(app.getPath('userData'), 'window-state.json');
  const savedWindow = loadWindowState(
    windowStatePath,
    { width: MIN_WINDOW_WIDTH, height: MIN_WINDOW_HEIGHT },
    screen.getPrimaryDisplay().workAreaSize,
  );
  const window = new BrowserWindow({
    width: savedWindow?.width ?? INITIAL_WINDOW_WIDTH,
    height: savedWindow?.height ?? INITIAL_WINDOW_HEIGHT,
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

  const sendToUi = (channel: string, payload: unknown): void => {
    if (!window.isDestroyed() && !uiContents.isDestroyed()) uiContents.send(channel, payload);
  };
  configureTabWebSession();
  downloads.onChange = (list) => sendToUi(IPC_EVENT_CHANNELS.DOWNLOADS_UPDATED, list);

  const handleShortcut = (shortcut: BrowserShortcut): void => {
    if (shortcut === 'fullscreen') window.setFullScreen(!window.isFullScreen());
    else if (shortcut === 'save-pdf') void savePage();
    else runBrowserShortcut(shortcut, tabManager, uiContents);
  };
  let savingPage = false;
  const savePage = async (): Promise<void> => {
    const page = tabManager.getVisiblePage();
    if (!page || savingPage || window.isDestroyed()) return;
    savingPage = true;
    try {
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        title: 'Sayfayı PDF olarak kaydet',
        defaultPath: path.join(app.getPath('documents'), reportFileName(page.title)),
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (canceled || !filePath) return;
      try {
        const pdf = await page.toPdf();
        await writeFile(filePath, pdf);
        downloads.addSaved(filePath, pdf.byteLength);
      } catch (error: unknown) {
        logger.warn('Could not save page', { reason: sanitizeErrorMessage(error) });
        downloads.addSaved(filePath, null);
      }
    } finally {
      savingPage = false;
    }
  };
  const hungPages = new Map<string, AbortController>();
  let fullscreenBeforePage = false;

  const readerStylePath = path.join(app.getPath('userData'), 'reader-style.json');
  const viewHooks: TabViewHooks = {
    onShortcut: (shortcut) => {
      if (!window.isDestroyed() && !uiContents.isDestroyed()) {
        handleShortcut(shortcut);
      }
    },
    onZoom: (direction) => tabManager.zoom(direction),
    onContextMenu: (params, view) => {
      const page = tabManager.pageOf(view);
      if (!page || window.isDestroyed()) return;
      const tabId = page.id;
      Menu.buildFromTemplate(
        buildPageMenu(params, {
          canGoBack: page.canGoBack,
          canGoForward: page.canGoForward,
          back: () => tabManager.goBack(tabId),
          forward: () => tabManager.goForward(tabId),
          reload: () => tabManager.reload(tabId),
          savePdf: () => void savePage(),
          reading: Boolean(page.reader),
          toggleReader: () => handleShortcut('reader'),
          openInBackground: (url) => tabManager.createTab(url, { background: true }),
          copy: (text) => void clipboard.writeText(text),
          saveImage: (url) => downloadUrl(url),
          search: (query) => {
            uiContents.focus();
            sendToUi(IPC_EVENT_CHANNELS.SEARCH_REQUESTED, query);
          },
          keep: (text) => {
            const { title } = page;
            const url = withoutPassage(page.url);
            let saved = false;
            try {
              const added = contextRuntime.notebook?.add({
                topic: '',
                title: '',
                text: '',
                quotes: [{ title, url, text }],
              });
              saved = added === 'added' || added === 'known';
            } catch (error: unknown) {
              logger.warn('Could not keep passage', { reason: sanitizeErrorMessage(error) });
            }
            sendToUi(IPC_EVENT_CHANNELS.NOTEBOOK_CLIPPED, saved);
          },
        }),
      ).popup({ window });
    },
  };
  const tabManager: TabManager = new TabManager({
    loadIcon: loadSiteIcon,
    onUnresponsive: (tabId, title) => {
      if (window.isDestroyed() || hungPages.has(tabId)) return;
      const waiting = new AbortController();
      hungPages.set(tabId, waiting);
      void dialog
        .showMessageBox(window, {
          type: 'warning',
          message: 'Sayfa yanıt vermiyor.',
          detail: `“${title}” dondu. Bekleyebilir veya sayfayı yeniden başlatabilirsin; yeniden başlatınca sayfaya yazdıkların silinir.`,
          buttons: ['Bekle', 'Yeniden başlat'],
          defaultId: 0,
          cancelId: 0,
          signal: waiting.signal,
        })
        .then(({ response }) => {
          if (response === 1 && !waiting.signal.aborted) tabManager.restartPage(tabId);
        })
        .finally(() => hungPages.delete(tabId));
    },
    // The page recovered or was closed, so the question is no longer needed.
    onResponsive: (tabId) => hungPages.get(tabId)?.abort(),
    onLinkHover: (url) => sendToUi(IPC_EVENT_CHANNELS.LINK_HOVERED, url),
    onPageFullscreen: (enabled) => {
      if (window.isDestroyed()) return;
      if (enabled) fullscreenBeforePage = window.isFullScreen();
      window.setFullScreen(enabled || fullscreenBeforePage);
    },
    host: createElectronTabHost(window),
    createView: () => createElectronTabView(viewHooks),
    createReader: () => createElectronReaderView(viewHooks),
    readerStyle: loadReaderStyle(readerStylePath),
    onReaderStyle: (style) => saveReaderStyle(readerStylePath, style),
    defaultUrl: resolveInitialTabUrl(),
    onStateChange: (state) => {
      sendToUi(IPC_EVENT_CHANNELS.TABS_UPDATED, state);
      sessionStore.schedule();
    },
  });
  const sessionStore = new SessionStore(path.join(app.getPath('userData'), 'open-tabs.json'), () =>
    tabManager.getSavedTabs(),
  );

  uiContents.on('before-input-event', (event, input) => {
    const shortcut = matchBrowserShortcut(input);
    if (!shortcut || !MAIN_SHORTCUTS.has(shortcut)) return;
    // Electron's default menu would zoom the toolbar itself and break the page layout.
    event.preventDefault();
    handleShortcut(shortcut);
  });
  uiContents.on('context-menu', (_event, params) => {
    const items = buildPageMenu(params);
    if (items.length) Menu.buildFromTemplate(items).popup({ window });
  });

  // Start in graph mode so the native web surface cannot cover the graph home during bootstrap.
  tabManager.setContextMode(true);

  const disposeIpc = registerIpcHandlers(
    ipcMain,
    tabManager,
    {
      expectedSenderId: window.webContents.id,
      allowedRendererUrl,
    },
    {
      clearSiteData,
      saveReport: async (query, html) => {
        const { canceled, filePath } = await dialog.showSaveDialog(window, {
          title: 'Raporu kaydet',
          defaultPath: path.join(app.getPath('documents'), reportFileName(query)),
          filters: [
            { name: 'PDF', extensions: ['pdf'] },
            { name: 'Web sayfası', extensions: ['html'] },
          ],
        });
        if (canceled || !filePath) return null;
        const asPage = /\.html?$/i.test(filePath);
        const content = asPage ? Buffer.from(html) : await printReport(html);
        await writeFile(filePath, content);
        downloads.addSaved(filePath, content.byteLength);
        return path.basename(filePath);
      },
      saveImage: async (query, png) => {
        const { canceled, filePath } = await dialog.showSaveDialog(window, {
          title: 'Grafiği resim olarak kaydet',
          defaultPath: path.join(
            app.getPath('pictures'),
            reportFileName(query).replace(/\.pdf$/, '.png'),
          ),
          filters: [{ name: 'PNG resmi', extensions: ['png'] }],
        });
        if (canceled || !filePath) return null;
        await writeFile(filePath, png);
        downloads.addSaved(filePath, png.byteLength);
        return path.basename(filePath);
      },
      showTabMenu: (tabId) => {
        const { tabs } = tabManager.getState();
        const index = tabs.findIndex((tab) => tab.id === tabId);
        if (index === -1 || window.isDestroyed()) return;
        Menu.buildFromTemplate(
          buildTabMenu(
            {
              hasWebPage: tabManager.hasWebPage(tabId),
              muted: tabs[index]?.muted === true,
              index,
              count: tabs.length,
            },
            {
              reload: () => tabManager.reload(tabId),
              duplicate: () => tabManager.duplicateTab(tabId),
              toggleMute: () => tabManager.toggleMute(tabId),
              close: () => tabManager.closeTab(tabId),
              closeOthers: () => tabManager.closeOtherTabs(tabId),
              closeRight: () => tabManager.closeOtherTabs(tabId, true),
            },
          ),
        ).popup({ window });
      },
      downloads,
      bookmarks: new BookmarkStore(path.join(app.getPath('userData'), 'bookmarks.json')),
    },
  );

  const contextRuntime = createContextRuntime(app.getPath('userData'), researchEnvironment());
  const disposeContext = registerContextIpc(
    ipcMain,
    tabManager,
    {
      expectedSenderId: uiContents.id,
      allowedRendererUrl,
    },
    contextRuntime,
    localServices,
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
      if (savedWindow?.maximized) window.maximize();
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
    sessionStore.flush();
    flushSiteData();
    tabManager.disposeAll();
    logger.info('Main window resources released');
  };
  window.on('close', (event) => {
    const active = resourcesReleased ? 0 : downloads.activeCount();
    if (active > 0) {
      const choice = dialog.showMessageBoxSync(window, {
        type: 'warning',
        message: active === 1 ? 'Bir indirme sürüyor.' : `${active} indirme sürüyor.`,
        detail: 'Şimdi kapatırsan yarım kalır ve yeniden indirmen gerekir.',
        buttons: ['İndirmeye devam et', 'Yine de kapat'],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice === 0) {
        event.preventDefault();
        return;
      }
    }
    if (!resourcesReleased) {
      const { width, height } = window.getNormalBounds();
      saveWindowState(windowStatePath, { width, height, maximized: window.isMaximized() });
    }
    releaseResources();
  });
  window.once('closed', () => {
    releaseResources(); // Defensive fallback for forced destruction.
    disposeIpc();
    if (!uiContents.isDestroyed()) detachNavPolicy();
  });

  void window
    .loadFile(rendererHtmlPath)
    .then(() => {
      if (!resourcesReleased && !window.isDestroyed()) {
        // Read before the first state change can overwrite the file.
        const saved = sessionStore.load();
        tabManager.createTab();
        for (const { url, title } of saved) tabManager.createTab(url, { deferred: true, title });
      }
    })
    .catch((error: unknown) => {
      logger.error('Failed to initialize application window', {
        reason: sanitizeErrorMessage(error),
      });
    });

  return { window, tabManager };
}
