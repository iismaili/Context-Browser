import { accessSync, constants, existsSync } from 'node:fs';
import path from 'node:path';
import { components, environmentPython, ollamaProgram } from './installer';
import type { ProbeResult, ServiceDefinition } from './supervisor';

export const SEARCH_ORIGIN = 'http://127.0.0.1:8888';
export const ANSWERS_ORIGIN = 'http://127.0.0.1:8767';
export const answersOrigin = (env: NodeJS.ProcessEnv) =>
  env['CONTEXT_BROWSER_PREVIEW'] === '1' ? 'http://127.0.0.1:18767' : ANSWERS_ORIGIN;

/** Port of the user's own Ollama, used when it already runs. */
const OLLAMA_DEFAULT_PORT = 11434;
const OLLAMA_OWN_PORT = 11529;
const PROBE_TIMEOUT_MS = 4_000;

/** Settings a service may need; keys of search providers and other secrets stay out. */
const PASSED_VARIABLES = [
  'PATH',
  'HOME',
  'USER',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'LD_LIBRARY_PATH',
  'CUDA_VISIBLE_DEVICES',
  'OLLAMA_MODELS',
  'XDG_CACHE_HOME',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_RUNTIME_DIR',
  // Windows programs do not start without these.
  'SystemRoot',
  'SystemDrive',
  'windir',
  'ComSpec',
  'PATHEXT',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'LOCALAPPDATA',
  'APPDATA',
  'ProgramData',
];

export interface Places {
  env: NodeJS.ProcessEnv;
  home: string;
  /** Folder of the app's code; the research engine lies beside it during development. */
  appPath: string;
  /** Resources of the installed app, which carry their own copy of the engine. */
  resourcesPath: string;
  userData: string;
  /** Whether a Python of the computer has the packages of the engine; not asked when absent. */
  hasPackages?: (python: string) => boolean;
}

/** The research engine: chosen by the user, inside the installed app, or beside the code. */
export function engineFolder({ env, resourcesPath, appPath }: Places): string | null {
  return (
    [
      env['CONTEXT_BROWSER_ENGINE_DIR'] ?? '',
      path.join(resourcesPath, 'engine'),
      path.join(appPath, 'engine'),
      path.resolve(appPath, '../context-ai'),
    ].find((dir) => dir && existsSync(path.join(dir, 'evaluation/answer_pages.py'))) ?? null
  );
}

export function findProgram(name: string, { env, home }: Pick<Places, 'env' | 'home'>) {
  const folders = [
    ...(env['PATH'] ?? '').split(path.delimiter),
    path.join(home, '.local/bin'),
    '/usr/local/bin',
    '/usr/bin',
    // Where Ollama's own installers and Homebrew put programs.
    '/opt/homebrew/bin',
    '/Applications/Ollama.app/Contents/Resources',
    path.join(env['LOCALAPPDATA'] ?? '', 'Programs/Ollama'),
  ].filter((folder) => path.isAbsolute(folder));
  return (
    folders
      .map((folder) => path.join(folder, process.platform === 'win32' ? `${name}.exe` : name))
      .find(isProgram) ?? null
  );
}

function isProgram(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Ask an address of this computer and judge the reply. */
export async function probe(
  url: string,
  accept: (body: string) => boolean,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<ProbeResult> {
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await response.text()).slice(0, 2_000);
    return response.ok && accept(body) ? 'up' : 'busy';
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause;
    return cause?.code === 'ECONNREFUSED' ? 'down' : 'busy';
  }
}

const field = (name: string, type: string) => (body: string) => {
  try {
    return typeof (JSON.parse(body) as Record<string, unknown>)[name] === type;
  } catch {
    return false;
  }
};

const isOllama = field('version', 'string');
const ollamaUrl = (port: number) => `http://127.0.0.1:${port}/api/version`;

/** Prefer an Ollama that already runs, so the model is not loaded twice. */
export async function findOllamaPort(ask: typeof probe = probe): Promise<number> {
  const [own, usual] = await Promise.all(
    [OLLAMA_OWN_PORT, OLLAMA_DEFAULT_PORT].map((port) => ask(ollamaUrl(port), isOllama, 1_500)),
  );
  return own !== 'up' && usual === 'up' ? OLLAMA_DEFAULT_PORT : OLLAMA_OWN_PORT;
}

/** The programs this app looks after. An address set by the user to another place is left alone. */
export function localServices(places: Places, ollamaPort: number): ServiceDefinition[] {
  const { env, home, resourcesPath, userData } = places;
  const base: NodeJS.ProcessEnv = {
    ...(Object.fromEntries(
      PASSED_VARIABLES.flatMap((name) => (env[name] ? [[name, env[name]]] : [])),
    ) as NodeJS.ProcessEnv),
    PYTHONUTF8: '1',
  };
  const isOurs = (value: string | undefined, origin: string) =>
    !value || value.replace(/\/$/, '') === origin;
  const services: ServiceDefinition[] = [];

  if (isOurs(env['CONTEXT_BROWSER_SEARXNG_ORIGIN'], SEARCH_ORIGIN)) {
    const existing =
      env['CONTEXT_BROWSER_SEARXNG_DIR'] ?? path.join(home, '.local/share/context-ai-searxng');
    const managed = path.join(components(userData), 'search');
    const useManaged =
      !env['CONTEXT_BROWSER_SEARXNG_DIR'] && existsSync(path.join(managed, 'settings.yml'));
    const folder = useManaged ? managed : existing;
    const server = useManaged ? environmentPython(folder) : path.join(folder, '.venv/bin/granian');
    const settings = useManaged
      ? path.join(folder, 'settings.yml')
      : path.join(home, '.config/context-ai-searxng/settings.yml');
    services.push({
      id: 'search',
      command: isProgram(server) && existsSync(settings) ? server : null,
      args: [
        ...(useManaged ? ['-m', 'granian'] : []),
        '--interface',
        'wsgi',
        '--host',
        '127.0.0.1',
        '--port',
        '8888',
        'searx.webapp:app',
      ],
      cwd: folder,
      env: {
        ...base,
        SEARXNG_SETTINGS_PATH: settings,
        // Seen from the folder it starts in: the network library of SearXNG cannot open a full
        // path on Windows when the user's name has a letter like "ğ", and then every search fails.
        ...(useManaged && process.platform === 'win32'
          ? { SSL_CERT_FILE: '.venv/Lib/site-packages/certifi/cacert.pem' }
          : {}),
      },
      install: 'SearXNG bulunamadı. Kurulum adımları README dosyasında.',
      probe: () => probe(`${SEARCH_ORIGIN}/healthz`, (body) => body.trim() === 'OK'),
    });
  }

  const origin = answersOrigin(env);
  if (isOurs(env['CONTEXT_BROWSER_ANSWERS_ORIGIN'], origin)) {
    const installed = ollamaProgram(path.join(components(userData), 'model'));
    services.push({
      id: 'model',
      command: isProgram(installed) ? installed : findProgram('ollama', places),
      args: ['serve'],
      env: { ...base, OLLAMA_HOST: `127.0.0.1:${ollamaPort}`, OLLAMA_NO_CLOUD: '1' },
      install: 'Ollama bulunamadı. ollama.com adresinden kurup yeniden dene.',
      probe: () => probe(ollamaUrl(ollamaPort), isOllama),
    });
    const bundled = path.join(resourcesPath, 'engine');
    const folder = engineFolder(places);
    const prepared = [
      environmentPython(path.join(components(userData), 'engine')),
      ...(folder ? [environmentPython(folder)] : []),
    ].find(isProgram);
    const system = prepared ? null : findProgram('python3', places);
    const python = prepared ?? (system && places.hasPackages?.(system) !== false ? system : null);
    services.push({
      id: 'answers',
      command: folder ? python : null,
      args: ['-B', 'evaluation/answer_pages.py'],
      ...(folder ? { cwd: folder } : {}),
      env: {
        ...base,
        CONTEXT_AI_PORT: String(ollamaPort),
        // The installed engine lies in a folder the user cannot write to.
        CONTEXT_AI_ANSWER_PORT: new URL(origin).port,
        ...(folder === bundled || origin !== ANSWERS_ORIGIN
          ? { CONTEXT_AI_CACHE: path.join(userData, 'answers') }
          : {}),
      },
      install: 'Cevap motoru bulunamadı. Kurulum adımları README dosyasında.',
      probe: () => probe(`${origin}/health`, field('model', 'boolean')),
    });
  }
  return services;
}
