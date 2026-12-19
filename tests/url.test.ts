import { describe, expect, it } from 'vitest';
import {
  isAllowedNavigationUrl,
  isAllowedRendererUrl,
  MAX_URL_LENGTH,
  parseAndValidateWebUrl,
} from '../src/main/browser/url';
import { sanitizeErrorMessage, sanitizeUrlForLog } from '../src/shared/logger';

describe('parseAndValidateWebUrl', () => {
  it('accepts valid http and https URLs', () => {
    expect(parseAndValidateWebUrl('https://example.com')).toEqual({
      ok: true,
      url: 'https://example.com/',
    });
    expect(parseAndValidateWebUrl('http://localhost:3000/docs?page=2')).toEqual({
      ok: true,
      url: 'http://localhost:3000/docs?page=2',
    });
    expect(parseAndValidateWebUrl('https://sub.domain.org/path#section')).toEqual({
      ok: true,
      url: 'https://sub.domain.org/path#section',
    });
  });

  it('normalizes schemeless valid domains and host:port to https', () => {
    expect(parseAndValidateWebUrl('example.com')).toEqual({
      ok: true,
      url: 'https://example.com/',
    });
    expect(parseAndValidateWebUrl('example.com/about')).toEqual({
      ok: true,
      url: 'https://example.com/about',
    });
    expect(parseAndValidateWebUrl('localhost:8080/health')).toEqual({
      ok: true,
      url: 'https://localhost:8080/health',
    });
    expect(parseAndValidateWebUrl('127.0.0.1:8080')).toEqual({
      ok: true,
      url: 'https://127.0.0.1:8080/',
    });
  });

  it('rejects dangerous and disallowed protocols', () => {
    const dangerousInputs = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(document.cookie)',
      'javascript:123',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'ftp://files.example.com/secret.zip',
      'about:blank',
      'chrome://settings',
      'blob:https://example.com/uuid',
      'vbscript:msgbox(1)',
      'mailto:user@example.com',
      'customapp://open',
    ];

    for (const input of dangerousInputs) {
      const result = parseAndValidateWebUrl(input);
      expect(result.ok, `expected "${input}" to be rejected`).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('DISALLOWED_PROTOCOL');
      }
    }
  });

  it('rejects empty inputs, search queries, credentials, and overly long URLs', () => {
    expect(parseAndValidateWebUrl('')).toMatchObject({ ok: false, code: 'EMPTY_URL' });
    expect(parseAndValidateWebUrl('   ')).toMatchObject({ ok: false, code: 'EMPTY_URL' });
    expect(parseAndValidateWebUrl('electron security guide')).toMatchObject({
      ok: false,
      code: 'SEARCH_NOT_SUPPORTED',
    });
    expect(parseAndValidateWebUrl('singleword')).toMatchObject({
      ok: false,
      code: 'SEARCH_NOT_SUPPORTED',
    });
    expect(parseAndValidateWebUrl('https://user:pass@example.com')).toMatchObject({
      ok: false,
      code: 'CREDENTIALS_NOT_ALLOWED',
    });
    expect(
      parseAndValidateWebUrl(`https://example.com/${'a'.repeat(MAX_URL_LENGTH)}`),
    ).toMatchObject({
      ok: false,
      code: 'URL_TOO_LONG',
    });
    expect(parseAndValidateWebUrl('https://example.com/\u0000evil')).toMatchObject({
      ok: false,
      code: 'INVALID_CHARACTERS',
    });
  });
});

describe('isAllowedNavigationUrl', () => {
  it('only allows explicit http/https URLs without auto-prepending', () => {
    expect(isAllowedNavigationUrl('https://example.com/')).toBe(true);
    expect(isAllowedNavigationUrl('http://example.com/path')).toBe(true);
    expect(isAllowedNavigationUrl('example.com')).toBe(false);
    expect(isAllowedNavigationUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedNavigationUrl('file:///tmp/test.html')).toBe(false);
    expect(isAllowedNavigationUrl('data:text/html,hi')).toBe(false);
    expect(isAllowedNavigationUrl('https://user:secret@example.com')).toBe(false);
  });
});

describe('isAllowedRendererUrl', () => {
  const allowed = 'file:///app/dist/renderer/index.html';

  it('matches only the exact allowlisted local file path', () => {
    expect(isAllowedRendererUrl(allowed, allowed)).toBe(true);
    expect(isAllowedRendererUrl('file:///app/dist/renderer/other.html', allowed)).toBe(false);
    expect(isAllowedRendererUrl('https://example.com/', allowed)).toBe(false);
    expect(isAllowedRendererUrl('not-a-url', allowed)).toBe(false);
  });
});

describe('safe logging utilities', () => {
  it('strips query parameters, fragments, and credentials from logged URLs', () => {
    expect(sanitizeUrlForLog('https://user:pass@example.com/search?token=secret123#hash')).toBe(
      'https://example.com/search',
    );
    expect(sanitizeUrlForLog('file:///home/user/secret.txt')).toBe('file:<redacted>');
    expect(sanitizeUrlForLog('not a url')).toBe('<invalid-url>');
  });

  it('redacts filesystem paths in error messages', () => {
    const err = new Error('ENOENT: open /home/ismail/private/file.txt');
    expect(sanitizeErrorMessage(err)).toBe('ENOENT: open <path>');
  });
});
