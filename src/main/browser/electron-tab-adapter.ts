import type { BrowserWindow, ContextMenuParams, Rectangle, WebPreferences } from 'electron';
import { WebContentsView, session, shell } from 'electron';
import { DownloadTracker } from './downloads';
import { createIconLoader } from './site-icon';
import { createLogger, sanitizeUrlForLog } from '../../shared/logger';
import type { ReaderStyle } from '../../shared/reader';
import { extractArticle } from './reader-extract';
import type { ReaderArticle } from './reader-page';
import { ReaderDocument, readerWebPreferences } from './reader-view';
import { matchBrowserShortcut, type BrowserShortcut } from './shortcuts';
import type {
  ReaderViewAdapter,
  TabHostAdapter,
  TabViewAdapter,
  TabWebContentsAdapter,
} from './tab-manager';

const logger = createLogger('electron-tab-adapter');
/** "persist:" keeps cookies and site storage on disk, so sign-ins survive a restart. */
const TAB_SESSION_PARTITION = 'persist:context-browser-web';
/** Page scripts live in world 0 and cannot see or change what runs in this one. */
const READER_WORLD = 1977;
const READ_TIMEOUT_MS = 10_000;

let tabSessionConfigured = false;
export const downloads = new DownloadTracker((file) => shell.showItemInFolder(file));

export interface TabViewHooks {
  onShortcut?: (shortcut: BrowserShortcut) => void;
  onContextMenu?: (params: ContextMenuParams, view: TabViewAdapter) => void;
  onZoom?: (direction: 1 | -1) => void;
}

/** Remove everything websites stored: cookies, sign-ins, local storage and cached files. */
export async function clearSiteData(): Promise<void> {
  const webSession = session.fromPartition(TAB_SESSION_PARTITION);
  await Promise.all([
    webSession.clearStorageData(),
    webSession.clearCache(),
    webSession.clearAuthCache(),
  ]);
  await webSession.cookies.flushStore();
}

/** Cookies are written with a delay; a sign-in made just before closing must not be lost. */
export function flushSiteData(): void {
  const webSession = session.fromPartition(TAB_SESSION_PARTITION);
  webSession.flushStorageData();
  webSession.cookies.flushStore().catch(() => logger.warn('Could not flush cookies'));
}

/** Icons are requested like any other image of the page, with the website session. */
export const loadSiteIcon = createIconLoader((url, init) =>
  session.fromPartition(TAB_SESSION_PARTITION).fetch(url, init),
);

export function downloadUrl(url: string): void {
  session.fromPartition(TAB_SESSION_PARTITION).downloadURL(url);
}

export function configureTabWebSession(): void {
  if (tabSessionConfigured) {
    return;
  }
  tabSessionConfigured = true;

  const webSession = session.fromPartition(TAB_SESSION_PARTITION);

  webSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    // Browsers allow this after a click; Esc always leaves it.
    if (permission === 'fullscreen') {
      callback(true);
      return;
    }
    logger.warn('Denied permission request from remote tab', { permission });
    callback(false);
  });

  // No save path is set, so Electron asks the user where to save every file, or to cancel.
  // Files are never opened or run.
  webSession.on('will-download', (_event, item) => {
    logger.info('Download requested', { source: sanitizeUrlForLog(item.getURL()) });
    downloads.add(item);
  });
}

class ElectronTabViewAdapter implements TabViewAdapter {
  public readonly rawView: WebContentsView;

  constructor(webPreferences: WebPreferences, { onShortcut, onContextMenu, onZoom }: TabViewHooks) {
    this.rawView = new WebContentsView({ webPreferences });
    const contents = this.rawView.webContents;
    if (onContextMenu) contents.on('context-menu', (_event, params) => onContextMenu(params, this));
    if (onZoom)
      contents.on('zoom-changed', (_event, direction) => onZoom(direction === 'in' ? 1 : -1));
    if (onShortcut) {
      contents.on('before-input-event', (event, input) => {
        const shortcut = matchBrowserShortcut(input);
        if (!shortcut) return;
        // Also stops Electron's default menu, where Ctrl+W would close the whole window.
        event.preventDefault();
        // Closing a tab destroys these webContents, so leave their event dispatch first.
        setImmediate(() => onShortcut(shortcut));
      });
    }
  }

  get webContents(): TabWebContentsAdapter {
    return this.rawView.webContents;
  }

  setBounds(bounds: Rectangle): void {
    this.rawView.setBounds(bounds);
  }

  setVisible(visible: boolean): void {
    this.rawView.setVisible(visible);
  }

  exitFullscreen(): void {
    this.rawView.webContents
      .executeJavaScript('document.fullscreenElement && document.exitFullscreen()')
      .catch(() => {});
  }

  killPage(): boolean {
    // forcefullyCrashRenderer() does not end a page that is stuck in a script on Linux.
    const pid = this.rawView.webContents.getOSProcessId();
    // Zero would address this app's own process group.
    if (!(pid > 0)) return false;
    try {
      return process.kill(pid, 'SIGKILL');
    } catch {
      return false;
    }
  }

  async readArticle(): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined;
    // A page that is busy with its own scripts would never answer.
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Page did not answer in time')), READ_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        this.rawView.webContents.executeJavaScriptInIsolatedWorld(READER_WORLD, [
          { code: `(${extractArticle.toString()})()` },
        ]),
        late,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  focus(): void {
    this.rawView.webContents.focus();
  }

  toPdf(): Promise<Uint8Array> {
    return this.rawView.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
  }

  destroy(): void {
    if (!this.rawView.webContents.isDestroyed()) {
      this.rawView.webContents.close({ waitForBeforeUnload: false });
    }
  }
}

export function createElectronTabView(hooks: TabViewHooks = {}): TabViewAdapter {
  return new ElectronTabViewAdapter(
    {
      session: session.fromPartition(TAB_SESSION_PARTITION),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: true,
    },
    hooks,
  );
}

class ElectronReaderViewAdapter extends ElectronTabViewAdapter implements ReaderViewAdapter {
  private readonly document: ReaderDocument;

  constructor(hooks: TabViewHooks) {
    super(readerWebPreferences(), hooks);
    this.document = new ReaderDocument(this.rawView.webContents);
  }

  show(article: ReaderArticle, address: string, style: ReaderStyle): Promise<void> {
    return this.document.show(article, address, style);
  }

  setStyle(style: ReaderStyle): void {
    this.document
      .setStyle(style)
      .catch(() => logger.warn('Could not change the look of the reading mode'));
  }

  override destroy(): void {
    this.document.dispose();
    super.destroy();
  }
}

export function createElectronReaderView(hooks: TabViewHooks = {}): ReaderViewAdapter {
  return new ElectronReaderViewAdapter(hooks);
}

export function createElectronTabHost(window: BrowserWindow): TabHostAdapter {
  return {
    getContentSize(): [number, number] {
      const [width, height] = window.getContentSize();
      return [width ?? 0, height ?? 0];
    },
    addChildView(view: TabViewAdapter): void {
      if (view instanceof ElectronTabViewAdapter) {
        window.contentView.addChildView(view.rawView);
      }
    },
    removeChildView(view: TabViewAdapter): void {
      if (!window.isDestroyed() && view instanceof ElectronTabViewAdapter) {
        window.contentView.removeChildView(view.rawView);
      }
    },
  };
}
