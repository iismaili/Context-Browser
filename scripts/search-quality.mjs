/** R14: opt-in read-only quality evaluation. Never imported by the production application. */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, lstat } from 'node:fs/promises';
import { request } from 'node:http';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const srcRoot = new URL('../src/', import.meta.url).href;
const K = 10;
const MAX_CANDIDATES = 100;
const MAX_BYTES = 2 * 1024 * 1024;
const LIVE_QUERIES = [
  'güneş enerjisi batarya depolama',
  'Jaguar',
  'Electron browser documentation',
];
export const REVIEW_DIR = path.join(root, 'quality-review');

/** Use the actual production modules on Node 24, without installing additional packages. */
async function loadEngine() {
  if (Number(process.versions.node.split('.')[0]) < 24 || !nodeModule.registerHooks) {
    throw new Error('R14_NODE24_REQUIRED');
  }
  const hook = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.startsWith(srcRoot) &&
        specifier.startsWith('.') &&
        !path.extname(specifier)
      ) {
        try {
          return nextResolve(specifier + '.ts', context);
        } catch (error) {
          if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
          return nextResolve(specifier + '/index.ts', context);
        }
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const providers = await import('../src/main/context-engine/search-providers.ts');
    const quality = await import('../src/main/context-engine/source-quality.ts');
    const clustering = await import('../src/main/context-engine/clustering.ts');
    const contracts = await import('../src/shared/context-contracts.ts');
    return {
      normalize: providers.normalizeProviderResults,
      identity: quality.sourceIdentityKey,
      clusterer: new clustering.TfIdfContextClusterer(),
      integrity: contracts.validateContextMapIntegrity,
    };
  } finally {
    hook.deregister();
  }
}

/** Same first-100 object candidates as the production SearXNG adapter. */
export function extractCandidates(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.results)) {
    throw new Error('R14_INVALID_PROVIDER_JSON');
  }
  return body.results
    .slice(0, MAX_CANDIDATES)
    .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
    .map((entry) => ({
      title: entry.title,
      url: entry.url,
      snippet: entry.content ?? entry.snippet ?? '',
    }));
}

/** Direct HTTP on the existing private SearXNG origin; no redirects, cookies or credentials. */
export function fetchLocalCandidates(query, requestImpl = request) {
  if (!LIVE_QUERIES.includes(query)) return Promise.reject(new Error('R14_QUERY_NOT_ALLOWLISTED'));
  return new Promise((resolve, reject) => {
    const req = requestImpl(
      {
        hostname: '127.0.0.1',
        port: 8888,
        path: '/search?' + new URLSearchParams({ q: query, format: 'json' }).toString(),
        method: 'GET',
        agent: false,
        signal: AbortSignal.timeout(8000),
        headers: { accept: 'application/json' },
      },
      (res) => {
        const fail = (code) => {
          reject(new Error(code));
          res.destroy();
        };
        if (res.statusCode !== 200) return fail('R14_PROVIDER_HTTP_ERROR');
        if (!/^application\/json(?:\s*;|$)/i.test(String(res.headers['content-type'] ?? ''))) {
          return fail('R14_INVALID_PROVIDER_JSON');
        }
        const declared = Number(res.headers['content-length']);
        if (Number.isFinite(declared) && declared > MAX_BYTES)
          return fail('R14_RESPONSE_TOO_LARGE');
        let size = 0;
        const chunks = [];
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BYTES) return fail('R14_RESPONSE_TOO_LARGE');
          chunks.push(chunk);
        });
        res.on('error', () => reject(new Error('R14_PROVIDER_READ_FAILED')));
        res.on('end', () => {
          try {
            resolve(extractCandidates(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
          } catch {
            reject(new Error('R14_INVALID_PROVIDER_JSON'));
          }
        });
      },
    );
    req.on('error', () => reject(new Error('R14_PROVIDER_UNAVAILABLE_OR_TIMEOUT')));
    req.end();
  });
}

function docId(identity) {
  return 'doc_' + createHash('sha256').update(identity).digest('hex').slice(0, 24);
}

function publicPath(url) {
  const parsed = new URL(url);
  return parsed.origin + parsed.pathname;
}

async function graphStats(engine, query, sources) {
  const nodes = await engine.clusterer.cluster(query, sources);
  const map = {
    id: 'map_quality',
    query,
    nodes,
    results: sources,
    revision: 1,
    mode: 'tfidf',
    cached: false,
    createdAt: new Date(0).toISOString(),
  };
  if (!engine.integrity(map).ok) throw new Error('R14_GRAPH_CONTRACT_FAILED');
  const memberships = new Map(sources.map((source) => [source.id, []]));
  for (const node of nodes) {
    for (const id of node.resultIds) memberships.get(id).push(node.label);
  }
  const bridges = sources
    .filter((source) => memberships.get(source.id).length > 1)
    .map((source) => ({
      id: docId(engine.identity(source.url)),
      title: source.title,
      snippet: source.snippet,
      displayUrl: publicPath(source.url),
      contexts: memberships.get(source.id),
      grade: null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    graph: {
      sources: sources.length,
      contexts: nodes.length,
      covered: [...memberships.values()].filter((labels) => labels.length > 0).length,
      shared: bridges.length,
    },
    bridges,
  };
}

/** Capture one candidate set, then replay provider order, frozen R13 and current R15. */
export async function compareCandidates(query, candidates, engine = undefined) {
  engine ??= await loadEngine();
  const baseline = engine.normalize(candidates, 20);
  const r13 = engine.normalize(candidates, 20, query, 'r13');
  const reranked = engine.normalize(candidates, 20, query, 'r15');
  const pool = new Map();
  const ranks = (sources) =>
    sources.slice(0, K).map((source) => {
      const id = docId(engine.identity(source.url));
      const variant = {
        title: source.title,
        snippet: source.snippet,
        displayUrl: publicPath(source.url),
      };
      if (!pool.has(id)) pool.set(id, { id, variants: [], grade: null });
      const document = pool.get(id);
      if (!document.variants.some((item) => JSON.stringify(item) === JSON.stringify(variant))) {
        document.variants.push(variant);
      }
      return id;
    });
  const providerOrder = ranks(baseline);
  const r13Order = ranks(r13);
  const r15Order = ranks(reranked);
  const documents = [...pool.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (const item of documents) {
    item.variants.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return {
    documents,
    providerOrder,
    r13Order,
    r15Order,
    ...(await graphStats(engine, query, reranked)),
  };
}

export async function captureLive(collect = fetchLocalCandidates) {
  const engine = await loadEngine();
  const session = randomUUID();
  const review = { schema: 2, session, mode: 'live', cases: [] };
  const comparison = { schema: 2, session, mode: 'live', cases: [] };
  for (const [index, query] of LIVE_QUERIES.entries()) {
    const { documents, providerOrder, r13Order, r15Order, graph, bridges } =
      await compareCandidates(query, await collect(query), engine);
    const id = 'q' + (index + 1);
    review.cases.push({ id, query, documents, bridges });
    comparison.cases.push({
      id,
      query,
      providerOrder,
      r13Order,
      r15Order,
      graph,
      bridgeIds: bridges.map((bridge) => bridge.id),
    });
  }
  return { review, comparison };
}

function check(condition) {
  if (!condition) throw new Error('R14_INVALID_REVIEW');
}

function metric(ranks, grades) {
  const gains = ranks.map((id) => grades.get(id));
  const dcg = (values) =>
    values
      .slice(0, K)
      .reduce((sum, grade, index) => sum + (2 ** grade - 1) / Math.log2(index + 2), 0);
  const ideal = dcg([...grades.values()].sort((a, b) => b - a));
  return {
    precisionAt10: gains.filter((grade) => grade >= 1).length / K,
    ndcgAt10: ideal > 0 ? Math.min(1, dcg(gains) / ideal) : null,
  };
}

function mean(values) {
  const defined = values.filter((value) => value !== null);
  return defined.length ? defined.reduce((sum, value) => sum + value, 0) / defined.length : null;
}

/** Grade each pooled identity exactly once; incomplete or inconsistent evaluations fail closed. */
export function scoreReview(review, comparison) {
  check(
    [1, 2].includes(review?.schema) &&
      comparison?.schema === review.schema &&
      typeof review.session === 'string' &&
      review.session === comparison.session &&
      ['fixture', 'live'].includes(review.mode) &&
      review.mode === comparison.mode &&
      Array.isArray(review.cases) &&
      Array.isArray(comparison.cases) &&
      review.cases.length > 0 &&
      review.cases.length <= 3 &&
      review.cases.length === comparison.cases.length,
  );
  const hasR15 = review.schema === 2;
  const seenCases = new Set();
  const perQuery = review.cases.map((item, index) => {
    const other = comparison.cases[index];
    check(
      item &&
        other &&
        typeof item.id === 'string' &&
        item.id === other.id &&
        !seenCases.has(item.id) &&
        typeof item.query === 'string' &&
        item.query === other.query &&
        Array.isArray(item.documents) &&
        item.documents.length <= K * (hasR15 ? 3 : 2),
    );
    seenCases.add(item.id);
    const grades = new Map();
    for (const doc of item.documents) {
      check(
        doc &&
          typeof doc.id === 'string' &&
          /^doc_[0-9a-f]{24}$/.test(doc.id) &&
          !grades.has(doc.id),
      );
      if (doc.grade === null || doc.grade === undefined) throw new Error('R14_GRADES_INCOMPLETE');
      check([0, 1, 2].includes(doc.grade));
      grades.set(doc.id, doc.grade);
    }
    const used = new Set();
    const rankings = [other.providerOrder, other.r13Order];
    if (hasR15) rankings.push(other.r15Order);
    for (const rank of rankings) {
      check(
        Array.isArray(rank) &&
          rank.length <= K &&
          new Set(rank).size === rank.length &&
          rank.every((id) => grades.has(id)),
      );
      for (const id of rank) used.add(id);
    }
    check(used.size === grades.size);
    check(
      Array.isArray(item.bridges) &&
        Array.isArray(other.bridgeIds) &&
        item.bridges.length <= 20 &&
        item.bridges.length === other.bridgeIds.length &&
        new Set(other.bridgeIds).size === other.bridgeIds.length,
    );
    const bridgeIds = new Set(other.bridgeIds);
    let validBridges = 0;
    for (const bridge of item.bridges) {
      check(
        bridge &&
          typeof bridge.id === 'string' &&
          /^doc_[0-9a-f]{24}$/.test(bridge.id) &&
          bridgeIds.delete(bridge.id),
      );
      if (bridge.grade === null || bridge.grade === undefined)
        throw new Error('R14_GRADES_INCOMPLETE');
      check([0, 1].includes(bridge.grade));
      validBridges += bridge.grade;
    }
    check(bridgeIds.size === 0);
    return {
      id: item.id,
      poolSize: grades.size,
      provider: metric(other.providerOrder, grades),
      r13: metric(other.r13Order, grades),
      ...(hasR15 ? { r15: metric(other.r15Order, grades) } : {}),
      reviewedBridges: item.bridges.length,
      validBridges,
      bridgePrecision: item.bridges.length ? validBridges / item.bridges.length : null,
    };
  });
  const aggregate = (name) => ({
    precisionAt10: mean(perQuery.map((item) => item[name].precisionAt10)),
    ndcgAt10: mean(perQuery.map((item) => item[name].ndcgAt10)),
  });
  const reviewedBridges = perQuery.reduce((sum, item) => sum + item.reviewedBridges, 0);
  const validBridges = perQuery.reduce((sum, item) => sum + item.validBridges, 0);
  return {
    mode: review.mode,
    queries: perQuery.length,
    provider: aggregate('provider'),
    r13: aggregate('r13'),
    ...(hasR15 ? { r15: aggregate('r15'), graphVersion: 'r15' } : {}),
    bridges: {
      reviewed: reviewedBridges,
      valid: validBridges,
      precision: reviewedBridges ? validBridges / reviewedBridges : null,
    },
    perQuery,
  };
}

async function readBoundedJson(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('R14_INVALID_REVIEW');
  const bytes = await readFile(file);
  if (bytes.length > MAX_BYTES) throw new Error('R14_INVALID_REVIEW');
  return JSON.parse(bytes.toString('utf8'));
}

export async function saveReview({ review, comparison }, base = REVIEW_DIR) {
  await mkdir(base, { recursive: true, mode: 0o700 });
  if (!(await lstat(base)).isDirectory()) throw new Error('R14_INVALID_REVIEW_DIRECTORY');
  const dir = await mkdtemp(path.join(base, 'session-'));
  const write = (name, value) =>
    writeFile(path.join(dir, name), JSON.stringify(value, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  await write('review.json', review);
  await write('comparison.json', comparison);
  return dir;
}

export async function scoreDirectory(dir) {
  return scoreReview(
    await readBoundedJson(path.join(dir, 'review.json')),
    await readBoundedJson(path.join(dir, 'comparison.json')),
  );
}

export async function runDemo() {
  const query = 'güneş enerjisi';
  // Explicitly synthetic judgments, not live web measurements.
  const rows = Array.from({ length: 12 }, (_, index) => ({
    title: index < 5 ? `spor${index}` : `Güneş enerjisi konu${index}`,
    url: `https://example.com/doc/${index}`,
    snippet: '',
  }));
  const { documents, providerOrder, r13Order, r15Order, graph, bridges } = await compareCandidates(
    query,
    rows,
  );
  for (const doc of documents) {
    doc.grade = Number(new URL(doc.variants[0].displayUrl).pathname.split('/').at(-1)) < 5 ? 0 : 2;
  }
  if (bridges.length !== 0) throw new Error('R14_UNEXPECTED_DEMO_BRIDGES');
  const base = { schema: 2, session: 'synthetic-demo', mode: 'fixture' };
  return {
    ...scoreReview(
      { ...base, cases: [{ id: 'q1', query, documents, bridges }] },
      { ...base, cases: [{ id: 'q1', query, providerOrder, r13Order, r15Order, bridgeIds: [] }] },
    ),
    graph,
  };
}

export async function runOptimizationDemo() {
  const query = 'enerji';
  const titles = [
    ...Array.from({ length: 10 }, (_, index) => `spor${index}`),
    'Enerjide depolama',
    'Enerjiden elektrik üretimi',
    'Enerjiler ve kaynaklar',
  ];
  const rows = titles.map((title, index) => ({
    title,
    url: `https://example.com/r15/${index}`,
    snippet: '',
  }));
  const { documents, providerOrder, r13Order, r15Order, graph, bridges } = await compareCandidates(
    query,
    rows,
  );
  for (const doc of documents) {
    doc.grade =
      Number(new URL(doc.variants[0].displayUrl).pathname.split('/').at(-1)) >= 10 ? 2 : 0;
  }
  // This fixture demonstrates ranking only; graph bridge labels remain human-only in live mode.
  if (bridges.length !== 0) throw new Error('R15_UNEXPECTED_DEMO_BRIDGES');
  const base = { schema: 2, session: 'synthetic-r15', mode: 'fixture' };
  return {
    ...scoreReview(
      { ...base, cases: [{ id: 'q1', query, documents, bridges }] },
      { ...base, cases: [{ id: 'q1', query, providerOrder, r13Order, r15Order, bridgeIds: [] }] },
    ),
    graph,
  };
}

export async function main(args) {
  if (args.length === 1 && args[0] === 'demo') {
    console.log(JSON.stringify(await runDemo(), null, 2));
    return 0;
  }
  if (args.length === 1 && args[0] === 'demo-r15') {
    console.log(JSON.stringify(await runOptimizationDemo(), null, 2));
    return 0;
  }
  if (args.length === 2 && args[0] === 'capture' && args[1] === '--live') {
    console.log(
      'R14_LIVE: Three fixed public queries via local SearXNG; no other network targets.',
    );
    const dir = await saveReview(await captureLive());
    console.log('R14_REVIEW_READY:', path.relative(root, dir));
    return 0;
  }
  if (args.length === 2 && args[0] === 'score') {
    console.log(JSON.stringify(await scoreDirectory(path.resolve(args[1])), null, 2));
    return 0;
  }
  console.error('R14_USAGE: demo | demo-r15 | capture --live | score <session-directory>');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      const code =
        error instanceof Error && /^R(?:14|15)_[A-Z0-9_]+$/.test(error.message)
          ? error.message
          : 'R14_FAILED';
      console.error(code);
      process.exitCode = 1;
    });
}
