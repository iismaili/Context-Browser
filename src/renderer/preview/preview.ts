// Preview-only entry point: never imported by the production Electron renderer.
import type {
  ContextMap,
  CacheStatsSnapshot,
  ConnectionTestResult,
  CrossLink,
  ProviderId,
  Outcome,
  SearchRunRequest,
  SearchDeriveRequest,
} from '../../shared/context-contracts';
import { createContextClient } from '../src/context/context-client';
import { mountContextWorkspace } from '../src/context/workspace-view';
import { classifyOmnibox } from '../src/context/omnibox';

declare const __DEMO_MAPS__: Record<string, ContextMap>;
declare const __DEMO_DERIVED__: Record<string, ContextMap>;
declare const __DEMO_LINKS__: Record<string, CrossLink[]>;
declare const __DEMO_PROVIDERS__: Record<ProviderId, Outcome<ConnectionTestResult>>;
declare const __DEMO_CACHE__: CacheStatsSnapshot;
const derivableMaps = new Set(Object.keys(__DEMO_DERIVED__).map((key) => key.split(':')[0]));

const pending = new Map<string, { stop: () => void }>();
const keyOf = (request: { tabId: string; requestId: string }) =>
  `${request.tabId}:${request.requestId}`;

function delayed(
  request: { tabId: string; requestId: string },
  work: () => Outcome<ContextMap>,
): Promise<Outcome<ContextMap>> {
  return new Promise((resolve) => {
    const key = keyOf(request);
    const timer = window.setTimeout(() => {
      pending.delete(key);
      resolve(work());
    }, 450);
    pending.set(key, {
      stop: () => {
        window.clearTimeout(timer);
        pending.delete(key);
        resolve({
          ok: false,
          error: {
            code: 'CANCELLED',
            retryable: false,
            traceId: 'trc_preview_cancelled',
            message: 'Test',
          },
        });
      },
    });
  });
}

const client = createContextClient({
  search: {
    run: (request: SearchRunRequest) =>
      delayed(request, () => {
        const queryKey = request.query.toLocaleLowerCase('tr-TR');
        if (queryKey === '__error_timeout__') {
          return {
            ok: false,
            error: {
              code: 'TIMEOUT',
              retryable: true,
              traceId: 'trc_preview_timeout',
              message: 'Test',
            },
          };
        }
        const sample = Object.hasOwn(__DEMO_MAPS__, queryKey) ? __DEMO_MAPS__[queryKey] : undefined;
        const map: ContextMap = sample
          ? structuredClone(sample)
          : {
              id: `map_${crypto.randomUUID()}`,
              query: request.query,
              nodes: [],
              results: [],
              createdAt: new Date().toISOString(),
              revision: 1,
              mode: 'tfidf',
              cached: false,
            };
        return { ok: true, data: map };
      }),
    derive: (request: SearchDeriveRequest) =>
      delayed(request, () => {
        const sample = __DEMO_DERIVED__[`${request.mapId}:${request.nodeId}`];
        return sample
          ? { ok: true, data: structuredClone(sample) }
          : {
              ok: false,
              error: {
                code: 'NOT_FOUND',
                retryable: false,
                traceId: 'trc_preview_derive',
                message: 'Örnek harita yok',
              },
            };
      }),
    cancel: (request) => {
      const current = pending.get(keyOf(request));
      current?.stop();
      return Promise.resolve({ ok: true, data: { ...request, cancelled: Boolean(current) } });
    },
  },
  history: {
    crossLinks: (request) => {
      const visited = new Set(workspace.controller.getRecentMaps().map((map) => map.id));
      if (!visited.has(request.mapId))
        return Promise.resolve({
          ok: false,
          error: {
            code: 'NOT_FOUND',
            retryable: false,
            traceId: 'trc_preview_history',
            message: 'Örnek harita yok',
          },
        });
      const cursor = request.cursor ?? 'offset:0';
      const offset = /^offset:\d+$/.test(cursor) ? Number(cursor.slice(7)) : NaN;
      if (!Number.isSafeInteger(offset) || offset < 0)
        return Promise.resolve({
          ok: false,
          error: {
            code: 'INVALID_INPUT',
            retryable: false,
            traceId: 'trc_preview_cursor',
            message: 'Geçersiz imleç',
          },
        });
      const limit = request.limit ?? 20;
      const items = (__DEMO_LINKS__[request.mapId] ?? []).filter((link) =>
        visited.has(link.targetMapId),
      );
      return Promise.resolve({
        ok: true,
        data: {
          items: structuredClone(items.slice(offset, offset + limit)),
          nextCursor: offset + limit < items.length ? `offset:${offset + limit}` : null,
        },
      });
    },
  },
  settings: {
    testConnection: (request) =>
      new Promise((resolve) =>
        window.setTimeout(
          () => resolve(structuredClone(__DEMO_PROVIDERS__[request.providerId])),
          300,
        ),
      ),
  },
});

const host = document.getElementById('preview-workspace');
const tabList = document.getElementById('preview-tabs');
const newTab = document.querySelector<HTMLButtonElement>('#preview-new-tab');
const examples = document.getElementById('preview-examples');
const address = document.querySelector<HTMLInputElement>('#preview-address');
const addressForm = document.getElementById('preview-address-form');
const control = document.getElementById('preview-control');
const graph = document.getElementById('preview-graph');
const feedback = document.getElementById('preview-feedback');
function previewFeedback(message: string): void {
  if (!feedback) return;
  feedback.textContent = message;
  feedback.hidden = !message;
}

if (!host || !tabList || !newTab || !examples) throw new Error('Preview DOM missing');

const workspace = mountContextWorkspace(host, {
  client,
  available: true,
  preview: true,
  onStateChange: (state) => {
    if (address && document.activeElement !== address) address.value = state.query;
  },
  focusOmnibox: () => address?.focus(),
  onResearch: () => control?.setAttribute('aria-expanded', 'false'),
  onCloseControl: () => control?.setAttribute('aria-expanded', 'false'),
  crossLinksAvailable: true,
  testAvailable: true,
  previewCache: __DEMO_CACHE__,
  capabilities: {
    derive: true,
    canDeriveMap: (mapId) => derivableMaps.has(mapId),
    openSource: () => Promise.resolve('preview'),
  },
});
host.querySelector('.cb-launch-center')?.append(examples);
control?.addEventListener('click', () => {
  if (workspace.isControlOpen()) {
    workspace.showResearch();
    control.setAttribute('aria-expanded', 'false');
  } else {
    workspace.showControl();
    control.setAttribute('aria-expanded', 'true');
  }
});
graph?.addEventListener('click', () => {
  workspace.showResearch();
  control?.setAttribute('aria-expanded', 'false');
  address?.focus();
});
addressForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!address) return;
  const intent = classifyOmnibox(address.value);
  if (intent.kind === 'invalid') {
    previewFeedback(intent.message);
    return;
  }
  if (intent.kind === 'navigate') {
    previewFeedback(
      'Çevrimdışı önizleme: gerçek web adresleri yalnızca Electron uygulamasında açılır.',
    );
    return;
  }
  previewFeedback('');
  control?.setAttribute('aria-expanded', 'false');
  address.blur();
  void workspace.submitQuery(intent.query);
});
let tabs = [
  { id: 'tab_preview_jaguar', title: 'Araştırma 1' },
  { id: 'tab_preview_second', title: 'Araştırma 2' },
];
let active = tabs[0]?.id ?? null;

function sync(): void {
  workspace.controller.syncTabs({ tabs, activeTabId: active });
  if (address) {
    address.value = workspace.controller.getState().query;
    address.disabled = !active;
  }
  if (!tabList || !newTab) return;
  tabList.replaceChildren();
  for (const [index, tab] of tabs.entries()) {
    const item = document.createElement('div');
    item.className = 'preview-tab';
    item.dataset['active'] = String(tab.id === active);
    const select = document.createElement('button');
    select.className = 'preview-tab-select';
    select.type = 'button';
    select.textContent = tab.title;
    select.setAttribute('role', 'tab');
    select.setAttribute('aria-selected', String(tab.id === active));
    select.tabIndex = tab.id === active ? 0 : -1;
    select.addEventListener('click', () => {
      active = tab.id;
      sync();
      control?.setAttribute('aria-expanded', 'false');
      workspace.focusSearch();
    });
    select.addEventListener('keydown', (event) => {
      const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (offset === 0) return;
      event.preventDefault();
      active = tabs[(index + offset + tabs.length) % tabs.length]?.id ?? null;
      sync();
      tabList.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus();
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'preview-tab-close';
    close.textContent = '×';
    close.setAttribute('aria-label', `${tab.title} sekmesini kapat`);
    close.addEventListener('click', () => {
      tabs = tabs.filter((candidate) => candidate.id !== tab.id);
      if (active === tab.id) active = tabs[Math.min(index, tabs.length - 1)]?.id ?? null;
      sync();
      if (tabs.length === 0) newTab.focus();
      else tabList.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus();
    });
    item.append(select, close);
    tabList.append(item);
  }
  newTab.disabled = tabs.length >= 6;
  examples?.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
    button.disabled = active === null;
  });
}

newTab.addEventListener('click', () => {
  if (tabs.length >= 6) return;
  const id = `tab_${crypto.randomUUID()}`;
  tabs.push({ id, title: 'Yeni araştırma' });
  active = id;
  sync();
  control?.setAttribute('aria-expanded', 'false');
  workspace.focusSearch();
});

for (const query of ['Jaguar', 'Python', 'Yapay zekâ', 'Jaguar otomobil']) {
  const sampleButton = document.createElement('button');
  sampleButton.type = 'button';
  sampleButton.textContent = query;
  sampleButton.addEventListener('click', () => {
    if (!active) return;
    control?.setAttribute('aria-expanded', 'false');
    void workspace.submitQuery(query);
  });
  examples.append(sampleButton);
}

sync();

window.addEventListener('beforeunload', () => workspace.destroy());
