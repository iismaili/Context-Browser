import type {
  CacheStatsSnapshot,
  ConnectionTestResult,
  ContextMap,
} from '../../../shared/context-contracts';
import type { ContextClient } from './context-client';
import type { ContextWorkspaceController } from './workspace-controller';
import {
  CrossLinkPager,
  formatSimilarity,
  isValidCacheSnapshot,
  ProviderProbe,
  PROVIDERS,
  type CrossLinkState,
  type ProbeState,
} from './research-utilities';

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
function button(text: string, className = 'cb-r04-button'): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  return node;
}
function option(value: string, text: string): HTMLOptionElement {
  const node = el('option', '', text);
  node.value = value;
  return node;
}
const number = (value: number) => new Intl.NumberFormat('tr-TR').format(value);
const date = (value: string) =>
  new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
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
  heading.append(intro, refreshHistory);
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
  history.append(historyHead, noHistory, historyList);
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
      count.textContent = number(maps.length);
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
        historyList.append(entry);
      }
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
const fallbackNames = { tfidf: 'TF-IDF', ollama: 'Ollama', llm: 'Cloud LLM' };
interface SettingsOptions {
  client: ContextClient;
  testAvailable: boolean;
  preview: boolean;
  previewCache?: CacheStatsSnapshot;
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
    show: () => void updateCache(),
    destroy: () => {
      cacheDisposed = true;
      probe.dispose();
    },
  };
}
