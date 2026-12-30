import { comparisonAsText, type Comparison } from '../../../shared/comparison';
import type { Finding } from './workspace-controller';

/** The table asked for on a map. */
export interface MapComparison {
  options: readonly string[];
  /** As typed; empty when the pages suggested them. */
  criteria: readonly string[];
  status: 'reading' | 'done' | 'failed';
  result: Comparison | null;
  /** Pages that were looked at. */
  pages: number;
}

/** The table as an entry of the notebook; one row of a page is quoted once. */
export function comparisonFinding(
  options: readonly string[],
  result: Comparison,
  maxQuotes: number,
): Finding {
  const passages = result.cells
    .flat()
    .flatMap((cell) => (cell ? [{ sourceId: cell.sourceId, text: cell.text }] : []));
  return {
    title: `Karşılaştırma: ${options.join(' / ')}`,
    text: comparisonAsText(options, result),
    passages: passages
      .filter(
        (item, i) =>
          passages.findIndex((x) => x.sourceId === item.sourceId && x.text === item.text) === i,
      )
      .slice(0, maxQuotes),
  };
}
