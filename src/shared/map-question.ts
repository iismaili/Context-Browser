import { cleanPlainText, ENTITY_ID_PATTERN } from './context-contracts';
import type { ValidationResult } from './validation';

export interface MapQuestionRequest {
  mapId: string;
  question: string;
  /** Pages to look at, in the order of the results. */
  sourceIds: string[];
}
export interface MapAnswer {
  /** Empty when the pages do not say it; the passages are then only the nearest ones. */
  answer: string;
  passages: { sourceId: string; text: string }[];
  /** Pages that could be opened. */
  read: number;
}

/** The research engine takes this many pages for one question (MAX_PAGES in page_question.py). */
export const MAX_QUESTION_PAGES = 20;
export const MAX_QUESTION_LENGTH = 300;
const MAX_ANSWER = 500;
const MAX_PASSAGES = 3;
const MAX_PASSAGE = 400;

export function validateMapQuestion(payload: unknown): ValidationResult<MapQuestionRequest> {
  const invalid = { ok: false, message: 'Geçersiz soru.' } as const;
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Object.keys(payload).sort().join() !== 'mapId,question,sourceIds'
  )
    return invalid;
  const { mapId, question, sourceIds } = payload as Record<string, unknown>;
  const isId = (id: unknown): id is string => typeof id === 'string' && ENTITY_ID_PATTERN.test(id);
  if (!isId(mapId) || typeof question !== 'string' || question.length > MAX_QUESTION_LENGTH)
    return invalid;
  const text = cleanPlainText(question, MAX_QUESTION_LENGTH);
  if (
    !text ||
    !Array.isArray(sourceIds) ||
    sourceIds.length === 0 ||
    sourceIds.length > MAX_QUESTION_PAGES ||
    !sourceIds.every(isId) ||
    new Set(sourceIds).size !== sourceIds.length
  )
    return invalid;
  return { ok: true, value: { mapId, question: text, sourceIds: [...sourceIds] } };
}

function parse(value: unknown, sourceOf: (passage: Record<string, unknown>) => string | undefined) {
  if (typeof value !== 'object' || value === null) return null;
  const { answer, passages, read } = value as Record<string, unknown>;
  if (typeof answer !== 'string' || !Array.isArray(passages) || !Number.isInteger(read))
    return null;
  const clean = passages.slice(0, MAX_PASSAGES).flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return [];
    const record = item as Record<string, unknown>;
    const sourceId = sourceOf(record);
    const text = cleanPlainText(record['text'], MAX_PASSAGE);
    return sourceId && text ? [{ sourceId, text }] : [];
  });
  const text = cleanPlainText(answer, MAX_ANSWER);
  // An answer without a page to check it on is not shown.
  if (text && clean.length === 0) return null;
  return { answer: text, passages: clean, read: Math.max(0, Number(read)) };
}

/** The engine names pages by their place in the request. */
export const parseEngineAnswer = (value: unknown, ids: readonly string[]): MapAnswer | null =>
  parse(value, ({ page }) => (Number.isInteger(page) ? ids[page as number] : undefined));

export const parseMapAnswer = (value: unknown, ids: readonly string[]): MapAnswer | null =>
  parse(value, ({ sourceId }) =>
    typeof sourceId === 'string' && ids.includes(sourceId) ? sourceId : undefined,
  );
