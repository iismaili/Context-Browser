import os from 'node:os';
import { app } from 'electron';
import type { LocalServices } from '../context-integration/ipc';
import {
  ANSWERS_ORIGIN,
  findOllamaPort,
  findProgram,
  localServices as describeServices,
  SEARCH_ORIGIN,
} from './local-services';
import { ServiceSupervisor } from './supervisor';

let supervisor: ServiceSupervisor | null = null;
let preparing: Promise<void> | null = null;
let stopped = false;

/** On by default; the paths and the process handling are those of Linux and macOS. */
const isManaged = () =>
  process.env['CONTEXT_BROWSER_SERVICES'] !== 'off' && process.platform !== 'win32';

export function startLocalServices(): void {
  if (!isManaged() || preparing) return;
  preparing = findOllamaPort().then((ollamaPort) => {
    if (stopped) return;
    const places = {
      env: process.env,
      home: os.homedir(),
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      userData: app.getPath('userData'),
    };
    // Without this a crash of the app would leave the model in memory.
    const guard = process.platform === 'linux' ? findProgram('setpriv', places) : null;
    supervisor = new ServiceSupervisor(describeServices(places, ollamaPort), {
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
    CONTEXT_BROWSER_ANSWERS_ORIGIN: process.env['CONTEXT_BROWSER_ANSWERS_ORIGIN'] || ANSWERS_ORIGIN,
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
    await supervisor?.restart(id);
  },
};
