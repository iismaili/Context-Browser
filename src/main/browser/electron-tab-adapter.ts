import type { BrowserWindow, Rectangle } from 'electron';
import { WebContentsView, session } from 'electron';
import { createLogger, sanitizeUrlForLog } from '../../shared/logger';
import type { TabHostAdapter, TabViewAdapter, TabWebContentsAdapter } from './tab-manager';

const logger = createLogger('electron-tab-adapter');
const TAB_SESSION_PARTITION = 'context-browser-web';

let tabSessionConfigured = false;

export function configureTabWebSession(): void {
  if (tabSessionConfigured) {
    return;
  }
  tabSessionConfigured = true;

  const webSession = session.fromPartition(TAB_SESSION_PARTITION);

  webSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    logger.warn('Denied permission request from remote tab', { permission });
    callback(false);
  });

  webSession.on('will-download', (event, item) => {
    event.preventDefault();
    logger.warn('Blocked unexpected file download in Phase 1', {
      source: sanitizeUrlForLog(item.getURL()),
    });
  });
}

class ElectronTabViewAdapter implements TabViewAdapter {
  public readonly rawView: WebContentsView;

  constructor(partitionName: string) {
    const webSession = session.fromPartition(partitionName);
    this.rawView = new WebContentsView({
      webPreferences: {
        session: webSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
        spellcheck: true,
      },
    });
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

  destroy(): void {
    if (!this.rawView.webContents.isDestroyed()) {
      this.rawView.webContents.close({ waitForBeforeUnload: false });
    }
  }
}

export function createElectronTabView(): TabViewAdapter {
  return new ElectronTabViewAdapter(TAB_SESSION_PARTITION);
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
