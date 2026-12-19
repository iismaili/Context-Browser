import type {
  CreateTabRequest,
  NavigateTabRequest,
  ReorderTabRequest,
  SetChromeHeightRequest,
  TabIdRequest,
} from './ipc-contracts';

export const TAB_ID_PATTERN = /^tab_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_CHROME_HEIGHT = 48;
export const MAX_CHROME_HEIGHT = 240;
export const MAX_TITLE_LENGTH = 200;
export const MAX_RAW_URL_INPUT_LENGTH = 2048;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string };

const CONTROL_CHAR_REGEX = /[\p{Cc}\p{Cf}]+/gu;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(obj: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  const allowed = new Set(allowedKeys);
  return Object.keys(obj).every((key) => allowed.has(key));
}

export function validateTabId(value: unknown): ValidationResult<string> {
  if (typeof value !== 'string' || !TAB_ID_PATTERN.test(value)) {
    return { ok: false, message: 'Geçersiz sekme kimliği.' };
  }
  return { ok: true, value };
}

export function validateCreateTabPayload(payload: unknown): ValidationResult<CreateTabRequest> {
  if (payload === undefined) {
    return { ok: true, value: {} };
  }
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['url'])) {
    return { ok: false, message: 'Geçersiz sekme oluşturma isteği.' };
  }
  if (payload['url'] === undefined) {
    return { ok: true, value: {} };
  }
  if (typeof payload['url'] !== 'string' || payload['url'].length > MAX_RAW_URL_INPUT_LENGTH) {
    return { ok: false, message: 'Geçersiz başlangıç URL parametresi.' };
  }
  return { ok: true, value: { url: payload['url'] } };
}

export function validateTabIdPayload(payload: unknown): ValidationResult<TabIdRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['tabId'])) {
    return { ok: false, message: 'Geçersiz sekme isteği.' };
  }
  const idResult = validateTabId(payload['tabId']);
  if (!idResult.ok) {
    return idResult;
  }
  return { ok: true, value: { tabId: idResult.value } };
}

export function validateNavigatePayload(payload: unknown): ValidationResult<NavigateTabRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['tabId', 'url'])) {
    return { ok: false, message: 'Geçersiz gezinme isteği.' };
  }
  const idResult = validateTabId(payload['tabId']);
  if (!idResult.ok) {
    return idResult;
  }
  const rawUrl = payload['url'];
  if (typeof rawUrl !== 'string' || rawUrl.length > MAX_RAW_URL_INPUT_LENGTH) {
    return { ok: false, message: 'Geçersiz URL parametresi.' };
  }
  return { ok: true, value: { tabId: idResult.value, url: rawUrl } };
}

export function validateReorderPayload(payload: unknown): ValidationResult<ReorderTabRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['tabId', 'toIndex'])) {
    return { ok: false, message: 'Geçersiz sekme sıralama isteği.' };
  }
  const idResult = validateTabId(payload['tabId']);
  if (!idResult.ok) {
    return idResult;
  }
  const toIndex = payload['toIndex'];
  if (typeof toIndex !== 'number' || !Number.isInteger(toIndex) || toIndex < 0 || toIndex > 100) {
    return { ok: false, message: 'Geçersiz hedef sıra indeksi.' };
  }
  return { ok: true, value: { tabId: idResult.value, toIndex } };
}

export function validateChromeHeightPayload(
  payload: unknown,
): ValidationResult<SetChromeHeightRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['height'])) {
    return { ok: false, message: 'Geçersiz düzen yüksekliği isteği.' };
  }
  const height = payload['height'];
  if (
    typeof height !== 'number' ||
    !Number.isFinite(height) ||
    Math.round(height) < MIN_CHROME_HEIGHT ||
    Math.round(height) > MAX_CHROME_HEIGHT
  ) {
    return { ok: false, message: 'Geçersiz araç çubuğu yüksekliği.' };
  }
  return { ok: true, value: { height: Math.round(height) } };
}

export function sanitizeTitle(rawTitle: unknown, fallback = 'Yeni Sekme'): string {
  if (typeof rawTitle !== 'string') {
    return fallback;
  }
  const cleaned = rawTitle.replace(CONTROL_CHAR_REGEX, ' ').trim().replace(/\s+/g, ' ');
  if (cleaned.length === 0) {
    return fallback;
  }
  return cleaned.length > MAX_TITLE_LENGTH ? `${cleaned.slice(0, MAX_TITLE_LENGTH - 1)}…` : cleaned;
}
