import { app, BrowserWindow, ipcMain, shell, type IpcMainEvent } from 'electron';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LocalServices } from '../context-integration/ipc';
import { answersOrigin, probe } from './local-services';
import { modelDownload, QWEN_BYTES } from './downloads';
import { engine, modelPort } from './index';
import { checkSpace, installTool, pullModel, SetupError, type Progress } from './installer';
import { SETUP_ACTION, SETUP_STATE, type SetupState } from '../../shared/setup';
import type { ServiceId, ServiceState } from '../../shared/local-services';

const qwen = 'Qwen 2.5 · 7B';
const titles: Record<ServiceId, string> = {
  search: 'SearXNG · Web araması',
  model: 'Ollama · Model çalıştırıcı',
  answers: 'Yanıt motoru',
};
const states: Record<ServiceState, string> = {
  running: 'Hazır',
  external: 'Hazır',
  missing: 'Kurulacak',
  failed: 'Başlatılamadı',
  starting: 'Başlatılıyor',
};
const gigabytes = (bytes: number) => (bytes / 1e9).toFixed(1).replace('.', ',') + ' GB';
const ready = (s: ServiceState) => s === 'running' || s === 'external';
export async function inspectSetup(services: LocalServices) {
  await Promise.all(services.list().map((s) => services.ready(s.id, 8000)));
  const list = services.list();
  const items = list.map((s) => ({
    name: titles[s.id],
    status:
      s.state === 'missing' && s.id === 'model'
        ? gigabytes(modelDownload()?.size ?? 0)
        : states[s.state],
    ready: ready(s.state),
  }));
  const answers = list.find((s) => s.id === 'answers');
  if (answers) {
    const health = ready(answers.state)
      ? await probe(
          answersOrigin(process.env) + '/health',
          (body) => (JSON.parse(body) as { model?: boolean }).model === true,
        )
      : 'down';
    const present = health === 'up';
    items.push({
      name: qwen,
      status: present ? 'Hazır' : ready(answers.state) ? '4,7 GB' : 'Kontrol bekliyor',
      ready: present,
    });
  }
  return items;
}

type Item = Awaited<ReturnType<typeof inspectSetup>>[number];
/** What the missing parts will cost, in words. */
export function setupHint(items: readonly Item[], memory = os.totalmem()): string {
  const missing = (name: string) => items.some((i) => i.name === name && !i.ready);
  const runner = missing(titles.model) ? (modelDownload()?.size ?? 0) : 0;
  const model = missing(qwen) ? QWEN_BYTES : 0;
  const python = missing(titles.search) || missing(titles.answers) ? 200e6 : 0;
  const download = runner + model + python;
  if (!download) return '';
  const size = `Yaklaşık ${gigabytes(download)} indirilecek, ${gigabytes(runner * 3 + model + python * 5)} boş alan gerekiyor.`;
  return memory < 7.5e9
    ? size + ' Bilgisayarının belleği 8 GB’ın altında; model çok yavaş çalışabilir.'
    : size;
}

export async function installMissing(
  services: LocalServices,
  profile: string,
  signal: AbortSignal,
  progress: Progress,
  onReady?: (id: ServiceId) => void,
) {
  for (const id of ['search', 'model', 'answers'] as const) {
    signal.throwIfAborted();
    const service = services.list().find((s) => s.id === id);
    if (!service || ready(service.state)) continue;
    if (service.state === 'missing') {
      if (id === 'search' && process.env['CONTEXT_BROWSER_SEARXNG_DIR'])
        throw new SetupError('Özel SearXNG klasörünü kontrol et.');
      await installTool(
        { profile, appPath: app.getAppPath(), engine: engine() },
        id,
        signal,
        progress,
      );
    }
    signal.throwIfAborted();
    progress(titles[id] + ' başlatılıyor');
    if (service.state !== 'starting') await services.restart(id);
    for (
      let n = 0;
      n < 90 && services.list().some((s) => s.id === id && s.state === 'starting');
      n++
    ) {
      signal.throwIfAborted();
      await services.ready(id, 500);
    }
    if (!services.list().some((s) => s.id === id && ready(s.state)))
      throw new SetupError(titles[id] + ' başlatılamadı. Kurulum rehberini kontrol et.');
    onReady?.(id);
  }
  signal.throwIfAborted();
  if (
    services.list().some((s) => s.id === 'answers') &&
    (await inspectSetup(services)).some((s) => s.name === qwen && !s.ready)
  ) {
    signal.throwIfAborted();
    await checkSpace(profile, 5e9);
    await pullModel(modelPort(), signal, progress);
  }
}

export async function showSetup(parent: BrowserWindow, services: LocalServices): Promise<void> {
  await services.ready('search', 0);
  if (!services.list().length || parent.isDestroyed()) return;
  const profile = app.getPath('userData');
  const marker = path.join(profile, 'setup-v2');
  const items = await inspectSetup(services);
  const complete = () => items.every((i) => i.ready);
  // Later on a stopped service must not lock the user out of the browser.
  const required = !existsSync(marker);
  if (parent.isDestroyed() || (complete() && existsSync(marker))) return;
  const file = path.join(__dirname, '../setup.html');
  const win = new BrowserWindow({
    parent,
    modal: true,
    show: false,
    width: 590,
    height: 635,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#11141d',
    webPreferences: {
      preload: path.join(__dirname, '../preload/setup.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenu(null);
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('will-redirect', (e) => e.preventDefault());
  let job: AbortController | undefined;
  const send = (stage: SetupState['stage'], message: string, done?: number, total?: number) => {
    if (win.isDestroyed() || wc.isDestroyed()) return;
    const state: SetupState = {
      stage,
      items,
      message,
      hint: setupHint(items),
      required,
      ...(done !== undefined && total ? { done, total } : {}),
    };
    wc.send(SETUP_STATE, state);
  };
  const refresh = async () => items.splice(0, items.length, ...(await inspectSetup(services)));
  const run = async () => {
    const controller = new AbortController();
    job = controller;
    const progress: Progress = (message, done, total) => {
      if (!controller.signal.aborted) send('working', message, done, total);
    };
    try {
      progress('Bileşenler kontrol ediliyor');
      await installMissing(services, profile, controller.signal, progress, (id) => {
        const item = items.find((i) => i.name === titles[id]);
        if (item) {
          item.ready = true;
          item.status = 'Hazır';
        }
      });
      await refresh();
      controller.signal.throwIfAborted();
      if (!complete()) throw new SetupError('Bazı bileşenler henüz hazır değil. Tekrar dene.');
      await writeFile(marker, 'ready', { mode: 0o600 });
      send('ready', 'Kurulum tamamlandı. Artık araştırmaya başlayabilirsin.');
    } catch (error) {
      if (!win.isDestroyed()) {
        await refresh();
        send(
          'error',
          controller.signal.aborted
            ? 'Kurulum durduruldu. Tamamlanan bileşenler korunuyor.'
            : error instanceof SetupError
              ? error.message
              : 'Kurulum tamamlanamadı. Bağlantını ve boş alanı kontrol et.',
        );
      }
    } finally {
      job = undefined;
    }
  };
  const receive = (event: IpcMainEvent, action: unknown) => {
    if (
      event.sender !== wc ||
      event.senderFrame !== wc.mainFrame ||
      wc.getURL() !== pathToFileURL(file).href
    )
      return;
    if (action === 'cancel') {
      if (job) send('working', 'Kurulum durduruluyor…');
      job?.abort();
      return;
    }
    if (job) return;
    if (action === 'close') win.close();
    else if (action === 'guide') void shell.openPath(path.join(app.getAppPath(), 'README.md'));
    else if (action === 'start') void run();
  };
  ipcMain.on(SETUP_ACTION, receive);
  win.once('closed', () => {
    ipcMain.removeListener(SETUP_ACTION, receive);
    job?.abort();
    if (required && !complete()) app.quit();
  });
  wc.on('did-finish-load', () => {
    if (complete()) {
      void writeFile(marker, 'ready', { mode: 0o600 }).catch(() =>
        send('error', 'Kurulum durumu kaydedilemedi.'),
      );
      send('ready', 'Her şey hazır. Adres çubuğuna bir konu yazarak başla.');
    } else
      send(
        'offer',
        required
          ? 'Araştırma için bu araçlar şart. Kurulum tek tıkla yapılır, kurulu olanlar korunur.'
          : 'Eksik araçlar yalnızca bu profil için kurulacak. Kurulu bileşenlerin korunacak.',
      );
    win.show();
  });
  await win.loadFile(file);
}
