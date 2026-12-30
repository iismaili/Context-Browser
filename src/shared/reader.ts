export const READER_THEMES = ['auto', 'light', 'sepia', 'dark'] as const;
export const READER_FONTS = ['serif', 'sans'] as const;
export const MIN_READER_SIZE = 14;
export const MAX_READER_SIZE = 32;
export const READER_SIZE_STEP = 2;

/** How the reading mode looks; kept between sessions. */
export interface ReaderStyle {
  /** Text size in pixels. */
  size: number;
  /** "auto" follows the light or dark mode of the computer. */
  theme: (typeof READER_THEMES)[number];
  font: (typeof READER_FONTS)[number];
}

export const DEFAULT_READER_STYLE: ReaderStyle = { size: 20, theme: 'auto', font: 'serif' };

/** Null for anything but a complete, known style. */
export function parseReaderStyle(value: unknown): ReaderStyle | null {
  if (typeof value !== 'object' || value === null) return null;
  const { size, theme, font, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  const knownTheme = READER_THEMES.find((item) => item === theme);
  const knownFont = READER_FONTS.find((item) => item === font);
  if (!knownTheme || !knownFont || typeof size !== 'number' || !Number.isInteger(size)) return null;
  if (size < MIN_READER_SIZE || size > MAX_READER_SIZE) return null;
  return { size, theme: knownTheme, font: knownFont };
}

/** One step larger (1), smaller (-1), or back to the normal size (0). */
export function resizeReader(style: ReaderStyle, direction: 1 | -1 | 0): ReaderStyle {
  const size = direction ? style.size + direction * READER_SIZE_STEP : DEFAULT_READER_STYLE.size;
  return { ...style, size: Math.max(MIN_READER_SIZE, Math.min(MAX_READER_SIZE, size)) };
}
