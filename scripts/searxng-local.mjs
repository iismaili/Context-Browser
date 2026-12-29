/** R12: opt-in local launch and acceptance; no Docker lifecycle or global environment changes. */
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const localOrigin = 'http://127.0.0.1:8080';
const overriddenKeys = new Set([
  'CONTEXT_BROWSER_SEARXNG_ORIGIN',
  'CONTEXT_BROWSER_BRAVE_API_KEY',
  'CONTEXT_BROWSER_SERPAPI_API_KEY',
  'ELECTRON_RUN_AS_NODE',
  'NODE_ENV',
]);

/** Clear even differently cased keys (Windows environment variables are case-insensitive). */
export function localSearxngEnvironment(env) {
  const child = Object.fromEntries(
    Object.entries(env).filter(([key]) => !overriddenKeys.has(key.toUpperCase())),
  );
  child.CONTEXT_BROWSER_SEARXNG_ORIGIN = localOrigin;
  child.NODE_ENV = 'production';
  return child;
}

/** Liveness only: one direct loopback GET /; no query, cookies, proxy agent or redirects. */
export function probeLocalSearxng(requestImpl = request) {
  return new Promise((resolve) => {
    try {
      const req = requestImpl(
        {
          hostname: '127.0.0.1',
          port: 8080,
          path: '/',
          method: 'GET',
          agent: false,
          signal: AbortSignal.timeout(3000),
          headers: { accept: 'text/html' },
        },
        (response) => {
          const status = response.statusCode ?? 0;
          // Do not buffer or log the potentially untrusted response body.
          response.destroy();
          resolve(status >= 200 && status < 300);
        },
      );
      req.once('error', () => resolve(false));
      req.end();
    } catch {
      resolve(false);
    }
  });
}

function runChild(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', shell: false });
    child.once('error', () => {
      console.error('R12_CHILD_START_FAILED: run npm ci and retry.');
      resolve(1);
    });
    child.once('close', (code) => resolve(code ?? 1));
  });
}

export async function runLocalSearxng(
  mode,
  {
    env = process.env,
    probe = probeLocalSearxng,
    run = runChild,
    electron = () => require('electron'),
    log = console.log,
    error = console.error,
  } = {},
) {
  if (!['check', 'start', 'accept'].includes(mode)) {
    error('R12_USAGE: npm run check:searxng | start:searxng | test:searxng');
    return 2;
  }

  if (!(await probe())) {
    error('R12_LOCAL_UNAVAILABLE: check Docker Desktop and docker start context-browser-searxng.');
    return 2;
  }

  log('R12_LOCAL_HTTP_READY: loopback HTTP responds; JSON search not yet verified.');
  if (mode === 'check') return 0;

  const childEnv = localSearxngEnvironment(env);
  const buildCode = await run(
    process.execPath,
    [path.join(root, 'scripts', 'build.mjs'), '--production'],
    childEnv,
  );
  if (buildCode !== 0) return buildCode;

  if (mode === 'accept') {
    log('R12_LIVE_ACCEPTANCE: sending one non-personal R09 provider query.');
    return run(
      process.execPath,
      [path.join(root, 'scripts', 'qa-electron.mjs'), '--live-provider', 'searxng'],
      childEnv,
    );
  }

  return run(String(electron()), [root], childEnv);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  runLocalSearxng(args.length === 1 ? args[0] : undefined)
    .then((code) => {
      process.exitCode = code;
    })
    .catch(() => {
      console.error('R12_LOCAL_FAILED: check dependencies and retry.');
      process.exitCode = 1;
    });
}
