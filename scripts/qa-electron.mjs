/** Native shell fixture QA, or separately opted-in single-provider acceptance. */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, access, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const providerKeys = {
  searxng: 'CONTEXT_BROWSER_SEARXNG_ORIGIN',
  brave: 'CONTEXT_BROWSER_BRAVE_API_KEY',
  serpapi: 'CONTEXT_BROWSER_SERPAPI_API_KEY',
};
const argsFromUser = process.argv.slice(2);
const liveProvider = argsFromUser[0] === '--live-provider' ? argsFromUser[1] : undefined;
const live = argsFromUser[0] === '--live-provider';
if (
  (live && (argsFromUser.length !== 2 || !Object.hasOwn(providerKeys, liveProvider ?? ''))) ||
  (!live && argsFromUser.length !== 0)
) {
  console.error('Usage: npm run test:provider-live -- searxng|brave|serpapi');
  process.exit(2);
}
if (live && !process.env[providerKeys[liveProvider]]?.trim()) {
  console.error('R09_LIVE_BLOCKED: selected provider is not configured; no request made.');
  process.exit(2);
}
const childEnv = { ...process.env };
if (live) {
  for (const [id, key] of Object.entries(providerKeys)) {
    if (id !== liveProvider) delete childEnv[key];
  }
  childEnv.CONTEXT_BROWSER_QA_LIVE_PROVIDER = liveProvider;
  childEnv.CONTEXT_BROWSER_LOG_LEVEL = 'error';
} else {
  delete childEnv.CONTEXT_BROWSER_QA_LIVE_PROVIDER;
}
const profile = await mkdtemp(path.join(tmpdir(), 'context-browser-qa-'));
const entry = path.join(
  root,
  'dist',
  'main',
  live ? 'qa-provider-live.cjs' : 'qa-electron-smoke.cjs',
);
try {
  await access(path.join(root, 'dist', 'renderer', 'index.html'));
  await access(path.join(root, 'dist', 'preload', 'index.js'));
  await mkdir(path.dirname(entry), { recursive: true });
  // Bundle the real createMainWindow implementation into a test-only entry.
  await esbuild.build({
    entryPoints: [
      path.join(root, 'scripts', live ? 'qa-provider-live-entry.mjs' : 'qa-electron-entry.mjs'),
    ],
    outfile: entry,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    external: ['electron'],
    target: 'node22',
  });
  const binary = require('electron');
  const headless =
    process.env.CONTEXT_BROWSER_QA_HEADLESS === '1'
      ? ['--ozone-platform=headless', '--disable-gpu']
      : [];
  const args = [...headless, entry];
  const code = await new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd: root,
      env: { ...childEnv, CONTEXT_BROWSER_QA_PROFILE: profile, NODE_ENV: 'production' },
      stdio: 'inherit',
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Native Electron smoke exceeded 45 seconds'));
    }, 45_000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (exitCode, signal) => {
      clearTimeout(timer);
      if (signal) reject(new Error(`Electron exited with signal ${signal}`));
      else resolve(exitCode ?? 1);
    });
  });
  process.exitCode = code;
} finally {
  await rm(entry, { force: true });
  await rm(profile, { recursive: true, force: true });
}
