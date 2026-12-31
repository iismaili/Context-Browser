import { environmentPython } from '../src/main/services/installer';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearxngSearchProvider } from '../src/main/context-engine';
import { findOllamaPort, localServices, probe } from '../src/main/services/local-services';
import { ServiceSupervisor, type ServiceDefinition } from '../src/main/services/supervisor';
import { isServiceList, validateServiceId } from '../src/shared/local-services';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

const listen = async (reply: http.RequestListener, port = 0) => {
  const server = http.createServer(reply);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  cleanups.push(close);
  return { port: (server.address() as AddressInfo).port, close };
};
const freePort = async () => {
  const { port, close } = await listen(() => {});
  await close();
  return port;
};
const url = (port: number) => `http://127.0.0.1:${port}/`;
const isOk = (body: string) => body.startsWith('ok');

/** A real program: a tiny server that tells its pid. */
const define = (port: number, script?: string): ServiceDefinition => ({
  id: 'search',
  command: process.execPath,
  args: [
    '-e',
    script ??
      `require('http').createServer((q,r)=>q.url==='/die'?process.exit(3):r.end('ok '+process.pid)).listen(${port},'127.0.0.1')`,
  ],
  env: {},
  install: 'Kur beni.',
  probe: () => probe(url(port), isOk, 500),
});
const supervise = (definition: ServiceDefinition, options = {}) => {
  const supervisor = new ServiceSupervisor([definition], {
    pollMs: 20,
    watchMs: 40,
    retryMs: 10,
    startTimeoutMs: 4_000,
    stopTimeoutMs: 300,
    ...options,
  });
  cleanups.push(() => supervisor.stop());
  supervisor.start();
  const state = () => supervisor.list()[0]?.state;
  const becomes = (wanted: string) =>
    vi.waitFor(() => expect(state()).toBe(wanted), { timeout: 6_000, interval: 20 });
  return { supervisor, becomes };
};
const pidAt = async (port: number) => Number((await (await fetch(url(port))).text()).slice(3));
const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('local service supervisor', () => {
  it('starts a program, restarts it after a crash and ends it with the app', async () => {
    const port = await freePort();
    const { supervisor, becomes } = supervise(define(port));
    await supervisor.ready('search', 5_000);
    await becomes('running');
    const first = await pidAt(port);
    await fetch(`${url(port)}die`).catch(() => {});
    await vi.waitFor(async () => expect(await pidAt(port)).not.toBe(first), { timeout: 6_000 });
    await becomes('running');
    const second = await pidAt(port);
    await supervisor.stop();
    expect(isAlive(second)).toBe(false);
  });

  it('uses a program that already runs, never stops it and replaces it when it ends', async () => {
    const other = await listen((_request, response) => response.end('ok 0'));
    const { supervisor, becomes } = supervise(define(other.port));
    await becomes('external');
    await supervisor.restart('search');
    await becomes('external');
    expect(await pidAt(other.port)).toBe(0);
    await other.close();
    await becomes('running');
    expect(await pidAt(other.port)).toBeGreaterThan(0);
  });

  it('gives up on a program that keeps failing, says why and tries again on request', async () => {
    const port = await freePort();
    const broken = define(port, `console.error('ilk');console.error('ayar eksik');process.exit(1)`);
    const { supervisor, becomes } = supervise(broken);
    await becomes('failed');
    expect(supervisor.list()[0]?.detail).toBe('ayar eksik');
    broken.args = define(port).args;
    await supervisor.restart('search');
    await becomes('running');
  });

  it('reports a missing program and a port held by something else', async () => {
    const free = supervise({ ...define(await freePort()), command: null });
    await free.becomes('missing');
    expect(free.supervisor.list()[0]?.detail).toBe('Kur beni.');
    const stranger = await listen((_request, response) => response.end('başka'));
    const taken = supervise(define(stranger.port), { startTimeoutMs: 200 });
    await taken.becomes('failed');
    expect(taken.supervisor.list()[0]?.detail).toContain('başka bir program');
    const unknown = supervise({ ...define(await freePort()), command: '/yok/program' });
    await unknown.becomes('failed');
  });

  it('ends a program that ignores the polite request', async () => {
    const port = await freePort();
    const { supervisor, becomes } = supervise(
      define(
        port,
        `process.on('SIGTERM',()=>{});require('http').createServer((q,r)=>r.end('ok '+process.pid)).listen(${port},'127.0.0.1')`,
      ),
    );
    await becomes('running');
    const pid = await pidAt(port);
    await supervisor.stop();
    expect(isAlive(pid)).toBe(false);
  });

  it('recovers when the owned process stays alive but stops listening', async () => {
    const port = await freePort();
    const def = define(port);
    const { becomes } = supervise(def);
    await becomes('running');
    const pid = await pidAt(port);
    const real = def.probe.bind(def);
    let misses = 6;
    def.probe = () => (misses-- > 0 ? Promise.resolve('down') : real());
    await vi.waitFor(async () => expect(await pidAt(port)).not.toBe(pid), { timeout: 6000 });
  });
  it('can be stopped while a program is still starting', async () => {
    const { supervisor } = supervise(define(await freePort(), 'setInterval(()=>{},1000)'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await supervisor.stop();
    await supervisor.ready('search', 5_000);
  });
});

describe('search without internet', () => {
  const search = (body: unknown) =>
    new SearxngSearchProvider({
      getBaseUrl: () => 'http://127.0.0.1:8888',
      fetchImpl: () => Promise.resolve(Response.json(body)),
    }).search('soru');

  it('is not reported as a question without results', async () => {
    const silent = [
      ['bing', 'HTTP connection error'],
      ['brave', 'HTTP connection error'],
    ];
    await expect(search({ results: [], unresponsive_engines: silent })).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      message: expect.stringContaining('İnternet') as string,
    });
    expect(await search({ results: [], unresponsive_engines: [silent[0]] })).toEqual([]);
  });
});

describe('finding the services', () => {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const setup = () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'services-'));
    cleanups.push(() => rmSync(home, { recursive: true }));
    const put = (file: string) => {
      const full = path.join(home, file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, '');
      chmodSync(full, 0o755);
      return full;
    };
    const places = {
      env: { PATH: path.join(home, 'bin'), CONTEXT_BROWSER_BRAVE_API_KEY: 'gizli' },
      home,
      appPath: path.join(home, 'context-window'),
      resourcesPath: path.join(home, 'resources'),
      userData: path.join(home, 'data'),
    };
    return { put, places };
  };

  it('finds each program and keeps secrets out of its environment', () => {
    const { put, places } = setup();
    const ollama = put(`bin/ollama${exe}`);
    const granian = put('.local/share/context-ai-searxng/.venv/bin/granian');
    put('.config/context-ai-searxng/settings.yml');
    put('context-ai/evaluation/answer_pages.py');
    const python = put(environmentPython('context-ai'));
    const found = localServices(places, 11529);
    expect(found.map(({ id, command }) => [id, command])).toEqual([
      ['search', granian],
      ['model', ollama],
      ['answers', python],
    ]);
    expect(found[2]?.env['CONTEXT_AI_PORT']).toBe('11529');
    expect(found[2]?.env['CONTEXT_AI_CACHE']).toBeUndefined();
    expect(JSON.stringify(found)).not.toContain('gizli');
  });

  it('keeps preview answers managed with an isolated port and cache', () => {
    const { put, places } = setup();
    put('context-ai/evaluation/answer_pages.py');
    put(`bin/python3${exe}`);
    const preview = localServices(
      { ...places, env: { ...places.env, CONTEXT_BROWSER_PREVIEW: '1' } },
      11529,
    );
    expect(preview.map((s) => s.id)).toEqual(['search', 'model', 'answers']);
    expect(preview[2]?.env).toMatchObject({
      CONTEXT_AI_ANSWER_PORT: '18767',
      CONTEXT_AI_CACHE: path.join(places.userData, 'answers'),
    });
    expect(localServices(places, 11529)[2]?.env['CONTEXT_AI_ANSWER_PORT']).toBe('8767');
  });

  it('uses the engine of this repository before a neighbouring copy', () => {
    const { put, places } = setup();
    put('context-ai/evaluation/answer_pages.py');
    const own = put(
      path.relative(places.home, places.appPath) + '/engine/evaluation/answer_pages.py',
    );
    put(`bin/python3${exe}`);
    const answers = localServices(places, 1).find(({ id }) => id === 'answers');
    expect(answers?.cwd).toBe(path.resolve(own, '../..'));
  });

  it('leaves out a Python without the packages and uses the prepared one', () => {
    const { put, places } = setup();
    put('resources/engine/evaluation/answer_pages.py');
    put(`bin/python3${exe}`);
    const command = () =>
      localServices({ ...places, hasPackages: () => false }, 1).find(({ id }) => id === 'answers')
        ?.command;
    expect(command()).toBeNull();
    const folder = path.join('data/components-v1/engine');
    const prepared = put(
      path.relative(places.home, environmentPython(path.join(places.home, folder))),
    );
    expect(command()).toBe(prepared);
  });

  it('prefers the engine inside the installed app and gives it a writable folder', () => {
    const { put, places } = setup();
    put('context-ai/evaluation/answer_pages.py');
    put('resources/engine/evaluation/answer_pages.py');
    put(`bin/python3${exe}`);
    const answers = localServices(places, 1).find(({ id }) => id === 'answers');
    expect(answers?.cwd).toBe(path.join(places.home, 'resources/engine'));
    expect(answers?.command).toBe(path.join(places.home, `bin/python3${exe}`));
    expect(answers?.env['CONTEXT_AI_CACHE']).toBe(path.join(places.userData, 'answers'));
  });

  it('leaves addresses the user chose alone and reports what is not installed', () => {
    const { places } = setup();
    const missing = localServices(places, 1);
    expect(missing.find(({ id }) => id === 'search')?.command).toBeNull();
    expect(missing.find(({ id }) => id === 'answers')?.command).toBeNull();
    const elsewhere = {
      ...places,
      env: {
        CONTEXT_BROWSER_SEARXNG_ORIGIN: 'https://arama.example',
        CONTEXT_BROWSER_ANSWERS_ORIGIN: 'http://127.0.0.1:9999',
      },
    };
    expect(localServices(elsewhere, 1)).toEqual([]);
  });

  it('uses the Ollama that already runs', async () => {
    const running = (port: number) => (address: string) =>
      Promise.resolve(address.includes(`:${port}/`) ? ('up' as const) : ('down' as const));
    expect(await findOllamaPort(running(11434))).toBe(11434);
    expect(await findOllamaPort(running(11529))).toBe(11529);
    expect(await findOllamaPort(running(1))).toBe(11529);
  });

  it('accepts only known services from the interface', () => {
    expect(validateServiceId('model').ok).toBe(true);
    expect(validateServiceId('/bin/sh').ok).toBe(false);
    expect(isServiceList([{ id: 'model', state: 'running', detail: '' }])).toBe(true);
    expect(isServiceList([{ id: 'x', state: 'running', detail: '' }])).toBe(false);
  });
});
