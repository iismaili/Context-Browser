/** Reproducible native shell smoke; no service credentials or public network. */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, access, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const profile = await mkdtemp(path.join(tmpdir(), 'context-browser-qa-'));
const entry = path.join(root, 'dist', 'main', 'qa-electron-smoke.cjs');
try {
  await access(path.join(root, 'dist', 'renderer', 'index.html'));
  await access(path.join(root, 'dist', 'preload', 'index.js'));
  await mkdir(path.dirname(entry), { recursive: true });
  // Bundle the real createMainWindow implementation into a test-only entry.
  await esbuild.build({
    entryPoints: [path.join(root, 'scripts', 'qa-electron-entry.mjs')],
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
      env: { ...process.env, CONTEXT_BROWSER_QA_PROFILE: profile, NODE_ENV: 'production' },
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
