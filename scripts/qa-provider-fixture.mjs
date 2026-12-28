/** Exercise the opt-in acceptance runner against a controlled loopback provider. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
let requests = 0;
let unexpected = false;
const server = createServer((req, res) => {
  requests++;
  const url = new URL(req.url, 'http://localhost');
  if (
    url.pathname !== '/search' ||
    url.searchParams.get('q') !== 'Electron browser documentation' ||
    url.searchParams.get('format') !== 'json'
  ) {
    unexpected = true;
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify({
      results: Array.from({ length: 4 }, (_, i) => ({
        title: 'Electron acceptance source ' + (i + 1),
        content: 'Electron browser reference ' + i,
        url: 'https://example.com/reference/' + i,
      })),
    }),
  );
});
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const env = {
    ...process.env,
    CONTEXT_BROWSER_SEARXNG_ORIGIN: 'http://127.0.0.1:' + server.address().port,
  };
  delete env.CONTEXT_BROWSER_BRAVE_API_KEY;
  delete env.CONTEXT_BROWSER_SERPAPI_API_KEY;
  const exit = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(root, 'scripts', 'qa-electron.mjs'), '--live-provider', 'searxng'],
      { cwd: root, env, stdio: 'inherit' },
    );
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  assert.deepEqual(exit, { code: 0, signal: null });
  assert.equal(requests, 1, 'Acceptance must issue exactly one outbound provider request');
  assert.equal(unexpected, false);
  console.log('R09_LOOPBACK_ACCEPTANCE_PASS: one request, cache reuse, no external provider');
} finally {
  server.close();
}
