/**
 * Builds one portable, offline preview HTML file using the real deterministic engine.
 * Neither fixtures nor the preview entry point are part of the production Electron build.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'context-preview-'));
const require = createRequire(import.meta.url);
const hash = (text) => createHash('sha256').update(text).digest('base64');

try {
  const fixturePath = path.join(tmp, 'engine.cjs');
  await esbuild.build({
    entryPoints: [path.join(root, 'src/main/context-engine/test-adapter.ts')],
    outfile: fixturePath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
  });
  const { createDeterministicTestEngine } = require(fixturePath);
  const engine = createDeterministicTestEngine();
  const samples = {};
  const derived = {};
  let requestSequence = 0;
  for (const [index, query] of ['Jaguar', 'Python', 'Yapay zekâ', 'Jaguar otomobil'].entries()) {
    const result = await engine.run({
      tabId: 'tab_preview_fixture',
      requestId: `req_fixture_${index}`,
      query,
    });
    if (!result.ok) throw new Error(`Fixture failed: ${result.error.code}`);
    samples[query.toLocaleLowerCase('tr-TR')] = result.data;
    if (index === 3) continue; // Related independent root for R04 pagination.
    // Two explicit levels of real deterministic derive operations, not fabricated links.
    let parents = [result.data];
    for (let depth = 0; depth < 2; depth++) {
      const next = [];
      for (const parent of parents) {
        for (const node of parent.nodes) {
          const child = await engine.derive({
            tabId: 'tab_preview_fixture',
            requestId: `req_derived_${++requestSequence}`,
            mapId: parent.id,
            nodeId: node.id,
          });
          if (!child.ok) throw new Error(`Derived fixture failed: ${child.error.code}`);
          derived[`${parent.id}:${node.id}`] = child.data;
          next.push(child.data);
        }
      }
      parents = next;
    }
  }
  // All scores come from the real engine. The browser preview filters to maps
  // actually visited in this preview session, then pages that bounded result set.
  const links = {};
  const known = new Map(
    [...Object.values(samples), ...Object.values(derived)].map((map) => [map.id, map]),
  );
  for (const map of known.values()) {
    const items = [];
    let cursor;
    do {
      const page = await engine.crossLinks({
        mapId: map.id,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      if (!page.ok) throw new Error(`Cross-links fixture failed: ${page.error.code}`);
      items.push(...page.data.items);
      cursor = page.data.nextCursor;
    } while (cursor);
    links[map.id] = items;
  }
  // A real deterministic cache hit, not an invented percentage.
  await engine.run({
    tabId: 'tab_preview_fixture',
    requestId: 'req_fixture_cache_hit',
    query: 'Jaguar',
  });
  const cache = engine.getCacheStats();
  const providers = {};
  for (const providerId of ['brave', 'searxng', 'serpapi', 'cloud-llm', 'ollama', 'tfidf']) {
    providers[providerId] = await engine.testConnection({ providerId });
  }
  const js = (
    await esbuild.build({
      entryPoints: [path.join(root, 'src/renderer/preview/preview.ts')],
      write: false,
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'chrome130',
      define: {
        __DEMO_MAPS__: JSON.stringify(samples),
        __DEMO_DERIVED__: JSON.stringify(derived),
        __DEMO_LINKS__: JSON.stringify(links),
        __DEMO_PROVIDERS__: JSON.stringify(providers),
        __DEMO_CACHE__: JSON.stringify(cache),
      },
      minify: true,
    })
  ).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

  const css = (
    await Promise.all(
      [
        'src/renderer/src/styles/main.css',
        'src/renderer/src/styles/context.css',
        'src/renderer/preview/preview.css',
      ].map((file) => readFile(path.join(root, file), 'utf8')),
    )
  ).join('\n');

  const html = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash(js)}'; style-src 'sha256-${hash(css)}'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Context Browser · Graph Studio önizleme</title><style>${css}</style></head>
<body><header class="preview-chrome"><div class="preview-top"><span class="preview-app-name">Context Browser</span>
<div id="preview-tabs" class="preview-tablist" role="tablist" aria-label="Örnek araştırma sekmeleri"></div>
<button id="preview-new-tab" type="button" class="preview-new-tab" aria-label="Yeni araştırma sekmesi">+</button></div></header>
<div id="preview-examples" class="preview-samples"><span>Örnek sorgular:</span></div>
<main id="preview-workspace" class="preview-workspace" aria-label="Bağlam çalışma alanı"></main>
<script>${js}</script></body></html>`;
  const directory = path.join(root, 'dist', 'preview');
  await mkdir(directory, { recursive: true });
  const output = path.join(directory, 'context-browser-graph-studio.html');
  await writeFile(output, html, 'utf8');
  console.log(`Preview: ${output}`);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
