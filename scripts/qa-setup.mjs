/** Real first setup in a temporary profile. Downloads up to 2 GB; `--no-model` leaves Ollama out. */
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const folder = await mkdtemp(
  path.join(process.env.CONTEXT_BROWSER_QA_DIR ?? tmpdir(), 'cb-setup-'),
);
try {
  const entry = path.join(folder, 'entry.cjs');
  await esbuild.build({
    entryPoints: [path.join(root, 'scripts/qa-setup-entry.ts')],
    outfile: entry,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    target: 'node22',
  });
  // A name with a space and a Turkish letter, like many user folders.
  const profile = path.join(folder, 'Context Browser ğ');
  const { status } = spawnSync(
    // The Node inside Electron, as in the app.
    createRequire(import.meta.url)('electron'),
    [entry, root, profile, ...process.argv.slice(2)],
    {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    },
  );
  process.exitCode = status ?? 1;
} finally {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
