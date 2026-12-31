import { spawn, type ChildProcess } from 'node:child_process';
import { createLogger, sanitizeErrorMessage } from '../../shared/logger';
import type { ServiceId, ServiceState, ServiceStatus } from '../../shared/local-services';

const logger = createLogger('local-services');

/** up: the expected program answered. busy: something holds the port. down: nothing listens. */
export type ProbeResult = 'up' | 'busy' | 'down';

export interface ServiceDefinition {
  id: ServiceId;
  /** Null when the program was not found on this computer. */
  command: string | null;
  args: readonly string[];
  cwd?: string;
  env: NodeJS.ProcessEnv;
  /** Shown when the program was not found. */
  install: string;
  probe(): Promise<ProbeResult>;
}

interface Service {
  definition: ServiceDefinition;
  state: ServiceState;
  detail: string;
  child: ChildProcess | null;
  exits: number[];
  silent: number;
  retry: NodeJS.Timeout | null;
  /** A start in progress, shared by everyone who asks for it. */
  starting: Promise<void> | null;
}

export interface SupervisorOptions {
  /** Program that ends a service when the app dies without closing it. */
  guard?: readonly string[];
  startTimeoutMs?: number;
  pollMs?: number;
  watchMs?: number;
  retryMs?: number;
  stopTimeoutMs?: number;
}

const MAX_EXITS = 3;
const EXIT_WINDOW_MS = 120_000;
/** A service that holds its port but does not answer for this many checks is restarted. */
const MAX_SILENT_CHECKS = 6;
const MAX_ERROR_TEXT = 300;

/** Windows ends only the program itself, so its helpers are ended by name of their parent. */
function kill(child: ChildProcess, signal: 'SIGTERM' | 'SIGKILL'): void {
  if (process.platform !== 'win32' || !child.pid) child.kill(signal);
  else
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }).on(
      'error',
      () => child.kill(),
    );
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Starts the programs the research needs, restarts them after a crash and ends them with the app.
 * A program that already runs is used as it is and never stopped.
 */
export class ServiceSupervisor {
  private readonly services: Map<ServiceId, Service>;
  private readonly options: Required<SupervisorOptions>;
  private watch: NodeJS.Timeout | null = null;
  private stopping = false;

  constructor(definitions: readonly ServiceDefinition[], options: SupervisorOptions = {}) {
    this.options = {
      guard: [],
      startTimeoutMs: 45_000,
      pollMs: 250,
      watchMs: 10_000,
      retryMs: 1_000,
      stopTimeoutMs: 4_000,
      ...options,
    };
    this.services = new Map(
      definitions.map((definition) => [
        definition.id,
        {
          definition,
          state: 'starting',
          detail: '',
          child: null,
          exits: [],
          silent: 0,
          retry: null,
          starting: null,
        },
      ]),
    );
  }

  start(): void {
    if (this.watch || this.stopping) return;
    for (const service of this.services.values()) void this.ensure(service);
    this.watch = setInterval(() => void this.check(), this.options.watchMs);
    this.watch.unref();
  }

  list(): ServiceStatus[] {
    return [...this.services.values()].map(({ definition, state, detail }) => ({
      id: definition.id,
      state,
      detail,
    }));
  }

  /** Wait for a service that is still starting; returns at once in every other case. */
  async ready(id: ServiceId, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    const service = this.services.get(id);
    while (service?.state === 'starting' && !this.stopping && Date.now() < deadline)
      await sleep(this.options.pollMs);
  }

  /** Try again on the user's request, also after the automatic attempts gave up. */
  async restart(id: ServiceId, updated?: ServiceDefinition): Promise<void> {
    const service = this.services.get(id);
    if (!service || this.stopping) return;
    await service.starting;
    if (updated?.id === id) service.definition = updated;
    service.exits = [];
    if (service.child) await this.end(service);
    void this.ensure(service);
  }

  /** End every program this app started. */
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.watch) clearInterval(this.watch);
    await Promise.all([...this.services.values()].map((service) => this.end(service)));
  }

  private set(service: Service, state: ServiceState, detail = ''): void {
    if (service.state !== state) logger.info('Service state', { id: service.definition.id, state });
    service.state = state;
    service.detail = detail;
  }

  private ensure(service: Service): Promise<void> {
    service.starting ??= this.launch(service)
      .catch((error: unknown) => this.set(service, 'failed', sanitizeErrorMessage(error)))
      .finally(() => (service.starting = null));
    return service.starting;
  }

  private async launch(service: Service): Promise<void> {
    if (service.retry) clearTimeout(service.retry);
    service.retry = null;
    service.silent = 0;
    if (this.stopping || service.child) return;
    const { definition } = service;
    this.set(service, 'starting');

    // A program started elsewhere may still be loading, so a silent port gets a little time.
    const patience = Date.now() + this.options.startTimeoutMs / 4;
    let found = await definition.probe();
    while (found === 'busy' && Date.now() < patience && !this.stopping) {
      await sleep(this.options.pollMs);
      found = await definition.probe();
    }
    if (this.stopping) return;
    if (found === 'up') return this.set(service, 'external');
    if (found === 'busy')
      return this.set(service, 'failed', 'Bağlantı noktasını başka bir program kullanıyor.');
    if (!definition.command) return this.set(service, 'missing', definition.install);

    const [command = '', ...args] = [...this.options.guard, definition.command, ...definition.args];
    const child = spawn(command, args, {
      ...(definition.cwd ? { cwd: definition.cwd } : {}),
      env: definition.env,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    service.child = child;
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      errors = (errors + text).slice(-2_000);
    });
    let ended = false;
    const onEnd = (reason: string) => {
      if (ended) return;
      ended = true;
      if (service.child === child) service.child = null;
      this.onExit(service, errors.trim().split('\n').at(-1) || reason);
    };
    child.once('error', (error) => onEnd(sanitizeErrorMessage(error)));
    child.once('exit', (code, signal) => onEnd(`Program kapandı (${signal ?? code}).`));

    const deadline = Date.now() + this.options.startTimeoutMs;
    while (Date.now() < deadline) {
      await sleep(this.options.pollMs);
      if (ended || this.stopping) return;
      if ((await definition.probe()) === 'up' && !ended) return this.set(service, 'running');
    }
    if (!ended) kill(child, 'SIGKILL'); // Counted as a crash, so it is tried again.
  }

  private onExit(service: Service, reason: string): void {
    if (this.stopping) return;
    const now = Date.now();
    service.exits = [...service.exits.filter((at) => now - at < EXIT_WINDOW_MS), now];
    logger.warn('Service ended', { id: service.definition.id, count: service.exits.length });
    if (service.exits.length > MAX_EXITS)
      return this.set(service, 'failed', reason.slice(0, MAX_ERROR_TEXT));
    this.set(service, 'starting');
    service.retry = setTimeout(
      () => void (service.starting ?? Promise.resolve()).then(() => this.ensure(service)),
      this.options.retryMs * service.exits.length,
    );
  }

  private async check(): Promise<void> {
    await Promise.all(
      [...this.services.values()].map(async (service) => {
        const { state, definition } = service;
        if (service.starting || service.retry || state === 'starting') return;
        const found = await definition.probe();
        if (this.stopping || service.state !== state || service.starting) return;
        // A live process can also stop listening entirely.
        service.silent = found !== 'up' ? service.silent + 1 : 0;
        if (service.child) {
          if (service.silent >= MAX_SILENT_CHECKS) kill(service.child, 'SIGKILL');
        } else if (state === 'external') {
          if (found === 'down') void this.ensure(service);
        } else if (found === 'up') this.set(service, 'external'); // Installed or started meanwhile.
      }),
    );
  }

  private async end(service: Service): Promise<void> {
    if (service.retry) clearTimeout(service.retry);
    service.retry = null;
    const { child } = service;
    if (!child) return;
    // Not a crash: nothing may react to this exit.
    service.child = null;
    child.removeAllListeners('exit').removeAllListeners('error');
    child.on('error', () => {});
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => kill(child, 'SIGKILL'), this.options.stopTimeoutMs);
      child.once('exit', () => {
        clearTimeout(force);
        resolve();
      });
      kill(child, 'SIGTERM');
    });
  }
}
