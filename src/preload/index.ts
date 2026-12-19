import { contextBridge, ipcRenderer } from 'electron';
import { createBrowserApi } from './browser-api';

const browserApi = createBrowserApi(ipcRenderer);

contextBridge.exposeInMainWorld('contextBrowser', browserApi);
