import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll } from './build.mjs';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function startDev() {
  await buildAll();

  const childEnv = { ...process.env, NODE_ENV: 'development' };
  delete childEnv['ELECTRON_RUN_AS_NODE'];

  const child = spawn(String(electronBinary), [rootDir], {
    stdio: 'inherit',
    env: childEnv,
  });

  child.on('close', (code) => {
    process.exitCode = code ?? 0;
  });
}

startDev().catch((error) => {
  console.error('[dev] Failed:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
