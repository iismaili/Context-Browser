import { cleanPlainText } from '../../shared/context-contracts';
import type { DownloadAction, DownloadSnapshot } from '../../shared/ipc-contracts';

const MAX_LISTED = 5;

/** The part of Electron's DownloadItem used here. */
export interface DownloadItemLike {
  getFilename(): string;
  getSavePath(): string;
  getReceivedBytes(): number;
  getTotalBytes(): number;
  cancel(): void;
  on(event: 'updated', listener: (event: unknown, state: string) => void): unknown;
  once(event: 'done', listener: (event: unknown, state: string) => void): unknown;
}

interface Entry {
  /** Null for a file the app itself saved. */
  item: DownloadItemLike | null;
  /** Kept separately: the item must not be used after it is done. */
  path: string;
  snapshot: DownloadSnapshot;
}

/** Downloads of this session. The UI knows ids and names only, never paths. */
export class DownloadTracker {
  private readonly entries = new Map<string, Entry>();
  private nextId = 1;
  public onChange: (downloads: DownloadSnapshot[]) => void = () => {};

  constructor(private readonly showInFolder: (path: string) => void) {}

  public list(): DownloadSnapshot[] {
    // Nothing to show while the user is still choosing where to save.
    return [...this.entries.values()].filter((e) => e.path).map((e) => e.snapshot);
  }

  public add(item: DownloadItemLike): void {
    const id = `download_${this.nextId++}`;
    const entry: Entry = {
      item,
      path: '',
      snapshot: { id, name: '', state: 'progressing', received: 0, total: 0 },
    };
    this.entries.set(id, entry);
    const update = (state: DownloadSnapshot['state']): void => {
      entry.path = item.getSavePath();
      entry.snapshot = {
        id,
        name: cleanPlainText(entry.path.split(/[\\/]/).pop() || item.getFilename(), 80) || 'Dosya',
        state,
        received: item.getReceivedBytes(),
        total: item.getTotalBytes(),
      };
      this.changed();
    };
    item.on('updated', (_event, state) => {
      if (this.entries.has(id)) update(state === 'interrupted' ? 'failed' : 'progressing');
    });
    item.once('done', (_event, state) => {
      if (!this.entries.has(id)) return;
      if (state === 'cancelled') {
        this.entries.delete(id);
        this.changed();
      } else update(state === 'completed' ? 'completed' : 'failed');
    });
  }

  /** List a file the app saved itself, or failed to save when size is null. */
  public addSaved(path: string, size: number | null): void {
    const id = `download_${this.nextId++}`;
    const name = cleanPlainText(path.split(/[\\/]/).pop() ?? '', 80) || 'Dosya';
    this.entries.set(id, {
      item: null,
      path,
      snapshot: {
        id,
        name,
        state: size === null ? 'failed' : 'completed',
        received: size ?? 0,
        total: size ?? 0,
      },
    });
    this.changed();
  }

  /** Downloads that closing the app would lose. */
  public activeCount(): number {
    return this.list().filter((download) => download.state === 'progressing').length;
  }

  public act(id: string, action: DownloadAction): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    const { state } = entry.snapshot;
    if (action === 'reveal') {
      if (state !== 'completed') return false;
      this.showInFolder(entry.path);
      return true;
    }
    this.entries.delete(id);
    // An interrupted download may still hold a partial file.
    if (state !== 'completed') entry.item?.cancel();
    this.changed();
    return true;
  }

  private changed(): void {
    for (const [id, { snapshot }] of this.entries) {
      if (this.entries.size <= MAX_LISTED) break;
      if (snapshot.state === 'completed') this.entries.delete(id);
    }
    this.onChange(this.list());
  }
}
