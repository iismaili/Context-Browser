import { MAX_QUERY_LENGTH } from '../../../shared/context-contracts';
import type { ContextClient } from './context-client';
import {
  ContextWorkspaceController,
  type WorkspaceState,
  type WorkspaceCapabilities,
} from './workspace-controller';
import { mountMapView } from './map-view';

interface WorkspaceOptions {
  client: ContextClient;
  available: boolean;
  compact?: boolean;
  preview?: boolean;
  capabilities?: WorkspaceCapabilities;
}

export interface MountedContextWorkspace {
  controller: ContextWorkspaceController;
  focusSearch(): void;
  destroy(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function button(className: string, text: string, type: 'button' | 'submit' = 'button') {
  const node = element('button', className, text);
  node.type = type;
  return node;
}

function statusText(state: WorkspaceState): string {
  if (!state.tabId) return 'Arama yapmak için bir sekme açın.';
  if (!state.available) return 'Bağlam motoru bağlantısı henüz hazır değil.';
  switch (state.search.status) {
    case 'idle':
      return 'Bir konu yazarak bağlamları keşfedin.';
    case 'loading':
      return 'Kaynaklar aranıyor ve bağlamlar gruplanıyor…';
    case 'cancelling':
      return 'Arama iptal ediliyor…';
    case 'cancelled':
      return state.search.acknowledged
        ? 'Arama iptal edildi.'
        : 'Arama kapatıldı; motor aktif bir istek bildirmedi.';
    case 'error':
      return state.search.error.message;
    case 'success':
      return state.search.map.results.length
        ? `${state.search.map.nodes.length} bağlam · ${state.search.map.results.length} kaynak`
        : 'Sonuç bulunamadı. Farklı bir sorgu deneyin.';
  }
}

/** One DOM surface shared by the bounded native chrome dock and offline demo. */
export function mountContextWorkspace(
  root: HTMLElement,
  options: WorkspaceOptions,
): MountedContextWorkspace {
  root.classList.add('cb-workspace');
  if (options.compact) root.classList.add('cb-workspace-compact');
  else root.dataset['theme'] = 'dark';
  if (options.preview) document.documentElement.dataset['contextTheme'] = 'dark';
  const header = element('div', 'cb-workspace-header');
  const brand = element('div', 'cb-workspace-brand');
  const mark = element('span', 'cb-brand-mark');
  mark.setAttribute('aria-hidden', 'true');
  const brandCopy = element('div', '');
  brandCopy.append(element('h1', 'cb-workspace-title', 'Bağlam arama'));

  brand.append(mark, brandCopy);
  const connection = element('span', 'cb-connection');
  connection.setAttribute('role', 'status');
  if (options.preview) {
    connection.textContent = 'Yerel önizleme · 2 adım örnek keşif';
    connection.dataset['status'] = 'preview';
  } else {
    connection.textContent = options.available ? 'Motor bağlı' : 'Motor bağlantısı bekleniyor';
    connection.dataset['status'] = options.available ? 'online' : 'offline';
  }
  const headerActions = element('div', 'cb-header-actions');
  headerActions.append(connection);
  if (!options.compact) {
    const theme = button('cb-theme-toggle', 'Açık tema');
    theme.setAttribute('aria-label', 'Açık temaya geç');
    theme.addEventListener('click', () => {
      const next = root.dataset['theme'] === 'dark' ? 'light' : 'dark';
      root.dataset['theme'] = next;
      if (options.preview) document.documentElement.dataset['contextTheme'] = next;
      theme.textContent = next === 'dark' ? 'Açık tema' : 'Koyu tema';
      theme.setAttribute('aria-label', next === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç');
    });
    headerActions.append(theme);
  }
  header.append(brand, headerActions);

  const form = element('form', 'cb-search-form');
  form.setAttribute('role', 'search');
  const label = element('label', 'visually-hidden', 'Bağlam arama sorgusu');
  const id = `context-query-${crypto.randomUUID()}`;
  label.htmlFor = id;
  const input = element('input', 'cb-search-input');
  input.id = id;
  input.type = 'search';
  input.placeholder = 'Bir konu, kavram veya soru yazın';
  input.autocomplete = 'off';
  input.maxLength = MAX_QUERY_LENGTH;
  input.spellcheck = true;
  const searchButton = button('cb-search-button', 'Ara', 'submit');
  const cancelButton = button('cb-cancel-button', 'İptal et');
  cancelButton.hidden = true;
  form.append(label, input, searchButton, cancelButton);

  const status = element('div', 'cb-workspace-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const stateText = element('span', 'cb-state-message');
  const retry = button('cb-text-button', 'Tekrar dene');
  retry.hidden = true;
  const back = button('cb-text-button', 'Önceki haritaya dön');
  back.hidden = true;
  status.append(stateText, retry, back);
  const results = element('div', 'cb-results');
  const empty = element('div', 'cb-empty');
  const emptyTitle = element('h2', '');
  const emptyCopy = element('p', '');
  empty.append(emptyTitle, emptyCopy);
  results.hidden = true;
  empty.hidden = true;

  root.replaceChildren(header, form, status, empty, results);
  let renderedSearch: WorkspaceState['search'] | null = null;
  let renderedTab: string | null = null;
  let mapView: ReturnType<typeof mountMapView> | null = null;

  function render(state: WorkspaceState): void {
    if (input.value !== state.query) input.value = state.query;
    input.disabled = !state.tabId;
    const running = state.search.status === 'loading';
    const cancelling = state.search.status === 'cancelling';
    searchButton.disabled =
      !state.tabId || !state.available || !state.query.trim() || running || cancelling;
    cancelButton.hidden = !running && !cancelling;
    cancelButton.disabled = cancelling;
    cancelButton.textContent = cancelling ? 'İptal ediliyor' : 'İptal et';
    retry.hidden =
      state.search.status !== 'error' || !state.search.error.retryable || !state.available;
    retry.disabled = !state.canRetry;
    back.hidden = !state.canGoBack;
    status.dataset['state'] = state.search.status;
    form.setAttribute('aria-busy', running || cancelling ? 'true' : 'false');
    const message = statusText(state);
    if (stateText.textContent !== message) stateText.textContent = message;

    if (renderedSearch === state.search && renderedTab === state.tabId) {
      mapView?.update(state);
      return;
    }
    renderedTab = state.tabId;
    renderedSearch = state.search;
    const map = state.search.status === 'success' ? state.search.map : null;
    results.hidden = !map || map.results.length === 0;
    empty.hidden = Boolean(options.compact) || !results.hidden || running || cancelling;
    mapView = null;
    if (map && map.results.length > 0) {
      mapView = mountMapView(results, map, controller, options.compact);
      mapView.update(state);
    } else {
      results.replaceChildren();
      const unavailable = !state.available;
      emptyTitle.textContent = unavailable
        ? 'Bağlantı bekleniyor'
        : map
          ? 'Sonuç yok'
          : state.search.status === 'error'
            ? 'Arama tamamlanamadı'
            : 'Bir konu keşfet';
      emptyCopy.textContent = unavailable
        ? 'Güvenli uygulama köprüsü bağlandığında arama kullanılabilir olacak.'
        : map
          ? 'Daha geniş veya farklı bir arama sorgusu deneyin.'
          : state.search.status === 'error'
            ? 'Tekrar deneyin veya önceki haritaya dönün.'
            : 'Sonuçlar bağlamlarına göre gruplanarak burada gösterilecek.';
    }
  }

  const controller = new ContextWorkspaceController(
    options.client,
    options.available,
    render,
    options.capabilities,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!searchButton.disabled) void controller.run();
  });
  input.addEventListener('input', () => controller.setQuery(input.value));
  cancelButton.addEventListener('click', () => void controller.cancel());
  retry.addEventListener('click', () => void controller.retry());
  back.addEventListener('click', () => controller.goBack());
  render(controller.getState());

  return {
    controller,
    focusSearch: () => input.focus(),
    destroy: () => {
      controller.dispose();
      root.replaceChildren();
    },
  };
}
