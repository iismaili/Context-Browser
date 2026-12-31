import type { ContextMap } from '../../../shared/context-contracts';
import { MAX_QUESTION_LENGTH } from '../../../shared/map-question';
import { isInformativeQuote } from '../../../shared/page-answers';
import { isListedSite, siteOf, type SitePreference } from '../../../shared/site-preferences';
import {
  supportingSites,
  answersText,
  overviewText,
  passageOf,
  type TopicAnswer,
} from './answer-model';
import type { MapSummary } from './summary-model';
import { filterNodes, filterSources, MAX_SOURCE_FILTER_LENGTH } from './map-model';
import { mountComparison } from './comparison-view';
import { mountNetwork } from './network-view';
import { MAX_NOTEBOOK_ENTRIES, MAX_NOTEBOOK_QUOTES } from '../../../shared/notebook';
import type {
  ContextWorkspaceController,
  Finding,
  LeftOutPages,
  MapQuestion,
  SourceOpenResult,
  WorkspaceState,
} from './workspace-controller';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function btn(className: string, text: string): HTMLButtonElement {
  const button = el('button', className, text);
  button.type = 'button';
  return button;
}
function opt(value: string, text: string): HTMLOptionElement {
  const option = el('option', '', text);
  option.value = value;
  return option;
}
function messageForOpen(result: SourceOpenResult): string {
  switch (result) {
    case 'opened':
      return 'Kaynak yeni sekmede açıldı.';
    case 'beside':
      return 'Kaynak sağda açıldı.';
    case 'preview':
      return 'Çevrimdışı önizleme: örnek kaynak dışarıya açılmaz.';
    case 'unavailable':
      return 'Kaynak açma bağlantısı hazır değil.';
    case 'invalid':
      return 'Bu kaynak artık geçerli seçim içinde değil.';
    case 'failed':
      return 'Kaynak açılamadı. Tekrar deneyin.';
  }
}

interface MountedMap {
  update(state: WorkspaceState): void;
}

/** UI uses only text nodes and known IDs. Source buttons never carry arbitrary href targets. */
export function mountMapView(
  host: HTMLElement,
  map: ContextMap,
  controller: ContextWorkspaceController,
  compact = false,
): MountedMap {
  if (compact) return mountCompactMap(host, map, controller);

  let graphMode: 'results' | 'contexts' = controller.getState().selectedNodeId
    ? 'contexts'
    : 'results';
  let selectedSourceId: string | null = null;
  let opening = false;
  const header = el('div', 'cb-graph-toolbar');
  const viewControls = el('div', 'cb-graph-switch');
  viewControls.setAttribute('role', 'group');
  viewControls.setAttribute('aria-label', 'Grafik görünümü');
  const resultMode = btn('cb-r04-nav-button', 'Sonuç grafiği');
  const contextMode = btn('cb-r04-nav-button', 'Bağlam grafiği');
  viewControls.append(resultMode, contextMode);

  const filter = el('input', 'cb-map-filter');
  filter.type = 'search';
  filter.maxLength = MAX_SOURCE_FILTER_LENGTH;
  filter.placeholder = 'Sonuçlarda filtrele…';
  filter.setAttribute('aria-label', 'Kaynaklarda filtrele');
  filter.addEventListener('input', () => controller.setSourceFilter(map.id, filter.value));
  const derive = btn('cb-map-action', 'Bu bağlamı araştır');
  derive.hidden = true;
  derive.addEventListener('click', () => {
    const id = controller.getState().selectedNodeId;
    if (id) void controller.derive(map.id, id);
  });
  const allTopics = btn('cb-map-action', '← Tüm konular');
  allTopics.hidden = true;
  allTopics.addEventListener('click', () => controller.selectNode(map.id, null));
  const count = el('span', 'cb-graph-count');
  count.setAttribute('role', 'status');
  const report = btn('cb-map-action', 'Raporu kaydet');
  report.title = 'Konuları, okunan cevapları ve kaynakları tek dosyada kaydet';
  report.hidden = !controller.getState().canSaveReport;
  report.addEventListener('click', () => {
    report.disabled = true;
    void controller.saveReport(map.id).finally(() => (report.disabled = false));
  });
  const readAll = btn('cb-map-action', 'Tüm konuları oku');
  readAll.addEventListener('click', () => void controller.toggleReadAll(map.id));
  const retry = btn('cb-map-action', 'Okunamayanları yeniden dene');
  retry.hidden = true;
  retry.addEventListener('click', () => {
    const id = controller.getState().selectedNodeId;
    if (id) void controller.retryFailedPages(map.id, id);
  });
  const copy = btn('cb-map-action', 'Cevapları kopyala');
  copy.hidden = true;
  copy.addEventListener('click', () => {
    void controller.copyAnswers(map.id).then((done) => {
      openStatus.textContent = done ? 'Cevaplar panoya kopyalandı.' : 'Cevaplar kopyalanamadı.';
    });
  });
  const summarize = btn('cb-map-action', 'Özetle');
  summarize.title = 'Bulunanlardan kaynaklı kısa bir özet yaz';
  summarize.addEventListener('click', () => void controller.summarize(map.id));
  const split = btn('cb-map-action', 'Yan yana');
  split.title = 'Kaynakları grafiğin sağında aç';
  split.addEventListener('click', () => {
    const on = !controller.getState().split;
    void controller.setSplit(on);
    openStatus.textContent = on ? 'Bir kaynağa tıkla, sayfa sağda açılır.' : '';
  });
  header.append(
    viewControls,
    allTopics,
    filter,
    derive,
    retry,
    readAll,
    summarize,
    copy,
    report,
    split,
    count,
  );
  function open(sourceId: string, passage = ''): void {
    void controller.openSource(map.id, sourceId, passage).then((result) => {
      openStatus.textContent = messageForOpen(result);
    });
  }

  /** Buttons that keep a finding, with the finding they stand for. */
  const keepButtons = new Map<HTMLButtonElement, Finding>();
  function showKept(button: HTMLButtonElement, finding: Finding): void {
    const kept = controller.isKept(map, finding);
    button.disabled = kept;
    button.textContent = kept ? '✓ Defterde' : 'Deftere ekle';
  }
  function keepButton(finding: Finding): HTMLButtonElement[] {
    if (!controller.getState().notebook) return [];
    const button = btn('cb-highlight cb-keep', '');
    button.title = 'Kaynağıyla birlikte araştırma defterine kaydet';
    button.addEventListener('click', () => {
      button.disabled = true;
      void controller.keep(map.id, finding).then((done) => {
        showKept(button, finding);
        const full = (controller.getState().notebook?.length ?? 0) >= MAX_NOTEBOOK_ENTRIES;
        openStatus.textContent = done
          ? 'Deftere eklendi. Kontrol merkezi → Defter sayfasında.'
          : full
            ? 'Defter dolu. Yer açmak için eski kayıtları sil.'
            : 'Deftere eklenemedi. Yeniden dene.';
      });
    });
    keepButtons.set(button, finding);
    showKept(button, finding);
    return [button];
  }

  const summaryBox = el('section', 'cb-summary');
  summaryBox.setAttribute('aria-label', 'Araştırma özeti');
  summaryBox.hidden = true;
  let shownSummary: MapSummary | null = null;
  function renderSummary(summary: MapSummary | null): void {
    summaryBox.hidden = !summary;
    if (!summary || summary === shownSummary) return;
    shownSummary = summary;
    const head = el('div', 'cb-summary-head');
    head.append(el('h3', '', 'Özet'));
    if (summary.status !== 'done' || summary.sentences.length === 0) {
      const note = el(
        'p',
        'cb-summary-note',
        summary.status === 'writing'
          ? 'Özet yazılıyor ve kaynaklarla karşılaştırılıyor…'
          : summary.status === 'failed'
            ? 'Özet yazılamadı. Cevap motorunu denetleyip yeniden dene.'
            : 'Kaynaklarla doğrulanabilen bir özet çıkmadı.',
      );
      note.setAttribute('role', 'status');
      summaryBox.replaceChildren(head, note);
    } else {
      head.append(
        el(
          'span',
          'cb-summary-note',
          'Yerel yapay zekâ derledi, bazı cümleler kaynaktan aynen alındı. Numaraya tıkla, yerini gör.',
        ),
        ...keepButton({
          title: 'Özet',
          text: summary.sentences.map(({ text }) => text).join(' '),
          passages: summary.sentences
            .flatMap(({ citations }) => citations)
            .map(({ sourceId, passage }) => ({ sourceId, text: passage }))
            .filter(
              (item, index, all) =>
                all.findIndex((x) => x.sourceId === item.sourceId && x.text === item.text) ===
                index,
            )
            .slice(0, MAX_NOTEBOOK_QUOTES),
        }),
      );
      const text = el('p', 'cb-summary-text');
      for (const sentence of summary.sentences) {
        text.append(sentence.text);
        for (const { number, sourceId, passage } of sentence.citations) {
          const source = map.results.find((item) => item.id === sourceId);
          const cite = btn('cb-cite', String(number));
          cite.title = `${source?.title ?? ''}\n“${passage}”`;
          cite.setAttribute('aria-label', `Kaynak ${number}: ${source?.title ?? ''}`);
          cite.addEventListener('click', () => open(sourceId, passage));
          text.append(cite);
        }
        text.append(' ');
      }
      summaryBox.replaceChildren(head, text);
    }
    if (summary.questions.length > 0 && controller.getState().canResearch) {
      const row = el('div', 'cb-highlight-row');
      row.append(
        el('span', 'cb-highlight-title', 'Sıradaki sorular'),
        ...summary.questions.map((question) => {
          const ask = btn('cb-highlight cb-question', question);
          ask.title = `${question}\nYeni sekmede araştır`;
          ask.addEventListener('click', () => controller.researchQuestion(map.id, question));
          return ask;
        }),
      );
      summaryBox.append(row);
    }
  }

  const askBox = el('section', 'cb-ask');
  askBox.setAttribute('aria-label', 'Haritaya soru sor');
  const askForm = el('form', 'cb-ask-form');
  const askInput = el('input', 'cb-map-filter cb-ask-input');
  askInput.type = 'text';
  askInput.maxLength = MAX_QUESTION_LENGTH;
  askInput.placeholder = 'Bu sayfalara soru sor…';
  askInput.setAttribute('aria-label', 'Haritadaki sayfalara soru sor');
  const askButton = el('button', 'cb-map-action', 'Sor');
  askButton.type = 'submit';
  const compareToggle = btn('cb-highlight', 'Karşılaştırma tablosu');
  compareToggle.title = 'Seçenekleri aynı başlıklar altında yan yana göster';
  askForm.append(askInput, askButton, compareToggle);
  askForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (askButton.disabled || !askInput.value.trim()) return;
    void controller.askMap(map.id, askInput.value);
    askInput.value = '';
  });
  const askList = el('div', 'cb-ask-list');
  askList.setAttribute('role', 'status');
  askBox.append(askForm, askList);
  const comparison = mountComparison(map, controller, open, keepButton);
  const { section: compareBox } = comparison;
  // A search like "SSD ile HDD farkı" already names the options.
  let compareOpen = comparison.suggested || controller.getState().comparison !== null;
  compareToggle.addEventListener('click', () => {
    compareOpen = !compareOpen;
    renderComparison(controller.getState());
    if (compareOpen) comparison.focus();
  });
  function renderComparison(state: WorkspaceState): void {
    compareToggle.hidden = !state.canCompare;
    compareToggle.setAttribute('aria-expanded', String(compareOpen));
    compareBox.hidden = !state.canCompare || !compareOpen;
    comparison.render(state.comparison);
  }
  let shownQuestions: readonly MapQuestion[] | null = null;
  function questionNote({ status, answer, pages }: MapQuestion): string {
    if (status === 'reading') return 'Sayfalar okunuyor ve yanıt aranıyor…';
    if (status === 'failed' || !answer)
      return 'Yanıt alınamadı. Cevap motorunu denetleyip yeniden dene.';
    if (answer.answer) return '';
    const looked =
      answer.read > 0
        ? `Bakılan ${pages} sayfada doğrulanabilen bir yanıt bulunamadı.`
        : 'Sayfaların hiçbiri açılamadı.';
    return answer.passages.length > 0 ? `${looked} En yakın bölümler:` : looked;
  }
  /** Each question with its answer; the passages below open the page at that place. */
  function renderQuestions(questions: readonly MapQuestion[]): void {
    askButton.disabled = questions.some(({ status }) => status === 'reading');
    if (questions === shownQuestions) return;
    shownQuestions = questions;
    askList.replaceChildren(
      ...questions.map((item) => {
        const entry = el('div', 'cb-ask-entry');
        entry.append(el('strong', '', item.question));
        const { answer } = item;
        if (answer?.answer) entry.append(el('p', 'cb-summary-text', answer.answer));
        const note = questionNote(item);
        if (note) entry.append(el('p', 'cb-summary-note', note));
        for (const { sourceId, text } of answer?.passages ?? []) {
          const source = map.results.find(({ id }) => id === sourceId);
          if (!source) continue;
          const row = el('div', 'cb-highlight-row');
          const page = btn('cb-highlight cb-highlight-page', source.title);
          page.title = `${source.title}\n${source.url}`;
          page.addEventListener('click', () => open(sourceId, text));
          row.append(el('q', 'cb-highlight-quote', text), page);
          entry.append(row);
        }
        if (answer?.answer)
          entry.append(
            ...keepButton({
              title: item.question,
              text: answer.answer,
              passages: answer.passages,
            }),
          );
        if (item.status === 'failed') {
          const again = btn('cb-highlight', 'Yeniden sor');
          again.addEventListener('click', () => void controller.askMap(map.id, item.question));
          entry.append(again);
        }
        return entry;
      }),
    );
  }

  const leftOutBox = el('div', 'cb-highlights cb-left-out');
  leftOutBox.setAttribute('role', 'group');
  leftOutBox.setAttribute('aria-label', 'Alakasız sayfalar');
  leftOutBox.hidden = true;
  let listLeftOut = false;
  let shownLeftOut = '';
  /** Results about another subject: how many there are, which ones, and the way back. */
  function renderLeftOut(leftOut: LeftOutPages | null): void {
    leftOutBox.hidden = !leftOut || leftOut.checking;
    const key = JSON.stringify([listLeftOut, leftOut?.checking, leftOut?.pages.map((p) => p.id)]);
    if (!leftOut || key === shownLeftOut) return;
    shownLeftOut = key;
    const focused = leftOutBox.contains(document.activeElement);
    const row = el('div', 'cb-highlight-row');
    const said = el(
      'span',
      'cb-highlight-title',
      leftOut.checking
        ? 'Alakasız sayfalar ayıklanıyor…'
        : `${leftOut.pages.length} alakasız sayfa gizlendi`,
    );
    said.setAttribute('role', 'status');
    row.append(said);
    leftOutBox.replaceChildren(row);
    if (leftOut.checking) return;
    const list = btn('cb-highlight', listLeftOut ? 'Listeyi kapat' : 'Göster');
    list.setAttribute('aria-expanded', String(listLeftOut));
    list.addEventListener('click', () => {
      listLeftOut = !listLeftOut;
      renderLeftOut(controller.getState().leftOut);
    });
    const all = btn('cb-highlight', 'Hepsini geri getir');
    all.addEventListener('click', () =>
      controller.restorePages(
        map.id,
        leftOut.pages.map(({ id }) => id),
      ),
    );
    row.append(list, all);
    if (listLeftOut) {
      const pages = el('div', 'cb-left-out-pages');
      pages.append(
        ...leftOut.pages.map((source) => {
          const item = el('div', 'cb-highlight-row');
          const page = btn('cb-highlight cb-highlight-page', source.title);
          page.title = `${source.title}\n${source.url}`;
          page.addEventListener('click', () => open(source.id));
          const back = btn('cb-highlight', 'Geri getir');
          back.setAttribute('aria-label', `Geri getir: ${source.title}`);
          back.addEventListener('click', () => controller.restorePages(map.id, [source.id]));
          item.append(page, back);
          return item;
        }),
      );
      leftOutBox.append(pages);
    }
    if (focused) list.focus();
  }

  const siteBar = el('div', 'cb-site-bar');
  siteBar.setAttribute('role', 'group');
  siteBar.setAttribute('aria-label', 'Site tercihi');
  siteBar.hidden = true;
  function closeSiteBar(): void {
    siteBar.hidden = true;
    graphHost.querySelector<SVGElement>('.cb-network-query')?.focus();
  }
  function showSiteBar(sourceId: string): void {
    const source = graph.results.find((item) => item.id === sourceId);
    const host = source ? siteOf(source.url) : '';
    if (!host) return;
    const { sites } = controller.getState();
    const choose = (preference: SitePreference | null) => {
      void controller.setSite({ host, preference }).then((done) => {
        const undo = btn('cb-highlight', 'Geri al');
        undo.addEventListener('click', () => choose(null));
        const close = btn('cb-highlight', 'Tamam');
        close.addEventListener('click', closeSiteBar);
        const said = !done
          ? 'Tercih kaydedilemedi.'
          : preference === 'blocked'
            ? `${host} artık gösterilmeyecek.`
            : preference === 'preferred'
              ? `${host} sonraki aramalarda öne alınacak.`
              : `${host} için tercih kaldırıldı.`;
        const text = el('span', '', said);
        text.setAttribute('role', 'status');
        siteBar.replaceChildren(text, ...(done && preference ? [undo] : []), close);
        close.focus();
      });
    };
    const choice = (text: string, preference: SitePreference | null) => {
      const button = btn('cb-highlight', text);
      button.addEventListener('click', () => choose(preference));
      return button;
    };
    const close = btn('cb-highlight', 'Vazgeç');
    close.addEventListener('click', closeSiteBar);
    const preferred = isListedSite(source!.url, sites.preferred);
    siteBar.replaceChildren(
      el('strong', '', host),
      choice('Bu siteyi gösterme', 'blocked'),
      preferred ? choice('Öne almayı bırak', null) : choice('Öne al', 'preferred'),
      close,
    );
    siteBar.hidden = false;
    siteBar.querySelector('button')?.focus();
  }
  siteBar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSiteBar();
  });
  const highlights = el('div', 'cb-highlights');
  highlights.setAttribute('role', 'group');
  highlights.setAttribute('aria-label', 'Öne çıkan cevaplar');
  highlights.hidden = true;
  let openAnswer: string | null = null;
  let shownHighlights = '';
  function renderHighlights(items: readonly TopicAnswer[], visible: boolean): void {
    highlights.hidden = !visible || items.length === 0;
    const key = JSON.stringify([
      openAnswer,
      items.map((item) => [item.id, item.sourceIds, item.proof?.url]),
    ]);
    if (highlights.hidden || key === shownHighlights) return;
    shownHighlights = key;
    const focused = highlights.contains(document.activeElement) ? openAnswer : null;
    const chips = items.map((item) => {
      const chip = btn('cb-highlight', `${item.label} · ${supportingSites(map, item).length}`);
      chip.title = `${supportingSites(map, item).length} sitede geçiyor`;
      chip.setAttribute('aria-expanded', String(item.id === openAnswer));
      chip.addEventListener('click', () => {
        openAnswer = item.id === openAnswer ? null : item.id;
        renderHighlights(items, true);
        chipOf.get(item.id)?.focus();
      });
      chipOf.set(item.id, chip);
      return chip;
    });
    const row = el('div', 'cb-highlight-row');
    row.append(el('span', 'cb-highlight-title', 'Birden fazla sitede geçenler'), ...chips);
    const picked = items.find((item) => item.id === openAnswer);
    highlights.replaceChildren(row);
    if (picked) {
      const about = el('div', 'cb-highlight-row');
      if (isInformativeQuote(picked.label, picked.quote))
        about.append(el('q', 'cb-highlight-quote', picked.quote));
      if (controller.getState().canResearch) {
        const research = btn('cb-highlight', 'Yeni sekmede araştır');
        research.title = `${picked.label} için yeni bir arama başlat`;
        research.addEventListener('click', () => controller.researchAnswer(map.id, picked.label));
        about.append(research);
      }
      about.append(
        ...keepButton({
          title: picked.label,
          text: '',
          passages: picked.sourceIds
            .slice(0, MAX_NOTEBOOK_QUOTES)
            .map((sourceId) => ({ sourceId, text: passageOf(picked, sourceId) })),
        }),
      );
      if (about.childElementCount > 0) highlights.append(about);
      const pages = el('div', 'cb-highlight-row');
      pages.append(
        el('span', 'cb-highlight-title', 'Geçtiği sayfalar'),
        ...picked.sourceIds.flatMap((id) => {
          const source = map.results.find((item) => item.id === id);
          if (!source) return [];
          const page = btn('cb-highlight cb-highlight-page', source.title);
          const passage = passageOf(picked, id);
          page.title = `${source.title}\n${source.url}\n“${passage}”`;
          page.addEventListener('click', () => open(id, passage));
          return [page];
        }),
      );
      if (picked.proof) {
        const proof = el(
          'div',
          'cb-highlight-quote',
          picked.proof.url + ' — “' + picked.proof.quote + '”',
        );
        pages.append(proof);
      }
      highlights.append(pages);
    }
    if (focused) chipOf.get(focused)?.focus();
  }
  const chipOf = new Map<string, HTMLButtonElement>();
  const pointsBox = el('div', 'cb-highlights');
  pointsBox.setAttribute('role', 'group');
  pointsBox.setAttribute('aria-label', 'Soruyu yanıtlayan cümleler');
  pointsBox.hidden = true;
  let shownPoints = '';
  /** Sentences of the opened topic that answer the question itself, each with its page. */
  function renderPoints(points: Record<string, string[]> | null, blocked: readonly string[]): void {
    const rows = map.results
      .filter(({ url }) => !isListedSite(url, blocked))
      .flatMap((source) =>
        (points?.[source.id] ?? []).slice(0, 2).map((text) => ({ source, text })),
      )
      .slice(0, 6);
    pointsBox.hidden = rows.length === 0;
    const key = JSON.stringify(rows.map(({ source, text }) => [source.id, text]));
    if (key === shownPoints) return;
    shownPoints = key;
    pointsBox.replaceChildren(
      ...rows.map(({ source, text }) => {
        const row = el('div', 'cb-highlight-row');
        const page = btn('cb-highlight cb-highlight-page', source.title);
        page.title = `${source.title}\n${source.url}`;
        page.addEventListener('click', () => open(source.id, text));
        row.append(
          el('q', 'cb-highlight-quote', text),
          page,
          ...keepButton({ title: '', text: '', passages: [{ sourceId: source.id, text }] }),
        );
        return row;
      }),
    );
  }
  const graphHost = el('div', 'cb-graph-host');
  // Keep the live indicator mounted across graph rebuilds and expanded mode.
  const activity = el('div', 'cb-research-activity');
  activity.setAttribute('role', 'status');
  activity.setAttribute('aria-atomic', 'true');
  const dial = el('span', 'cb-research-dial');
  dial.setAttribute('aria-hidden', 'true');
  const action = el('strong');
  const info = el('span', 'cb-research-info');
  activity.append(dial, action, info);
  const more = btn('cb-map-action', '');
  let second = false;
  more.addEventListener('click', () => {
    second = !second;
    mountGraph();
  });
  count.after(more);
  count.before(activity);
  const toggle = btn('cb-map-action', 'Yanıtlar');
  let useAnswers = false;
  toggle.addEventListener('click', () => {
    useAnswers = !useAnswers;
    mountGraph();
  });
  allTopics.after(toggle);
  let graph = map;
  let shownBranch: WorkspaceState['branch'];
  let overviewKey = '';
  function previewKey(state: WorkspaceState) {
    if (state.branch)
      return JSON.stringify([
        state.sourceFilter,
        state.sites.blocked,
        state.leftOut?.pages.map((p) => p.id),
      ]);
    return graphMode === 'contexts' && !state.selectedNodeId
      ? JSON.stringify([state.leftOut?.pages.map((p) => p.id), !!state.sourceFilter])
      : '';
  }
  const openStatus = el('p', 'cb-map-open-status');
  openStatus.setAttribute('role', 'status');
  const contextDetail = el('p', 'cb-graph-context-detail');
  contextDetail.setAttribute('role', 'status');
  contextDetail.hidden = true;
  const footer = el('div', 'cb-graph-footer');
  footer.append(
    el('span', 'cb-graph-legend', '● Kaynak · Tıkla: aç · Sağ tıkla: site tercihi'),
    openStatus,
  );
  host.replaceChildren(
    header,
    askBox,
    compareBox,
    contextDetail,
    summaryBox,
    highlights,
    pointsBox,
    leftOutBox,
    siteBar,
    graphHost,
    footer,
  );

  function setLarge(on: boolean): void {
    host.dataset['large'] = String(on);
    if (on) graphHost.prepend(activity);
    else count.before(activity);
    const button = graphHost.querySelector('.cb-network-large');
    if (button) button.textContent = on ? 'Küçült' : 'Büyüt';
    if (on) document.addEventListener('keydown', leaveLarge, true);
    else document.removeEventListener('keydown', leaveLarge, true);
  }
  function leaveLarge(event: KeyboardEvent): void {
    // Another map took this place while the graph was large.
    if (!graphHost.isConnected) {
      document.removeEventListener('keydown', leaveLarge, true);
      return;
    }
    if (event.key !== 'Escape' || !graphHost.checkVisibility()) return;
    event.preventDefault();
    event.stopPropagation();
    setLarge(false);
  }
  host.dataset['large'] = 'false';
  let network: ReturnType<typeof mountNetwork>;
  let shownAnswers: readonly TopicAnswer[] | null = null;
  function answersToShow(state: WorkspaceState): readonly TopicAnswer[] | null {
    const answers =
      graphMode === 'contexts' && state.selectedNodeId ? state.answers?.answers : null;
    return answers?.length ? answers : null;
  }
  function refresh(state: WorkspaceState) {
    // The graph is redrawn only when the opened topic or its answers change.
    if (state.branch !== shownBranch || overviewKey !== previewKey(state)) {
      second = false;
      mountGraph();
      return;
    }
    const nextAnswers = answersToShow(state);
    // A failed lookup changes progress only. Preserve zoom, position and keyboard focus.
    if (
      nextAnswers !== shownAnswers &&
      !(
        nextAnswers &&
        shownAnswers &&
        nextAnswers.length === shownAnswers.length &&
        nextAnswers.every(
          (a, i) =>
            a.id === shownAnswers?.[i]?.id &&
            a.proof === shownAnswers[i]?.proof &&
            a.sourceIds === shownAnswers[i]?.sourceIds,
        )
      )
    ) {
      mountGraph();
      return;
    }
    const off = new Set(state.leftOut?.pages.map(({ id }) => id));
    const contexts = filterNodes(map, state.nodeFilter).filter(
      (item) => item.id === state.selectedNodeId || !item.resultIds.every((id) => off.has(id)),
    );
    const expanded = shownBranch && !useAnswers;
    const visible = filterSources(
      graph,
      expanded ? null : state.selectedNodeId,
      state.sourceFilter,
    ).filter(({ id, url }) => !off.has(id) && !isListedSite(url, state.sites.blocked));
    renderLeftOut(expanded ? null : state.leftOut);
    askBox.hidden = !state.canAsk;
    renderComparison(state);
    renderQuestions(state.questions);
    if (filter.value !== state.sourceFilter) filter.value = state.sourceFilter;
    toggle.hidden = !shownBranch || !shownAnswers;
    toggle.textContent = useAnswers ? 'Siteler' : 'Yanıtlar';
    count.textContent = expanded
      ? `${visible.length} farklı site`
      : !state.selectedNodeId && overviewKey && !state.sourceFilter
        ? `${graph.nodes.reduce((n, g) => n + g.resultIds.length, 0)} öne çıkan`
        : `${visible.length} / ${map.results.length} sonuç`;
    const node = map.nodes.find((n) => n.id === state.selectedNodeId);
    derive.hidden = graphMode !== 'contexts' || !node;
    derive.disabled = !state.canDerive || !node;
    const all = state.readAll;
    const detail = expanded
      ? shownBranch?.status === 'error'
        ? 'Yeni kaynaklara ulaşılamadı. Dalı tekrar açarak deneyebilirsin.'
        : ''
      : node
        ? answersText(node, state.answers, map)
        : all
          ? overviewText(all)
          : '';
    renderSummary(graphMode === 'contexts' && !node ? state.summary : null);
    summarize.hidden = graphMode !== 'contexts' || Boolean(node) || !state.canSummarize;
    summarize.textContent = state.canSummarize === 'again' ? 'Özeti yenile' : 'Özetle';
    split.hidden = !state.canSplit;
    split.setAttribute('aria-pressed', String(state.split));
    renderHighlights(
      node
        ? (state.answers?.answers ?? []).filter((a) => supportingSites(map, a).length > 1)
        : state.highlights,
      graphMode === 'contexts',
    );
    renderPoints(
      graphMode === 'contexts' && node ? (state.answers?.points ?? null) : null,
      state.sites.blocked,
    );
    const reading = state.answers?.status === 'reading' ? state.answers : null;
    const check = reading?.checking;
    const filtering = state.leftOut?.checking;
    const searching = shownBranch?.status === 'loading';
    const task = searching
      ? 'Siteler aranıyor'
      : filtering
        ? 'Kaynaklar inceleniyor'
        : check
          ? 'Adaylar doğrulanıyor'
          : reading
            ? 'Sayfalar okunuyor'
            : all?.running
              ? 'Konular araştırılıyor'
              : state.summary?.status === 'writing'
                ? 'Özet hazırlanıyor'
                : '';
    const countDone = check?.done ?? reading?.read ?? all?.done;
    const total = check?.total ?? reading?.total ?? all?.total;
    const measured =
      !searching && !filtering && (reading || all?.running) && total && countDone !== undefined;
    activity.hidden = !task;
    graphHost.dataset['busy'] = String(Boolean(task));
    if (task) {
      action.textContent = task;
      const label = searching
        ? (node?.label ?? '')
        : filtering
          ? ''
          : check?.label || node?.label || map.query;
      info.textContent = measured ? `${countDone}/${total} · ${label}` : label;
      info.title = label;
    }
    contextDetail.hidden = graphMode !== 'contexts' || !detail;
    contextDetail.textContent = detail;
    readAll.hidden =
      graphMode !== 'contexts' || Boolean(node) || !all || (!all.running && all.done === all.total);
    readAll.textContent = all?.running ? 'Okumayı durdur' : 'Tüm konuları oku';
    const failed = state.answers?.status === 'done' ? state.answers.failed : [];
    retry.hidden = graphMode !== 'contexts' || !node || failed.length === 0;
    retry.title = map.results
      .filter((source) => failed.includes(source.id))
      .map((source) => source.title)
      .join('\n');
    copy.hidden = graphMode !== 'contexts' || !state.canCopyAnswers;
    allTopics.hidden = graphMode !== 'contexts' || !node;
    for (const [button, finding] of keepButtons)
      if (host.contains(button)) showKept(button, finding);
      else keepButtons.delete(button);
    network.update({
      nodeIds: new Set(contexts.map((n) => n.id)),
      sourceIds: new Set(visible.map((s) => s.id)),
      selectedNodeId: expanded ? null : state.selectedNodeId,
      selectedSourceId,
    });
  }
  function mountGraph() {
    resultMode.setAttribute('aria-pressed', String(graphMode === 'results'));
    contextMode.setAttribute('aria-pressed', String(graphMode === 'contexts'));
    const state = controller.getState();
    shownAnswers = answersToShow(state);
    const node = map.nodes.find((item) => item.id === state.selectedNodeId);
    shownBranch = state.branch;
    if (!shownBranch || !shownAnswers) useAnswers = false;
    overviewKey = previewKey(state);
    graph = map;
    more.hidden = true;
    if (!shownBranch) second = false;
    if (shownBranch && node && !useAnswers) {
      const results = filterSources(
        { ...map, results: shownBranch.sources },
        null,
        state.sourceFilter,
      ).filter(
        (s) =>
          !isListedSite(s.url, state.sites.blocked) &&
          !state.leftOut?.pages.some((p) => p.id === s.id),
      );
      more.hidden = results.length <= 20;
      if (more.hidden) second = false;
      more.textContent = second ? '← İlk 20' : 'Diğer ' + (results.length - 20) + ' →';
      graph = {
        ...map,
        query: map.query + ' · ' + node.label,
        results: second ? results.slice(20) : results.slice(0, 20),
      };
    } else if (!node && overviewKey && !state.sourceFilter) {
      const hidden = new Set(state.leftOut?.pages.map((p) => p.id));
      graph = {
        ...map,
        nodes: map.nodes
          .map((n) => {
            const sites = new Map<string, string>();
            for (const s of filterSources(map, n.id, '')) {
              const site = siteOf(s.url);
              if (
                !hidden.has(s.id) &&
                !sites.has(site) &&
                !isListedSite(s.url, state.sites.blocked)
              )
                sites.set(site, s.id);
            }
            return { ...n, resultIds: [...sites.values()].slice(0, 3) };
          })
          .filter((n) => n.resultIds.length),
      };
    }
    network = mountNetwork(graph, {
      ...(node && shownAnswers && (!shownBranch || useAnswers)
        ? { focus: { node, answers: shownAnswers } }
        : {}),
      resultsOnly: graphMode === 'results' || !!(shownBranch && !useAnswers),
      large: {
        isOn: () => host.dataset['large'] === 'true',
        toggle: () => setLarge(host.dataset['large'] !== 'true'),
      },
      ...(state.canSaveImage
        ? {
            saveImage: async (png: Uint8Array | null) => {
              if (png) await controller.saveImage(map.id, png);
              else openStatus.textContent = 'Grafik resme dönüştürülemedi.';
            },
          }
        : {}),
      selectContext(id) {
        selectedSourceId = null;
        controller.selectNode(map.id, id);
        if (id) void controller.expandBranch(map.id, id);
        refresh(controller.getState());
      },
      ...(state.canSetSites ? { aboutSource: showSiteBar } : {}),
      selectSource(id, answer) {
        if (opening) return;
        selectedSourceId = id;
        refresh(controller.getState());
        opening = true;
        openStatus.textContent = 'Kaynak açılıyor…';
        void controller
          .openSource(map.id, id, answer ? passageOf(answer, id) : '')
          .then((result) => {
            openStatus.textContent = messageForOpen(result);
          })
          .finally(() => {
            opening = false;
          });
      },
    });
    const previousKeys = new Set(
      [...graphHost.querySelectorAll('.cb-network-answer,.cb-network-source')].map((el) =>
        el.getAttribute('data-key'),
      ),
    );
    graphHost.querySelector('.cb-network')?.remove();
    graphHost.append(network.element);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let delay = 0;
      for (const item of graphHost.querySelectorAll(
        shownBranch && !useAnswers ? '.cb-network-source' : '.cb-network-answer',
      )) {
        if (shownBranch?.status === 'loading' || previousKeys.has(item.getAttribute('data-key')))
          continue;
        item.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay, fill: 'backwards' });
        delay += shownBranch ? 18 : 35;
      }
    }
    refresh(state);
  }
  resultMode.addEventListener('click', () => {
    if (graphMode === 'results') return;
    graphMode = 'results';
    controller.selectNode(map.id, null);
    mountGraph();
  });
  contextMode.addEventListener('click', () => {
    if (graphMode === 'contexts') return;
    graphMode = 'contexts';
    mountGraph();
  });
  mountGraph();
  return { update: refresh };
}

/** Real Electron chrome retains the same interaction model, without conflicting with WebContentsView. */
function mountCompactMap(
  host: HTMLElement,
  map: ContextMap,
  controller: ContextWorkspaceController,
): MountedMap {
  const row = el('div', 'cb-compact-map');
  const nodeSelect = el('select', 'cb-map-select');
  nodeSelect.setAttribute('aria-label', 'Bağlam seç');
  nodeSelect.append(opt('', 'Tüm bağlamlar'), ...map.nodes.map((node) => opt(node.id, node.label)));
  nodeSelect.addEventListener('change', () =>
    controller.selectNode(map.id, nodeSelect.value || null),
  );
  const derive = btn('cb-map-action', 'Alt arama');
  derive.addEventListener('click', () => {
    if (nodeSelect.value) void controller.derive(map.id, nodeSelect.value);
  });
  const sourceSelect = el('select', 'cb-map-select');
  sourceSelect.setAttribute('aria-label', 'Kaynak seç');
  const open = btn('cb-map-action', 'Aç');
  open.setAttribute('aria-label', 'Seçili kaynağı yeni sekmede aç');
  const status = el('span', 'cb-map-open-status');
  status.setAttribute('role', 'status');
  let opening = false;
  let lastNode: string | null | undefined;
  let lastFilter: string | undefined;
  let lastOff: string | undefined;
  open.addEventListener('click', () => {
    if (!sourceSelect.value || opening) return;
    opening = true;
    open.disabled = true;
    void controller.openSource(map.id, sourceSelect.value).then((result) => {
      status.textContent = messageForOpen(result);
      opening = false;
      open.disabled = !controller.getState().canOpenSource || !sourceSelect.value;
    });
  });
  row.append(nodeSelect, derive, sourceSelect, open, status);
  host.replaceChildren(row);
  return {
    update(state) {
      nodeSelect.value = state.selectedNodeId ?? '';
      derive.disabled = !state.selectedNodeId || !state.canDerive;
      const off = (state.leftOut?.pages ?? []).map(({ id }) => id);
      if (
        lastNode !== state.selectedNodeId ||
        lastFilter !== state.sourceFilter ||
        lastOff !== off.join()
      ) {
        lastOff = off.join();
        lastNode = state.selectedNodeId;
        lastFilter = state.sourceFilter;
        status.textContent = '';
        sourceSelect.replaceChildren(
          ...filterSources(map, state.selectedNodeId, state.sourceFilter)
            .filter(({ id }) => !off.includes(id))
            .map((source) => opt(source.id, source.title)),
        );
      }
      open.disabled = opening || !state.canOpenSource || !sourceSelect.value;
    },
  };
}
