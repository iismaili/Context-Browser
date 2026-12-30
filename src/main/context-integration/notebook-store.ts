import { randomUUID } from 'node:crypto';
import { chmodSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  cleanDraft,
  cleanNote,
  draftKey,
  MAX_NOTEBOOK_ENTRIES,
  parseNotebookEntry,
  type NotebookDraft,
  type NotebookEntry,
} from '../../shared/notebook';

export type NotebookAddResult = 'added' | 'known' | 'full' | 'empty';

/** What the user chose to keep. Separate from the history, so deleting that leaves it alone. */
export class NotebookStore {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    try {
      this.db.exec(`
      PRAGMA busy_timeout=1000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS notebook (
        position INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, entry TEXT NOT NULL
      ) STRICT;
    `);
      if (filename !== ':memory:') chmodSync(filename, 0o600);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  /** Newest first. An unreadable row is left out but not deleted. */
  list(): NotebookEntry[] {
    if (this.closed) return [];
    return this.db
      .prepare('SELECT entry FROM notebook ORDER BY position DESC LIMIT ?')
      .all(MAX_NOTEBOOK_ENTRIES)
      .flatMap((row) => this.decode(row['entry']) ?? []);
  }

  /** Entries are never dropped to make room: a full notebook refuses new ones. */
  add(draft: NotebookDraft): NotebookAddResult {
    const clean = cleanDraft(draft);
    if (this.closed || !clean) return 'empty';
    const key = draftKey(clean);
    if (this.list().some((entry) => draftKey(entry) === key)) return 'known';
    const count = Number(this.db.prepare('SELECT count(*) AS n FROM notebook').get()?.['n']);
    if (count >= MAX_NOTEBOOK_ENTRIES) return 'full';
    const id = `note_${randomUUID()}`;
    const entry: NotebookEntry = { id, createdAt: new Date().toISOString(), ...clean, note: '' };
    this.db
      .prepare('INSERT INTO notebook (id, entry) VALUES (?, ?)')
      .run(id, JSON.stringify(entry));
    return 'added';
  }

  setNote(id: string, note: string): boolean {
    if (this.closed) return false;
    const entry = this.decode(
      this.db.prepare('SELECT entry FROM notebook WHERE id=?').get(id)?.['entry'],
    );
    if (!entry) return false;
    this.db
      .prepare('UPDATE notebook SET entry=? WHERE id=?')
      .run(JSON.stringify({ ...entry, note: cleanNote(note) }), id);
    return true;
  }

  remove(id: string | null): void {
    if (this.closed) return;
    if (id === null) this.db.exec('DELETE FROM notebook');
    else this.db.prepare('DELETE FROM notebook WHERE id=?').run(id);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private decode(raw: unknown): NotebookEntry | null {
    if (typeof raw !== 'string') return null;
    try {
      return parseNotebookEntry(JSON.parse(raw));
    } catch {
      return null;
    }
  }
}
