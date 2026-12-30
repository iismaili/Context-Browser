import { cleanPlainText, ENTITY_ID_PATTERN, MAX_QUERY_LENGTH } from './context-contracts';
import type { ValidationResult } from './validation';

export interface NotebookQuote {
  title: string;
  url: string;
  text: string;
}
export interface NotebookEntry {
  id: string;
  createdAt: string;
  /** Search the entry comes from; empty for a passage taken from an open page. */
  topic: string;
  /** Question or name of the finding; may be empty for a plain quote. */
  title: string;
  text: string;
  quotes: NotebookQuote[];
  /** The user's own words. */
  note: string;
}
export type NotebookDraft = Omit<NotebookEntry, 'id' | 'createdAt' | 'note'>;

/** The interface names pages by id; addresses come from the stored map. */
export interface NotebookAddRequest {
  mapId: string;
  title: string;
  text: string;
  passages: { sourceId: string; text: string }[];
}
export interface NotebookNoteRequest {
  id: string;
  note: string;
}
export interface NotebookRemoveRequest {
  /** null empties the notebook. */
  id: string | null;
}

export const MAX_NOTEBOOK_ENTRIES = 500;
export const MAX_NOTE_LENGTH = 2000;
export const MAX_NOTEBOOK_QUOTE = 1000;
export const MAX_NOTEBOOK_QUOTES = 20;
const MAX_TITLE = 300;
/** A comparison table of eight rows and four columns fits. */
const MAX_TEXT = 8000;
const MAX_URL = 2048;

const isId = (id: unknown): id is string => typeof id === 'string' && ENTITY_ID_PATTERN.test(id);

function record(value: unknown, keys: string): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && Object.keys(value).sort().join() === keys
    ? (value as Record<string, unknown>)
    : null;
}

function isWebUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > MAX_URL) return false;
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** A note keeps its line breaks. */
export function cleanNote(note: string): string {
  return cleanLines(note, MAX_NOTE_LENGTH);
}
function cleanLines(text: string, maxLength: number): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]+/gu, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Null when nothing worth keeping, or no page to find it again, is left. */
export function cleanDraft(draft: NotebookDraft): NotebookDraft | null {
  const quotes = draft.quotes.slice(0, MAX_NOTEBOOK_QUOTES).flatMap(({ title, url, text }) => {
    const quote = cleanPlainText(text, MAX_NOTEBOOK_QUOTE);
    return quote && isWebUrl(url)
      ? [{ title: cleanPlainText(title, MAX_TITLE) || url, url, text: quote }]
      : [];
  });
  if (quotes.length === 0) return null;
  return {
    topic: cleanPlainText(draft.topic, MAX_QUERY_LENGTH),
    title: cleanPlainText(draft.title, MAX_TITLE),
    text: cleanLines(draft.text, MAX_TEXT),
    quotes,
  };
}

/** Equal for the same finding of the same search, whenever it was saved. */
export function draftKey(draft: NotebookDraft): string {
  const clean = cleanDraft(draft);
  return clean
    ? JSON.stringify([
        clean.topic,
        clean.title,
        clean.text,
        clean.quotes.map(({ url, text }) => [url, text]),
      ])
    : '';
}

export function validateNotebookAdd(payload: unknown): ValidationResult<NotebookAddRequest> {
  const invalid = { ok: false, message: 'Geçersiz defter kaydı.' } as const;
  const request = record(payload, 'mapId,passages,text,title');
  if (!request) return invalid;
  const { mapId, title, text, passages } = request;
  if (
    !isId(mapId) ||
    typeof title !== 'string' ||
    typeof text !== 'string' ||
    !Array.isArray(passages) ||
    passages.length === 0 ||
    passages.length > MAX_NOTEBOOK_QUOTES
  )
    return invalid;
  const clean: NotebookAddRequest['passages'] = [];
  for (const item of passages) {
    const passage = record(item, 'sourceId,text');
    if (!passage || !isId(passage['sourceId']) || typeof passage['text'] !== 'string')
      return invalid;
    clean.push({ sourceId: passage['sourceId'], text: passage['text'] });
  }
  return { ok: true, value: { mapId, title, text, passages: clean } };
}

export function validateNotebookNote(payload: unknown): ValidationResult<NotebookNoteRequest> {
  const request = record(payload, 'id,note');
  if (!request || !isId(request['id']) || typeof request['note'] !== 'string')
    return { ok: false, message: 'Geçersiz not.' };
  return { ok: true, value: { id: request['id'], note: cleanNote(request['note']) } };
}

export function validateNotebookRemove(payload: unknown): ValidationResult<NotebookRemoveRequest> {
  const request = record(payload, 'id');
  const id = request?.['id'];
  return request && (id === null || isId(id))
    ? { ok: true, value: { id } }
    : { ok: false, message: 'Geçersiz silme isteği.' };
}

/** Stored and received entries are checked the same way; null when one is not an entry. */
export function parseNotebookEntry(value: unknown): NotebookEntry | null {
  const entry = record(value, 'createdAt,id,note,quotes,text,title,topic');
  if (!entry) return null;
  const { id, createdAt, topic, title, text, quotes, note } = entry;
  if (
    !isId(id) ||
    typeof createdAt !== 'string' ||
    Number.isNaN(Date.parse(createdAt)) ||
    typeof topic !== 'string' ||
    typeof title !== 'string' ||
    typeof text !== 'string' ||
    typeof note !== 'string' ||
    !Array.isArray(quotes)
  )
    return null;
  const known = quotes.flatMap((item: unknown) => {
    const quote = record(item, 'text,title,url');
    return quote && typeof quote['title'] === 'string' && typeof quote['text'] === 'string'
      ? [{ title: quote['title'], url: String(quote['url']), text: quote['text'] }]
      : [];
  });
  const draft = cleanDraft({ topic, title, text, quotes: known });
  return draft && { id, createdAt, ...draft, note: cleanNote(note) };
}

export function parseNotebook(value: unknown): NotebookEntry[] | null {
  if (!Array.isArray(value) || value.length > MAX_NOTEBOOK_ENTRIES) return null;
  const entries = value.map(parseNotebookEntry);
  return entries.every((entry) => entry !== null) ? entries : null;
}

export interface NotebookGroup {
  topic: string;
  entries: NotebookEntry[];
}

/** Entries by search; the search with the newest entry leads. */
export function groupNotebook(entries: readonly NotebookEntry[]): NotebookGroup[] {
  const groups = new Map<string, NotebookGroup>();
  for (const entry of entries) {
    const key = entry.topic.toLocaleLowerCase('tr');
    const group = groups.get(key) ?? { topic: entry.topic, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export const CLIPS_TITLE = 'Sayfalardan alıntılar';

export function matchesNotebook(entry: NotebookEntry, text: string): boolean {
  const haystack = [
    entry.topic || CLIPS_TITLE,
    entry.title,
    entry.text,
    entry.note,
    ...entry.quotes.flatMap((quote) => [quote.title, quote.text, quote.url]),
  ]
    .join('\n')
    .toLocaleLowerCase('tr');
  return text
    .toLocaleLowerCase('tr')
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function notebookAsText(entries: readonly NotebookEntry[]): string {
  return groupNotebook(entries)
    .map(({ topic, entries: items }) =>
      [
        `# ${topic || CLIPS_TITLE}`,
        ...items.map(({ title, text, quotes, note }) =>
          [
            title && `## ${title}`,
            text,
            ...quotes.map((quote) => `“${quote.text}”\n— ${quote.title}, ${quote.url}`),
            note && `Notum: ${note}`,
          ]
            .filter(Boolean)
            .join('\n'),
        ),
      ].join('\n\n'),
    )
    .join('\n\n');
}
