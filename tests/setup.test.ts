import type * as Installer from '../src/main/services/installer';
import { beforeEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { LocalServices } from '../src/main/context-integration/ipc';
import { inspectSetup, installMissing, setupHint, showSetup } from '../src/main/services/setup';
import { checkFile, fetchRest, readPull } from '../src/main/services/installer';
import { modelDownload, uvDownload } from '../src/main/services/downloads';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type { ServiceStatus } from '../src/shared/local-services';

const fake = vi.hoisted(() => ({
  probe: vi.fn(),
  install: vi.fn(),
  pull: vi.fn(),
  space: vi.fn(),
}));
vi.mock('electron', () => ({ app: { getAppPath: () => '/app' } }));
vi.mock('../src/main/services/index', () => ({
  modelPort: () => 11529,
  engine: () => '/app/engine',
}));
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
  expect(fake.install).toHaveBeenCalledExactlyOnceWith(
    { profile: '/test', appPath: '/app', engine: '/app/engine' },
    'model',
    signal,
    progress,
  );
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

it('knows the programs of every system it is packaged for', () => {
  const systems = [
    ['linux', 'x64'],
    ['darwin', 'arm64'],
    ['darwin', 'x64'],
    ['win32', 'x64'],
  ] as const;
  for (const [platform, arch] of systems)
    for (const file of [uvDownload(platform, arch), modelDownload(platform, arch)]) {
      expect(file?.url).toMatch(/^https:\/\/github\.com\//);
      expect(file?.sha).toMatch(/^[0-9a-f]{64}$/);
    }
  expect(modelDownload('freebsd', 'x64')).toBeUndefined();
});

it('installs the packages of the engine when the computer has no suitable Python', async () => {
  const services = status([{ id: 'answers', state: 'missing', detail: '' }]);
  await installMissing(services, '/test', new AbortController().signal, vi.fn());
  expect(fake.install.mock.calls.map((call) => call[1] as string)).toEqual(['answers']);
});

it('tells the size of what is missing and warns about little memory', () => {
  const item = (name: string, ready: boolean) => ({ name, status: '', ready });
  expect(setupHint([item('Qwen 2.5 · 7B', true)], 16e9)).toBe('');
  expect(setupHint([item('Qwen 2.5 · 7B', false)], 16e9)).toContain('4,7 GB');
  expect(setupHint([item('Qwen 2.5 · 7B', false)], 4e9)).toContain('belleği');
});

it.each([true, false])('continues a cut download (server supports it: %s)', async (ranges) => {
  const body = 'abcdefghij';
  const server = createServer((request, response) => {
    const from = ranges ? Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0) : 0;
    response.writeHead(from ? 206 : 200).end(body.slice(from));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const folder = await mkdtemp(path.join(os.tmpdir(), 'rest-'));
  try {
    const file = path.join(folder, 'x.part');
    await writeFile(file, body.slice(0, 4));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const signal = new AbortController().signal;
    await fetchRest(file, { url, size: body.length }, signal, vi.fn());
    expect(await readFile(file, 'utf8')).toBe(body);
    await rm(file);
    await expect(fetchRest(file, { url, size: 5 }, signal, vi.fn())).rejects.toThrow('Larger');
  } finally {
    server.close();
    await rm(folder, { recursive: true });
  }
});
