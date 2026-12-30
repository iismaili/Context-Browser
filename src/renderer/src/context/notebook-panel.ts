import {
  CLIPS_TITLE,
  groupNotebook,
  MAX_NOTE_LENGTH,
  MAX_NOTEBOOK_ENTRIES,
  matchesNotebook,
  type NotebookEntry,
} from '../../../shared/notebook';
import type { ContextWorkspaceController } from './workspace-controller';
import { button, confirmButton, date, el } from './panel-elements';

const NOTE_DELAY_MS = 800;
const EMPTY =
  'Defter boş. Haritadaki yanıtların, cevapların ve özetin yanındaki "Deftere ekle" düğmesini kullan ya da bir web sayfasında metin seçip sağ tıkla.';

interface NotebookOptions {
  controller: ContextWorkspaceController;
  onOpenMap: () => void;
}

/** Kept findings by search, each with its pages and the user's own note. */
export function mountNotebookPanel({ controller, onOpenMap }: NotebookOptions) {
  const root = el('section', 'cb-r04-page');
  root.setAttribute('aria-label', 'Araştırma defteri');
  const heading = el('div', 'cb-r04-heading');
  const intro = el('div');
  const status = el('p');
  status.setAttribute('role', 'status');
  intro.append(el('h2', '', 'Araştırma defteri'), status);
  const actions = el('div', 'cb-r04-provider-controls');
  const copy = button('Kopyala');
  const save = button('PDF olarak kaydet');
  const clear = confirmButton('Defteri boşalt', () => void remove(null));
  actions.append(copy, save, clear.node);
  heading.append(intro, actions);
  const filter = el('input', 'cb-map-filter cb-notebook-filter');
  filter.type = 'search';
  filter.placeholder = 'Defterde ara…';
  filter.setAttribute('aria-label', 'Defterde ara');
  const list = el('div', 'cb-notebook-list');
  const none = el('p', 'cb-r04-muted');
  root.append(heading, filter, none, list);

  let entries: readonly NotebookEntry[] = [];
  let drawn: string | null = null;
  let message = '';
  const pending = new Map<string, () => void>();

  const shown = (): NotebookEntry[] => {
    const text = filter.value.trim();
    return text ? entries.filter((entry) => matchesNotebook(entry, text)) : [...entries];
  };
  function say(text: string): void {
    message = text;
    status.textContent =
      text || `${entries.length} / ${MAX_NOTEBOOK_ENTRIES} kayıt · yalnız bu bilgisayarda durur`;
  }
  async function remove(id: string | null): Promise<void> {
    if (id === null) filter.value = '';
    const done = await controller.removeFromNotebook(id);
    say(done ? (id === null ? 'Defter boşaltıldı.' : 'Kayıt silindi.') : 'Kayıt silinemedi.');
  }

  function noteField(entry: NotebookEntry): HTMLElement {
    const field = el('textarea', 'cb-notebook-note');
    field.value = entry.note;
    field.maxLength = MAX_NOTE_LENGTH;
    field.rows = Math.min(8, Math.max(1, entry.note.split('\n').length));
    field.placeholder = 'Notunu yaz…';
    field.setAttribute('aria-label', `Not: ${entry.title || entry.quotes[0]?.text || ''}`);
    let timer: number | undefined;
    let saved = entry.note;
    const store = (): void => {
      window.clearTimeout(timer);
      pending.delete(entry.id);
      const { value } = field;
      if (value === saved) return;
      void controller.setNotebookNote(entry.id, value).then((done) => {
        if (done) saved = value;
        say(done ? 'Not kaydedildi.' : 'Not kaydedilemedi.');
      });
    };
    field.addEventListener('input', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(store, NOTE_DELAY_MS);
      pending.set(entry.id, store);
    });
    field.addEventListener('change', store);
    return field;
  }

  function card(entry: NotebookEntry): HTMLElement {
    const node = el('article', 'cb-notebook-entry');
    if (entry.title) node.append(el('h4', '', entry.title));
    if (entry.text) node.append(el('p', 'cb-summary-text cb-notebook-text', entry.text));
    entry.quotes.forEach((quote, index) => {
      const row = el('div', 'cb-highlight-row');
      const page = button(quote.title, 'cb-highlight cb-highlight-page');
      page.title = `${quote.title}\n${quote.url}`;
      page.addEventListener('click', () => {
        void controller.openNotebookQuote(entry.id, index).then((result) => {
          if (result !== 'opened') say('Sayfa açılamadı.');
        });
      });
      row.append(el('q', 'cb-highlight-quote', quote.text), page);
      node.append(row);
    });
    const footer = el('div', 'cb-notebook-footer');
    footer.append(
      el('span', 'cb-r04-muted', date(entry.createdAt)),
      confirmButton('Sil', () => void remove(entry.id)).node,
    );
    node.append(noteField(entry), footer);
    return node;
  }

  function draw(): void {
    const visible = shown();
    none.hidden = visible.length > 0;
    none.textContent = entries.length === 0 ? EMPTY : 'Eşleşen kayıt yok.';
    filter.hidden = entries.length === 0;
    copy.disabled = save.disabled = visible.length === 0;
    clear.node.disabled = entries.length === 0;
    const key = visible.map(({ id }) => id).join();
    // Typing a note must not replace the field it is typed in.
    if (key === drawn) return;
    for (const store of [...pending.values()]) store();
    drawn = key;
    list.replaceChildren(
      ...groupNotebook(visible).map(({ topic, entries: items }) => {
        const group = el('section', 'cb-notebook-group');
        const head = el('div', 'cb-section-heading');
        head.append(el('h3', '', topic || CLIPS_TITLE));
        const map = topic && controller.getRecentMaps().find(({ query }) => query === topic);
        if (map) {
          const open = button('Haritayı aç');
          open.addEventListener('click', () => {
            if (controller.reopenRecentMap(map.id)) onOpenMap();
          });
          head.append(open);
        }
        group.append(head, ...items.map(card));
        return group;
      }),
    );
  }
  filter.addEventListener('input', draw);
  copy.addEventListener('click', () => {
    void controller
      .copyNotebook(shown())
      .then((done) => say(done ? 'Defter panoya kopyalandı.' : 'Defter kopyalanamadı.'));
  });
  save.addEventListener('click', () => {
    save.disabled = true;
    void controller.saveNotebook(shown()).finally(() => (save.disabled = shown().length === 0));
  });

  function update(): void {
    const next = controller.getState().notebook ?? [];
    if (next === entries && drawn !== null) return;
    const typing =
      document.activeElement instanceof HTMLTextAreaElement &&
      list.contains(document.activeElement);
    const same = next.length === entries.length && next.every(({ id }, i) => id === entries[i]?.id);
    entries = next;
    // A changed note may no longer match the filter; its field stays while it is written in.
    if (!typing || !same) draw();
    say(message);
  }
  return {
    element: root,
    update,
    show(): void {
      drawn = null;
      update();
      draw();
      say('');
      void controller.loadNotebook().then((done) => {
        if (!done) say('Defter açılamadı.');
      });
    },
    destroy(): void {
      for (const store of [...pending.values()]) store();
    },
  };
}
