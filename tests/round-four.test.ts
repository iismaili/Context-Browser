import { describe, expect, it, vi } from 'vitest';
import { parseWindowState } from '../src/main/browser/session-store';
import { createAnswersStatus } from '../src/main/context-integration/page-answers';
import { isInsecurePage } from '../src/renderer/src/context/omnibox-suggestions';
import { matchesHistory } from '../src/renderer/src/context/research-utilities';
import { createContextClient } from '../src/renderer/src/context/context-client';
import type { ContextMap } from '../src/shared/context-contracts';

describe('window size', () => {
  const read = (value: unknown) =>
    parseWindowState(
      typeof value === 'string' ? value : JSON.stringify(value),
      { width: 800, height: 600 },
      { width: 1920, height: 1040 },
    );
  it('keeps a saved size inside the limits and ignores a damaged file', () => {
    expect(read({ width: 1100, height: 700, maximized: true })).toEqual({
      width: 1100,
      height: 700,
      maximized: true,
    });
    expect(read({ width: 9000, height: 10 })).toEqual({
      width: 1920,
      height: 600,
      maximized: false,
    });
    for (const bad of ['', '{', 'null', '[]', { width: '1100', height: 700 }, { width: 1.5 }])
      expect(read(bad)).toBeNull();
  });
});

it('marks only pages that cross the network without encryption', () => {
  expect(isInsecurePage('http://example.com/giris')).toBe(true);
  expect(isInsecurePage('http://localhost.example.com/')).toBe(true);
  for (const safe of [
    'https://example.com/',
    'http://localhost:3000/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'about:blank',
    '',
  ])
    expect(isInsecurePage(safe)).toBe(false);
});

it('finds past searches by query or topic, whatever the Turkish letters', () => {
  const map = {
    query: 'Bartında ne yenir',
    nodes: [{ label: 'Yöresel mutfak' }],
  } as unknown as ContextMap;
  for (const text of ['', 'BARTIN', 'yoresel', 'mutfak bartin'])
    expect(matchesHistory(map, text)).toBe(true);
  expect(matchesHistory(map, 'bartın otel')).toBe(false);
});

describe('answer engine status', () => {
  const status = (reply: () => Promise<Response>, origin?: string) =>
    createAnswersStatus({ getOrigin: () => origin, fetchImpl: vi.fn(reply) })();
  const origin = 'http://127.0.0.1:8767';
  it('tells a missing setup, a stopped service and a missing model apart', async () => {
    const json = (body: unknown) => () => Promise.resolve(Response.json(body));
    expect(await status(json({ model: true }))).toEqual({ state: 'off' });
    expect(await status(json({ model: true }), origin)).toEqual({ state: 'ready' });
    expect(await status(json({ model: false }), origin)).toEqual({ state: 'no-model' });
    expect(await status(json(null), origin)).toEqual({ state: 'no-model' });
    expect(await status(() => Promise.reject(new Error('refused')), origin)).toEqual({
      state: 'unreachable',
    });
  });
  it('rejects a state the interface does not know', async () => {
    const client = createContextClient({
      settings: {
        answersStatus: () => Promise.resolve({ ok: true, data: { state: 'x' } } as never),
      },
    });
    expect(await client.answersStatus?.()).toMatchObject({ ok: false });
  });
});
