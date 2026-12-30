import { DatabaseSync } from 'node:sqlite';
import type { ContextMap } from '../../shared/context-contracts';
import { validateContextMapIntegrity, ENTITY_ID_PATTERN } from '../../shared/context-contracts';

export const HISTORY_LIMIT = 40;
const MAX_ROW_BYTES = 256 * 1024;

/** Local, bounded history owned by the main process. Never accepts renderer-supplied maps. */
export class HistoryStore {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    try {
      this.db.exec(`
      PRAGMA busy_timeout=1000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS context_history (
        id TEXT PRIMARY KEY, touched INTEGER NOT NULL, dto TEXT NOT NULL
      ) STRICT;
    `);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  save(map: ContextMap): void {
    if (this.closed) return;
    const dto = JSON.stringify({ ...map, cached: false });
    if (Buffer.byteLength(dto) > MAX_ROW_BYTES || !validateContextMapIntegrity(map).ok)
      throw new Error('History map exceeds storage limits');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          'INSERT INTO context_history VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET touched=excluded.touched, dto=excluded.dto',
        )
        .run(map.id, Date.now(), dto);
      this.db
        .prepare(
          'DELETE FROM context_history WHERE id NOT IN (SELECT id FROM context_history ORDER BY touched DESC, rowid DESC LIMIT ?)',
        )
        .run(HISTORY_LIMIT);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Delete one map, or the whole history. Freed pages are overwritten (secure_delete). */
  remove(id: string | null): void {
    if (this.closed) return;
    if (id === null) this.db.exec('DELETE FROM context_history');
    else this.db.prepare('DELETE FROM context_history WHERE id=?').run(id);
  }

  get(id: string): ContextMap | null {
    if (this.closed || !ENTITY_ID_PATTERN.test(id)) return null;
    return this.decode(
      this.db.prepare('SELECT dto FROM context_history WHERE id=?').get(id)?.['dto'],
    );
  }

  list(): ContextMap[] {
    if (this.closed) return [];
    return this.db
      .prepare('SELECT dto FROM context_history ORDER BY touched DESC, rowid DESC LIMIT ?')
      .all(HISTORY_LIMIT)
      .flatMap((row) => {
        const map = this.decode(row['dto']);
        return map ? [map] : [];
      });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private decode(raw: unknown): ContextMap | null {
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX_ROW_BYTES) return null;
    try {
      const map = JSON.parse(raw) as ContextMap;
      return ENTITY_ID_PATTERN.test(map.id) &&
        typeof map.query === 'string' &&
        Array.isArray(map.nodes) &&
        Array.isArray(map.results) &&
        validateContextMapIntegrity(map).ok
        ? map
        : null;
    } catch {
      return null;
    }
  }
}
