/** Build an installable RPM from the release build, Electron and the research engine. */
import { execFileSync } from 'node:child_process';
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const engine = path.resolve(process.env.CONTEXT_BROWSER_ENGINE_DIR ?? path.join(root, 'engine'));
const out = path.join(root, 'out');
const stage = path.join(out, 'stage');
const target = path.join(stage, 'opt/context-browser');
/** The answer service and every module it imports; experiments and data stay out. */
const ENGINE_FILES = [
  ...'adaptive answer_pages auto_search autonomous bartin_evidence bartin_review candidate_check comparison context_links discover entity_review graph_view html_structure open_relations page_question passages relevance resolve_roles summary verify_graph'
    .split(' ')
    .map((name) => `evaluation/${name}.py`),
  'skills/web_search.py',
];

const run = (command, args, options = {}) =>
  execFileSync(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'inherit'], ...options });

run(process.execPath, ['scripts/build.mjs', '--production']);
run(process.execPath, ['scripts/verify-renderer-release.mjs']);
await rm(stage, { recursive: true, force: true });
await mkdir(path.dirname(target), { recursive: true });
await cp(path.join(root, 'node_modules/electron/dist'), target, { recursive: true });
await rename(path.join(target, 'electron'), path.join(target, 'context-browser'));
await rm(path.join(target, 'resources/default_app.asar'), { force: true });

const { name, productName, version, main } = JSON.parse(
  await readFile(path.join(root, 'package.json'), 'utf8'),
);
const app = path.join(target, 'resources/app');
await cp(path.join(root, 'dist'), path.join(app, 'dist'), { recursive: true });
await writeFile(
  path.join(app, 'package.json'),
  JSON.stringify({ name, productName, version, main, desktopName: 'context-browser.desktop' }),
);

await copyFile(path.join(root, 'README.md'), path.join(app, 'README.md'));
await mkdir(path.join(app, 'packaging'), { recursive: true });
await copyFile(
  path.join(root, 'packaging/searxng-settings.yml'),
  path.join(app, 'packaging/searxng-settings.yml'),
);
const bundled = path.join(target, 'resources/engine');
for (const file of ENGINE_FILES) {
  await mkdir(path.dirname(path.join(bundled, file)), { recursive: true });
  await copyFile(path.join(engine, file), path.join(bundled, file));
  await chmod(path.join(bundled, file), 0o644);
}
// Fails when the engine gained a module that is not in the list above.
run('/usr/bin/python3', ['-B', '-c', 'import answer_pages'], {
  cwd: bundled,
  env: { PATH: '/usr/bin', PYTHONPATH: path.join(bundled, 'evaluation') },
});

const share = path.join(stage, 'usr/share');
const icons = path.join(share, 'icons/hicolor/scalable/apps');
await mkdir(path.join(share, 'applications'), { recursive: true });
await mkdir(icons, { recursive: true });
await copyFile(
  path.join(root, 'packaging/context-browser.desktop'),
  path.join(share, 'applications/context-browser.desktop'),
);
await copyFile(
  path.join(root, 'packaging/context-browser.svg'),
  path.join(icons, 'context-browser.svg'),
);

const top = path.join(out, 'rpmbuild');
await rm(top, { recursive: true, force: true });
run('rpmbuild', [
  '-bb',
  '--quiet',
  ...['--define', `_topdir ${top}`],
  ...['--define', `stage ${stage}`],
  ...['--define', `app_version ${version}`],
  'packaging/context-browser.spec',
]);
const built = path.join(top, 'RPMS', process.arch === 'arm64' ? 'aarch64' : 'x86_64');
const [file] = await readdir(built);
await rename(path.join(built, file), path.join(out, file));
await rm(top, { recursive: true, force: true });
await rm(stage, { recursive: true, force: true });
console.log(path.join('out', file));
