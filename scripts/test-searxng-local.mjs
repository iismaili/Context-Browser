import assert from 'node:assert/strict';
import { request, createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { localSearxngEnvironment, probeLocalSearxng, runLocalSearxng } from './searxng-local.mjs';

function harness(options = {}) {
  const calls = [];
  const logs = [];
  const errors = [];
  const env = {
    CONTEXT_BROWSER_SEARXNG_ORIGIN: 'https://not-selected.invalid',
    context_browser_brave_api_key: 'not-a-real-key',
    CONTEXT_BROWSER_SERPAPI_API_KEY: 'not-a-real-key',
    Electron_Run_As_Node: '1',
    Node_Env: 'development',
    KEEP_ME: 'yes',
  };
  const deps = {
    env,
    probe: async () => true,
    electron: () => 'fixture-electron',
    run: async (command, args, childEnv) => {
      calls.push({ command, args, env: childEnv });
      return 0;
    },
    log: (text) => logs.push(text),
    error: (text) => errors.push(text),
    ...options,
  };
  return { deps, calls, logs, errors, env };
}

test('local-only launch environment overrides other providers without changing the parent', () => {
  const { env } = harness();
  const before = { ...env };
  const child = localSearxngEnvironment(env);
  assert.deepEqual(child, {
    KEEP_ME: 'yes',
    CONTEXT_BROWSER_SEARXNG_ORIGIN: 'http://127.0.0.1:8080',
    NODE_ENV: 'production',
  });
  assert.deepEqual(env, before);
});

test('unknown command fails before probing or launching', async () => {
  const h = harness({ probe: () => assert.fail('Must not contact a service') });
  assert.equal(await runLocalSearxng('unknown', h.deps), 2);
  assert.equal(h.calls.length, 0);
  assert.match(h.errors[0], /R12_USAGE/);
});

test('unavailable local service fails closed without building or launching', async () => {
  const h = harness({ probe: async () => false });
  assert.equal(await runLocalSearxng('start', h.deps), 2);
  assert.equal(h.calls.length, 0);
  assert.match(h.errors[0], /R12_LOCAL_UNAVAILABLE/);
});

test('check only reports HTTP liveness and never starts an app or live search', async () => {
  const h = harness();
  assert.equal(await runLocalSearxng('check', h.deps), 0);
  assert.equal(h.calls.length, 0);
  assert.match(h.logs[0], /JSON search not yet verified/);
});

test('start builds release and launches Electron, not the acceptance runner', async () => {
  const h = harness();
  assert.equal(await runLocalSearxng('start', h.deps), 0);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[0].command, process.execPath);
  assert.equal(path.basename(h.calls[0].args[0]), 'build.mjs');
  assert.equal(h.calls[0].args[1], '--production');
  assert.equal(h.calls[1].command, 'fixture-electron');
  assert.equal(h.calls[1].args.length, 1);
  for (const call of h.calls) {
    assert.deepEqual(call.env, localSearxngEnvironment(h.env));
  }
  assert.deepEqual(h.errors, []);
});

test('accept explicitly delegates to the existing one-provider native acceptance', async () => {
  const h = harness({ electron: () => assert.fail('Application must not start in accept mode') });
  assert.equal(await runLocalSearxng('accept', h.deps), 0);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].command, process.execPath);
  assert.equal(path.basename(h.calls[1].args[0]), 'qa-electron.mjs');
  assert.deepEqual(h.calls[1].args.slice(1), ['--live-provider', 'searxng']);
  assert.match(h.logs[1], /R12_LIVE_ACCEPTANCE/);
});

test('build failure is propagated and prevents subsequent launch or acceptance', async () => {
  for (const mode of ['start', 'accept']) {
    let calls = 0;
    const h = harness({
      electron: () => assert.fail('Must not resolve Electron after failed build'),
      run: async () => {
        calls++;
        return 17;
      },
    });
    assert.equal(await runLocalSearxng(mode, h.deps), 17);
    assert.equal(calls, 1);
  }
});

test('native acceptance failure is propagated rather than reported as success', async () => {
  let calls = 0;
  const h = harness({ run: async () => (++calls === 1 ? 0 : 4) });
  assert.equal(await runLocalSearxng('accept', h.deps), 4);
  assert.equal(calls, 2);
});

test('HTTP probe uses one unauthenticated root GET and rejects redirect/error status', async (t) => {
  let status = 200;
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({
      method: req.method,
      url: req.url,
      cookie: req.headers.cookie,
      auth: req.headers.authorization,
    });
    if (status === 302) res.setHeader('location', 'http://external.invalid/search');
    res.writeHead(status, { 'content-type': 'text/html' });
    res.end('fixture only');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const fixtureRequest = (options, onResponse) => {
    assert.equal(options.hostname, '127.0.0.1');
    assert.equal(options.port, 8080);
    assert.equal(options.agent, false);
    assert.equal(options.method, 'GET');
    assert.equal(options.path, '/');
    assert.ok(options.signal instanceof AbortSignal);
    return request({ ...options, port: server.address().port }, onResponse);
  };
  for (const code of [200, 302, 503]) {
    status = code;
    assert.equal(await probeLocalSearxng(fixtureRequest), code === 200);
  }
  const expected = { method: 'GET', url: '/', cookie: undefined, auth: undefined };
  assert.deepEqual(seen, [expected, expected, expected]);
  assert.equal(
    await probeLocalSearxng(() => {
      throw new Error('fixture');
    }),
    false,
  );
});

test('HTTP probe aborts an unresponsive server rather than waiting indefinitely', async (t) => {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const started = Date.now();
  const available = await probeLocalSearxng((options, onResponse) =>
    request({ ...options, port: server.address().port }, onResponse),
  );
  assert.equal(available, false);
  assert.ok(Date.now() - started < 7000);
});
