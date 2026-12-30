import { cleanPlainText, ENTITY_ID_PATTERN } from './context-contracts';
import type { ValidationResult } from './validation';

/** One passage the summary may rely on; its place in the list is its number. */
export interface SummaryItem {
  label: string;
  text: string;
  /** Same number for passages of one site, so a summary can rest on several. */
  page: number;
  /** The passage answers the question itself instead of describing a name. */
  direct: boolean;
}
export interface SummaryRequest {
  mapId: string;
  items: SummaryItem[];
}
export interface SummaryDraft {
  /** Every sentence names the passages it was checked against. */
  sentences: { text: string; sources: number[] }[];
  questions: string[];
}

export const MAX_SUMMARY_ITEMS = 16;
export const MAX_SUMMARY_LABEL = 300;
export const MAX_SUMMARY_TEXT = 600;
const MAX_SENTENCES = 5;
const MAX_QUESTIONS = 4;

export function validateSummaryRequest(payload: unknown): ValidationResult<SummaryRequest> {
  const invalid = { ok: false, message: 'Geçersiz özet isteği.' } as const;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return invalid;
  const { mapId, items, ...rest } = payload as Record<string, unknown>;
  if (
    Object.keys(rest).length > 0 ||
    typeof mapId !== 'string' ||
    !ENTITY_ID_PATTERN.test(mapId) ||
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > MAX_SUMMARY_ITEMS
  )
    return invalid;
  const clean: SummaryItem[] = [];
  for (const item of items as unknown[]) {
    if (
      typeof item !== 'object' ||
      item === null ||
      Object.keys(item).sort().join() !== 'direct,label,page,text'
    )
      return invalid;
    const { label, text, page, direct } = item as Record<string, unknown>;
    const fits = (value: unknown, limit: number): value is string =>
      typeof value === 'string' && value.trim() !== '' && value.length <= limit;
    if (!fits(label, MAX_SUMMARY_LABEL) || !fits(text, MAX_SUMMARY_TEXT)) return invalid;
    if (typeof direct !== 'boolean' || typeof page !== 'number') return invalid;
    if (!Number.isInteger(page) || page < 0 || page >= MAX_SUMMARY_ITEMS) return invalid;
    clean.push({ label, text, page, direct });
  }
  return { ok: true, value: { mapId, items: clean } };
}

/** Keep only sentences that point at passages which were really sent. */
export function parseSummaryDraft(value: unknown, itemCount: number): SummaryDraft | null {
  if (typeof value !== 'object' || value === null) return null;
  const { sentences, questions } = value as Record<string, unknown>;
  if (!Array.isArray(sentences) || !Array.isArray(questions)) return null;
  return {
    sentences: sentences.slice(0, MAX_SENTENCES).flatMap((item: unknown) => {
      if (typeof item !== 'object' || item === null) return [];
      const record = item as Record<string, unknown>;
      const text = cleanPlainText(record['text'], 400);
      const sources = (Array.isArray(record['sources']) ? (record['sources'] as unknown[]) : [])
        .filter(
          (id): id is number => Number.isInteger(id) && Number(id) >= 0 && Number(id) < itemCount,
        )
        .slice(0, 5);
      return text && sources.length > 0 ? [{ text, sources: [...new Set(sources)] }] : [];
    }),
    questions: questions
      .slice(0, MAX_QUESTIONS)
      .map((question: unknown) => cleanPlainText(question, 120))
      .filter(Boolean),
  };
}
