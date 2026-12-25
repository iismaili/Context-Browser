import { describe, expect, it } from 'vitest';
import { classifyOmnibox } from '../src/renderer/src/context/omnibox';

describe('unified address and graph search', () => {
  it.each(['Python', 'Yapay zekâ', '2026', 'node.js nedir?', 'C++', '.NET'])(
    'routes a query without silently navigating: %s',
    (query) => expect(classifyOmnibox(query)).toEqual({ kind: 'search', query }),
  );
  it.each([
    ['https://example.com/path', 'https://example.com/path'],
    ['example.com', 'https://example.com/'],
    ['localhost:3000', 'https://localhost:3000/'],
    ['http://127.0.0.1:8080/path', 'http://127.0.0.1:8080/path'],
  ])('uses the existing HTTP(S) validation for %s', (input, url) =>
    expect(classifyOmnibox(input)).toEqual({ kind: 'navigate', url }),
  );
  it.each([
    'javascript:alert(1)',
    'data:text/html,hello',
    'file:///etc/passwd',
    'ftp://example.com',
    'https://user:password@example.com',
    'user:password@example.com',
    'http://example.com invalid',
    '  ',
    'x'.repeat(501),
    'abc\u0000def',
  ])('rejects unsafe/malformed intent without sending it to a provider: %s', (input) =>
    expect(classifyOmnibox(input).kind).toBe('invalid'),
  );
});
