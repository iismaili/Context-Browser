/** Fail-fast release artifact checks. These are guardrails, not a substitute for a security audit. */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../dist/renderer/', import.meta.url));
const contents = await Promise.all(
  ['index.html', 'main.js', 'main.css', 'context.css'].map((file) =>
    readFile(path.join(dir, file), 'utf8'),
  ),
);
const [html, js, mainCss, contextCss] = contents;
const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1] ?? '';
for (const rule of [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
]) {
  assert(
    csp.split(';').some((value) => value.trim() === rule),
    `Missing CSP rule: ${rule}`,
  );
}
assert(!csp.includes("'unsafe-inline'") && !csp.includes("'unsafe-eval'"), 'Unsafe CSP exception');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
assert.equal(scripts.length, 1);
assert.match(scripts[0][1], /src="\.\/main\.js"/);
assert.equal(scripts[0][2].trim(), '', 'Inline scripts are not allowed');
assert(!/\bon(?:click|load|error)\s*=/i.test(html), 'Inline event attribute');
assert(
  !/sourceMappingURL|__DEMO_MAPS__|__DEMO_DERIVED__|JAGUAR_FIXTURE|preview-workspace/.test(js),
  'Development or demo artifacts leaked into production JS',
);
assert(
  !/\b(?:eval|fetch)\s*\(|\bnew\s+Function\b|\.innerHTML\s*=|\.outerHTML\s*=|\binsertAdjacentHTML\s*\(/.test(
    js,
  ),
  'Unexpected high-risk renderer sink',
);
const setup = await readFile(path.join(dir, '../setup.html'), 'utf8');
assert.match(
  setup,
  /default-src 'none'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'/,
);
assert(
  !/<script|unsafe-inline|unsafe-eval|\son\w+=/i.test(setup),
  'Setup must not execute page scripts',
);
const isolated = await readFile(path.join(dir, '../preload/setup.js'), 'utf8');
assert(
  !/exposeInMainWorld|innerHTML|insertAdjacentHTML/.test(isolated),
  'Setup must remain in its isolated world',
);
const files = await readdir(dir);
assert(
  !files.some((file) => file.endsWith('.map') || file.includes('preview')),
  'Unexpected development artifact',
);
const jsBytes = Buffer.byteLength(js);
const cssBytes = Buffer.byteLength(mainCss) + Buffer.byteLength(contextCss);
assert(jsBytes <= 160 * 1024, 'Renderer JS exceeds 160 KiB release budget');
assert(cssBytes <= 100 * 1024, 'Renderer CSS exceeds 100 KiB release budget');
console.log(
  JSON.stringify(
    {
      status: 'passed',
      rendererJsBytes: jsBytes,
      stylesheetBytes: cssBytes,
      javascriptBudgetBytes: 160 * 1024,
      stylesheetBudgetBytes: 100 * 1024,
      csp: 'strict',
      previewFixtures: 'absent',
      sourceMaps: 'absent',
    },
    null,
    2,
  ),
);
