export const ALLOWED_WEB_PROTOCOLS = new Set<string>(['http:', 'https:']);
export const MAX_URL_LENGTH = 2048;
export const DEFAULT_INITIAL_URL = 'https://example.com/';

export type UrlValidationErrorCode =
  | 'EMPTY_URL'
  | 'URL_TOO_LONG'
  | 'INVALID_CHARACTERS'
  | 'SEARCH_NOT_SUPPORTED'
  | 'DISALLOWED_PROTOCOL'
  | 'CREDENTIALS_NOT_ALLOWED'
  | 'INVALID_HOST'
  | 'INVALID_URL';

export type UrlValidationResult =
  { ok: true; url: string } | { ok: false; code: UrlValidationErrorCode; message: string };

const CONTROL_CHAR_PATTERN = /[\p{Cc}\p{Cf}]/u;
const WHITESPACE_PATTERN = /\s/;
const EXPLICIT_SCHEME_WITH_SLASHES = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
const ANY_SCHEME_PREFIX = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/;
const HOST_PORT_PATTERN =
  /^(localhost|(?:\d{1,3}\.){3}\d{1,3}|\[[0-9a-fA-F:]+\]|(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}):(\d{1,5})(?:[/?#].*)?$/;
const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const DOMAIN_LABEL_PATTERN = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

function isValidIpv4(hostname: string): boolean {
  const match = IPV4_PATTERN.exec(hostname);
  if (!match) {
    return false;
  }
  return match.slice(1).every((octet) => {
    const num = Number(octet);
    return Number.isInteger(num) && num >= 0 && num <= 255;
  });
}

function isValidHostname(hostname: string, requireDotForBareHost: boolean): boolean {
  if (!hostname || hostname.length > 253) {
    return false;
  }

  const lower = hostname.toLowerCase();
  if (lower === 'localhost') {
    return true;
  }

  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.length > 2;
  }

  if (IPV4_PATTERN.test(lower)) {
    return isValidIpv4(lower);
  }

  if (lower.startsWith('.') || lower.endsWith('.') || lower.includes('..')) {
    return false;
  }

  const labels = lower.split('.');
  if (requireDotForBareHost && labels.length < 2) {
    return false;
  }

  if (!labels.every((label) => DOMAIN_LABEL_PATTERN.test(label))) {
    return false;
  }

  if (labels.length >= 2) {
    const tld = labels[labels.length - 1];
    if (!tld || /^\d+$/.test(tld)) {
      return false;
    }
  }

  return true;
}

function fail(code: UrlValidationErrorCode, message: string): UrlValidationResult {
  return { ok: false, code, message };
}

/**
 * Validates and normalizes user-entered URLs from the address bar or tab creation API.
 * Phase 1 policy: only valid http: and https: URLs are accepted; free-text search queries
 * and dangerous schemes (javascript:, data:, file:, ftp:, etc.) are rejected.
 */
export function parseAndValidateWebUrl(rawInput: string): UrlValidationResult {
  if (typeof rawInput !== 'string') {
    return fail('INVALID_URL', 'Geçersiz URL girdisi.');
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return fail('EMPTY_URL', 'Lütfen bir URL girin.');
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return fail('URL_TOO_LONG', 'URL çok uzun.');
  }

  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    return fail('INVALID_CHARACTERS', 'URL geçersiz kontrol karakterleri içeriyor.');
  }

  if (WHITESPACE_PATTERN.test(trimmed)) {
    return fail(
      'SEARCH_NOT_SUPPORTED',
      "Aşama 1'de arama sorgusu desteklenmez. Geçerli bir http:// veya https:// adresi girin.",
    );
  }

  let candidate: string;
  let wasSchemeless = false;

  if (EXPLICIT_SCHEME_WITH_SLASHES.test(trimmed)) {
    candidate = trimmed;
  } else {
    const hostPortMatch = HOST_PORT_PATTERN.exec(trimmed);
    const schemeMatch = ANY_SCHEME_PREFIX.exec(trimmed);

    if (hostPortMatch) {
      const port = Number(hostPortMatch[2]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return fail('INVALID_URL', 'Geçersiz port numarası.');
      }
      candidate = `https://${trimmed}`;
      wasSchemeless = true;
    } else if (schemeMatch) {
      // Explicit scheme without '//' (e.g. javascript:, data:, mailto:, about:, file:)
      candidate = trimmed;
    } else {
      candidate = `https://${trimmed}`;
      wasSchemeless = true;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return fail('INVALID_URL', 'Geçerli bir URL biçimi girin.');
  }

  if (!ALLOWED_WEB_PROTOCOLS.has(parsed.protocol)) {
    return fail('DISALLOWED_PROTOCOL', 'Yalnızca http:// ve https:// protokollerine izin verilir.');
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return fail('CREDENTIALS_NOT_ALLOWED', 'URL içinde kullanıcı adı veya parola kullanılamaz.');
  }

  if (!isValidHostname(parsed.hostname, wasSchemeless)) {
    return fail(
      wasSchemeless ? 'SEARCH_NOT_SUPPORTED' : 'INVALID_HOST',
      wasSchemeless
        ? "Geçerli bir alan adı veya tam URL girin (Aşama 1'de arama desteklenmez)."
        : 'URL geçerli bir ana bilgisayar adı (host) içermelidir.',
    );
  }

  return { ok: true, url: parsed.toString() };
}

/**
 * Strictly validates an already-resolved navigation URL (e.g. from will-navigate,
 * will-redirect, or setWindowOpenHandler). Does NOT auto-prepend protocols.
 */
export function isAllowedNavigationUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_URL_LENGTH) {
    return false;
  }

  if (CONTROL_CHAR_PATTERN.test(rawUrl)) {
    return false;
  }

  try {
    const parsed = new URL(rawUrl);
    if (!ALLOWED_WEB_PROTOCOLS.has(parsed.protocol)) {
      return false;
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }
    return isValidHostname(parsed.hostname, false);
  } catch {
    return false;
  }
}

/**
 * Verifies whether a URL matches the explicitly allowlisted local UI entry URL.
 */
export function isAllowedRendererUrl(rawUrl: string, allowedRendererUrl: string): boolean {
  try {
    const candidate = new URL(rawUrl);
    const allowed = new URL(allowedRendererUrl);
    return (
      candidate.protocol === 'file:' &&
      allowed.protocol === 'file:' &&
      candidate.pathname === allowed.pathname
    );
  } catch {
    return false;
  }
}
