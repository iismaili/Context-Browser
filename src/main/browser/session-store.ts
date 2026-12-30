import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createLogger, sanitizeErrorMessage } from '../../shared/logger';
import { sanitizeTitle } from '../../shared/validation';
import {
  MAX_SITE_PREFERENCES,
  NO_SITE_PREFERENCES,
  parseSitePreferences,
  withSitePreference,
  type SetSiteRequest,
  type SitePreferences,
} from '../../shared/site-preferences';
import { DEFAULT_READER_STYLE, parseReaderStyle, type ReaderStyle } from '../../shared/reader';
import { isAllowedNavigationUrl } from './url';

const logger = createLogger('session-store');
export const MAX_SAVED_TABS = 30;
const MAX_URL_LENGTH = 2048;
export const MAX_BOOKMARKS = 200;
const MAX_FILE_BYTES = 1024 * 1024;

export interface SavedTab {
  url: string;
  title: string;
}

/** Treats the file as untrusted: only bounded HTTP(S) addresses are restored. */
export function parseSavedTabs(raw: string, limit = MAX_SAVED_TABS): SavedTab[] {
  if (raw.length > MAX_FILE_BYTES) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .flatMap((entry: unknown): SavedTab[] => {
        if (typeof entry !== 'object' || entry === null) return [];
        const { url, title } = entry as Record<string, unknown>;
        return typeof url === 'string' &&
          url.length <= MAX_URL_LENGTH &&
          isAllowedNavigationUrl(url)
          ? [{ url, title: sanitizeTitle(title) }]
          : [];
      })
      .slice(0, limit);
  } catch {
    return [];
  }
}

/** Replace the file in one step, so a crash never leaves half of it. */
function writeTabs(filename: string, content: string): void {
  writeFileSync(`${filename}.tmp`, content, { mode: 0o600 });
  renameSync(`${filename}.tmp`, filename);
}

export interface WindowState {
  width: number;
  height: number;
  maximized: boolean;
}

/** Null for a missing or damaged file; sizes are kept between the minimum and the screen. */
export function parseWindowState(
  raw: string,
  min: { width: number; height: number },
  screen: { width: number; height: number },
): WindowState | null {
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof WindowState, unknown>> | null;
    const { width, height, maximized } = value ?? {};
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) return null;
    const fit = (size: number, low: number, high: number) => Math.max(low, Math.min(size, high));
    return {
      width: fit(width as number, min.width, screen.width),
      height: fit(height as number, min.height, screen.height),
      maximized: maximized === true,
    };
  } catch {
    return null;
  }
}

export function loadWindowState(
  filename: string,
  min: { width: number; height: number },
  screen: { width: number; height: number },
): WindowState | null {
  try {
    return parseWindowState(readFileSync(filename, 'utf8'), min, screen);
  } catch {
    return null; // First launch.
  }
}

export function saveWindowState(filename: string, state: WindowState): void {
  try {
    writeTabs(filename, JSON.stringify(state));
  } catch (error) {
    logger.warn('Could not save window size', { reason: sanitizeErrorMessage(error) });
  }
}

export function loadReaderStyle(filename: string): ReaderStyle {
  try {
    return parseReaderStyle(JSON.parse(readFileSync(filename, 'utf8'))) ?? DEFAULT_READER_STYLE;
  } catch {
    return DEFAULT_READER_STYLE; // Never changed, or a damaged file.
  }
}

export function saveReaderStyle(filename: string, style: ReaderStyle): void {
  try {
    writeTabs(filename, JSON.stringify(style));
  } catch (error) {
    logger.warn('Could not save reading settings', { reason: sanitizeErrorMessage(error) });
  }
}

/** Open tab addresses, kept in one user-only file. No cookies, page content or form data. */
export class SessionStore {
  private timer: NodeJS.Timeout | null = null;
  private saved = '';

  constructor(
    private readonly filename: string,
    private readonly read: () => SavedTab[],
  ) {}

  load(): SavedTab[] {
    try {
      return parseSavedTabs(readFileSync(this.filename, 'utf8'));
    } catch {
      return []; // First launch.
    }
  }

  schedule(): void {
    this.timer ??= setTimeout(() => this.flush(), 500);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const next = JSON.stringify(this.read().slice(0, MAX_SAVED_TABS));
    if (next === this.saved) return;
    try {
      writeTabs(this.filename, next);
      this.saved = next;
    } catch (error) {
      logger.warn('Could not save open tabs', { reason: sanitizeErrorMessage(error) });
    }
  }
}

/** Sites the user hid or put first in research results. Throws when a change was not written. */
export class SitePreferenceStore {
  private current: SitePreferences | null = null;

  constructor(private readonly filename: string) {}

  get(): SitePreferences {
    if (this.current) return this.current;
    let raw: string;
    try {
      raw = readFileSync(this.filename, 'utf8');
    } catch {
      return (this.current = NO_SITE_PREFERENCES); // Nothing chosen yet.
    }
    try {
      const saved = raw.length > MAX_FILE_BYTES ? null : parseSitePreferences(JSON.parse(raw));
      if (saved) return (this.current = saved);
    } catch {
      /* damaged file */
    }
    logger.warn('Ignoring damaged site preferences');
    return (this.current = NO_SITE_PREFERENCES);
  }

  set(request: SetSiteRequest): SitePreferences {
    const next = withSitePreference(this.get(), request);
    if (request.preference && next[request.preference].length > MAX_SITE_PREFERENCES)
      throw new Error('Site preference limit reached');
    writeTabs(this.filename, JSON.stringify(next));
    return (this.current = next);
  }
}

/** User bookmarks, newest first. Throws when a change could not be written. */
export class BookmarkStore {
  private items: readonly SavedTab[] | null = null;

  constructor(private readonly filename: string) {}

  list(): readonly SavedTab[] {
    if (this.items) return this.items;
    let raw: string;
    try {
      raw = readFileSync(this.filename, 'utf8');
    } catch {
      return (this.items = []); // Nothing saved yet.
    }
    this.items = parseSavedTabs(raw, MAX_BOOKMARKS);
    // Keep a damaged file instead of overwriting it with the next bookmark.
    if (this.items.length === 0 && raw.trim() !== '[]')
      try {
        renameSync(this.filename, `${this.filename}.damaged`);
      } catch (error) {
        logger.warn('Could not keep damaged bookmarks', { reason: sanitizeErrorMessage(error) });
      }
    return this.items;
  }

  toggle(page: SavedTab): readonly SavedTab[] {
    if (this.list().some((item) => item.url === page.url)) return this.remove(page.url);
    if (this.list().length >= MAX_BOOKMARKS) throw new Error('Bookmark limit reached');
    return this.save([{ url: page.url, title: page.title }, ...this.list()]);
  }

  remove(url: string): readonly SavedTab[] {
    return this.save(this.list().filter((item) => item.url !== url));
  }

  private save(next: readonly SavedTab[]): readonly SavedTab[] {
    writeTabs(this.filename, JSON.stringify(next));
    return (this.items = next);
  }
}
