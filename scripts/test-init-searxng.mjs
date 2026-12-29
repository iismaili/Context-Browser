/** Built-in Node tests: no Docker, dependencies, external network or real user config. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = fileURLToPath(new URL('./init-searxng.mjs', import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'context-searxng-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'scripts');
  await mkdir(scripts);
  const entry = path.join(scripts, 'init-searxng.mjs');
  await copyFile(source, entry);
  const run = () => spawnSync(process.execPath, [entry], { cwd: root, encoding: 'utf8' });
  const runtime = path.join(root, '.user-data', 'searxng');
  return { run, runtime, settingsFile: path.join(runtime, 'config', 'settings.yml') };
}

test('creates private local settings and never prints the generated secret', async (t) => {
  const f = await fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const settings = await readFile(f.settingsFile, 'utf8');
  const secret = settings.match(/secret_key: "([a-f0-9]{64})"/)?.[1];
  assert.ok(secret);
  assert.ok(!result.stdout.includes(secret) && !result.stderr.includes(secret));
  assert.match(settings, /formats:\n    - html\n    - json/);
  assert.match(settings, /base_url: "http:\/\/127\.0\.0\.1:8080"/);
  assert.match(settings, /public_instance: false/);
  assert.match(settings, /limiter: false/);
  assert.match(settings, /debug: false/);
  assert.equal((await stat(path.join(f.runtime, 'data'))).isDirectory(), true);
  if (process.platform !== 'win32') assert.equal((await stat(f.settingsFile)).mode & 0o777, 0o600);
});

test('never replaces an existing configuration or secret', async (t) => {
  const f = await fixture(t);
  assert.equal(f.run().status, 0);
  const first = await readFile(f.settingsFile);
  const again = f.run();
  assert.equal(again.status, 2);
  assert.match(again.stderr, /R10_CONFIG_EXISTS/);
  assert.deepEqual(await readFile(f.settingsFile), first);
});

test('generates independent secrets for independent local installations', async (t) => {
  const a = await fixture(t);
  const b = await fixture(t);
  assert.equal(a.run().status, 0);
  assert.equal(b.run().status, 0);
  const aSettings = await readFile(a.settingsFile, 'utf8');
  const bSettings = await readFile(b.settingsFile, 'utf8');
  assert.notEqual(aSettings, bSettings);
});
