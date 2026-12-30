import { MAX_REPORT_LENGTH } from './report';
import type {
  CreateTabRequest,
  DownloadActionRequest,
  FindInTabRequest,
  NavigateTabRequest,
  ReorderTabRequest,
  SaveImageRequest,
  SaveReportRequest,
  SetChromeHeightRequest,
  TabIdRequest,
} from './ipc-contracts';

export const TAB_ID_PATTERN = /^tab_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_CHROME_HEIGHT = 48;
/** Toolbar plus address suggestions, find bar, notice and downloads. */
export const MAX_CHROME_HEIGHT = 400;
export const MAX_TITLE_LENGTH = 200;
export const MAX_RAW_URL_INPUT_LENGTH = 2048;
export const MAX_FIND_LENGTH = 200;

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

export function validateBookmarkUrlPayload(payload: unknown): ValidationResult<{ url: string }> {
  if (
    !isPlainObject(payload) ||
    !hasOnlyKeys(payload, ['url']) ||
    typeof payload['url'] !== 'string' ||
    payload['url'].length > MAX_RAW_URL_INPUT_LENGTH
  ) {
    return { ok: false, message: 'Geçersiz yer imi isteği.' };
  }
  return { ok: true, value: { url: payload['url'] } };
}

export function validateDownloadPayload(payload: unknown): ValidationResult<DownloadActionRequest> {
  const invalid = { ok: false, message: 'Geçersiz indirme isteği.' } as const;
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['id', 'action'])) return invalid;
  const { id, action } = payload;
  if (typeof id !== 'string' || !/^download_\d{1,9}$/.test(id)) return invalid;
  if (action !== 'cancel' && action !== 'dismiss' && action !== 'reveal') return invalid;
  return { ok: true, value: { id, action } };
}

export function validateReportPayload(payload: unknown): ValidationResult<SaveReportRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['query', 'html'])) {
    return { ok: false, message: 'Geçersiz rapor isteği.' };
  }
  const { query, html } = payload;
  if (
    typeof query !== 'string' ||
    query.length > MAX_RAW_URL_INPUT_LENGTH ||
    typeof html !== 'string' ||
    html.length > MAX_REPORT_LENGTH
  ) {
    return { ok: false, message: 'Rapor çok büyük veya geçersiz.' };
  }
  return { ok: true, value: { query, html } };
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function validateImagePayload(payload: unknown): ValidationResult<SaveImageRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['query', 'png']))
    return { ok: false, message: 'Geçersiz resim isteği.' };
  const { query, png } = payload;
  if (
    typeof query !== 'string' ||
    query.length > MAX_RAW_URL_INPUT_LENGTH ||
    !(png instanceof Uint8Array) ||
    png.byteLength > MAX_IMAGE_BYTES ||
    !PNG_SIGNATURE.every((byte, index) => png[index] === byte)
  )
    return { ok: false, message: 'Resim çok büyük veya geçersiz.' };
  return { ok: true, value: { query, png } };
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

export function validateFindPayload(payload: unknown): ValidationResult<FindInTabRequest> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['tabId', 'text', 'forward'])) {
    return { ok: false, message: 'Geçersiz sayfada arama isteği.' };
  }
  const idResult = validateTabId(payload['tabId']);
  if (!idResult.ok) {
    return idResult;
  }
  const { text, forward } = payload;
  if (typeof text !== 'string' || text.length > MAX_FIND_LENGTH || typeof forward !== 'boolean') {
    return { ok: false, message: 'Geçersiz sayfada arama metni.' };
  }
  return { ok: true, value: { tabId: idResult.value, text, forward } };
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
