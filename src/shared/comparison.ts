import { cleanPlainText, ENTITY_ID_PATTERN } from './context-contracts';
import { MAX_QUESTION_PAGES } from './map-question';
import type { ValidationResult } from './validation';

export interface ComparisonRequest {
  mapId: string;
  options: string[];
  /** Empty: the pages suggest them. */
  criteria: string[];
  sourceIds: string[];
}
export interface ComparisonCell {
  sourceId: string;
  /** The page's own words. */
  value: string;
  /** Where it stands on the page. */
  text: string;
  /** Read from a table of the page rather than from a sentence. */
  table: boolean;
}
export interface Comparison {
  criteria: string[];
  /** One row per criterion with one cell per option; null when no page says it. */
  cells: (ComparisonCell | null)[][];
  /** Pages that could be opened. */
  read: number;
}

/** The same limits as in comparison.py of the research engine. */
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const MAX_CRITERIA = 8;
export const MAX_COMPARED_NAME = 60;
const MAX_VALUE = 300;
const MAX_TEXT = 400;

const SEPARATOR = /[,;\n]|\s+(?:vs\.?|versus)\s+/i;
const isId = (id: unknown): id is string => typeof id === 'string' && ENTITY_ID_PATTERN.test(id);
const lower = (text: string): string => text.toLocaleLowerCase('tr');

/** Names as typed: separated by commas, each once. */
export function splitNames(text: string): string[] {
  const names = text
    .split(SEPARATOR)
    .map((name) => cleanPlainText(name, MAX_COMPARED_NAME))
    .filter((name) => /[\p{L}\p{N}]/u.test(name));
  return names.filter((name, i) => names.findIndex((other) => lower(other) === lower(name)) === i);
}

const TAIL =
  /\s+(?:(?:arasındaki|arasında)\b.*|karşılaştır.*|fark.*|hangisi.*|hangi\b.*|ne\b.*|nedir.*|özellik.*)$/iu;

/** The options a search already names: "react mi vue mu", "ssd ile hdd farkı"; otherwise none. */
export function suggestOptions(query: string): string[] {
  const text = query.replace(/[?!]/g, ' ').trim();
  const asked = /^(.+?)\s+m[ıiuü]\s+(?:yoksa\s+)?(.+?)\s+m[ıiuü](?:\s|$)/iu.exec(text);
  if (asked?.[1] && asked[2]) return names([asked[1], asked[2]]);
  const versus = /\s(?:vs\.?|versus)\s/i.test(text);
  if (!versus && !/karşılaştır|\sfark/iu.test(text)) return [];
  const parts = text.replace(TAIL, '').split(/\s+(?:vs\.?|versus|ile|ve|veya|ya da)\s+|,/iu);
  return parts.length >= MIN_OPTIONS && parts.length <= MAX_OPTIONS ? names(parts) : [];
}
function names(parts: string[]): string[] {
  const found = splitNames(parts.join(','));
  return found.length === parts.length ? found : [];
}

export function validateComparison(payload: unknown): ValidationResult<ComparisonRequest> {
  const invalid = { ok: false, message: 'Geçersiz karşılaştırma.' } as const;
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Object.keys(payload).sort().join() !== 'criteria,mapId,options,sourceIds'
  )
    return invalid;
  const { mapId, options, criteria, sourceIds } = payload as Record<string, unknown>;
  const isNameList = (value: unknown, least: number, most: number): value is string[] =>
    Array.isArray(value) &&
    value.length >= least &&
    value.length <= most &&
    value.every((name) => typeof name === 'string' && splitNames(name)[0] === name) &&
    new Set(value.map((name: string) => lower(name))).size === value.length;
  if (
    !isId(mapId) ||
    !isNameList(options, MIN_OPTIONS, MAX_OPTIONS) ||
    !isNameList(criteria, 0, MAX_CRITERIA) ||
    !Array.isArray(sourceIds) ||
    sourceIds.length === 0 ||
    sourceIds.length > MAX_QUESTION_PAGES ||
    !sourceIds.every(isId) ||
    new Set(sourceIds).size !== sourceIds.length
  )
    return invalid;
  return {
    ok: true,
    value: { mapId, options: [...options], criteria: [...criteria], sourceIds: [...sourceIds] },
  };
}

function parse(
  value: unknown,
  options: number,
  sourceOf: (cell: Record<string, unknown>) => string | undefined,
): Comparison | null {
  if (typeof value !== 'object' || value === null) return null;
  const { criteria, cells, read } = value as Record<string, unknown>;
  if (
    !Array.isArray(criteria) ||
    !Array.isArray(cells) ||
    criteria.length > MAX_CRITERIA ||
    cells.length !== criteria.length ||
    !Number.isInteger(read)
  )
    return null;
  const names = criteria.map((name) => cleanPlainText(name, MAX_COMPARED_NAME));
  if (names.some((name) => !name)) return null;
  const rows: Comparison['cells'] = [];
  for (const row of cells as unknown[]) {
    if (!Array.isArray(row) || row.length !== options) return null;
    rows.push(
      row.map((item: unknown) => {
        if (typeof item !== 'object' || item === null) return null;
        const cell = item as Record<string, unknown>;
        const sourceId = sourceOf(cell);
        const said = cleanPlainText(cell['value'], MAX_VALUE);
        const text = cleanPlainText(cell['text'], MAX_TEXT);
        // A value without a page to check it on is not shown.
        return sourceId && said && text
          ? { sourceId, value: said, text, table: cell['table'] === true }
          : null;
      }),
    );
  }
  return { criteria: names, cells: rows, read: Math.max(0, Number(read)) };
}

/** The engine names pages by their place in the request. */
export const parseEngineComparison = (
  value: unknown,
  { options, sourceIds }: ComparisonRequest,
): Comparison | null =>
  parse(value, options.length, ({ page }) =>
    Number.isInteger(page) ? sourceIds[page as number] : undefined,
  );

export const parseComparison = (
  value: unknown,
  { options, sourceIds }: ComparisonRequest,
): Comparison | null =>
  parse(value, options.length, ({ sourceId }) =>
    typeof sourceId === 'string' && sourceIds.includes(sourceId) ? sourceId : undefined,
  );

/** For the notebook: one line per criterion. */
export function comparisonAsText(options: readonly string[], result: Comparison): string {
  return result.criteria
    .map((name, row) => {
      const said = options.map((option, i) => `${option}: ${result.cells[row]?.[i]?.value ?? '—'}`);
      return `${name} — ${said.join(' | ')}`;
    })
    .join('\n');
}

/** Tab separated with the addresses, so that it can be pasted into a spreadsheet. */
export function comparisonAsTable(
  options: readonly string[],
  result: Comparison,
  urlOf: (sourceId: string) => string,
): string {
  // A cell starting with one of these would run as a formula in a spreadsheet.
  const plain = (text: string): string => (/^[=+@]|^-(?![\d\s])/.test(text) ? `'${text}` : text);
  return [
    ['Ölçüt', ...options, 'Kaynaklar'],
    ...result.criteria.map((name, row) => {
      const cells = result.cells[row] ?? [];
      const urls = new Set(cells.flatMap((cell) => (cell ? [urlOf(cell.sourceId)] : [])));
      return [name, ...cells.map((cell) => cell?.value ?? ''), [...urls].join(' ')];
    }),
  ]
    .map((line) => line.map(plain).join('\t'))
    .join('\n');
}
