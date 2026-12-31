import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildPageMenu } from '../src/main/browser/page-menu';
import { BookmarkStore, parseSavedTabs, SessionStore } from '../src/main/browser/session-store';
import { validateFindPayload } from '../src/shared/validation';

const params = {
  linkURL: '',
  srcURL: '',
  mediaType: 'none' as const,
  isEditable: false,
  selectionText: '',
};
const actions = () => ({
  canGoBack: true,
  canGoForward: false,
  back: vi.fn(),
  forward: vi.fn(),
  reload: vi.fn(),
  savePdf: vi.fn(),
  reading: false,
  toggleReader: vi.fn(),
  openInBackground: vi.fn(),
  copy: vi.fn(),
  saveImage: vi.fn(),
  search: vi.fn(),
  keep: vi.fn(),
});
const labels = (items: ReturnType<typeof buildPageMenu>) => items.map((item) => item.label);

describe('page context menu', () => {
  it('offers navigation on an empty area and editing in a field', () => {
    expect(labels(buildPageMenu(params, actions()))).toEqual([
      'Geri',
      'İleri',
      'Yenile',
      'Okuma modunda aç',
      'Sayfayı PDF olarak kaydet…',
    ]);
    expect(labels(buildPageMenu({ ...params, isEditable: true }, actions()))).toContain('Yapıştır');
    expect(buildPageMenu(params)).toEqual([]);
    expect(labels(buildPageMenu(params, { ...actions(), reading: true }))).toContain(
      'Okuma modundan çık',
    );
  });

  it('never offers a non-web link', () => {
    for (const linkURL of ['javascript:alert(1)', 'file:///etc/passwd'])
      expect(labels(buildPageMenu({ ...params, linkURL }, actions()))).toEqual([
        'Geri',
        'İleri',
        'Yenile',
        'Okuma modunda aç',
        'Sayfayı PDF olarak kaydet…',
      ]);
  });

  it('searches the selected text and escapes mnemonics', () => {
    const run = actions();
    const items = buildPageMenu({ ...params, selectionText: ' A & B\n' }, run);
    expect(labels(items)).toEqual(['Kopyala', '“A && B” için bağlam ara', 'Deftere ekle']);
    (items[1]?.click as () => void)();
    expect(run.search).toHaveBeenCalledWith('A & B');
    (items[2]?.click as () => void)();
    expect(run.keep).toHaveBeenCalledWith('A & B');
  });
});

describe('saved tabs', () => {
  it('restores only valid web addresses', () => {
    const raw = JSON.stringify([
      { url: 'https://a.example/', title: 'A' },
      { url: 'file:///etc/passwd', title: 'B' },
      { url: 5 },
      null,
    ]);
    expect(parseSavedTabs(raw)).toEqual([{ url: 'https://a.example/', title: 'A' }]);
    expect(parseSavedTabs('{bozuk')).toEqual([]);
  });

  it('writes a file only the user can read', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cb-tabs-'));
    try {
      const file = path.join(dir, 'open-tabs.json');
      const store = new SessionStore(file, () => [{ url: 'https://a.example/', title: 'A' }]);
      expect(store.load()).toEqual([]);
      store.flush();
      expect(store.load()).toHaveLength(1);
      // Windows has no such bits; there the user's profile folder is private.
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
      expect(readFileSync(file, 'utf8')).not.toContain('cookie');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('bookmarks', () => {
  const a = { url: 'https://a.example/', title: 'A' };
  const b = { url: 'https://b.example/', title: 'B' };
  const inFolder = (test: (file: string) => void) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cb-marks-'));
    try {
      test(path.join(dir, 'bookmarks.json'));
    } finally {
      rmSync(dir, { recursive: true });
    }
  };

  it('toggles, removes and survives a restart', () => {
    inFolder((file) => {
      const store = new BookmarkStore(file);
      store.toggle(a);
      expect(store.toggle(b)).toEqual([b, a]);
      expect(new BookmarkStore(file).list()).toEqual([b, a]);
      expect(store.toggle(b)).toEqual([a]);
      expect(store.remove(a.url)).toEqual([]);
      expect(new BookmarkStore(file).list()).toEqual([]);
      expect(existsSync(`${file}.damaged`)).toBe(false);
    });
  });

  it('keeps a damaged file instead of overwriting it', () => {
    inFolder((file) => {
      writeFileSync(file, '[{"url":"https://a.exam');
      const store = new BookmarkStore(file);
      expect(store.toggle(b)).toEqual([b]);
      expect(readFileSync(`${file}.damaged`, 'utf8')).toContain('a.exam');
    });
  });
});

describe('find payload', () => {
  const tabId = 'tab_00000000-0000-4000-8000-000000000000';
  it('accepts bounded text only', () => {
    expect(validateFindPayload({ tabId, text: '', forward: true }).ok).toBe(true);
    expect(validateFindPayload({ tabId, text: 'a'.repeat(201), forward: true }).ok).toBe(false);
    expect(validateFindPayload({ tabId, text: 'a', forward: true, x: 1 }).ok).toBe(false);
  });
});
