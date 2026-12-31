/** Start the packaged app with an empty profile and see that its page and the setup files load. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(fileURLToPath(new URL('../out/installers', import.meta.url)));
const mac = 'Context Browser.app/Contents';
const [program, resources] = {
  win32: ['win-unpacked/Context Browser.exe', 'win-unpacked/resources'],
  darwin: [`mac-arm64/${mac}/MacOS/Context Browser`, `mac-arm64/${mac}/Resources`],
  linux: ['linux-unpacked/context-browser', 'linux-unpacked/resources'],
}[process.platform];
for (const file of [
  'engine/evaluation/answer_pages.py',
  'engine/requirements.txt',
  'app/packaging/searxng-settings.yml',
  'app/README.md',
  'app/dist/setup.html',
])
  if (!existsSync(path.join(out, resources, file))) throw new Error(`Package lacks ${file}`);

const profile = await mkdtemp(path.join(tmpdir(), 'cb-packaged-'));
const linux = ['--ozone-platform=headless', '--disable-gpu', '--no-sandbox'];
const child = spawn(
  path.join(out, program),
  [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=9333',
    ...(process.platform === 'linux' ? linux : []),
  ],
  { stdio: 'inherit', env: { ...process.env, CONTEXT_BROWSER_SERVICES: 'off' } },
);
try {
  let page;
  for (let second = 0; second < 40 && !page; second++) {
    if (child.exitCode !== null) throw new Error(`App ended with ${child.exitCode}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const pages = await fetch('http://127.0.0.1:9333/json')
      .then((reply) => reply.json())
      .catch(() => []);
    page = pages.find(({ url }) => url.includes('renderer/index.html'));
  }
  if (!page) throw new Error('The window did not open');
  console.log('PACKAGED_PASS', page.title);
} finally {
  const ended = new Promise((resolve) => child.once('exit', () => resolve(true)));
  const running = child.exitCode === null && child.signalCode === null;
  child.kill();
  const late = new Promise((resolve) => setTimeout(() => resolve(false), 15_000).unref());
  if (running && !(await Promise.race([ended, late]))) {
    child.kill('SIGKILL');
    console.error('The app did not end when asked to');
    process.exitCode = 1;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(
    () => {},
  );
}
