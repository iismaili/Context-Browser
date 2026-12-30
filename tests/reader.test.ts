import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractArticle } from '../src/main/browser/reader-extract';
import {
  buildReaderPage,
  parseArticle,
  readerPageCsp,
  readerStyleCss,
} from '../src/main/browser/reader-page';
import { loadReaderStyle, saveReaderStyle } from '../src/main/browser/session-store';
import { DEFAULT_READER_STYLE, parseReaderStyle, resizeReader } from '../src/shared/reader';

const long = 'Kahve çekirdekleri kavrulduktan sonra dinlendirilir ve öğütülür. '.repeat(8);
const paragraph = (runs: unknown[]) => ({ t: 'p', runs });
const read = (blocks: unknown[], extra: Record<string, unknown> = {}) =>
  parseArticle({ title: 'Kahve', blocks: [paragraph([{ s: long }]), ...blocks], ...extra });

describe('article from an untrusted page', () => {
  it('is sent to the page as text that needs nothing around it', () => {
    const source = `(${extractArticle.toString()})`;
    expect(typeof (0, eval)(source)).toBe('function');
  });

  it('refuses anything that is not a readable text', () => {
    for (const value of [
      null,
      'x',
      [],
      {},
      { blocks: 'x' },
      { blocks: [paragraph([{ s: 'a b' }])] },
    ])
      expect(parseArticle(value)).toBeNull();
  });

  it('never lets page text become markup', () => {
    const article = read(
      [
        paragraph([{ s: '<img src=x onerror=alert(1)>' }]),
        { t: 'pre', text: '</pre><script>alert(1)</script>' },
        { t: 'h', level: '2><script>', runs: [{ s: '<b>x</b>' }] },
        { t: 'script', runs: [{ s: 'alert(1)' }] },
        paragraph([{ math: { m: 'script', s: '<i>a</i>' } }]),
        paragraph([{ math: { m: 'mi onload=x', s: 'b' } }]),
      ],
      { title: '</title><script>', author: '"><script>', lang: '"><script>', site: '<b>' },
    );
    const html = buildReaderPage(article!, 'https://a.example/', DEFAULT_READER_STYLE, 'n');
    expect(html).not.toMatch(/<script|<img|<b>|<i>|<mi onload/);
    expect(html).toContain('<html lang="und">');
  });

  it('keeps only web links and web pictures', () => {
    const { body } = read([
      paragraph([
        { s: 'iyi', href: 'https://a.example/?a=1&b="2' },
        { s: 'kötü', href: 'javascript:alert(1)' },
        { s: 'dosya', href: 'file:///etc/passwd' },
      ]),
      {
        t: 'img',
        src: 'https://a.example/a.png',
        alt: '"onload="x',
        w: 640,
        h: 1e9,
        caption: 'Fincan',
      },
      { t: 'img', src: 'data:image/png;base64,AAAA', alt: '' },
    ])!;
    expect(body.match(/href=/g)).toHaveLength(1);
    expect(body.match(/<img /g)).toHaveLength(1);
    expect(body).toContain('alt="&quot;onload=&quot;x"');
    expect(body).not.toContain('height=');
    expect(body).toContain('<figcaption>Fincan</figcaption>');
  });

  it('writes lists, tables, quotes and formulas', () => {
    const { body } = read([
      {
        t: 'list',
        ordered: true,
        items: [[paragraph([{ s: 'bir' }])], [paragraph([{ s: 'iki' }])]],
      },
      { t: 'quote', blocks: [paragraph([{ s: 'söz', i: true }])] },
      {
        t: 'table',
        caption: 'Oranlar',
        rows: [
          [{ runs: [{ s: 'Tür' }], head: true, cols: 2 }],
          [{ runs: [{ s: 'Espresso' }] }, { runs: [{ s: '1:2' }] }],
        ],
      },
      paragraph([
        {
          math: {
            m: 'math',
            c: [
              {
                m: 'msup',
                c: [
                  { m: 'mi', s: 'x' },
                  { m: 'mn', s: '2' },
                ],
              },
            ],
          },
        },
      ]),
    ])!;
    expect(body.replaceAll('\n', '')).toContain('<ol><li><p>bir</p></li><li><p>iki</p></li></ol>');
    expect(body).toContain('<em>söz</em>');
    expect(body).toContain('<th colspan="2">Tür</th>');
    expect(body).toContain('<math><msup><mi>x</mi><mn>2</mn></msup></math>');
  });

  it('stops at deeply nested and endless content', () => {
    let deep: unknown = { t: 'p', runs: [{ s: 'dip' }] };
    for (let i = 0; i < 500; i += 1) deep = { t: 'quote', blocks: [deep] };
    expect(read([deep])!.body).not.toContain('dip');
    const huge = read(Array.from({ length: 40 }, () => paragraph([{ s: 'a'.repeat(100_000) }])));
    expect(huge!.body.length).toBeLessThan(1_600_000);
  });

  it('shows where the text comes from', () => {
    const article = read([], { author: 'Ada', published: '2026-12-30T08:00:00Z', site: '' })!;
    const html = buildReaderPage(article, 'https://www.a.example/x', DEFAULT_READER_STYLE, 'n1');
    expect(html).toContain('a.example · Ada · 30 Aralık 2026 · yaklaşık 1 dk okuma');
    expect(html).toContain('<style nonce="n1">');
    expect(readerPageCsp('n1')).toContain("default-src 'none'");
    expect(read([], { published: 'yarın' })!.published).toBe('');
  });
});

describe('reading settings', () => {
  it('accepts only known values', () => {
    expect(parseReaderStyle({ size: 18, theme: 'sepia', font: 'sans' })).toEqual({
      size: 18,
      theme: 'sepia',
      font: 'sans',
    });
    for (const change of [{ size: 99 }, { size: 18.5 }, { theme: 'x' }, { font: 1 }, { extra: 1 }])
      expect(parseReaderStyle({ ...DEFAULT_READER_STYLE, ...change })).toBeNull();
    expect(parseReaderStyle(null)).toBeNull();
  });

  it('stays between the smallest and the largest text', () => {
    let style = DEFAULT_READER_STYLE;
    for (let i = 0; i < 20; i += 1) style = resizeReader(style, 1);
    expect(style.size).toBe(32);
    for (let i = 0; i < 20; i += 1) style = resizeReader(style, -1);
    expect(style.size).toBe(14);
    expect(resizeReader(style, 0).size).toBe(DEFAULT_READER_STYLE.size);
  });

  it('follows the computer only when asked', () => {
    expect(readerStyleCss(DEFAULT_READER_STYLE)).toContain('prefers-color-scheme:dark');
    expect(readerStyleCss({ ...DEFAULT_READER_STYLE, theme: 'dark' })).not.toContain(
      'prefers-color-scheme',
    );
  });

  it('survives a restart and a damaged file', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'reader-'));
    const file = path.join(dir, 'reader-style.json');
    try {
      expect(loadReaderStyle(file)).toEqual(DEFAULT_READER_STYLE);
      const style = { size: 24, theme: 'dark', font: 'sans' } as const;
      saveReaderStyle(file, style);
      expect(loadReaderStyle(file)).toEqual(style);
      writeFileSync(file, '{"size":');
      expect(loadReaderStyle(file)).toEqual(DEFAULT_READER_STYLE);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
