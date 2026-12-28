/** Opt-in acceptance of one configured provider via the real native UI and IPC. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { app } from 'electron';
import { createMainWindow } from '../src/main/window.ts';
import { configuredSearxngOrigin } from '../src/main/context-integration/runtime.ts';

const profile = process.env.CONTEXT_BROWSER_QA_PROFILE;
const provider = process.env.CONTEXT_BROWSER_QA_LIVE_PROVIDER;
const keys = {
  searxng: 'CONTEXT_BROWSER_SEARXNG_ORIGIN',
  brave: 'CONTEXT_BROWSER_BRAVE_API_KEY',
  serpapi: 'CONTEXT_BROWSER_SERPAPI_API_KEY',
};
if (!profile || !Object.hasOwn(keys, provider ?? '')) {
  throw new Error('Run through npm run test:provider-live -- <provider>');
}
// Enforce the single-provider selection a second time in the child process.
for (const [id, key] of Object.entries(keys)) {
  if (id !== provider) delete process.env[key];
}
if (!process.env[keys[provider]]?.trim()) throw new Error('Selected provider is not configured');
if (provider === 'searxng' && !configuredSearxngOrigin(process.env[keys[provider]])) {
  throw new Error('Invalid SearXNG origin. No request made.');
}
app.setPath('userData', profile);

const query = 'Electron browser documentation';
// No unrelated public navigation: the initial tab opens a local inert document.
const server = createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!doctype html><title>Provider acceptance</title><p>Local acceptance page.</p>');
});
let stage = 'startup';
async function until(fn, label, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  throw new Error(label);
}
async function main() {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  process.env.CONTEXT_BROWSER_DEFAULT_URL = 'http://127.0.0.1:' + server.address().port + '/';
  await app.whenReady();
  // Fail closed even if a future cache regression tries to reach the provider twice.
  const networkFetch = globalThis.fetch;
  let requestAttempts = 0;
  globalThis.fetch = (input, init) => {
    if (++requestAttempts !== 1) {
      return Promise.reject(new Error('Acceptance provider request limit reached'));
    }
    return networkFetch(input, init);
  };
  const { window } = createMainWindow();
  const ui = window.webContents;
  await until(
    () =>
      ui
        .executeJavaScript(
          "Boolean(window.contextBrowser && document.querySelector('[role=tab]') && !document.querySelector('#context-dock').hidden)",
        )
        .catch(() => false),
    'Graph startup',
  );
  const prefs = ui.getLastWebPreferences();
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.contextIsolation, true);
  stage = 'provider-search';
  // One fixed, nonpersonal query; never transmit live user history or open returned sites.
  await ui.executeJavaScript(`(() => {
    document.querySelector('#address-input').value = ${JSON.stringify(query)};
    document.querySelector('#address-form').requestSubmit();
  })()`);
  const searchState = await until(async () => {
    const state = await ui.executeJavaScript(
      "document.querySelector('.cb-workspace-status').dataset.state",
    );
    return ['success', 'error'].includes(state) ? state : null;
  }, 'Provider did not complete');
  if (searchState !== 'success') {
    console.error('R09_PROVIDER_SEARCH_FAILED: inspect provider configuration/network/quota.');
    throw new Error('Provider search failed');
  }
  stage = 'graph-and-history';
  const stored = await ui.executeJavaScript('window.contextBrowser.history.list()');
  assert(stored.ok && stored.data.length === 1, 'Expected one stored map');
  const map = stored.data[0];
  stage = 'query-integrity';
  assert.equal(map.query, query);
  stage = 'source-count';
  assert(map.results.length > 0 && map.results.length <= 20, 'No valid sources returned');
  stage = 'graph-count';
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelectorAll('.cb-network-results .cb-network-source').length",
    ),
    map.results.length,
  );
  stage = 'graph-query';
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelector('.cb-result-root-title').parentElement.getAttribute('aria-label')",
    ),
    'Arama sorgusu: ' + query,
  );
  stage = 'cache-initial';
  const before = await ui.executeJavaScript('window.contextBrowser.cache.stats()');
  assert(before.ok && before.data.entries === 1, 'Expected one cached map');
  stage = 'cache-reuse';
  const tabSnapshot = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
  assert(tabSnapshot.ok && tabSnapshot.data.activeTabId);
  const hit = await ui.executeJavaScript(
    `window.contextBrowser.search.run(${JSON.stringify({
      tabId: tabSnapshot.data.activeTabId,
      requestId: 'qa_live_cache',
      query,
    })})`,
  );
  assert(hit.ok && hit.data.cached && hit.data.id === map.id, 'Expected cache hit');
  const after = await ui.executeJavaScript('window.contextBrowser.cache.stats()');
  assert(after.ok && after.data.hits === before.data.hits + 1);
  stage = 'history-reopen';
  const closed = new Promise((resolve) => window.once('closed', resolve));
  window.close();
  await closed;
  const reopened = createMainWindow().window;
  await until(
    () =>
      reopened.webContents
        .executeJavaScript("Boolean(window.contextBrowser && document.querySelector('[role=tab]'))")
        .catch(() => false),
    'Reopened renderer',
  );
  const persisted = await reopened.webContents.executeJavaScript(
    'window.contextBrowser.history.list()',
  );
  assert(persisted.ok && persisted.data.length === 1 && persisted.data[0].id === map.id);
  const reopenedClosed = new Promise((resolve) => reopened.once('closed', resolve));
  reopened.close();
  await reopenedClosed;
  assert.equal(requestAttempts, 1, 'Expected exactly one provider request attempt');
  globalThis.fetch = networkFetch;
  // Report only provider ID and counts. No API key, URL, title, snippet or query logging.
  console.log(
    'R09_PROVIDER_ACCEPTANCE_PASS: ' +
      JSON.stringify({
        provider,
        results: map.results.length,
        cacheHit: true,
        historyReopened: true,
      }),
  );
}

void main().then(
  () => {
    server.close();
    app.quit();
  },
  () => {
    console.error('R09_PROVIDER_ACCEPTANCE_FAIL: ' + stage);
    server.close();
    app.exit(1);
  },
);
