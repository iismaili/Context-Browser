import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { NotebookStore } from '../src/main/context-integration/notebook-store';
import { createContextClient } from '../src/renderer/src/context/context-client';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import type { ContextMap } from '../src/shared/context-contracts';
import {
  groupNotebook,
  matchesNotebook,
  MAX_NOTEBOOK_ENTRIES,
  notebookAsText,
  parseNotebook,
  validateNotebookAdd,
  validateNotebookNote,
  validateNotebookRemove,
  type NotebookDraft,
} from '../src/shared/notebook';
import { buildNotebook } from '../src/shared/report';

const draft = (title: string, topic = 'ekoloji'): NotebookDraft => ({
  topic,
  title,
  text: 'Yanıt.',
  quotes: [{ title: 'Sayfa', url: 'https://a.example/', text: 'Alıntı.' }],
});
const withStore = (run: (store: NotebookStore, file: string) => void): void => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cb-notebook-'));
  const file = path.join(dir, 'notebook.sqlite');
  const store = new NotebookStore(file);
  try {
    run(store, file);
  } finally {
    store.close();
    rmSync(dir, { recursive: true });
  }
};

describe('notebook store', () => {
  it('keeps entries and notes after a restart, in a file only the user can read', () => {
    withStore((store, file) => {
      expect(store.add(draft('Bir'))).toBe('added');
      expect(store.add(draft('İki'))).toBe('added');
      expect(store.add(draft(' Bir '))).toBe('known');
      const id = store.list()[1]!.id;
      expect(store.setNote(id, ' ilk satır\r\nikinci\u0000 ')).toBe(true);
      expect(store.setNote('note_none', 'x')).toBe(false);
      store.close();
      // Windows has no such bits; there the user's profile folder is private.
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
      const reopened = new NotebookStore(file);
      expect(reopened.list().map(({ title, note }) => [title, note])).toEqual([
        ['İki', ''],
        ['Bir', 'ilk satır\nikinci'],
      ]);
      reopened.remove(id);
      expect(reopened.list()).toHaveLength(1);
      reopened.remove(null);
      expect(reopened.list()).toEqual([]);
      reopened.close();
    });
  });

  it('refuses what cannot be found again and never drops old entries', () => {
    withStore((store) => {
      const file = { title: 'x', url: 'file:///etc/passwd', text: 'a' };
      expect(store.add({ ...draft('Kötü'), quotes: [file] })).toBe('empty');
      expect(store.add({ ...draft('Boş'), quotes: [] })).toBe('empty');
      for (let i = 0; i < MAX_NOTEBOOK_ENTRIES; i += 1) store.add(draft(`Kayıt ${i}`));
      expect(store.add(draft('Fazla'))).toBe('full');
      expect(store.list()).toHaveLength(MAX_NOTEBOOK_ENTRIES);
      expect(store.list().at(-1)?.title).toBe('Kayıt 0');
      expect(parseNotebook(store.list())).toEqual(store.list());
    });
    // One synced write for each entry is slow on the disks of build machines.
  }, 60_000);
});

describe('notebook contract', () => {
  it('accepts only named fields and ids', () => {
    const good = {
      mapId: 'map_1',
      title: '',
      text: '',
      passages: [{ sourceId: 's1', text: 'a' }],
    };
    expect(validateNotebookAdd(good)).toEqual({ ok: true, value: good });
    for (const bad of [
      null,
      { ...good, url: 'https://x.example' },
      { ...good, passages: [] },
      { ...good, passages: [{ sourceId: '../x', text: 'a' }] },
      { ...good, passages: [{ sourceId: 's1', text: 'a', url: 'https://x.example' }] },
      { ...good, passages: Array.from({ length: 21 }, () => good.passages[0]) },
    ])
      expect(validateNotebookAdd(bad).ok).toBe(false);
    expect(validateNotebookNote({ id: 'note_1', note: 5 }).ok).toBe(false);
    expect(validateNotebookRemove({}).ok).toBe(false);
    expect(validateNotebookRemove({ id: null })).toEqual({ ok: true, value: { id: null } });
    expect(parseNotebook([{ id: 'note_1' }])).toBeNull();
  });

  it('groups, finds and exports entries with their pages, escaped', () => {
    withStore((store) => {
      store.add(draft('Eski'));
      store.add({ ...draft('', ''), text: '' });
      store.add(draft('<img src=x onerror=alert(1)>'));
      store.setNote(store.list()[2]!.id, 'IŞIK için');
      const entries = store.list();
      expect(groupNotebook(entries).map((group) => [group.topic, group.entries.length])).toEqual([
        ['ekoloji', 2],
        ['', 1],
      ]);
      expect(entries.filter((entry) => matchesNotebook(entry, 'ışık eski'))).toHaveLength(1);
      expect(entries.filter((entry) => matchesNotebook(entry, 'yok'))).toHaveLength(0);
      const text = notebookAsText(entries);
      expect(text).toContain('“Alıntı.”\n— Sayfa, https://a.example/');
      expect(text).toContain('Notum: IŞIK için');
      const html = buildNotebook(entries, new Date(0));
      expect(html).not.toContain('<img');
      expect(html).toContain('href="https://a.example/"');
      expect(html).toContain("default-src 'none'");
    });
  });
});

describe('notebook in the workspace', () => {
  const map: ContextMap = {
    id: 'map_1',
    query: 'ekoloji',
    nodes: [{ id: 'n1', label: 'Konu', description: '', subquery: 'q', resultIds: ['s1'] }],
    results: [{ id: 's1', title: 'Sayfa', url: 'https://a.example/', snippet: 'özet' }],
    revision: 1,
    createdAt: '2026-12-30T00:00:00.000Z',
    mode: 'tfidf',
    cached: false,
  };
  const finding = {
    title: 'Soru?',
    text: 'Yanıt.',
    passages: [{ sourceId: 's1', text: 'Kısa bir alıntı.' }],
  };

  it('keeps a finding, survives deleting the history and opens the page at the passage', async () => {
    const store = new NotebookStore(':memory:');
    const list = () => Promise.resolve({ ok: true as const, data: store.list() });
    const { notebook } = createContextClient({
      notebook: {
        list,
        add: ({ title, text, passages }) => {
          const quotes = passages.map((passage) => ({
            title: 'Sayfa',
            url: 'https://a.example/',
            text: passage.text,
          }));
          store.add({ topic: map.query, title, text, quotes });
          return list();
        },
        setNote: ({ id, note }) => {
          store.setNote(id, note);
          return list();
        },
        remove: ({ id }) => {
          store.remove(id);
          return list();
        },
        onClipped: () => () => {},
      },
    });
    const openSource = vi.fn((_url: string, _beside: boolean) =>
      Promise.resolve('opened' as const),
    );
    const controller = new ContextWorkspaceController(
      {
        run: () => Promise.resolve({ ok: true, data: map }),
        cancel: vi.fn(),
        deleteHistory: () => Promise.resolve({ ok: true, data: { answersDeleted: true } }),
        notebook,
      } as unknown as ContextClient,
      true,
      () => {},
      { openSource },
    );
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    controller.setQuery('ekoloji');
    await controller.run();
    expect(controller.getState().notebook).toBeNull();
    expect(await controller.loadNotebook()).toBe(true);
    expect(controller.isKept(map, finding)).toBe(false);
    expect(await controller.keep('map_other', finding)).toBe(false);
    expect(await controller.keep('map_1', finding)).toBe(true);
    expect(controller.isKept(map, finding)).toBe(true);
    expect(controller.isKept(map, { ...finding, text: 'Başka.' })).toBe(false);

    await controller.deleteHistory(null);
    const entry = controller.getState().notebook![0]!;
    expect(await controller.setNotebookNote(entry.id, 'notum')).toBe(true);
    expect(controller.getState().notebook?.[0]?.note).toBe('notum');
    expect(await controller.openNotebookQuote(entry.id, 0)).toBe('opened');
    expect(openSource.mock.calls[0]?.[0]).toMatch(/^https:\/\/a\.example\/#:~:text=/);
    expect(await controller.openNotebookQuote(entry.id, 5)).toBe('invalid');
    await controller.removeFromNotebook(entry.id);
    expect(controller.isKept(map, finding)).toBe(false);
    store.close();
  });
});
