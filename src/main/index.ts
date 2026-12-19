import { app, BrowserWindow } from 'electron';
import { createLogger, sanitizeErrorMessage } from '../shared/logger';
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

void app
  .whenReady()
  .then(() => {
    createMainWindow();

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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
