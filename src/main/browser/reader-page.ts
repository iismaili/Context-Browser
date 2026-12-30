import type { ReaderStyle } from '../../shared/reader';
import { isAllowedNavigationUrl } from './url';

const MAX_TEXT = 1_500_000;
const MAX_NODES = 150_000;
const MAX_DEPTH = 10;
const MAX_MATH_DEPTH = 45;
/** Tags that only arrange a formula; "semantics" is replaced by its first part. */
const MATH_TAGS = new Set(
  'math mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot mover munder munderover mmultiscripts mprescripts mtable mtr mtd mstyle mpadded mphantom merror'.split(
    ' ',
  ),
);
const WORDS_PER_MINUTE = 200;

export interface ReaderArticle {
  title: string;
  /** Finished, escaped markup of the article text. */
  body: string;
  author: string;
  published: string;
  site: string;
  lang: string;
  rtl: boolean;
  minutes: number;
}

type Fields = Record<string, unknown>;

export function escapeHtml(text: string): string {
  return text
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const line = (value: unknown, max: number): string =>
  typeof value === 'string'
    ? value
        .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
        .trim()
        .slice(0, max)
    : '';
const size = (value: unknown, max: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= max
    ? Math.round(value)
    : 0;

/** Writes the markup itself from checked values; nothing the page wrote is used as markup. */
class ArticleWriter {
  private nodes = 0;
  private room = MAX_TEXT;
  text = '';

  private take(value: unknown): string {
    if (typeof value !== 'string') return '';
    const part = value.slice(0, this.room);
    this.room -= part.length;
    this.text += `${part} `;
    return escapeHtml(part);
  }

  private image(value: unknown, inline: boolean): string {
    if (!isFields(value) || typeof value['src'] !== 'string') return '';
    if (!isAllowedNavigationUrl(value['src'])) return '';
    const width = size(value['w'], 6000);
    const height = size(value['h'], 6000);
    const box = width && height ? ` width="${width}" height="${height}"` : '';
    const kind = inline ? ' class="inline"' : ' loading="lazy"';
    return `<img src="${escapeHtml(value['src'])}" alt="${escapeHtml(line(value['alt'], 500))}"${box}${kind}>`;
  }

  private formula(value: unknown, depth = 0): string {
    if (!isFields(value) || depth > MAX_MATH_DEPTH || ++this.nodes > MAX_NODES) return '';
    const inner =
      typeof value['s'] === 'string'
        ? this.take(value['s'])
        : list(value['c'])
            .map((part) => this.formula(part, depth + 1))
            .join('');
    const tag = value['m'];
    if (typeof tag !== 'string' || tag === 'math' || !MATH_TAGS.has(tag)) return inner;
    return `<${tag}>${inner}</${tag}>`;
  }

  private runs(value: unknown): string {
    let html = '';
    for (const run of list(value)) {
      if (!isFields(run) || ++this.nodes > MAX_NODES) continue;
      if (run['img'] !== undefined) {
        html += this.image(run['img'], true);
        continue;
      }
      if (run['math'] !== undefined) {
        const formula = this.formula(run['math']);
        if (formula)
          html += `<math${run['block'] === true ? ' display="block"' : ''}>${formula}</math>`;
        continue;
      }
      let part = this.take(run['s']).replaceAll('\n', '<br>');
      if (!part) continue;
      if (run['code'] === true) part = `<code>${part}</code>`;
      if (run['sup'] === true) part = `<sup>${part}</sup>`;
      if (run['sub'] === true) part = `<sub>${part}</sub>`;
      if (run['i'] === true) part = `<em>${part}</em>`;
      if (run['b'] === true) part = `<strong>${part}</strong>`;
      const { href } = run;
      if (typeof href === 'string' && isAllowedNavigationUrl(href))
        part = `<a href="${escapeHtml(href)}">${part}</a>`;
      html += part;
    }
    return html;
  }

  blocks(value: unknown, depth = 0): string {
    if (depth > MAX_DEPTH) return '';
    let html = '';
    for (const block of list(value)) {
      if (!isFields(block) || ++this.nodes > MAX_NODES || this.room <= 0) continue;
      html += this.block(block, depth);
    }
    return html;
  }

  private block(block: Fields, depth: number): string {
    const wrap = (tag: string, inner: string, attributes = ''): string =>
      inner ? `<${tag}${attributes}>${inner}</${tag}>\n` : '';
    switch (block['t']) {
      case 'p':
        return wrap('p', this.runs(block['runs']), block['lead'] === true ? ' class="lead"' : '');
      case 'h':
        return wrap(`h${Math.max(2, size(block['level'], 6))}`, this.runs(block['runs']));
      case 'pre':
        return wrap('pre', this.take(block['text']));
      case 'quote':
        return wrap('blockquote', this.blocks(block['blocks'], depth + 1));
      case 'list': {
        const items = list(block['items']).map((item) => wrap('li', this.blocks(item, depth + 1)));
        return wrap(block['ordered'] === true ? 'ol' : 'ul', items.join(''));
      }
      case 'img': {
        const caption = wrap('figcaption', escapeHtml(line(block['caption'], 1000)));
        const image = this.image(block, false);
        return image && wrap('figure', image + caption);
      }
      case 'table': {
        const caption = wrap('caption', escapeHtml(line(block['caption'], 500)));
        const rows = list(block['rows']).map((row) => {
          const cells = list(row).map((cell) => {
            if (!isFields(cell) || ++this.nodes > MAX_NODES) return '';
            const cols = size(cell['cols'], 50);
            const span = size(cell['rows'], 500);
            const tag = cell['head'] === true ? 'th' : 'td';
            const spans = `${cols > 1 ? ` colspan="${cols}"` : ''}${span > 1 ? ` rowspan="${span}"` : ''}`;
            return `<${tag}${spans}>${this.runs(cell['runs'])}</${tag}>`;
          });
          return wrap('tr', cells.join(''));
        });
        const inner = rows.join('');
        return inner && wrap('div', wrap('table', caption + inner), ' class="table"');
      }
      default:
        return '';
    }
  }
}

/** Check what the page-side reader returned; null when there is nothing to read. */
export function parseArticle(value: unknown): ReaderArticle | null {
  if (!isFields(value)) return null;
  const writer = new ArticleWriter();
  const body = writer.blocks(value['blocks']);
  const words = writer.text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  if (words < 30) return null;
  const lang = line(value['lang'], 35);
  return {
    title: line(value['title'], 300),
    body,
    author: line(value['author'], 200),
    published: formatDate(line(value['published'], 60)),
    site: line(value['site'], 100),
    lang: /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang) ? lang : '',
    rtl: value['rtl'] === true,
    minutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
  };
}

function formatDate(raw: string): string {
  const time = /^\d{4}-\d{2}-\d{2}/.test(raw) ? Date.parse(raw) : NaN;
  if (Number.isNaN(time)) return '';
  return new Date(time).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const LIGHT =
  '--page:#fbfbfa;--ink:#1f2328;--soft:#5c6470;--rule:#dcdfe4;--box:#f0f1f3;--link:#1558d6';
const SEPIA =
  '--page:#f6eedd;--ink:#3b3024;--soft:#75654f;--rule:#ddcfb3;--box:#ece0c8;--link:#8a4b12';
const DARK =
  '--page:#15181e;--ink:#d6dae1;--soft:#98a1b0;--rule:#313845;--box:#1f242d;--link:#8ab4ff';
const DARK_IMAGES = '--formula:invert(1) hue-rotate(180deg)';

/**
 * Rules that change with the user's choices. Added to a page that is already open they come
 * before its own rules, so the doubled name is needed to win over them.
 */
export function readerStyleCss({ size, theme, font }: ReaderStyle, root = ':root:root'): string {
  const family =
    font === 'serif'
      ? "'Noto Serif','Source Serif 4',Georgia,'Liberation Serif',serif"
      : "system-ui,'Noto Sans','Segoe UI',Roboto,sans-serif";
  const colors = { auto: LIGHT, light: LIGHT, sepia: SEPIA, dark: `${DARK};${DARK_IMAGES}` }[theme];
  const scheme = theme === 'auto' ? 'light dark' : theme === 'dark' ? 'dark' : 'light';
  const night =
    theme === 'auto'
      ? `@media screen and (prefers-color-scheme:dark){${root}{${DARK};${DARK_IMAGES}}}`
      : '';
  return `${root}{color-scheme:${scheme};${colors};--size:${size}px;--family:${family}}${night}@media print{${root}{color-scheme:light;${LIGHT};--formula:none;--size:15px}}`;
}

const BASE_CSS = `
*{box-sizing:border-box}
html{background:var(--page);color:var(--ink);font:var(--size)/1.65 var(--family)}
body{max-width:36em;margin:0 auto;padding:2.4em 1.2em 5em;overflow-wrap:break-word}
h1{font-size:1.75em;line-height:1.22;margin:0 0 .5em;text-wrap:balance}
h2,h3,h4,h5,h6{line-height:1.3;margin:1.7em 0 .5em}
h2{font-size:1.35em}h3{font-size:1.15em}h4,h5,h6{font-size:1em}
p{margin:0 0 1.05em}
a{color:var(--link);text-underline-offset:.15em;text-decoration-thickness:.06em}
.about{color:var(--soft);font-size:.78em;margin:0 0 2.2em;padding-bottom:1.2em;border-bottom:1px solid var(--rule)}
.lead{font-size:1.12em;color:var(--soft)}
img{max-width:100%;height:auto;border-radius:4px}
img.inline{display:inline;vertical-align:middle;border-radius:0;filter:var(--formula,none)}
figure{margin:1.6em 0;text-align:center}
figcaption,caption{color:var(--soft);font-size:.8em;line-height:1.45;margin-top:.5em}
caption{text-align:start;padding-bottom:.5em}
blockquote{margin:1.3em 0;padding:0 0 0 1.1em;border-inline-start:3px solid var(--rule);color:var(--soft)}
ul,ol{margin:0 0 1.05em;padding-inline-start:1.5em}
li{margin:.3em 0}li>p{margin:0 0 .3em}
code,pre{font-family:'JetBrains Mono','Noto Sans Mono',Consolas,monospace;font-size:.85em;background:var(--box);border-radius:4px}
code{padding:.1em .3em}
pre{padding:1em;overflow-x:auto;line-height:1.5;tab-size:4}
sup,sub{line-height:0}
math{font-size:1.05em}math[display=block]{margin:1em 0;overflow-x:auto}
.table{overflow-x:auto;margin:1.5em 0}
table{border-collapse:collapse;font-size:.85em;line-height:1.45}
th,td{border:1px solid var(--rule);padding:.45em .7em;text-align:start;vertical-align:top}
th{background:var(--box)}
@media print{body{max-width:none;padding:0}.table,pre{overflow:visible}pre{white-space:pre-wrap}figure,tr{break-inside:avoid}}
`;

export function readerPageCsp(nonce: string): string {
  return `default-src 'none'; img-src https: http:; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`;
}

export function buildReaderPage(
  article: ReaderArticle,
  address: string,
  style: ReaderStyle,
  nonce: string,
): string {
  const host = URL.canParse(address) ? new URL(address).hostname.replace(/^www\./, '') : '';
  const about = [article.site || host, article.author, article.published]
    .filter((part, index, all) => part && all.indexOf(part) === index)
    .map(escapeHtml)
    .concat(`yaklaşık ${article.minutes} dk okuma`)
    .join(' · ');
  const title = escapeHtml(article.title || host);
  return `<!doctype html>
<html lang="${escapeHtml(article.lang || 'und')}"${article.rtl ? ' dir="rtl"' : ''}>
<head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>${title}</title>
<style nonce="${nonce}">${BASE_CSS}${readerStyleCss(style, ':root')}</style></head>
<body><h1>${title}</h1><p class="about">${about}</p>
${article.body}</body></html>`;
}
