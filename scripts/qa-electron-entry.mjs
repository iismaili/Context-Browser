/** Native integration smoke entry, bundled only by qa-electron.mjs; never in the shipped app. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { app, webContents } from 'electron';
import { createMainWindow } from '../src/main/window.ts';

const profile = process.env.CONTEXT_BROWSER_QA_PROFILE;
if (!profile) throw new Error('Run through npm run test:electron');
app.setPath('userData', profile);
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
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
    'layout',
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

  // Exercise actual native renderer controls & real preload boundary.
  await ui.executeJavaScript("document.querySelector('#context-toggle').click()");
  await until(
    () => ui.executeJavaScript("!document.querySelector('#context-dock').hidden"),
    'context dock',
  );
  assert.equal(
    await ui.executeJavaScript("document.querySelector('.cb-search-button').disabled"),
    true,
  );
  await ui.executeJavaScript("document.querySelector('.cb-r04-nav-button:nth-child(3)').click()");
  assert.equal(
    await ui.executeJavaScript(
      "document.querySelector('.cb-r04-provider-controls button').disabled",
    ),
    true,
  );
  await sleep(200);
  const chromeHeight = await ui.executeJavaScript(
    "document.querySelector('#browser-chrome').getBoundingClientRect().height",
  );
  assert(chromeHeight <= 240);
  const remoteView = window.contentView.children.find((view) => view.webContents?.id === remote.id);
  assert(remoteView);
  assert(remoteView.getBounds().y >= Math.floor(chromeHeight));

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
  console.log(
    'R05_NATIVE_SMOKE_PASS: actual Electron UI, native WebContentsView, IPC, URL rejection, isolation and dock layout',
  );
  const closed = new Promise((resolve) => window.once('closed', resolve));
  window.close();
  await closed;
  await until(() => remote.isDestroyed(), 'native view destruction');
  console.log('R05_NATIVE_SHUTDOWN_PASS');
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
