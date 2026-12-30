import {
  MAX_CRITERIA,
  MAX_OPTIONS,
  MIN_OPTIONS,
  splitNames,
  suggestOptions,
  type Comparison,
  type ComparisonCell,
} from '../../../shared/comparison';
import type { ContextMap } from '../../../shared/context-contracts';
import { MAX_NOTEBOOK_QUOTES } from '../../../shared/notebook';
import { siteOf } from '../../../shared/site-preferences';
import { button, el } from './panel-elements';
import { comparisonFinding, type MapComparison } from './comparison-model';
import type { ContextWorkspaceController, Finding } from './workspace-controller';

const MAX_INPUT = 300;

/** A form for the options and the table made from the pages of the map. */
export function mountComparison(
  map: ContextMap,
  controller: ContextWorkspaceController,
  open: (sourceId: string, passage: string) => void,
  keepButton: (finding: Finding) => HTMLElement[],
) {
  const section = el('section', 'cb-ask cb-compare');
  section.setAttribute('aria-label', 'Karşılaştırma tablosu');
  const form = el('form', 'cb-ask-form');
  const field = (label: string, placeholder: string): HTMLInputElement => {
    const input = el('input', 'cb-map-filter cb-ask-input');
    input.type = 'text';
    input.maxLength = MAX_INPUT;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', label);
    return input;
  };
  const optionsInput = field('Karşılaştırılacak seçenekler', 'Seçenekler: SSD, HDD');
  const criteriaInput = field(
    'Ölçütler, isteğe bağlı',
    'Ölçütler: fiyat, hız (boş bırakabilirsin)',
  );
  optionsInput.value = suggestOptions(map.query).join(', ');
  const start = el('button', 'cb-map-action', 'Karşılaştır');
  start.type = 'submit';
  form.append(optionsInput, criteriaInput, start);
  const status = el('p', 'cb-summary-note');
  status.setAttribute('role', 'status');
  const result = el('div', 'cb-compare-result');
  section.append(form, status, result);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (start.disabled) return;
    const options = splitNames(optionsInput.value);
    const criteria = splitNames(criteriaInput.value);
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
      status.textContent = `Virgülle ayırarak ${MIN_OPTIONS}–${MAX_OPTIONS} seçenek yaz.`;
      optionsInput.focus();
      return;
    }
    if (criteria.length > MAX_CRITERIA) {
      status.textContent = `En çok ${MAX_CRITERIA} ölçüt yazabilirsin.`;
      criteriaInput.focus();
      return;
    }
    void controller.compare(map.id, options, criteria);
  });

  function cellOf(cell: ComparisonCell | null): HTMLTableCellElement {
    const node = el('td');
    const source = cell && map.results.find(({ id }) => id === cell.sourceId);
    if (!cell || !source) {
      const none = el('span', 'cb-compare-none', '—');
      none.title = 'Bakılan sayfalarda bulunamadı';
      none.setAttribute('aria-label', 'Bulunamadı');
      node.append(none);
      return node;
    }
    const page = button(siteOf(source.url), 'cb-compare-source');
    page.title = `${source.title}\n${cell.table ? 'Sayfadaki tablodan' : 'Sayfadaki cümleden'}: “${cell.text}”`;
    page.setAttribute('aria-label', `Kaynak: ${source.title}`);
    page.addEventListener('click', () => open(cell.sourceId, cell.text));
    node.append(el('span', 'cb-compare-value', cell.value), page);
    return node;
  }

  function tableOf(options: readonly string[], found: Comparison): HTMLElement {
    const table = el('table', 'cb-compare-table');
    table.append(el('caption', 'visually-hidden', `Karşılaştırma: ${options.join(', ')}`));
    const head = el('tr');
    for (const name of ['Ölçüt', ...options]) {
      const cell = el('th', '', name);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = el('tbody');
    found.criteria.forEach((name, i) => {
      const row = el('tr');
      const label = el('th', '', name);
      label.scope = 'row';
      row.append(label, ...(found.cells[i] ?? []).map(cellOf));
      body.append(row);
    });
    const top = el('thead');
    top.append(head);
    table.append(top, body);
    const scroll = el('div', 'cb-compare-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Karşılaştırma tablosu, yana kaydırılabilir');
    scroll.append(table);
    return scroll;
  }

  function noteFor({ status: state, result: found, pages }: MapComparison): string {
    if (state === 'reading') return 'Sayfalar okunuyor ve tablo dolduruluyor…';
    if (state === 'failed' || !found)
      return 'Tablo hazırlanamadı. Cevap motorunu denetleyip yeniden dene.';
    if (found.read === 0) return 'Sayfaların hiçbiri açılamadı.';
    if (!found.cells.some((row) => row.some(Boolean)))
      return `Bakılan ${pages} sayfada bu seçenekleri karşılaştıracak bilgi bulunamadı. Ölçüt yazmayı ya da seçenekleri sayfalarda geçtiği gibi yazmayı dene.`;
    return 'Değerler sayfalardan alındı, kaynağından doğrula. “—” bakılan sayfalarda bulunamadı demek.';
  }

  let shown: MapComparison | null = null;
  return {
    section,
    focus: () => (optionsInput.value ? criteriaInput : optionsInput).focus(),
    suggested: optionsInput.value !== '',
    render(comparison: MapComparison | null): void {
      start.disabled = comparison?.status === 'reading';
      if (!comparison || comparison === shown) return;
      if (!shown) {
        // Back on this map: the form shows what the table was made of.
        optionsInput.value = comparison.options.join(', ');
        criteriaInput.value = comparison.criteria.join(', ');
      }
      shown = comparison;
      status.textContent = noteFor(comparison);
      result.replaceChildren();
      const { options, result: found } = comparison;
      if (!found?.cells.some((row) => row.some(Boolean))) return;
      const row = el('div', 'cb-highlight-row');
      row.append(...keepButton(comparisonFinding(options, found, MAX_NOTEBOOK_QUOTES)));
      if (controller.getState().canCopy) {
        const copy = button('Tabloyu kopyala', 'cb-highlight');
        copy.addEventListener('click', () => {
          void controller.copyComparison(map.id).then((done) => {
            status.textContent = done
              ? 'Tablo kopyalandı. Hesap tablosuna yapıştırabilirsin.'
              : 'Tablo kopyalanamadı.';
          });
        });
        row.append(copy);
      }
      result.append(tableOf(options, found), row);
    },
  };
}
