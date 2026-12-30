const START_WORDS = 6;
const END_WORDS = 4;
/** The research engine cuts passages here, possibly inside a word. */
const CUT_LENGTH = 235;

const encode = (text: string): string => encodeURIComponent(text).replace(/-/g, '%2D');

/**
 * Address that makes the page scroll to a passage and mark it. A page without that passage opens
 * normally. See https://wicg.github.io/scroll-to-text-fragment/
 */
export function linkToPassage(url: string, passage: string): string {
  // A table row is kept as "name | value | value"; the page has only its cells.
  const row = passage.split(' | ').map((cell) => cell.trim());
  const words = (row.find((cell) => cell.length > 1) ?? '').split(/\s+/).filter(Boolean);
  if (row.length === 1 && passage.length >= CUT_LENGTH) words.pop();
  if (words.length === 0) return url;
  // Pages often shorten a name, so "Bartın Şapşap Köftesi" is also tried as "Şapşap Köftesi".
  const shorter =
    words.length === 3 || words.length === 4 ? `&text=${encode(words.slice(-2).join(' '))}` : '';
  const text =
    words.length <= START_WORDS + END_WORDS
      ? encode(words.join(' '))
      : `${encode(words.slice(0, START_WORDS).join(' '))},${encode(words.slice(-END_WORDS).join(' '))}`;
  try {
    const target = new URL(url);
    target.hash = `${target.hash}${target.hash ? '' : '#'}:~:text=${text}${shorter}`;
    return target.toString();
  } catch {
    return url;
  }
}

/** The page's own address, as it should be shown, saved and bookmarked. */
export function withoutPassage(url: string): string {
  const at = url.indexOf(':~:');
  return at === -1 ? url : url.slice(0, at).replace(/#$/, '');
}
