import type {
  CacheStatsSnapshot,
  ConnectionTestResult,
  ContextMap,
} from '../../../shared/context-contracts';
import type { AnswersState } from '../../../shared/page-answers';
import type { SetSiteRequest, SitePreferences } from '../../../shared/site-preferences';
import type { ServiceId, ServiceState, ServiceStatus } from '../../../shared/local-services';
import type { ContextClient } from './context-client';
import type { ContextWorkspaceController } from './workspace-controller';
import { button, confirmButton, date, el } from './panel-elements';
import {
  CrossLinkPager,
  formatSimilarity,
  isValidCacheSnapshot,
  matchesHistory,
  ProviderProbe,
  PROVIDERS,
  type CrossLinkState,
  type ProbeState,
} from './research-utilities';

function option(value: string, text: string): HTMLOptionElement {
  const node = el('option', '', text);
  node.value = value;
  return node;
}
const number = (value: number) => new Intl.NumberFormat('tr-TR').format(value);
const utc = (value: string) =>
  new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(value)) + ' UTC';

interface HistoryOptions {
  client: ContextClient;
  controller: ContextWorkspaceController;
  crossLinksAvailable: boolean;
  onOpenMap(): void;
}
export function mountHistoryPanel(opts: HistoryOptions) {
  const root = el('section', 'cb-r04-page');
  root.setAttribute('aria-label', 'Araştırma geçmişi');
  const heading = el('div', 'cb-r04-heading');
  const intro = el('div');
  const historyStatus = el(
    'p',
    '',
    opts.client.listHistory ? 'Kalıcı geçmiş yükleniyor…' : 'Bu oturumda açılan haritalar.',
  );
  historyStatus.setAttribute('role', 'status');
  intro.append(el('h2', '', 'Araştırma geçmişi'), historyStatus);
  let disposed = false;
  let loadingHistory = false;
  async function loadHistory() {
    if (loadingHistory || !opts.client.listHistory) return;
    loadingHistory = true;
    const result = await opts.controller.loadHistory();
    loadingHistory = false;
    if (disposed) return;
    historyStatus.textContent =
      result === 'loaded'
        ? 'Yerel SQLite · son 40 araştırma'
        : 'Kalıcı kayıt kullanılamıyor; oturum geçmişi gösteriliyor.';
    sync();
  }
  const refreshHistory = button('Geçmişi yenile');
  const clearHistory = confirmButton('Tüm geçmişi sil', () => void remove(null));
  const headingActions = el('div', 'cb-r04-provider-controls');
  headingActions.append(refreshHistory);
  if (opts.client.deleteHistory) headingActions.append(clearHistory.node);
  heading.append(intro, headingActions);
  async function remove(mapId: string | null) {
    root.inert = true;
    const result = await opts.controller.deleteHistory(mapId);
    root.inert = false;
    if (disposed || !result) return;
    sync();
    historyStatus.textContent = !result.ok
      ? result.error.message
      : (mapId === null ? 'Tüm geçmiş silindi.' : 'Araştırma silindi.') +
        (opts.controller.getState().notebook?.length ? ' Deftere eklediklerin duruyor.' : '') +
        (result.data.answersDeleted
          ? ''
          : ' Okunan sayfa cevapları silinemedi: araştırma motoru kapalı.');
  }
  const grid = el('div', 'cb-r04-history-grid');
  const history = el('section', 'cb-r04-panel');
  const count = el('span', 'cb-section-count', '0');
  const historyHead = el('div', 'cb-section-heading');
  historyHead.append(el('h3', '', 'Son araştırmalar'), count);
  const historyList = el('div', 'cb-r04-history-list');
  const noHistory = el(
    'p',
    'cb-r04-muted',
    'Henüz araştırma yok. Arama yaptığında burada görünecek.',
  );
  const filter = el('input', 'cb-map-filter cb-r04-history-filter');
  filter.type = 'search';
  filter.placeholder = 'Geçmişte ara…';
  filter.setAttribute('aria-label', 'Geçmişte ara');
  const noMatch = el('p', 'cb-r04-muted', 'Eşleşen araştırma yok.');
  noMatch.setAttribute('role', 'status');
  history.append(historyHead, filter, noHistory, noMatch, historyList);
  function applyFilter() {
    const text = filter.value.trim();
    let shown = 0;
    // Rows are drawn in the order of the maps.
    maps.forEach((map, index) => {
      const visible = matchesHistory(map, text);
      if (visible) shown += 1;
      const row = historyList.children[index];
      if (row instanceof HTMLElement) row.hidden = !visible;
    });
    filter.hidden = maps.length === 0;
    noMatch.hidden = maps.length === 0 || shown > 0;
    count.textContent = text ? `${number(shown)} / ${number(maps.length)}` : number(maps.length);
  }
  filter.addEventListener('input', applyFilter);
  const links = el('section', 'cb-r04-panel');
  const linksHead = el('div', 'cb-section-heading');
  const refresh = button('Bağlantıları yenile');
  linksHead.append(el('h3', '', 'Çapraz bağlantılar'), refresh);
  const description = el(
    'p',
    'cb-r04-muted',
    'Farklı haritalarda en az %75 benzerlik taşıyan kavramlar.',
  );
  const mapHeading = el('div', 'cb-r04-selected-map');
  const selectedQuery = el('h4', '', 'Harita seç');
  const openMap = button('Haritayı aç', 'cb-r04-button cb-r04-primary');
  mapHeading.append(selectedQuery, openMap);
  const status = el('p', 'cb-r04-status');
  status.setAttribute('role', 'status');
  const linkList = el('div', 'cb-r04-links');
  const controls = el('div', 'cb-r04-pagination');
  const prev = button('Önceki');
  const pageNumber = el('span', 'cb-r04-page-number', '—');
  const next = button('Sonraki');
  controls.append(prev, pageNumber, next);
  links.append(linksHead, description, mapHeading, status, linkList, controls);
  grid.append(history, links);
  root.append(heading, grid);
  let maps: readonly ContextMap[] = [];
  let selectedId: string | null = null;
  let signature = '';
  const pager = new CrossLinkPager(opts.client, renderLinks);

  function canOpen(): boolean {
    const state = opts.controller.getState();
    return Boolean(state.tabId) && !['loading', 'cancelling'].includes(state.search.status);
  }
  function open(id: string, nodeId?: string) {
    if (opts.controller.reopenRecentMap(id, nodeId)) opts.onOpenMap();
  }
  function renderLinks(state: CrossLinkState) {
    const sourceMap = maps.find((map) => map.id === selectedId);
    selectedQuery.textContent = sourceMap?.query ?? 'Harita seç';
    openMap.disabled = !sourceMap || !canOpen();
    refresh.disabled = !sourceMap || !opts.crossLinksAvailable || state.status === 'loading';
    prev.disabled = !state.canPrevious;
    next.disabled = !state.canNext;
    pageNumber.textContent = state.pageNumber ? `Sayfa ${state.pageNumber}` : '—';
    linkList.setAttribute('aria-busy', String(state.status === 'loading'));
    status.dataset['state'] = state.status;
    status.textContent = !sourceMap
      ? 'Önce bir araştırma seç.'
      : !opts.crossLinksAvailable
        ? 'Çapraz bağlantı köprüsü henüz bağlanmadı.'
        : state.status === 'loading'
          ? 'Bağlantılar getiriliyor…'
          : state.status === 'error'
            ? (state.error ?? 'Bağlantılar getirilemedi.')
            : state.status === 'idle'
              ? 'Bağlantıları getir.'
              : state.limitReached
                ? 'Oturum sayfa sınırına ulaşıldı.'
                : state.page?.items.length
                  ? `${state.page.items.length} bağlantı · motorun benzerlik skoru`
                  : 'Bu harita için çapraz bağlantı bulunamadı.';
    linkList.replaceChildren();
    for (const item of state.page?.items ?? []) {
      const target = maps.find((map) => map.id === item.targetMapId);
      const originLabel =
        sourceMap?.nodes.find((node) => node.id === item.sourceNodeId)?.label ??
        'Kavram (ayrıntı yok)';
      const targetNode = target?.nodes.find((node) => node.id === item.targetNodeId);
      const card = el('article', 'cb-r04-link');
      const pair = el('div', 'cb-r04-pair');
      const origin = el('div', 'cb-r04-link-origin');
      origin.append(
        el('span', 'cb-r04-muted', sourceMap?.query ?? 'Kaynak harita'),
        el('strong', '', originLabel),
      );
      const targetTitle = target?.query ?? 'Oturumda açılmamış harita';
      const destination = el('div', 'cb-r04-link-target');
      destination.append(
        el('span', 'cb-r04-muted', targetTitle),
        el('strong', '', targetNode?.label ?? 'Kavram ayrıntısı mevcut değil'),
      );
      pair.append(origin, el('span', 'cb-r04-connector', '↔'), destination);
      const footer = el('div', 'cb-r04-link-footer');
      const score = el('span', 'cb-r04-score', formatSimilarity(item.similarity));
      footer.append(score);
      if (target && targetNode) {
        const go = button('Kavramı aç');
        go.disabled = !canOpen();
        go.addEventListener('click', () => open(target.id, targetNode.id));
        footer.append(go);
      } else {
        const id = el('span', 'cb-r04-muted', `Harita: ${item.targetMapId}`);
        footer.append(id);
      }
      card.append(pair, footer);
      linkList.append(card);
    }
  }

  function updateHistoryButtons() {
    historyList
      .querySelectorAll<HTMLButtonElement>('.cb-r04-history-item')
      .forEach((item) =>
        item.setAttribute('aria-pressed', String(item.dataset['mapId'] === selectedId)),
      );
  }
  function select(id: string | null, load = true) {
    selectedId = id;
    updateHistoryButtons();
    pager.select(id);
    renderLinks(pager.getState());
    if (id && load && opts.crossLinksAvailable) void pager.refresh();
  }
  function sync() {
    maps = opts.controller.getRecentMaps();
    const nextSignature = JSON.stringify(
      maps.map((map) => [map.id, map.revision, map.cached, map.query]),
    );
    if (signature !== nextSignature) {
      signature = nextSignature;
      clearHistory.node.disabled = maps.length === 0;
      noHistory.hidden = maps.length > 0;
      historyList.replaceChildren();
      for (const map of maps) {
        const entry = button('', 'cb-r04-history-item');
        entry.dataset['mapId'] = map.id;
        const dot = el('span', 'cb-r04-history-dot');
        dot.setAttribute('aria-hidden', 'true');
        const copy = el('span', 'cb-r04-history-copy');
        copy.append(
          el('strong', '', map.query),
          el('span', 'cb-r04-muted', `${map.nodes.length} bağlam · ${map.results.length} kaynak`),
        );
        const meta = el('span', 'cb-r04-history-meta', date(map.createdAt));
        if (map.cached) meta.append(el('span', 'cb-r04-cache-tag', 'Önbellekten'));
        entry.append(dot, copy, meta);
        entry.addEventListener('click', () => select(map.id));
        const row = el('div', 'cb-r04-history-row');
        row.append(entry);
        if (opts.client.deleteHistory) {
          const erase = button('×', 'cb-r04-history-delete');
          erase.setAttribute('aria-label', `${map.query} araştırmasını sil`);
          erase.title = 'Geçmişten sil';
          erase.addEventListener('click', () => void remove(map.id));
          row.append(erase);
        }
        historyList.append(row);
      }
      applyFilter();
      if (!maps.some((map) => map.id === selectedId)) select(maps[0]?.id ?? null);
      else updateHistoryButtons();
    }
    renderLinks(pager.getState());
  }
  refreshHistory.addEventListener('click', () => {
    void loadHistory();
    sync();
    if (opts.crossLinksAvailable && pager.getState().status !== 'loading') void pager.refresh();
  });
  refresh.addEventListener('click', () => void pager.refresh());
  prev.addEventListener('click', () => pager.previous());
  next.addEventListener('click', () => void pager.next());
  openMap.addEventListener('click', () => {
    if (selectedId) open(selectedId);
  });

  return {
    element: root,
    update: sync,
    show() {
      void loadHistory();
      sync();
      if (selectedId && opts.crossLinksAvailable && pager.getState().status !== 'loading')
        void pager.refresh();
    },
    destroy: () => {
      disposed = true;
      clearHistory.reset();
      pager.dispose();
    },
  };
}

type Metric = { label: string; value: string; detail?: string };
function metrics(items: readonly Metric[]) {
  const grid = el('div', 'cb-r04-metrics');
  for (const item of items) {
    const metric = el('div', 'cb-r04-metric');
    metric.append(el('span', '', item.label), el('strong', '', item.value));
    if (item.detail) metric.append(el('small', '', item.detail));
    grid.append(metric);
  }
  return grid;
}
const statuses: Record<ConnectionTestResult['status'], string> = {
  ok: 'Bağlantı başarılı',
  degraded: 'Sınırlı çalışıyor',
  unavailable: 'Kullanılamıyor',
  auth_error: 'Kimlik doğrulama hatası',
  rate_limited: 'İstek sınırı doldu',
};
export const SERVICE_NAMES: Record<ServiceId, string> = {
  search: 'Arama (SearXNG)',
  model: 'Yapay zekâ modeli (Ollama)',
  answers: 'Cevap motoru',
};
const serviceStates: Record<ServiceState, string> = {
  starting: 'Başlatılıyor…',
  running: 'Çalışıyor',
  external: 'Çalışıyor (uygulama dışından açılmış)',
  missing: 'Kurulu değil',
  failed: 'Başlatılamadı',
};
const answerStates: Record<AnswersState, string> = {
  ready: 'Çalışıyor',
  'no-model': 'Servis açık, ama yerel model hazır değil. Ollama’yı başlatın.',
  unreachable: 'Kapalı. Grafik çalışır, ama konular okunamaz.',
  off: 'Yapılandırılmadı. Kurulum adımları README dosyasında.',
};
const fallbackNames = { tfidf: 'TF-IDF', ollama: 'Ollama', llm: 'Cloud LLM' };
interface SettingsOptions {
  client: ContextClient;
  testAvailable: boolean;
  preview: boolean;
  previewCache?: CacheStatsSnapshot;
  /** Resolves to false when the data could not be removed. */
  clearSiteData?: () => Promise<boolean>;
  setSite: (request: SetSiteRequest) => Promise<boolean>;
}
export function mountSettingsPanel(opts: SettingsOptions) {
  const root = el('section', 'cb-r04-page');
  root.setAttribute('aria-label', 'Motor ayarları');
  const heading = el('div', 'cb-r04-heading');
  const intro = el('div');
  intro.append(
    el('h2', '', 'Motor ayarları'),
    el(
      'p',
      '',
      opts.preview
        ? 'Çevrimdışı örnek motor · gerçek sağlayıcı çağrısı yok.'
        : 'Sağlayıcı durumu ve motor ölçümleri.',
    ),
  );
  heading.append(intro);
  const grid = el('div', 'cb-r04-settings-grid');
  const provider = el('section', 'cb-r04-panel cb-r04-provider');
  provider.append(el('h3', '', 'Sağlayıcı bağlantısı'));
  const controls = el('div', 'cb-r04-provider-controls');
  const providerSelect = el('select', 'cb-map-select');
  providerSelect.setAttribute('aria-label', 'Sağlayıcı seç');
  for (const item of PROVIDERS)
    providerSelect.append(option(item.id, `${item.label} · ${item.kind}`));
  const test = button('Bağlantıyı test et', 'cb-r04-button cb-r04-primary');
  controls.append(providerSelect, test);
  const note = el(
    'p',
    'cb-r04-muted',
    opts.preview
      ? 'Testler derleme sırasında alınan deterministik örnek yanıtları gösterir.'
      : 'Test yalnızca seçili sağlayıcıyı kontrol eder; yapılandırılmış sağlayıcı ağ isteği yapabilir. API anahtarları bu ekranda işlenmez.',
  );
  const status = el('p', 'cb-r04-status');
  status.setAttribute('role', 'status');
  const providerDetails = el('div', 'cb-r04-provider-details');
  provider.append(controls, note, status, providerDetails);

  const quotaPanel = el('section', 'cb-r04-panel');
  quotaPanel.append(el('h3', '', 'Oturum içi günlük arama kotası'));
  const quotaContent = el('div', 'cb-r04-quota');
  quotaPanel.append(quotaContent);
  const cachePanel = el('section', 'cb-r04-panel');
  cachePanel.append(el('h3', '', 'Önbellek'));
  const cache =
    opts.preview && opts.previewCache && isValidCacheSnapshot(opts.previewCache)
      ? opts.previewCache
      : null;
  const cacheContent = el('div');
  const cacheNote = el('p', 'cb-r04-muted');
  cacheNote.setAttribute('role', 'status');
  let cachePending = false;
  let cacheDisposed = false;
  const refreshCache = button('Sayaçları yenile');
  const clearCache = button('Bellek önbelleğini temizle');
  function renderCache(current: CacheStatsSnapshot | null) {
    cacheContent.replaceChildren();
    if (!current) {
      cacheNote.textContent = 'Canlı önbellek istatistikleri kullanılamıyor.';
      return;
    }
    cacheNote.textContent = opts.preview
      ? 'Örnek motorun derleme anındaki ölçümü · canlı sayaç değildir.'
      : 'Oturum içi önbellek · kalıcı araştırma geçmişi ayrı tutulur.';
    cacheContent.append(
      metrics([
        { label: 'Kayıtlar', value: `${number(current.entries)} / ${number(current.maxEntries)}` },
        {
          label: 'İsabet oranı',
          value: new Intl.NumberFormat('tr-TR', {
            style: 'percent',
            maximumFractionDigits: 1,
          }).format(current.hitRate),
        },
        { label: 'İsabet / kaçırma', value: `${number(current.hits)} / ${number(current.misses)}` },
        { label: 'Geçerlilik süresi', value: `${number(current.ttlMs / 3_600_000)} saat` },
      ]),
    );
  }
  async function updateCache(clear = false) {
    const method = clear ? opts.client.clearCache : opts.client.cacheStats;
    if (!method || cachePending || cacheDisposed) return;
    cachePending = true;
    refreshCache.disabled = clearCache.disabled = true;
    const result = await method();
    cachePending = false;
    if (cacheDisposed) return;
    refreshCache.disabled = false;
    clearCache.disabled = !opts.client.clearCache;
    if (result.ok) {
      renderCache(result.data);
      if (clear) cacheNote.textContent = 'Bellek önbelleği temizlendi. SQLite geçmişi korundu.';
    } else {
      cacheNote.textContent = result.error.message;
    }
  }
  cachePanel.append(cacheNote, cacheContent);
  if (opts.client.cacheStats) {
    const actions = el('div', 'cb-r04-provider-controls');
    actions.append(refreshCache, clearCache);
    cachePanel.append(actions);
    clearCache.disabled = !opts.client.clearCache;
    refreshCache.addEventListener('click', () => void updateCache());
    clearCache.addEventListener('click', () => void updateCache(true));
  }
  renderCache(cache);
  grid.append(provider, quotaPanel, cachePanel);
  const { answersStatus } = opts.client;
  let refreshAnswers = () => {};
  if (answersStatus) {
    const panel = el('section', 'cb-r04-panel');
    const state = el('p', 'cb-r04-status');
    state.setAttribute('role', 'status');
    const check = button('Yeniden denetle');
    let checking = false;
    refreshAnswers = () => {
      if (checking) return;
      checking = check.disabled = true;
      state.dataset['state'] = 'loading';
      state.textContent = 'Denetleniyor…';
      void answersStatus().then((result) => {
        checking = check.disabled = false;
        const current = result.ok ? result.data.state : 'unreachable';
        state.dataset['state'] = current === 'ready' ? 'ok' : 'unavailable';
        state.textContent = answerStates[current];
      });
    };
    check.addEventListener('click', refreshAnswers);
    const actions = el('div', 'cb-r04-provider-controls');
    actions.append(check);
    panel.append(
      el('h3', '', 'Cevap motoru'),
      el('p', 'cb-r04-muted', 'Konulardaki sayfaları bu bilgisayarda okuyup cevapları çıkarır.'),
      state,
      actions,
    );
    provider.after(panel);
  }
  const { services, restartService } = opts.client;
  let refreshServices = () => {};
  let servicesTimer: ReturnType<typeof setTimeout> | undefined;
  if (services && restartService) {
    const panel = el('section', 'cb-r04-panel');
    const rows = el('div', 'cb-service-list');
    let shown = '';
    const apply = (list: readonly ServiceStatus[]) => {
      panel.hidden = list.length === 0;
      clearTimeout(servicesTimer);
      if (cacheDisposed) return;
      if (list.some(({ state }) => state === 'starting') && root.isConnected && !root.hidden)
        servicesTimer = setTimeout(refreshServices, 1_000);
      // Keep the focused button while nothing changed.
      const next = JSON.stringify(list);
      if (next === shown) return;
      if (shown) refreshAnswers();
      shown = next;
      rows.replaceChildren(
        ...list.map(({ id, state, detail }) => {
          const row = el('div', 'cb-service');
          const status = el('p', 'cb-r04-status', serviceStates[state]);
          status.dataset['state'] =
            state === 'starting'
              ? 'loading'
              : state === 'running' || state === 'external'
                ? 'ok'
                : 'unavailable';
          row.append(el('strong', '', SERVICE_NAMES[id]), status);
          if (detail) row.append(el('p', 'cb-r04-muted', detail));
          if (state !== 'external' && state !== 'starting') {
            const again = button('Yeniden başlat');
            again.setAttribute('aria-label', `${SERVICE_NAMES[id]}: yeniden başlat`);
            again.addEventListener('click', () => {
              again.disabled = true;
              void restartService(id).then((result) => {
                if (result.ok) apply(result.data);
                else again.disabled = false;
              });
            });
            row.append(again);
          }
          return row;
        }),
      );
    };
    refreshServices = () => {
      void services().then((result) => {
        if (result.ok) apply(result.data);
      });
    };
    panel.hidden = true;
    panel.append(
      el('h3', '', 'Yerel servisler'),
      el('p', 'cb-r04-muted', 'Uygulamayla birlikte açılır, çökerse yeniden başlatılır.'),
      rows,
    );
    provider.before(panel);
  }
  const { sites: readSites, setSite } = opts.client;
  let refreshSites = () => {};
  if (readSites && setSite) {
    const panel = el('section', 'cb-r04-panel');
    const list = el('div', 'cb-site-list');
    const renderSites = ({ blocked, preferred }: SitePreferences) => {
      const row = (title: string, hosts: readonly string[]) => {
        const group = el('div', 'cb-highlight-row');
        group.append(
          el('span', 'cb-highlight-title', title),
          ...hosts.map((host) => {
            const remove = button(`${host} ×`);
            remove.className = 'cb-highlight';
            remove.title = 'Tercihi kaldır';
            remove.setAttribute('aria-label', `${host} tercihini kaldır`);
            remove.addEventListener('click', () => {
              remove.disabled = true;
              void opts.setSite({ host, preference: null }).then(refreshSites);
            });
            return remove;
          }),
        );
        return hosts.length ? [group] : [];
      };
      const rows = [...row('Gösterilmeyen', blocked), ...row('Öne alınan', preferred)];
      list.replaceChildren(
        ...(rows.length ? rows : [el('p', 'cb-r04-muted', 'Henüz bir tercih yok.')]),
      );
    };
    refreshSites = () => {
      void readSites().then((result) => {
        if (result.ok) renderSites(result.data);
      });
    };
    panel.append(
      el('h3', '', 'Site tercihleri'),
      el(
        'p',
        'cb-r04-muted',
        'Grafikte bir kaynağa sağ tıklayıp siteyi gizle veya öne al. Buradan geri alabilirsin.',
      ),
      list,
    );
    grid.append(panel);
  }
  const { clearSiteData } = opts;
  let resetClear = () => {};
  if (clearSiteData) {
    const panel = el('section', 'cb-r04-panel');
    const siteNote = el(
      'p',
      'cb-r04-muted',
      'Site girişleri ve çerezler bu bilgisayarda saklanır. Silince tüm sitelerden çıkış yapılır.',
    );
    siteNote.setAttribute('role', 'status');
    const { node: clear, reset } = confirmButton('Site verilerini sil', () => {
      clear.disabled = true;
      void clearSiteData()
        .catch(() => false)
        .then((done) => {
          clear.disabled = false;
          siteNote.textContent = done
            ? 'Site verileri silindi. Açık sayfaları yenileyin.'
            : 'Site verileri silinemedi. Yeniden deneyin.';
        });
    });
    resetClear = reset;
    const actions = el('div', 'cb-r04-provider-controls');
    actions.append(clear);
    panel.append(el('h3', '', 'Site verileri'), siteNote, actions);
    grid.append(panel);
  }
  root.append(heading, grid);

  const probe = new ProviderProbe(opts.client, render);
  let testedAt: string | null = null;
  function render(state: ProbeState) {
    const loading = state.status === 'loading';
    providerSelect.disabled = !opts.testAvailable || loading;
    test.disabled = !opts.testAvailable || loading;
    test.textContent = loading ? 'Test ediliyor…' : 'Bağlantıyı test et';
    providerDetails.replaceChildren();
    quotaContent.replaceChildren();
    const chosen = providerSelect.value;
    const current =
      state.status === 'ready' && state.result.providerId === chosen ? state.result : null;
    status.dataset['state'] =
      state.status === 'error' ? 'error' : (current?.status ?? state.status);
    status.textContent = !opts.testAvailable
      ? 'Bağlantı testi köprüsü henüz bağlanmadı.'
      : loading
        ? 'Sağlayıcı kontrol ediliyor…'
        : current
          ? statuses[current.status]
          : state.status === 'error' && state.providerId === chosen
            ? state.error.message
            : 'Bir sağlayıcı seçip test et.';
    if (current) {
      providerDetails.append(
        metrics([
          { label: 'Yapılandırma', value: current.configured ? 'Hazır' : 'Eksik' },
          {
            label: 'Gecikme',
            value:
              current.configured && ['ok', 'degraded'].includes(current.status)
                ? `${number(Math.round(current.latencyMs))} ms`
                : '—',
          },
          {
            label: 'Yedek mod',
            value: current.fallbackSupported ? fallbackNames[current.fallbackMode] : 'Yok',
          },
        ]),
      );
    }
    const quota = state.status === 'ready' ? state.result.quota : undefined;
    if (!quota) {
      quotaContent.append(
        el('p', 'cb-r04-muted', 'Kota bilgisi bağlantı testi yanıtıyla geldiğinde gösterilir.'),
      );
    } else {
      quotaContent.append(
        metrics([
          { label: 'Kalan', value: number(quota.remainingToday) },
          { label: 'Kullanılan', value: number(quota.usedToday) },
          { label: 'Günlük limit', value: number(quota.dailyLimit) },
        ]),
      );
      const progress = el('progress', 'cb-r04-quota-progress');
      progress.max = Math.max(1, quota.dailyLimit);
      progress.value = Math.min(quota.usedToday, quota.dailyLimit);
      progress.setAttribute('aria-label', 'Günlük kota kullanımı');
      quotaContent.append(progress, el('p', 'cb-r04-muted', `Yenilenme: ${utc(quota.resetAtUtc)}`));
      if (testedAt)
        quotaContent.append(
          el(
            'p',
            'cb-r04-muted',
            `${opts.preview ? 'Örnek yanıtın görüntülenme zamanı' : 'Son kontrol'}: ${date(testedAt)}`,
          ),
        );
    }
  }
  providerSelect.addEventListener('change', () => render(probe.getState()));
  test.addEventListener('click', () => {
    const selected = PROVIDERS.find((entry) => entry.id === providerSelect.value);
    if (!selected) return;
    testedAt = new Date().toISOString();
    void probe.test(selected.id);
  });
  render(probe.getState());
  return {
    element: root,
    show: () => {
      void updateCache();
      refreshAnswers();
      refreshSites();
      refreshServices();
    },
    destroy: () => {
      clearTimeout(servicesTimer);
      cacheDisposed = true;
      resetClear();
      probe.dispose();
    },
  };
}
