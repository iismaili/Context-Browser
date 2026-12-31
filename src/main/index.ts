import { app, BrowserWindow } from 'electron';
import { createLogger, sanitizeErrorMessage } from '../shared/logger';
import { showSetup } from './services/setup';
import { startLocalServices, stopLocalServices, localServices } from './services';
import { APP_ID, APP_PRODUCT_NAME, createMainWindow } from './window';

const logger = createLogger('main');

app.setName(APP_PRODUCT_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception in main process', {
    reason: sanitizeErrorMessage(error),
  });
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection in main process', {
    reason: sanitizeErrorMessage(reason),
  });
});

// Defense-in-depth: prevent <webview> attachment across every WebContents in the app.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    logger.warn('Blocked global webview attachment attempt');
  });
});

// Two copies would write the same history and settings files.
const isFirst = app.requestSingleInstanceLock();
if (!isFirst) app.quit();
app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows();
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

void app
  .whenReady()
  .then(() => {
    if (!isFirst) return;
    startLocalServices();
    const { window } = createMainWindow();
    window.once('show', () => {
      void showSetup(window, localServices).catch(() => logger.warn('Setup could not finish'));
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  })
  .catch((error: unknown) => {
    logger.error('Application failed to start', {
      reason: sanitizeErrorMessage(error),
    });
    app.quit();
  });

let servicesStopped = false;
app.on('will-quit', (event) => {
  if (servicesStopped) return;
  event.preventDefault();
  void stopLocalServices().finally(() => {
    servicesStopped = true;
    // Electron ignores a new quit until this event is over, and then the app would never end.
    setTimeout(() => app.quit(), 0);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
