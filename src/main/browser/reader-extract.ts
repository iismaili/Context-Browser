/**
 * Runs inside the web page, in an isolated world the page's own scripts cannot reach.
 * It is sent there as source text, so it must not use anything defined outside itself.
 * The answer is plain data from an untrusted page; `parseArticle` checks all of it.
 */
export function extractArticle(): unknown {
  type Run = Record<string, unknown> & { s?: string };
  type Block = Record<string, unknown> & { t: string };
  type Style = { b?: true; i?: true; code?: true; sup?: true; sub?: true; href?: string };

  const SKIPPED = new Set(
    'SCRIPT STYLE NOSCRIPT TEMPLATE NAV FOOTER ASIDE BUTTON INPUT SELECT TEXTAREA IFRAME OBJECT EMBED CANVAS SVG DIALOG AUDIO VIDEO LINK META'.split(
      ' ',
    ),
  );
  const INLINE = new Set(
    'A ABBR ACRONYM B BDI BDO BIG BR CITE CODE DATA DEL DFN EM FONT I IMG INS KBD LABEL MARK MATH PICTURE Q RP RT RUBY S SAMP SMALL SPAN STRIKE STRONG SUB SUP TIME TT U VAR WBR'.split(
      ' ',
    ),
  );
  /** These are content even when a class name looks like page furniture. */
  const CONTENT = new Set('P PRE CODE H1 H2 H3 H4 H5 H6 IMG PICTURE FIGURE'.split(' '));
  const SKIPPED_ROLES = new Set(
    'navigation banner complementary contentinfo search dialog alertdialog menu menubar toolbar'.split(
      ' ',
    ),
  );
  const COMMENT_WORDS = /^(comments?|commentlist|disqus|respond|yorum|yorumlar)$/;
  const FURNITURE_WORDS =
    /^(ads?|adv|advert\w*|adsense|adsbygoogle|ambox|banner|breadcrumbs?|catlinks|consent|cookies?|editsection|footer|hatnote|infobox|masthead|menu|modal|nav|navbar|navbox|navigation|newsletter|noprint|outbrain|pagination|popup|preferred|printfooter|promo\w*|recommend\w*|references|reflist|reklam|related|share|sharing|sidebar|social|sponsor\w*|subscribe|subscription|taboola|toc|toolbar)$/;
  const OFFSCREEN = /(^|\s)(sr-only|visually-?hidden|screen-reader(-text)?)(\s|$)/i;
  const MIN_PARAGRAPH = 40;
  const MIN_ARTICLE = 280;
  const MAX_BLOCKS = 4000;

  const tag = (el: Element): string => el.tagName.toUpperCase();
  const squeeze = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim();
  const classOf = (el: Element): string => el.getAttribute('class') ?? '';

  /** Parts of a page may live in a component whose real content is in its shadow tree. */
  const nodesOf = (el: Element): NodeListOf<ChildNode> =>
    el.shadowRoot && !squeeze(el.textContent) ? el.shadowRoot.childNodes : el.childNodes;
  const inlineTags = new Map<Element, boolean>();
  const isInline = (el: Element): boolean => {
    const name = tag(el);
    // A style or script inside a sentence must not end the paragraph.
    if (!name.includes('-')) return INLINE.has(name) || (SKIPPED.has(name) && name !== 'IFRAME');
    let known = inlineTags.get(el);
    if (known === undefined) {
      known = /^(inline|contents)/.test(getComputedStyle(el).display) && !el.shadowRoot;
      inlineTags.set(el, known);
    }
    return known;
  };

  const words = (el: Element): string[] =>
    [...classOf(el).split(/\s+/), el.id || '']
      // Utility classes such as "lg:ml-[nav]" describe looks, not the role of the element.
      .filter((name) => typeof name === 'string' && name.length < 60 && !/[:[\]]|--/.test(name))
      .flatMap((name) =>
        name
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .toLowerCase()
          .split(/[^a-zçğıöşü]+/),
      );

  const hidden = new Map<Element, boolean>();
  const isHidden = (el: Element): boolean => {
    const known = hidden.get(el);
    if (known !== undefined) return known;
    const style = getComputedStyle(el);
    const result =
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      (style.position === 'fixed' && !isInline(el)) ||
      // Text for screen readers, such as "skip this part", is clipped away.
      (style.position === 'absolute' &&
        (/^rect\((0|1)px, (0|1)px/.test(style.clip) ||
          /^inset\((50|100)%/.test(style.clipPath) ||
          (style.overflow === 'hidden' && parseFloat(style.width) <= 1))) ||
      (el.getAttribute('aria-hidden') === 'true' && !el.querySelector('img')) ||
      OFFSCREEN.test(classOf(el));
    hidden.set(el, result);
    return result;
  };

  /** Characters of real paragraphs below each element; links and short scraps do not count. */
  let good = new Map<Element, number>();
  const dropped = new Set<Element>();
  interface Inline {
    text: number;
    link: number;
  }
  const measure = (el: Element, inLink: boolean): Inline => {
    const none = { text: 0, link: 0 };
    if (dropped.has(el) || SKIPPED.has(tag(el)) || isHidden(el)) return none;
    if (SKIPPED_ROLES.has(el.getAttribute('role') ?? '') && el !== document.body) return none;
    const link = inLink || tag(el) === 'A';
    const own = { text: 0, link: 0 };
    let below = 0;
    for (const node of nodesOf(el)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const { length } = squeeze(node.nodeValue);
        own.text += length;
        if (link) own.link += length;
      } else if (node instanceof Element) {
        const inner = measure(node, link);
        own.text += inner.text;
        own.link += inner.link;
        below += good.get(node) ?? 0;
      }
    }
    if (isInline(el)) {
      good.set(el, below);
      return own;
    }
    const plain = own.text - own.link;
    good.set(el, below + (plain >= MIN_PARAGRAPH && plain > own.link ? plain : 0));
    return none;
  };
  const goodOf = (el: Element): number => good.get(el) ?? 0;

  measure(document.body, false);
  const total = goodOf(document.body);
  for (const el of document.body.querySelectorAll('*')) {
    if (!good.has(el) || CONTENT.has(tag(el))) continue;
    const names = words(el);
    const comments = names.some((word) => COMMENT_WORDS.test(word));
    if (!comments && !names.some((word) => FURNITURE_WORDS.test(word))) continue;
    // Page wrappers carry names like "has-sidebar" or "comments-open"; never drop the article.
    if (el.querySelector('h1')) continue;
    if (!comments && (tag(el) === 'ARTICLE' || tag(el) === 'MAIN' || goodOf(el) > total / 2))
      continue;
    dropped.add(el);
  }
  good = new Map();
  measure(document.body, false);
  if (goodOf(document.body) < MIN_ARTICLE) return null;

  const meta = (...names: string[]): string => {
    for (const name of names) {
      const found = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
      const content = squeeze(found?.getAttribute('content'));
      if (content) return content;
    }
    return '';
  };
  const pageTitle = squeeze(document.querySelector('head > title')?.textContent);
  const shared = meta('og:title', 'twitter:title');
  const plainText = (text: string): string =>
    text.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]/gu, '');
  const heading = [...document.querySelectorAll('h1')].find((el) => {
    const text = plainText(squeeze(el.textContent));
    if (!text || !good.has(el)) return false;
    return plainText(pageTitle).includes(text) || plainText(shared).includes(text);
  });
  const h1s = [...document.querySelectorAll('h1')].filter((el) => good.has(el));
  const titleElement = heading ?? (h1s.length === 1 ? h1s[0] : undefined);
  const title = squeeze(titleElement?.textContent).replace(/\s*[¶#§]$/, '') || shared || pageTitle;

  // Start at the whole page and go down while one part still holds nearly all paragraphs.
  let root: Element = document.body;
  const articles = [...document.querySelectorAll('article')].filter((el) => goodOf(el) >= 280);
  const main =
    articles.find((el) => goodOf(el) > goodOf(document.body) / 2) ??
    // Several articles below each other: the one that carries the page title was opened.
    articles.find((el) => titleElement && el.contains(titleElement));
  if (main) root = main;
  for (;;) {
    const next = [...root.children].reduce<Element | null>(
      (best, el) => (goodOf(el) > (best ? goodOf(best) : 0) ? el : best),
      null,
    );
    if (!next || goodOf(next) < goodOf(root) * 0.8 || CONTENT.has(tag(next))) break;
    if (['LI', 'UL', 'OL', 'TABLE', 'TBODY', 'BLOCKQUOTE'].includes(tag(next))) break;
    root = next;
  }
  if (goodOf(root) < MIN_ARTICLE) return null;

  const address = (value: string | null | undefined): string => {
    if (!value) return '';
    try {
      const url = new URL(value, document.baseURI);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      if (location.protocol === 'https:') url.protocol = 'https:';
      return url.href;
    } catch {
      return ''; // Not an address.
    }
  };
  const linkTarget = (el: Element): string => {
    const raw = el.getAttribute('href');
    if (!raw || raw.startsWith('#')) return '';
    try {
      const url = new URL(raw, document.baseURI);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.hash && url.href.split('#')[0] === location.href.split('#')[0] ? '' : url.href;
    } catch {
      return ''; // Not an address.
    }
  };

  const largest = (srcset: string | null): string => {
    let best = '';
    let size = 0;
    for (const part of (srcset ?? '').split(/,\s+/)) {
      const [url, width] = part.trim().split(/\s+/);
      const wide = parseFloat(width ?? '1') || 1;
      if (url && !url.startsWith('data:') && wide > size && wide <= 2600) {
        best = url;
        size = wide;
      }
    }
    return best;
  };
  interface Picture {
    src: string;
    alt: string;
    w: number;
    h: number;
    math?: true;
  }
  const picture = (img: Element): Picture | null => {
    if (!(img instanceof HTMLImageElement)) return null;
    const get = (name: string): string | null => img.getAttribute(name);
    const source = img.closest('picture')?.querySelector('source');
    const lazy =
      get('data-src') ??
      get('data-original') ??
      get('data-lazy-src') ??
      (largest(get('data-srcset') ?? source?.getAttribute('data-srcset') ?? null) || null);
    const shown = img.currentSrc || get('src') || '';
    // Pages show a small placeholder until the reader scrolls to the picture.
    const ready = shown && !shown.startsWith('data:') && !(lazy && img.naturalWidth < 50);
    const src = address(ready ? shown : lazy || largest(get('srcset')));
    if (!src) return null;
    const box = img.getBoundingClientRect();
    const number = (value: string | null): number =>
      /^\d+$/.test(value ?? '') ? Number(value) : 0;
    const math = /math/i.test(classOf(img)) || /\/math\/render\//.test(src);
    return {
      src,
      alt: squeeze(get('alt')).slice(0, 500),
      w: Math.round(box.width) || number(get('width')) || (ready ? img.naturalWidth : 0),
      h: Math.round(box.height) || number(get('height')) || (ready ? img.naturalHeight : 0),
      ...(math ? { math: true as const } : {}),
    };
  };
  /** Icons and tracking dots carry nothing to read; unknown sizes are lazy pictures. */
  const isSmall = ({ w, h }: Picture): boolean => (w > 0 && w < 90) || (h > 0 && h < 60);

  let count = 0;
  const seenPictures = new Set<string>();
  const gone = (el: Element): boolean =>
    dropped.has(el) ||
    SKIPPED.has(tag(el)) ||
    isHidden(el) ||
    SKIPPED_ROLES.has(el.getAttribute('role') ?? '');

  const addText = (runs: Run[], text: string, style: Style): void => {
    if (!text) return;
    const last = runs.at(-1);
    const same =
      last?.s !== undefined &&
      (['b', 'i', 'code', 'sup', 'sub', 'href'] as const).every((key) => last[key] === style[key]);
    if (same) last.s += text;
    else runs.push({ s: text, ...style });
  };
  /** The formula as nested tag names and text; attributes are left out. */
  const mathOf = (el: Element, depth: number): Record<string, unknown> | null => {
    const name = el.localName.toLowerCase();
    if (depth > 40 || name.startsWith('annotation')) return null;
    const inner = name === 'semantics' ? [...el.children].slice(0, 1) : [...el.children];
    if (!inner.length) return { m: name, s: squeeze(el.textContent) };
    return { m: name, c: inner.map((child) => mathOf(child, depth + 1)).filter(Boolean) };
  };
  const inline = (node: Node, runs: Run[], style: Style, blocks: Block[] | null): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      addText(runs, (node.nodeValue ?? '').replace(/\s+/g, ' '), style);
      return;
    }
    if (!(node instanceof Element)) return;
    const name = tag(node);
    if (name === 'MATH') {
      const formula = mathOf(node, 0);
      if (formula) runs.push({ math: formula, block: node.getAttribute('display') === 'block' });
      return;
    }
    if (name === 'BR') {
      addText(runs, '\n', style);
      return;
    }
    // Formula tools draw with styled letters or a picture and keep the formula itself hidden.
    if (/(^|\s)(katex|mwe-math-\S+)(\s|$)/.test(classOf(node)) || name === 'MJX-CONTAINER') {
      const math = node.querySelector('math');
      if (math) inline(math, runs, style, blocks);
      if (math || name === 'MJX-CONTAINER') return;
    }
    if (gone(node)) return;
    if (name === 'IMG') {
      const image = picture(node);
      if (!image || seenPictures.has(image.src + (image.math ? String(count++) : ''))) return;
      if (image.math) runs.push({ img: image });
      else if (!isSmall(image) && blocks) {
        seenPictures.add(image.src);
        flush(runs, blocks);
        blocks.push({ t: 'img', ...image, caption: '' });
      }
      return;
    }
    // Footnote marks such as "[3]" lead nowhere here.
    if (name === 'SUP' && /^\[[^\]]{1,14}\]$/.test(squeeze(node.textContent))) return;
    const next: Style = { ...style };
    if (name === 'B' || name === 'STRONG') next.b = true;
    if (['I', 'EM', 'CITE', 'DFN', 'VAR'].includes(name)) next.i = true;
    if (['CODE', 'KBD', 'SAMP', 'TT'].includes(name)) next.code = true;
    if (name === 'SUP') next.sup = true;
    if (name === 'SUB') next.sub = true;
    if (name === 'A') {
      if (/^[¶#§]?$/.test(squeeze(node.textContent)) && !node.querySelector('img, math')) return;
      const href = linkTarget(node);
      if (href) next.href = href;
    }
    for (const child of nodesOf(node)) {
      if (blocks && child instanceof Element && !isInline(child)) {
        flush(runs, blocks);
        block(child, blocks);
      } else inline(child, runs, next, blocks);
    }
    // Words of neighbouring blocks inside a cell or caption must not grow together.
    if (!blocks && !isInline(node)) addText(runs, ' ', style);
  };
  const tidy = (runs: Run[]): Run[] => {
    let ended = true;
    const kept: Run[] = [];
    for (const run of runs) {
      if (run.s !== undefined) {
        let text = run.s.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
        if (ended) text = text.replace(/^\s+/, '');
        if (!text) continue;
        run.s = text;
        ended = /\s$/.test(text);
      } else ended = false;
      kept.push(run);
    }
    const last = kept.at(-1);
    if (last?.s !== undefined) last.s = last.s.trimEnd();
    return last?.s === '' ? kept.slice(0, -1) : kept;
  };
  const flush = (runs: Run[], out: Block[]): void => {
    const kept = tidy(runs);
    if (kept.length) out.push({ t: 'p', runs: kept });
    runs.length = 0;
  };
  const inlineOf = (el: Element): Run[] => {
    const runs: Run[] = [];
    for (const child of nodesOf(el)) inline(child, runs, {}, null);
    return tidy(runs);
  };
  const blocksOf = (el: Element): Block[] => {
    const out: Block[] = [];
    const runs: Run[] = [];
    for (const child of nodesOf(el)) {
      if (child instanceof Element && !isInline(child)) {
        flush(runs, out);
        block(child, out);
      } else inline(child, runs, {}, out);
    }
    flush(runs, out);
    return out;
  };

  /** Lists of other articles: several links with next to nothing written around them. */
  const isLinkList = (el: Element): boolean => {
    const links = el.querySelectorAll('a[href]');
    if (links.length < 3 || el.querySelector('pre')) return false;
    const all = squeeze(el.textContent).length;
    let linked = 0;
    for (const link of links) linked += squeeze(link.textContent).length;
    return linked > all * 0.66 && goodOf(el) < 200;
  };

  const block = (el: Element, out: Block[]): void => {
    const name = tag(el);
    if (out.length > MAX_BLOCKS) return;
    if (name === 'IFRAME') {
      const src = address(el.getAttribute('src') ?? el.getAttribute('data-src'));
      const id = /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,20})/.exec(src);
      if (id && !isHidden(el)) {
        const label = squeeze(el.getAttribute('title')) || 'YouTube videosu';
        const href = `https://www.youtube.com/watch?v=${id[1]}`;
        out.push({ t: 'p', runs: [{ s: `▶ ${label}`, href }] });
      }
      return;
    }
    if (gone(el) || el === titleElement) return;
    if (/^H[1-6]$/.test(name)) {
      const runs = inlineOf(el);
      if (runs.length) out.push({ t: 'h', level: Math.max(2, Number(name[1])), runs });
      return;
    }
    if (name === 'PRE') {
      const copy = el.cloneNode(true) as Element;
      for (const br of copy.querySelectorAll('br')) br.replaceWith('\n');
      for (const extra of copy.querySelectorAll('button, style, script')) extra.remove();
      const text = (copy.textContent ?? '').replace(/^\n+|\s+$/g, '');
      if (text) out.push({ t: 'pre', text });
      return;
    }
    if (isLinkList(el)) return;
    if (name === 'UL' || name === 'OL') {
      const items = [...el.children]
        .filter((item) => !gone(item))
        .map((item) => blocksOf(item))
        .filter((item) => item.length);
      if (items.length) out.push({ t: 'list', ordered: name === 'OL', items });
      return;
    }
    if (name === 'BLOCKQUOTE') {
      const blocks = blocksOf(el);
      if (blocks.length) out.push({ t: 'quote', blocks });
      return;
    }
    if (name === 'FIGURE') {
      const caption = el.querySelector('figcaption');
      const start = out.length;
      for (const child of blocksOf(el)) if (!caption || child.t !== 'p') out.push(child);
      const words = caption
        ? inlineOf(caption)
            .map((run) => run.s ?? '')
            .join('')
        : '';
      const image = out.slice(start).findLast((item) => item.t === 'img');
      if (image) image['caption'] = words;
      else if (words && out.length > start) out.push({ t: 'p', runs: [{ s: words, i: true }] });
      return;
    }
    if (name === 'TABLE' && el instanceof HTMLTableElement) {
      const rows = [...el.rows].filter((row) => !gone(row));
      const wide = Math.max(0, ...rows.map((row) => row.cells.length));
      const layout =
        wide < 2 ||
        rows.length < 2 ||
        el.getAttribute('role') === 'presentation' ||
        el.querySelector('table');
      if (!layout) {
        const label = el.caption
          ? inlineOf(el.caption)
              .map((run) => run.s ?? '')
              .join('')
          : '';
        out.push({
          t: 'table',
          caption: label,
          rows: rows.map((row) =>
            [...row.cells].map((cell) => ({
              runs: inlineOf(cell),
              head: tag(cell) === 'TH',
              cols: cell.colSpan,
              rows: cell.rowSpan,
            })),
          ),
        });
        return;
      }
    }
    if (name === 'DT') {
      const runs = inlineOf(el);
      for (const run of runs) run['b'] = true;
      if (runs.length) out.push({ t: 'p', runs });
      return;
    }
    out.push(...blocksOf(el));
  };

  const body: Block[] = blocksOf(root);

  // Newspapers put the summary and the main picture between the title and the text.
  const frame = root.closest('article, main') ?? (titleElement ? document.body : null);
  const isBefore = (el: Element, other: Element): boolean =>
    Boolean(el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
  const start: Block[] = [];
  if (frame && frame !== root && titleElement && !root.contains(titleElement)) {
    const between = [...frame.querySelectorAll('h2, p, div, img')].filter(
      (el) =>
        isBefore(titleElement, el) && isBefore(el, root) && !el.contains(root) && good.has(el),
    );
    const summary = between.find((el) => {
      if (tag(el) === 'IMG' || [...el.children].some((child) => !isInline(child))) return false;
      const { length } = squeeze(el.textContent);
      return length >= 60 && length <= 600 && !el.querySelector('a') && !el.closest('a');
    });
    if (summary) start.push({ t: 'p', lead: true, runs: inlineOf(summary) });
    if (!body.slice(0, 3).some((item) => item.t === 'img'))
      for (const el of between) {
        const image = tag(el) === 'IMG' && !el.closest('a') ? picture(el) : null;
        if (!image || image.w < 300 || seenPictures.has(image.src)) continue;
        start.push({ t: 'img', ...image, caption: '' });
        break;
      }
  }

  const textOf = (item: Block | undefined): string =>
    ((item?.['runs'] ?? []) as Run[]).map((run) => run.s ?? '?').join('');
  const LANGUAGE =
    /^(js|jsx|ts|tsx|javascript|typescript|html|xml|css|scss|json|yaml|toml|bash|sh|shell|console|python|py|java|kotlin|swift|c|c\+\+|cpp|c#|csharp|go|rust|ruby|php|sql|text|plaintext|copy|kopyala)$/i;
  // A heading whose content was left out has nothing to announce.
  const blocks = [...start, ...body].filter((item, index, all) => {
    if (item.t === 'p' && index < 3 && textOf(item).trim() === title) return false;
    const isLabel = (one: Block | undefined): boolean =>
      one?.t === 'p' && LANGUAGE.test(textOf(one));
    // The name of the language and the copy button above a piece of code.
    if (isLabel(item) && all.slice(index + 1).find((one) => !isLabel(one))?.t === 'pre')
      return false;
    if (item.t !== 'h') return true;
    const next = all[index + 1];
    return next !== undefined && (next.t !== 'h' || Number(next['level']) > Number(item['level']));
  });

  let author = meta('author', 'article:author');
  let published = meta('article:published_time', 'datePublished', 'date');
  let site = meta('og:site_name');
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data: unknown = JSON.parse(script.textContent ?? '');
      const graph = (data as { '@graph'?: unknown } | null)?.['@graph'];
      const list: unknown[] = Array.isArray(data) ? data : Array.isArray(graph) ? graph : [data];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const { author: by, datePublished, publisher } = item as Record<string, unknown>;
        const names = (Array.isArray(by) ? by : [by]).map((one: unknown) =>
          typeof one === 'string' ? one : (one as { name?: unknown } | null | undefined)?.name,
        );
        if (!author) author = names.filter((one) => typeof one === 'string').join(', ');
        if (!published && typeof datePublished === 'string') published = datePublished;
        const owner = (publisher as { name?: unknown } | null | undefined)?.name;
        if (!site && typeof owner === 'string') site = owner;
      }
    } catch {
      continue; // Damaged metadata; the page is readable without it.
    }
  }
  if (!published)
    published = document.querySelector('article time[datetime]')?.getAttribute('datetime') ?? '';
  if (/^https?:|^@/.test(author)) author = '';
  // These name the foundation and the day the entry was created.
  if (location.hostname.endsWith('.wikipedia.org')) {
    site = 'Vikipedi';
    author = published = '';
  }

  return {
    title,
    author,
    published,
    site,
    lang: document.documentElement.lang,
    rtl: getComputedStyle(root).direction === 'rtl',
    blocks,
  };
}
