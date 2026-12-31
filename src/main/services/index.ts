import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { app } from 'electron';
import type { LocalServices } from '../context-integration/ipc';
import {
  answersOrigin,
  engineFolder,
  findOllamaPort,
  findProgram,
  localServices as describeServices,
  SEARCH_ORIGIN,
} from './local-services';
import { ServiceSupervisor } from './supervisor';

let supervisor: ServiceSupervisor | null = null;
let preparing: Promise<void> | null = null;
let stopped = false;
let refresh: () => ReturnType<typeof describeServices> = () => [];
let port = 11529;
export const modelPort = () => port;

/** On by default. */
const isManaged = () => process.env['CONTEXT_BROWSER_SERVICES'] !== 'off';

function hasPackages(python: string): boolean {
  try {
    execFileSync(python, ['-c', 'import bs4, numpy'], { stdio: 'ignore', timeout: 8_000 });
    return true;
  } catch {
    return false; // The setup then prepares its own Python.
  }
}

const places = () => ({
  env: process.env,
  home: os.homedir(),
  appPath: app.getAppPath(),
  resourcesPath: process.resourcesPath,
  userData: app.getPath('userData'),
  hasPackages,
});
export const engine = () => engineFolder(places());

export function startLocalServices(): void {
  if (!isManaged() || preparing) return;
  preparing = findOllamaPort().then((ollamaPort) => {
    if (stopped) return;
    // Without this a crash of the app would leave the model in memory.
    const guard = process.platform === 'linux' ? findProgram('setpriv', places()) : null;
    port = ollamaPort;
    refresh = () => describeServices(places(), ollamaPort);
    supervisor = new ServiceSupervisor(refresh(), {
      guard: guard ? [guard, '--pdeathsig', 'TERM', '--'] : [],
    });
    supervisor.start();
  });
}

export async function stopLocalServices(): Promise<void> {
  stopped = true;
  await preparing;
  await supervisor?.stop();
}

/** The managed services are the default addresses; the user's own settings win. */
export function researchEnvironment(): NodeJS.ProcessEnv {
  if (!isManaged()) return process.env;
  return {
    ...process.env,
    CONTEXT_BROWSER_SEARXNG_ORIGIN: process.env['CONTEXT_BROWSER_SEARXNG_ORIGIN'] || SEARCH_ORIGIN,
    CONTEXT_BROWSER_ANSWERS_ORIGIN:
      process.env['CONTEXT_BROWSER_ANSWERS_ORIGIN'] || answersOrigin(process.env),
  };
}

export const localServices: LocalServices = {
  list: () => supervisor?.list() ?? [],
  ready: async (id, timeoutMs) => {
    await preparing;
    await supervisor?.ready(id, timeoutMs);
  },
  restart: async (id) => {
    await preparing;
    await supervisor?.restart(
      id,
      refresh().find((s) => s.id === id),
    );
  },
};
