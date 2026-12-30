/** Native integration smoke entry, bundled only by qa-electron.mjs; never in the shipped app. */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { app, webContents } from 'electron';
import { createMainWindow } from '../src/main/window.ts';

const profile = process.env.CONTEXT_BROWSER_QA_PROFILE;
if (!profile) throw new Error('Run through npm run test:electron');
app.setPath('userData', profile);
const server = createServer((req, res) => {
  if (req.url?.startsWith('/search?')) {
    const query = new URL(req.url, 'http://localhost').searchParams.get('q');
    const send = () => {
      if (res.destroyed) return;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          results: Array.from({ length: 20 }, (_, i) => ({
            title: query + ' fixture ' + (i + 1),
            content: 'test source with topic ' + i,
            url: 'http://127.0.0.1:' + server.address().port + '/source/' + i,
          })),
        }),
      );
    };
    if (query === 'slow-qa') setTimeout(send, 3000).unref();
    else send();
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.url === '/article') {
    const paragraph =
      '<p>Coffee beans rest after roasting; see the <a href="/second">brewing guide</a> for the ratio of water to coffee.</p>';
    res.end(`<!doctype html><html lang="en"><title>Brewing coffee - Fixture</title>
      <nav>FURNITURE <a href="/second">menu</a></nav>
      <div class="ad-banner"><p>FURNITURE ${'buy this now '.repeat(20)}</p></div>
      <article><h1>Brewing coffee</h1>${paragraph.repeat(8)}
        <div class="code-box"><span>js</span><pre>const ratio = 1 / 16;</pre></div>
        <p>&lt;script&gt;window.pwned = 1&lt;/script&gt;</p></article>
      <section id="comments"><p>FURNITURE ${'a long comment '.repeat(20)}</p></section>
      <script>Element.prototype.querySelectorAll = () => { throw new Error('hostile page'); };</script></html>`);
    return;
  }
  res.end(
    `<!doctype html><html lang="en"><title>R05 local fixture</title><p>Local test document</p><a href="/second">Next</a></html>`,
  );
});
function assertPrefs(contents) {
  const prefs = contents.getLastWebPreferences();
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.webSecurity, true);
  assert.equal(prefs.allowRunningInsecureContent, false);
}
/** The page cannot disturb the reader, and nothing but its text reaches the reading view. */
async function checkReader(ui, origin) {
  const call = (code) => ui.executeJavaScript(`window.contextBrowser.tabs.${code}`);
  const all = () => webContents.getAllWebContents();
  const opened = await call(`create(${JSON.stringify(origin + '/article')})`);
  assert(opened.ok);
  const id = JSON.stringify(opened.data.id);
  const page = await until(
    () => all().find((item) => item.getURL() === origin + '/article' && !item.isLoading()),
    'article page',
  );
  const result = await call(`toggleReader(${id})`);
  assert(result.ok && result.data.reader, JSON.stringify(result));
  const reader = all().find((item) => item.getURL().startsWith('context-reader://'));
  assert(reader && reader.session !== page.session);
  assertPrefs(reader);
  assert.equal(reader.getLastWebPreferences().javascript, false);
  const inside = (code) => reader.executeJavaScriptInIsolatedWorld(5, [{ code }]);
  const text = await inside('document.body.innerText');
  assert.match(text, /^Brewing coffee/);
  assert.equal(text.match(/Coffee beans rest/g)?.length, 8);
  assert(
    text.includes('const ratio = 1 / 16;') && text.includes('<script>window.pwned = 1</script>'),
  );
  assert(!text.includes('FURNITURE'));
  assert.equal(await inside("document.querySelectorAll('script').length"), 0);
  const background = () => inside('getComputedStyle(document.documentElement).backgroundColor');
  assert((await call("setReaderStyle({size:24,theme:'dark',font:'sans'})")).ok);
  await until(async () => (await background()) === 'rgb(21, 24, 30)', 'dark reading mode');
  assert.equal(await inside('getComputedStyle(document.documentElement).fontSize'), '24px');
  assert.equal((await call("setReaderStyle({size:24,theme:'x',font:'sans'})")).ok, false);
  await inside("document.querySelector('a[href]').click()");
  await until(() => page.getURL() === origin + '/second' && reader.isDestroyed(), 'reader link');
  assert((await call(`close(${id})`)).ok);
}
async function until(fn, label) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    try {
      const result = await fn();
      if (result) return result;
    } catch {
      /* renderer may still be loading */
    }
    await sleep(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function main() {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  process.env.CONTEXT_BROWSER_DEFAULT_URL = origin + '/';
  process.env.CONTEXT_BROWSER_SEARXNG_ORIGIN = origin;
  process.env.CONTEXT_BROWSER_SERVICES = 'off';
  delete process.env.CONTEXT_BROWSER_BRAVE_API_KEY;
  delete process.env.CONTEXT_BROWSER_SERPAPI_API_KEY;
  await app.whenReady();
  const { window } = createMainWindow();
  const ui = window.webContents;
  await until(
    () =>
      ui.executeJavaScript(
        "Boolean(window.contextBrowser && document.querySelector('[role=tab]'))",
      ),
    'renderer and initial tab',
  );
  const remote = await until(
    () =>
      webContents
        .getAllWebContents()
        .find((contents) => contents.getURL() === origin + '/' && !contents.isLoading()),
    'native remote tab',
  );
  assertPrefs(ui);
  assertPrefs(remote);
  assert.deepEqual(await ui.executeJavaScript('Object.keys(window.contextBrowser).sort()'), [
    'bookmarks',
    'cache',
    'downloads',
    'history',
    'layout',
    'notebook',
    'report',
    'search',
    'settings',
    'tabs',
  ]);
  assert.equal(await ui.executeJavaScript('typeof require'), 'undefined');
  assert.equal(await remote.executeJavaScript('typeof require'), 'undefined');
  assert.equal(await remote.executeJavaScript('typeof window.contextBrowser'), 'undefined');
  assert.equal(
    await ui.executeJavaScript(
      "window.contextBrowser.tabs.create('javascript:alert(1)').then(r=>r.ok)",
    ),
    false,
  );
  assert.equal(
    await ui.executeJavaScript('window.contextBrowser.layout.setChromeHeight(9999).then(r=>r.ok)'),
    false,
  );

  // CSP and navigation are tested inside the real isolated UI, not by mocking IPC.
  assert.equal(
    await ui.executeJavaScript(`(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__r05InlineScriptRan = true';
    document.body.append(script);
    script.remove();
    return window.__r05InlineScriptRan === true;
  })()`),
    false,
  );
  const first = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
  assert(first.ok && first.data.tabs.length === 1);
  const tabId = first.data.tabs[0].id;
  assert.equal(
    await ui.executeJavaScript(
      `window.contextBrowser.tabs.navigate(${JSON.stringify(tabId)},${JSON.stringify(origin + '/second')}).then(r=>r.ok)`,
    ),
    true,
  );
  await until(
    () => remote.getURL() === origin + '/second' && !remote.isLoading(),
    'native navigation',
  );
  await checkReader(ui, origin);
  assert.equal(
    await ui.executeJavaScript(
      `window.contextBrowser.tabs.goBack(${JSON.stringify(tabId)}).then(r=>r.ok)`,
    ),
    true,
  );
  await until(
    () => remote.getURL() === origin + '/' && !remote.isLoading(),
    'native back navigation',
  );
  assert.equal(
    await ui.executeJavaScript(
      `window.contextBrowser.tabs.goForward(${JSON.stringify(tabId)}).then(r=>r.ok)`,
    ),
    true,
  );
  await until(
    () => remote.getURL() === origin + '/second' && !remote.isLoading(),
    'native forward navigation',
  );

  // Graph-first startup: the search surface is already visible.
  await until(
    () => ui.executeJavaScript("!document.querySelector('#context-dock').hidden"),
    'context dock',
  );
  const remoteView = window.contentView.children.find((view) => view.webContents?.id === remote.id);
  assert(remoteView);
  assert.equal(remoteView.getBounds().height, 0);
  assert.equal(
    await ui.executeJavaScript("document.querySelector('.cb-graph-launch').hidden"),
    false,
  );
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelector('.cb-launch-center .cb-search-input') !== null",
    ),
    true,
  );
  const screenshotDir = process.env.CONTEXT_BROWSER_QA_SCREENSHOT_DIR;
  if (screenshotDir)
    await writeFile(path.join(screenshotDir, 'launch-dark.png'), (await ui.capturePage()).toPNG());

  assert.equal(
    await ui.executeJavaScript(
      "document.querySelector('#context-dock').getBoundingClientRect().height > 400",
    ),
    true,
  );
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelector('#address-form').parentElement === document.querySelector('#control-toggle').parentElement",
    ),
    true,
  );
  assert.equal(
    await ui.executeJavaScript("document.querySelector('.cb-control-center').hidden"),
    true,
  );
  // Invalid schemes must not turn into provider queries.
  await ui.executeJavaScript(`(() => {
    document.querySelector('#address-input').value='javascript:alert(1)';
    document.querySelector('#address-form').requestSubmit();
  })()`);
  assert(await ui.executeJavaScript("!document.querySelector('#feedback-banner').hidden"));
  await ui.executeJavaScript(`(() => {
    const input = document.querySelector('#address-input');
    input.value = 'Native graph test';
    document.querySelector('#address-form').requestSubmit();
  })()`);
  await until(
    () => ui.executeJavaScript("Boolean(document.querySelector('.cb-network-canvas'))"),
    'real context graph',
  );
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelectorAll('.cb-network-results .cb-network-source').length",
    ),
    20,
  );
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelectorAll('.cb-network-results .cb-network-edge').length",
    ),
    20,
  );
  assert.equal(
    await ui.executeJavaScript("document.querySelectorAll('.cb-map-source-list').length"),
    0,
  );
  assert.equal(
    await ui.executeJavaScript("document.querySelector('.cb-result-root-title').textContent"),
    'Native graph test',
  );
  await sleep(150);
  if (screenshotDir)
    await writeFile(path.join(screenshotDir, 'results-dark.png'), (await ui.capturePage()).toPNG());
  assert(await ui.executeJavaScript("document.querySelector('.cb-search-form').hidden"));
  assert.equal(
    await ui.executeJavaScript("document.querySelector('#address-input').value"),
    'Native graph test',
  );
  await ui.executeJavaScript("document.querySelector('#control-toggle').click()");
  await until(
    () =>
      ui.executeJavaScript(
        "!document.querySelector('.cb-control-center').hidden && document.querySelector('.cb-r04-research').hidden",
      ),
    'separate control center',
  );
  if (screenshotDir)
    await writeFile(path.join(screenshotDir, 'control-dark.png'), (await ui.capturePage()).toPNG());
  await ui.executeJavaScript(
    "document.querySelector('.cb-theme-choice[data-choice=light]').click()",
  );
  assert.equal(
    await ui.executeJavaScript('document.documentElement.dataset.contextTheme'),
    'light',
  );
  if (screenshotDir)
    await writeFile(
      path.join(screenshotDir, 'control-light.png'),
      (await ui.capturePage()).toPNG(),
    );
  await ui.executeJavaScript("document.querySelector('.cb-control-link:nth-child(4)').click()");
  await until(
    () => ui.executeJavaScript("document.querySelectorAll('.cb-r04-history-item').length === 1"),
    'control center history',
  );
  await ui.executeJavaScript("document.querySelector('.cb-control-link:first-child').click()");
  await until(
    () =>
      ui.executeJavaScript(
        "document.querySelector('.cb-control-center').hidden && !document.querySelector('.cb-r04-research').hidden",
      ),
    'research from control center',
  );
  await sleep(100);
  if (screenshotDir)
    await writeFile(
      path.join(screenshotDir, 'results-light.png'),
      (await ui.capturePage()).toPNG(),
    );
  await ui.executeJavaScript("document.querySelector('#control-toggle').click()");
  await until(
    () => ui.executeJavaScript("!document.querySelector('.cb-control-center').hidden"),
    'control center again',
  );
  await ui.executeJavaScript("document.querySelector('.cb-control-link:nth-child(5)').click()");
  assert(
    await ui.executeJavaScript(
      "document.querySelector('#context-dock').dataset.page === 'settings'",
    ),
  );
  await ui.executeJavaScript("document.querySelector('.cb-control-link:nth-child(3)').click()");
  await ui.executeJavaScript(
    "document.querySelector('.cb-theme-choice[data-choice=dark]').click()",
  );
  await ui.executeJavaScript("document.querySelector('.cb-control-close').click()");
  await until(
    () => ui.executeJavaScript("document.querySelector('.cb-control-center').hidden"),
    'control center closed',
  );
  await ui.executeJavaScript(
    "document.querySelector('.cb-graph-switch button:nth-child(2)').click()",
  );
  assert(await ui.executeJavaScript("document.querySelectorAll('.cb-network-context').length > 0"));
  await ui.executeJavaScript(
    "document.querySelector('.cb-graph-switch button:first-child').click()",
  );
  const stored = await ui.executeJavaScript('window.contextBrowser.history.list()');
  assert(stored.ok && stored.data.length === 1 && stored.data[0].results.length === 20);
  const map = stored.data[0];
  const missing = await ui.executeJavaScript(
    `window.contextBrowser.search.run({requestId:'qa_missing',tabId:'nonexistent',query:'x'})`,
  );
  assert(!missing.ok && missing.error.code === 'NOT_FOUND');
  const derived = await ui.executeJavaScript(
    `window.contextBrowser.search.derive(${JSON.stringify({ tabId, requestId: 'qa_derive', mapId: map.id, nodeId: map.nodes[0].id })})`,
  );
  assert(derived.ok && derived.data.parentMapId === map.id);
  const links = await ui.executeJavaScript(
    `window.contextBrowser.history.crossLinks(${JSON.stringify({ mapId: map.id })})`,
  );
  assert(links.ok);
  const test = await ui.executeJavaScript(
    "window.contextBrowser.settings.testConnection({providerId:'searxng'})",
  );
  assert(test.ok && test.data.status === 'ok');
  const stats = await ui.executeJavaScript('window.contextBrowser.cache.stats()');
  assert(stats.ok && stats.data.entries >= 2);
  const cleared = await ui.executeJavaScript('window.contextBrowser.cache.clear()');
  assert(cleared.ok && cleared.data.entries === 0);
  const keptHistory = await ui.executeJavaScript('window.contextBrowser.history.list()');
  assert(keptHistory.ok && keptHistory.data.length === 2);
  const slow = { tabId, requestId: 'qa_cancel', query: 'slow-qa' };
  await ui.executeJavaScript(
    `window.__slowQa = window.contextBrowser.search.run(${JSON.stringify(slow)}); true`,
  );
  await sleep(150);
  const ack = await ui.executeJavaScript(
    `window.contextBrowser.search.cancel(${JSON.stringify({ tabId, requestId: slow.requestId })})`,
  );
  assert(ack.ok && ack.data.cancelled);
  const cancelled = await ui.executeJavaScript('window.__slowQa');
  assert(!cancelled.ok && cancelled.error.code === 'CANCELLED');
  await ui.executeJavaScript(`(() => {
    document.querySelector('#address-input').value=${JSON.stringify(origin + '/second')};
    document.querySelector('#address-form').requestSubmit();
  })()`);
  await until(
    () => ui.executeJavaScript("document.querySelector('#context-dock').hidden"),
    'URL in omnibox restores web mode',
  );
  await until(
    () => remote.getURL() === origin + '/second' && !remote.isLoading(),
    'real URL navigation from unified input',
  );
  assert.equal(
    await ui.executeJavaScript("document.querySelector('#address-input').value"),
    origin + '/second',
  );
  // Open the control center from a web tab; closing returns to the same page.
  await ui.executeJavaScript("document.querySelector('#control-toggle').click()");
  await until(
    () =>
      ui.executeJavaScript(
        "!document.querySelector('.cb-control-center').hidden && !document.querySelector('#context-dock').hidden",
      ),
    'control center from web',
  );
  await ui.executeJavaScript("document.querySelector('.cb-control-close').click()");
  await until(
    () => ui.executeJavaScript("document.querySelector('#context-dock').hidden"),
    'control close restores web',
  );
  await sleep(200);
  const chromeHeight = await ui.executeJavaScript(
    "document.querySelector('#browser-chrome').getBoundingClientRect().height",
  );
  assert(chromeHeight <= 240);
  assert(remoteView.getBounds().y >= Math.floor(chromeHeight));

  // Shortcuts pressed while the remote page has focus must reach the browser, not the page.
  const pressInPage = (keyCode, modifiers) => {
    remote.focus();
    remote.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    remote.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  pressInPage('L', ['control']);
  await until(
    () => ui.executeJavaScript("document.activeElement?.id === 'address-input'"),
    'Ctrl+L from a web page',
  );
  pressInPage('T', ['control']);
  const shortcutTab = await until(async () => {
    const snapshot = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
    return snapshot.data.tabs.length === 2 && snapshot.data.activeTabId;
  }, 'Ctrl+T from a web page');
  const shortcutContents = await until(
    () => webContents.getAllWebContents().find((c) => c.id !== remote.id && c.id !== ui.id),
    'shortcut tab contents',
  );
  assert.notEqual(shortcutTab, tabId);
  shortcutContents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] });
  await until(async () => {
    const snapshot = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
    return snapshot.data.tabs.length === 1 && snapshot.data.activeTabId === tabId;
  }, 'Ctrl+W closes only the tab');
  assert(!window.isDestroyed());

  // Reopen the graph and use an actual result button to return to web mode.
  await ui.executeJavaScript("document.querySelector('#context-toggle').click()");
  await until(
    () =>
      ui.executeJavaScript(
        "!document.querySelector('#context-dock').hidden && Boolean(document.querySelector('.cb-network-results .cb-network-source'))",
      ),
    'graph preserved after web mode',
  );
  await ui.executeJavaScript(
    "document.querySelector('.cb-network-results .cb-network-source').dispatchEvent(new MouseEvent('click',{bubbles:true}))",
  );
  const openedSource = await until(async () => {
    const state = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
    return state.ok && state.data.tabs.find((t) => t.url.startsWith(origin + '/source/'));
  }, 'actual source tab');
  await until(
    () => ui.executeJavaScript("document.querySelector('#context-dock').hidden"),
    'source returned to web',
  );
  const sourceContents = await until(
    () =>
      webContents
        .getAllWebContents()
        .find((c) => c.getURL() === openedSource.url && !c.isLoading()),
    'source contents',
  );
  assertPrefs(sourceContents);
  assert.equal(await sourceContents.executeJavaScript('typeof window.contextBrowser'), 'undefined');
  // Switching to the original research tab restores its graph, not the source page.
  await ui.executeJavaScript(`document.querySelector('[data-tab-select-id="${tabId}"]').click()`);
  await until(
    () =>
      ui.executeJavaScript(
        "!document.querySelector('#context-dock').hidden && Boolean(document.querySelector('.cb-network-results .cb-network-source'))",
      ),
    'per-tab research surface restored',
  );
  await ui.executeJavaScript(
    `window.contextBrowser.tabs.close(${JSON.stringify(openedSource.id)})`,
  );
  const created = await ui.executeJavaScript(
    `window.contextBrowser.tabs.create(${JSON.stringify(origin + '/second')})`,
  );
  assert(created.ok);
  const state = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
  assert(state.ok && state.data.tabs.length === 2);
  assert.equal(
    await ui.executeJavaScript(
      `window.contextBrowser.tabs.close(${JSON.stringify(created.data.id)}).then(r=>r.ok)`,
    ),
    true,
  );
  const after = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
  assert(after.ok && after.data.tabs.length === 1);
  // New research tabs start on the graph and do not replace the first tab's result.
  await ui.executeJavaScript("document.querySelector('#new-tab-btn').click()");
  const newResearch = await until(async () => {
    const snapshot = await ui.executeJavaScript('window.contextBrowser.tabs.getAll()');
    return snapshot.ok && snapshot.data.tabs.length === 2 && snapshot.data.activeTabId !== tabId
      ? snapshot.data.activeTabId
      : null;
  }, 'toolbar new research tab');
  await until(
    () =>
      ui.executeJavaScript(
        "!document.querySelector('#context-dock').hidden && !document.querySelector('.cb-launch-center').closest('[hidden]')",
      ),
    'new research tab graph launch',
  );
  await ui.executeJavaScript(`window.contextBrowser.tabs.close(${JSON.stringify(newResearch)})`);
  await until(
    () =>
      ui.executeJavaScript(
        "!document.querySelector('#context-dock').hidden && Boolean(document.querySelector('.cb-network-results .cb-network-source'))",
      ),
    'return to original graph from new research tab',
  );
  await ui.executeJavaScript("document.querySelector('#control-toggle').click()");
  await until(
    () => ui.executeJavaScript("!document.querySelector('.cb-control-center').hidden"),
    'control center for persistence',
  );
  await ui.executeJavaScript("document.querySelector('.cb-control-link:nth-child(3)').click()");
  await ui.executeJavaScript(
    "document.querySelector('.cb-theme-choice[data-choice=light]').click()",
  );
  assert.equal(
    await ui.executeJavaScript('document.documentElement.dataset.contextTheme'),
    'light',
  );
  console.log(
    'R09_NATIVE_READER_PASS: article text, isolated script-free view, live look, links back to the page',
  );
  console.log(
    'R05_NATIVE_SMOKE_PASS: actual Electron UI, native WebContentsView, IPC, URL rejection, isolation and dock layout',
  );
  const closed = new Promise((resolve) => window.once('closed', resolve));
  window.close();
  await closed;
  await until(() => remote.isDestroyed(), 'native view destruction');
  console.log('R05_NATIVE_SHUTDOWN_PASS');
  // Recreate native shell (new engine + DB connection), without re-running the search.
  const reopened = createMainWindow().window;
  await until(
    () =>
      reopened.webContents.executeJavaScript(
        "Boolean(window.contextBrowser && document.querySelector('[role=tab]'))",
      ),
    'reopened window',
  );
  const persisted = await reopened.webContents.executeJavaScript(
    'window.contextBrowser.history.list()',
  );
  assert(
    persisted.ok &&
      persisted.data.some((m) => m.id === map.id) &&
      persisted.data.some((m) => m.id === derived.data.id),
  );
  // Reopened native window also begins at graph home.
  await until(
    () => reopened.webContents.executeJavaScript("!document.querySelector('#context-dock').hidden"),
    'reopened graph',
  );
  assert.equal(
    await reopened.webContents.executeJavaScript('document.documentElement.dataset.contextTheme'),
    'light',
  );
  await reopened.webContents.executeJavaScript("document.querySelector('#control-toggle').click()");
  await until(
    () =>
      reopened.webContents.executeJavaScript(
        "!document.querySelector('.cb-control-center').hidden",
      ),
    'reopened control center',
  );
  await reopened.webContents.executeJavaScript(
    "document.querySelector('.cb-control-link:nth-child(4)').click()",
  );

  await until(
    () =>
      reopened.webContents.executeJavaScript(
        "document.querySelectorAll('.cb-r04-history-item').length === 2",
      ),
    'history hydrated from SQLite',
  );
  const reopenedClosed = new Promise((resolve) => reopened.once('closed', resolve));
  reopened.close();
  await reopenedClosed;
  console.log(
    'R08_NATIVE_UI_PASS: unified omnibox, isolated control center, themes, URL and query routing, graph tab restoration',
  );
  console.log(
    'R06_NATIVE_INTEGRATION_PASS: real IPC, HTTP provider adapter, TF-IDF, full graph, cancel, derive, persistent SQLite and restored history UI',
  );
}
void main().then(
  () => {
    server.close();
    app.quit();
  },
  (error) => {
    console.error('R05_NATIVE_SMOKE_FAIL:', error instanceof Error ? error.message : String(error));
    server.close();
    app.exit(1);
  },
);
