import {
  cleanPlainText,
  ENTITY_ID_PATTERN,
  MAX_SOURCE_TITLE_LENGTH,
  type Id,
} from './context-contracts';
import type { ValidationResult } from './validation';

/** One page of one context; the main process looks up its URL, the renderer never sends one. */
export interface PageAnswersRequest {
  mapId: Id;
  nodeId: Id;
  sourceId: Id;
}

export interface PageAnswer {
  label: string;
  /** Passage of the page that names the answer. */
  quote: string;
}

export interface PageAnswers {
  answers: PageAnswer[];
  /** Sentences of the page that answer the question itself, such as a definition or a reason. */
  points: string[];
  /** "snippet": the site refused automated reading, so only the search excerpt was read. */
  source: 'page' | 'snippet';
}

export const MAX_PAGE_ANSWERS = 24;
export const MAX_PAGE_POINTS = 3;
export const MAX_ANSWER_LABEL_LENGTH = 80;
export const REST_TOPIC = 'Diğer sonuçlar';

/** Topics whose pages describe or report something instead of listing names that answer a query. */
export const TOPICS_WITHOUT_ANSWERS: ReadonlySet<string> = new Set([
  'Forum ve sorular',
  'Haberler',
  'Kaynak kod',
  'Resmî belgeler',
  'Spor',
]);

export function validatePageAnswersRequest(payload: unknown): ValidationResult<PageAnswersRequest> {
  const invalid = { ok: false, message: 'Geçersiz cevap isteği.' } as const;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return invalid;
  const { mapId, nodeId, sourceId, ...rest } = payload as Record<string, unknown>;
  const isId = (value: unknown): value is string =>
    typeof value === 'string' && ENTITY_ID_PATTERN.test(value);
  if (Object.keys(rest).length > 0 || !isId(mapId) || !isId(nodeId) || !isId(sourceId))
    return invalid;
  return { ok: true, value: { mapId, nodeId, sourceId } };
}

/** Accept only the expected shape from the engine and return clean, bounded text. */
export function parsePageAnswers(value: unknown): PageAnswers | null {
  if (typeof value !== 'object' || value === null) return null;
  const { answers, points, source } = value as Record<string, unknown>;
  if (!Array.isArray(answers) || (source !== 'page' && source !== 'snippet')) return null;
  const clean = answers.slice(0, MAX_PAGE_ANSWERS).flatMap((item: unknown): PageAnswer[] => {
    if (typeof item !== 'object' || item === null) return [];
    const record = item as Record<string, unknown>;
    const label = cleanPlainText(record['label'], MAX_ANSWER_LABEL_LENGTH);
    return label
      ? [{ label, quote: cleanPlainText(record['quote'], MAX_SOURCE_TITLE_LENGTH) }]
      : [];
  });
  const sentences = (Array.isArray(points) ? points : [])
    .slice(0, MAX_PAGE_POINTS)
    .map((item: unknown) => cleanPlainText(item, MAX_SOURCE_TITLE_LENGTH))
    .filter((text) => text.length > 0);
  return { answers: clean, points: sentences, source };
}

/** Whether topics can be read now: "off" is not set up, "no-model" lacks the local model. */
export const ANSWERS_STATES = ['ready', 'no-model', 'unreachable', 'off'] as const;
export type AnswersState = (typeof ANSWERS_STATES)[number];
export interface AnswersStatus {
  state: AnswersState;
}

/** False for a page heading that only repeats the name, such as "3. Pirinçli Mantı". */
export function isInformativeQuote(label: string, quote: string): boolean {
  return quote.length > label.length + 12;
}
