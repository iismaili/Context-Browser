import type * as Installer from '../src/main/services/installer';
import { beforeEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { LocalServices } from '../src/main/context-integration/ipc';
import { inspectSetup, installMissing, showSetup } from '../src/main/services/setup';
import { readPull, checkFile } from '../src/main/services/installer';
import type { BrowserWindow } from 'electron';
import type { ServiceStatus } from '../src/shared/local-services';

const fake = vi.hoisted(() => ({
  probe: vi.fn(),
  install: vi.fn(),
  pull: vi.fn(),
  space: vi.fn(),
}));
vi.mock('electron', () => ({ app: { getAppPath: () => '/app' } }));
vi.mock('../src/main/services/index', () => ({ modelPort: () => 11529 }));
vi.mock('../src/main/services/local-services', () => ({
  answersOrigin: () => 'http://127.0.0.1:8767',
  probe: fake.probe,
}));
vi.mock('../src/main/services/installer', async (importOriginal) => ({
  ...(await importOriginal<typeof Installer>()),
  installTool: fake.install,
  pullModel: fake.pull,
  checkSpace: fake.space,
}));
const status = (rows: ServiceStatus[]): LocalServices => ({
  list: () => rows,
  ready: vi.fn(),
  restart: vi.fn((id) => {
    for (const row of rows) if (row.id === id) row.state = 'running';
    return Promise.resolve();
  }),
});
beforeEach(() => {
  vi.clearAllMocks();
  fake.probe.mockResolvedValue('up');
});
it('ignores unmanaged profiles and leaves healthy services and model alone', async () => {
  await showSetup({ isDestroyed: () => false } as BrowserWindow, status([]));
  await installMissing(
    status([{ id: 'answers', state: 'external', detail: '' }]),
    '/test',
    new AbortController().signal,
    vi.fn(),
  );
  expect(fake.install).not.toHaveBeenCalled();
  expect(fake.pull).not.toHaveBeenCalled();
});
it('installs only missing tools and checks Qwen separately from Ollama', async () => {
  fake.probe.mockResolvedValue('busy');
  const services = status([
    { id: 'search', state: 'external', detail: '' },
    { id: 'model', state: 'missing', detail: '' },
    { id: 'answers', state: 'running', detail: '' },
  ]);
  expect((await inspectSetup(services)).at(-1)?.ready).toBe(false);
  const signal = new AbortController().signal;
  const progress = vi.fn();
  await installMissing(services, '/test', signal, progress);
  expect(fake.install).toHaveBeenCalledExactlyOnceWith('/test', '/app', 'model', signal, progress);
  expect(fake.pull).toHaveBeenCalledExactlyOnceWith(11529, signal, progress);
});
it('does not start the next component after cancellation', async () => {
  const abort = new AbortController();
  fake.install.mockImplementationOnce(() => abort.abort());
  await expect(
    installMissing(
      status([
        { id: 'search', state: 'missing', detail: '' },
        { id: 'model', state: 'missing', detail: '' },
      ]),
      '/test',
      abort.signal,
      vi.fn(),
    ),
  ).rejects.toThrow();
  expect(fake.install).toHaveBeenCalledTimes(1);
});
it('reads fragmented per-layer byte counters and requires explicit success', async () => {
  const progress = vi.fn();
  await readPull(
    Readable.from(['{"completed":4,', '"total":10}\n{"status":"success"}\n']),
    progress,
  );
  expect(progress).toHaveBeenCalledWith(expect.any(String), 4, 10);
  await expect(readPull(Readable.from(['{"total":100}\n']), progress)).rejects.toThrow();
  await expect(readPull(Readable.from(['{"error":"bad"}\n']), progress)).rejects.toThrow();
});
it('rejects an archive with an unexpected digest', async () => {
  expect(await checkFile('README.md', '0'.repeat(64), new AbortController().signal)).toBe(false);
});

it('does not install over a failed service or continue into a model download', async () => {
  const unavailable: LocalServices = {
    list: () => [{ id: 'search', state: 'failed', detail: '' }],
    ready: vi.fn(),
    restart: vi.fn(),
  };
  await expect(
    installMissing(unavailable, '/test', new AbortController().signal, vi.fn()),
  ).rejects.toThrow('başlatılamadı');
  expect(fake.install).not.toHaveBeenCalled();
  expect(fake.pull).not.toHaveBeenCalled();
});
it('refuses a model download without sufficient disk space', async () => {
  fake.probe.mockResolvedValue('busy');
  fake.space.mockRejectedValueOnce(new Error('disk'));
  await expect(
    installMissing(
      status([{ id: 'answers', state: 'running', detail: '' }]),
      '/test',
      new AbortController().signal,
      vi.fn(),
    ),
  ).rejects.toThrow('disk');
  expect(fake.pull).not.toHaveBeenCalled();
});
