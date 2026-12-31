import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const isProd = process.env['NODE_ENV'] === 'production' || process.argv.includes('--production');

async function copyStaticAssets() {
  const rendererDist = path.join(distDir, 'renderer');
  await mkdir(rendererDist, { recursive: true });
  await cp(path.join(rootDir, 'src/renderer/index.html'), path.join(rendererDist, 'index.html'));
  await Promise.all(
    ['main.css', 'context.css'].map((file) =>
      cp(path.join(rootDir, 'src/renderer/src/styles', file), path.join(rendererDist, file)),
    ),
  );
}

export async function buildAll() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });

  await Promise.all([
    cp(path.join(rootDir, 'src/renderer/setup.html'), path.join(distDir, 'setup.html')),
    cp(path.join(rootDir, 'src/renderer/setup.css'), path.join(distDir, 'setup.css')),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/preload/setup.ts')],
      outfile: path.join(distDir, 'preload/setup.js'),
      bundle: true,
      platform: 'browser',
      format: 'cjs',
      target: 'chrome130',
      external: ['electron'],
      minify: isProd,
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/main/index.ts')],
      outfile: path.join(distDir, 'main/index.js'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      sourcemap: !isProd,
      minify: isProd,
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/preload/index.ts')],
      outfile: path.join(distDir, 'preload/index.js'),
      bundle: true,
      platform: 'browser',
      format: 'cjs',
      target: 'chrome130',
      external: ['electron'],
      sourcemap: !isProd,
      minify: isProd,
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'src/renderer/src/main.ts')],
      outfile: path.join(distDir, 'renderer/main.js'),
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'chrome130',
      sourcemap: !isProd,
      minify: isProd,
    }),
    copyStaticAssets(),
  ]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildAll().catch((error) => {
    console.error('[build] Failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
