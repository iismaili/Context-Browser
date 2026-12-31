import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  captureLive,
  compareCandidates,
  extractCandidates,
  fetchLocalCandidates,
  main,
  runDemo,
  saveReview,
  scoreDirectory,
  scoreReview,
} from './search-quality.mjs';

const doc = (index) => 'doc_' + String(index).padStart(24, '0');
function example(grades = [0, 2, 1]) {
  const base = { schema: 1, session: 'testing', mode: 'fixture' };
  const item = { id: 'q1', query: 'test' };
  return {
    review: {
      ...base,
      cases: [
        { ...item, documents: grades.map((grade, i) => ({ id: doc(i), grade })), bridges: [] },
      ],
    },
    comparison: {
      ...base,
      cases: [
        {
          ...item,
          providerOrder: [doc(0), doc(1), doc(2)],
          r13Order: [doc(1), doc(2), doc(0)],
          bridgeIds: [],
        },
      ],
    },
  };
}

test('metrics use a fixed denominator of ten and ideal graded gain', () => {
  const { review, comparison } = example();
  const score = scoreReview(review, comparison);
  assert.equal(score.provider.precisionAt10, 0.2);
  assert.equal(score.r13.precisionAt10, 0.2);
  assert.equal(score.r13.ndcgAt10, 1);
  const expected = (3 / Math.log2(3) + 1 / Math.log2(4)) / (3 + 1 / Math.log2(3));
  assert.ok(Math.abs(score.provider.ndcgAt10 - expected) < 1e-12);
});

test('no relevant documents yields zero precision and undefined nDCG, not perfect quality', () => {
  const { review, comparison } = example([0, 0, 0]);
  const score = scoreReview(review, comparison);
  assert.equal(score.r13.precisionAt10, 0);
  assert.equal(score.r13.ndcgAt10, null);
});

test('refuses ungraded, invalid, duplicate and mismatched review data', () => {
  for (const grade of [null, undefined]) {
    const { review, comparison } = example([grade, 2, 1]);
    assert.throws(() => scoreReview(review, comparison), /R14_GRADES_INCOMPLETE/);
  }
  for (const grade of [3, '1', -1, 1.5]) {
    const { review, comparison } = example([grade, 2, 1]);
    assert.throws(() => scoreReview(review, comparison), /R14_INVALID_REVIEW/);
  }
  for (const change of [
    (value) => {
      value.comparison.session = 'wrong';
    },
    (value) => {
      value.comparison.cases[0].r13Order = [doc(1), doc(1)];
    },
    (value) => {
      value.comparison.cases[0].providerOrder[0] = doc(99);
    },
    (value) => {
      value.review.cases[0].documents.push({ id: doc(99), grade: 2 });
    },
    (value) => {
      value.review.cases[0].documents.push({ id: doc(0), grade: 2 });
    },
    (value) => {
      value.comparison.cases[0].query = 'other';
    },
  ]) {
    const value = example();
    change(value);
    assert.throws(() => scoreReview(value.review, value.comparison), /R14_INVALID_REVIEW/);
  }
});

test('averages query metrics independently and skips undefined nDCG only', () => {
  const value = example();
  const second = example([0, 0, 0]);
  value.review.cases.push({ ...second.review.cases[0], id: 'q2' });
  value.comparison.cases.push({ ...second.comparison.cases[0], id: 'q2' });
  const score = scoreReview(value.review, value.comparison);
  assert.equal(score.r13.precisionAt10, 0.1);
  assert.equal(score.r13.ndcgAt10, 1);
  assert.equal(score.queries, 2);
});

test('bridge precision requires independent human grades and handles no bridges', () => {
  const value = example();
  assert.equal(scoreReview(value.review, value.comparison).bridges.precision, null);
  value.review.cases[0].bridges = [
    { id: doc(0), grade: 1 },
    { id: doc(1), grade: null },
  ];
  value.comparison.cases[0].bridgeIds = [doc(0), doc(1)];
  assert.throws(() => scoreReview(value.review, value.comparison), /R14_GRADES_INCOMPLETE/);
  value.review.cases[0].bridges[1].grade = 0;
  assert.deepEqual(scoreReview(value.review, value.comparison).bridges, {
    reviewed: 2,
    valid: 1,
    precision: 0.5,
  });
  value.review.cases[0].bridges[1].grade = 2;
  assert.throws(() => scoreReview(value.review, value.comparison), /R14_INVALID_REVIEW/);
});

test('real clusterer lists shared-source memberships for manual evaluation', async () => {
  const texts = [
    'güneş paneli fotovoltaik üretim',
    'batarya depolama lityum kapasite',
    'rüzgar türbini kanat jeneratör',
    'jeotermal kuyu sıcaklık buhar',
    'hidroelektrik baraj su akış',
    'biyokütle atık metan biyogaz',
    'güneş paneli fotovoltaik batarya depolama lityum',
    'güneş paneli fotovoltaik üretim',
    'batarya depolama lityum kapasite',
  ];
  const rows = texts.map((title, index) => ({
    title,
    snippet: title,
    // /doc/ is reserved for the named documentation topic in the host app.
    url: `https://example.com/p/${index}`,
  }));
  const result = await compareCandidates('enerji', rows);
  const bridge = result.bridges.find((item) => item.displayUrl.endsWith('/6'));
  assert.ok(bridge);
  assert.equal(bridge.grade, null);
  assert.equal(bridge.contexts.length, 2);
  assert.equal(result.bridges.length, result.graph.shared);
});

test('synthetic demo runs the actual R13 ranking, not a duplicate formula', async () => {
  const score = await runDemo();
  assert.equal(score.mode, 'fixture');
  assert.equal(score.provider.precisionAt10, 0.5);
  assert.equal(score.r13.precisionAt10, 0.7);
  assert.equal(score.r13.ndcgAt10, 1);
  assert.equal(score.graph.covered, score.graph.sources);
});

test('pool shares canonical identities, omits query and fragment, and blinds ranking order', async () => {
  const rows = [
    { title: 'Futbol', url: 'https://example.com/Guide?lang=tr&utm_source=x#A', snippet: '' },
    { title: 'Güneş enerjisi', url: 'https://example.com/Guide?lang=tr&fbclid=x#A', snippet: '' },
    { title: 'Güneş', url: 'https://example.com/guide?lang=TR#B', snippet: '' },
    { title: 'Invalid', url: 'javascript:alert(1)', snippet: '' },
  ];
  const result = await compareCandidates('güneş enerjisi', rows);
  assert.equal(result.documents.length, 2);
  assert.equal(result.providerOrder.length, 2);
  assert.equal(result.r13Order.length, 2);
  assert.ok(
    result.documents.every(
      (item) =>
        item.grade === null && item.variants.every((variant) => !/[?#]/.test(variant.displayUrl)),
    ),
  );
  assert.deepEqual(
    result.documents.map((item) => item.id),
    result.documents.map((item) => item.id).sort(),
  );
  assert.equal(result.graph.covered, 2);
  assert.ok(result.documents.some((item) => item.variants.length === 2));
});

test('empty graph remains empty and no synthetic relevance is created', async () => {
  const result = await compareCandidates('test', []);
  assert.deepEqual(result.documents, []);
  assert.deepEqual(result.bridges, []);
  assert.deepEqual(result.graph, { sources: 0, contexts: 0, covered: 0, shared: 0 });
});

test('provider extraction is bounded and skips nonobject records before mapping', () => {
  const items = [
    { url: 'https://example.com/a', title: 'A', content: 'Text' },
    null,
    [],
    ...Array.from({ length: 100 }, () => ({ title: 'B' })),
  ];
  const candidates = extractCandidates({ results: items });
  assert.equal(candidates.length, 98);
  assert.equal(candidates[0].snippet, 'Text');
  assert.throws(() => extractCandidates({ results: 'bad' }), /R14_INVALID_PROVIDER_JSON/);
});

test('capture uses exactly three fixed queries once; review has no ranking fields', async () => {
  const queries = [];
  const result = await captureLive(async (query) => {
    queries.push(query);
    return [{ title: query, url: 'https://example.com/a', snippet: '' }];
  });
  assert.equal(new Set(queries).size, 3);
  assert.equal(queries.length, 3);
  assert.equal(result.review.session, result.comparison.session);
  assert.ok(
    result.review.cases.every((item) => !('r13Order' in item) && item.documents[0].grade === null),
  );
  assert.ok(result.comparison.cases.every((item) => item.graph.covered === 1));
});

test('live capture stops when collection fails, rather than producing partial evidence', async () => {
  let count = 0;
  await assert.rejects(
    captureLive(async () => {
      count += 1;
      throw new Error('fixture stopped');
    }),
    /fixture stopped/,
  );
  assert.equal(count, 1);
});

async function httpFixture(handler, body) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const port = server.address().port;
    const injectedRequest = (options, cb) => {
      assert.equal(options.hostname, '127.0.0.1');
      assert.equal(options.port, 8888);
      assert.equal(options.agent, false);
      assert.equal(options.headers.cookie, undefined);
      assert.equal(options.headers.authorization, undefined);
      return request({ ...options, port }, cb);
    };
    await body(injectedRequest);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('loopback collector sends one allowlisted query and parses JSON', async () => {
  let hits = 0;
  await httpFixture(
    (req, res) => {
      hits += 1;
      const url = new URL(req.url, 'http://127.0.0.1:8888');
      assert.equal(url.pathname, '/search');
      assert.equal(url.searchParams.get('q'), 'Jaguar');
      assert.equal(url.searchParams.get('format'), 'json');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ results: [{ title: 'Jaguar', url: 'https://example.com' }] }));
    },
    async (send) => {
      const candidates = await fetchLocalCandidates('Jaguar', send);
      assert.equal(candidates.length, 1);
      await assert.rejects(
        fetchLocalCandidates('private query', send),
        /R14_QUERY_NOT_ALLOWLISTED/,
      );
    },
  );
  assert.equal(hits, 1);
});

test('collector rejects redirects without following them and refuses malformed responses', async () => {
  for (const scenario of [
    {
      code: 302,
      header: { Location: 'https://example.com/leak' },
      payload: '',
      expected: /HTTP_ERROR/,
    },
    {
      code: 200,
      header: { 'Content-Type': 'text/html' },
      payload: '<html>',
      expected: /INVALID_PROVIDER_JSON/,
    },
    {
      code: 200,
      header: { 'Content-Type': 'application/json' },
      payload: '{bad',
      expected: /INVALID_PROVIDER_JSON/,
    },
    {
      code: 200,
      header: { 'Content-Type': 'application/json' },
      payload: 'x'.repeat(2 * 1024 * 1024 + 1),
      expected: /RESPONSE_TOO_LARGE/,
    },
  ]) {
    let hits = 0;
    await httpFixture(
      (_req, res) => {
        hits += 1;
        res.writeHead(scenario.code, scenario.header);
        res.end(scenario.payload);
      },
      async (send) => {
        await assert.rejects(fetchLocalCandidates('Jaguar', send), scenario.expected);
      },
    );
    assert.equal(hits, 1);
  }
});

test('review save makes separate fresh private sessions; score reads labels locally', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'r14-test-'));
  try {
    const value = example();
    const first = await saveReview(value, base);
    const second = await saveReview(value, base);
    assert.notEqual(first, second);
    assert.deepEqual((await readdir(first)).sort(), ['comparison.json', 'review.json']);
    const review = JSON.parse(await readFile(path.join(first, 'review.json'), 'utf8'));
    assert.equal(review.cases[0].documents.length, 3);
    assert.equal((await scoreDirectory(first)).r13.ndcgAt10, 1);
    review.cases[0].documents[0].grade = null;
    await writeFile(path.join(first, 'review.json'), JSON.stringify(review));
    await assert.rejects(scoreDirectory(first), /R14_GRADES_INCOMPLETE/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('no implicit network capture without the explicit --live flag', async () => {
  assert.equal(await main(['capture']), 2);
  assert.equal(await main([]), 2);
});

test('R15 captures schema 2 with three separate orderings, never ranking fields in review', async () => {
  const result = await captureLive(async (query) => [
    { title: query, url: 'https://example.com/a', snippet: '' },
  ]);
  assert.equal(result.review.schema, 2);
  assert.equal(result.comparison.schema, 2);
  for (const item of result.review.cases) {
    assert.ok(!('providerOrder' in item) && !('r13Order' in item) && !('r15Order' in item));
    item.documents.forEach((document) => {
      document.grade = 2;
    });
  }
  const score = scoreReview(result.review, result.comparison);
  assert.equal(score.r13.ndcgAt10, 1);
  assert.equal(score.r15.ndcgAt10, 1);
  assert.equal(score.graphVersion, 'r15');
});

test('schema 2 requires all three rank lists and judgments; legacy schema 1 remains readable', () => {
  const legacy = example();
  assert.ok(!('r15' in scoreReview(legacy.review, legacy.comparison)));
  const value = example();
  value.review.schema = value.comparison.schema = 2;
  assert.throws(() => scoreReview(value.review, value.comparison), /R14_INVALID_REVIEW/);
  value.comparison.cases[0].r15Order = [doc(2), doc(1), doc(0)];
  const score = scoreReview(value.review, value.comparison);
  assert.ok(score.r15.ndcgAt10 < score.r13.ndcgAt10);
  value.comparison.cases[0].r15Order = [doc(99)];
  assert.throws(() => scoreReview(value.review, value.comparison), /R14_INVALID_REVIEW/);
});

test('R15 synthetic suffix demo compares the unchanged R13 with actual R15 production scorer', async () => {
  const { runOptimizationDemo } = await import('./search-quality.mjs');
  const score = await runOptimizationDemo();
  assert.equal(score.mode, 'fixture');
  assert.equal(score.r13.precisionAt10, 0);
  assert.equal(score.r15.precisionAt10, 0.3);
  assert.equal(score.r15.ndcgAt10, 1);
  assert.equal(score.graph.covered, 13);
});
