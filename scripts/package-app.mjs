/** Build the installer of this computer's system: setup .exe, .dmg, or .AppImage and .deb. */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'electron-builder';
import { ENGINE_FILES } from './engine-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
for (const script of ['build.mjs', 'verify-renderer-release.mjs'])
  execFileSync(process.execPath, [path.join(root, 'scripts', script), '--production'], {
    stdio: 'inherit',
  });

const engine = path.join(root, 'out/engine');
await rm(engine, { recursive: true, force: true });
for (const file of ENGINE_FILES) {
  await mkdir(path.dirname(path.join(engine, file)), { recursive: true });
  await copyFile(path.join(root, 'engine', file), path.join(engine, file));
}
const files = await build({
  projectDir: root,
  config: path.join(root, 'packaging/electron-builder.yml'),
  publish: 'never',
});
console.log(files.map((file) => path.relative(root, file)).join('\n'));
