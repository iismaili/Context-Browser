import type { ContextMap } from './context-contracts';
import { CLIPS_TITLE, groupNotebook, type NotebookEntry } from './notebook';

export const MAX_REPORT_LENGTH = 1024 * 1024;

export interface ReportAnswer {
  label: string;
  quote: string;
  sourceIds: readonly string[];
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const STYLE = `body{max-width:760px;margin:40px auto;padding:0 20px;font:16px/1.55 system-ui,sans-serif;color:#1b1f2a}
h1{margin:0 0 4px;font-size:30px}h2{margin:34px 0 6px;padding-bottom:4px;border-bottom:2px solid #7c5cd6;font-size:21px}
h3{margin:16px 0 6px;font-size:14px;color:#5a6374}a{color:#5a3fc0}small,.meta{color:#5a6374}
h2,h3{break-after:avoid}li{margin:0 0 8px;break-inside:avoid}li p{margin:2px 0 0;font-size:14px}q{display:block;font-size:14px;color:#3d4454}
article{margin:0 0 22px}article h3{font-size:16px;color:inherit}article p{margin:0 0 6px;white-space:pre-line}.note{padding-left:10px;border-left:3px solid #7c5cd6;white-space:pre-wrap}`;
const formatDate = (value: Date): string =>
  new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short' }).format(value);

/** A page without scripts or outside content; title and body are already escaped. */
const htmlPage = (title: string, body: string): string => `<!doctype html>
<html lang="tr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${STYLE}
</style></head><body>
<h1>${title}</h1>
${body}
</body></html>
`;

/** The notebook as one page, grouped by search like on screen. */
export function buildNotebook(entries: readonly NotebookEntry[], created: Date): string {
  const groups = groupNotebook(entries).map(({ topic, entries: items }) => {
    const articles = items.map(({ title, text, quotes, note }) => {
      const pages = quotes.map(
        (quote) =>
          `<li><q>${escapeHtml(quote.text)}</q><small><a href="${escapeHtml(quote.url)}" rel="noreferrer">${escapeHtml(quote.title)}</a> ${escapeHtml(host(quote.url))}</small></li>`,
      );
      return `<article>${title ? `<h3>${escapeHtml(title)}</h3>` : ''}${text ? `<p>${escapeHtml(text)}</p>` : ''}<ul>${pages.join('')}</ul>${note ? `<p class="note">${escapeHtml(note)}</p>` : ''}</article>`;
    });
    return `<section><h2>${escapeHtml(topic || CLIPS_TITLE)}</h2>${articles.join('')}</section>`;
  });
  return htmlPage(
    'Araştırma defteri',
    `<p class="meta">${escapeHtml(formatDate(created))} · ${entries.length} kayıt</p>\n${groups.join('\n')}`,
  );
}

/** One self-contained page. All text comes from websites, so it is escaped and scripts are off. */
export function buildReport(
  map: ContextMap,
  answersOf: (nodeId: string) => readonly ReportAnswer[],
  created: Date,
  highlights: readonly ReportAnswer[] = [],
  summary: readonly { text: string; sourceIds: readonly string[] }[] = [],
): string {
  const sources = new Map(map.results.map((source) => [source.id, source]));
  const link = (id: string, short: boolean): string => {
    const source = sources.get(id);
    if (!source || !/^https?:\/\//i.test(source.url)) return '';
    const text = short ? host(source.url) : source.title;
    return `<a href="${escapeHtml(source.url)}" rel="noreferrer">${escapeHtml(text)}</a>`;
  };
  let total = 0;
  const answerItem = ({ label, quote, sourceIds }: ReportAnswer): string =>
    `<li><strong>${escapeHtml(label)}</strong> <small>${sourceIds
      .map((id) => link(id, true))
      .filter(Boolean)
      .join(', ')}</small>${quote && quote !== label ? `<q>${escapeHtml(quote)}</q>` : ''}</li>`;
  const topics = map.nodes.map((node) => {
    const answers = answersOf(node.id);
    total += answers.length;
    const found = answers.map(answerItem);
    const pages = node.resultIds.flatMap((id) => {
      const source = sources.get(id);
      return source
        ? [
            `<li>${link(id, false)} <small>${escapeHtml(host(source.url))}</small><p>${escapeHtml(source.snippet)}</p></li>`,
          ]
        : [];
    });
    return `<section><h2>${escapeHtml(node.label)}</h2>${
      found.length ? `<h3>Bulunan cevaplar</h3><ul class="answers">${found.join('')}</ul>` : ''
    }<h3>Kaynaklar</h3><ol>${pages.join('')}</ol></section>`;
  });
  return htmlPage(
    escapeHtml(map.query),
    `<p class="meta">${escapeHtml(formatDate(created))} · ${map.nodes.length} konu · ${map.results.length} kaynak${total ? ` · ${total} cevap` : ''}</p>
${total ? '<p class="meta">Cevapları sayfalardan yerel bir yapay zekâ çıkardı. Hata içerebilir, kaynağından doğrulayın.</p>' : ''}
${
  summary.length
    ? `<section><h2>Özet</h2><p class="meta">Yerel yapay zekâ yalnız aşağıdaki kaynaklardan yazdı.</p>${summary
        .map(
          ({ text, sourceIds }) =>
            `<p>${escapeHtml(text)} <small>(${sourceIds
              .map((id) => link(id, true))
              .filter(Boolean)
              .join(', ')})</small></p>`,
        )
        .join('')}</section>`
    : ''
}
${highlights.length ? `<section><h2>Öne çıkan cevaplar</h2><p class="meta">Birden çok sayfada geçenler</p><ul class="answers">${highlights.map(answerItem).join('')}</ul></section>` : ''}
${topics.join('\n')}`,
  );
}

/** File name without path separators or characters that Windows and Linux refuse. */
export function reportFileName(query: string): string {
  const name = query
    .replace(/[^\p{L}\p{N} _-]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .trim();
  return `${name || 'arastirma'}.pdf`;
}
