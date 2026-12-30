import type { ContextMenuParams, MenuItemConstructorOptions } from 'electron';
import { cleanPlainText, MAX_QUERY_LENGTH } from '../../shared/context-contracts';
import { MAX_NOTEBOOK_QUOTE } from '../../shared/notebook';
import { isAllowedNavigationUrl } from './url';

export interface PageMenuActions {
  canGoBack: boolean;
  canGoForward: boolean;
  back(): void;
  forward(): void;
  reload(): void;
  savePdf(): void;
  /** Whether the menu was opened in the reading mode. */
  reading: boolean;
  toggleReader(): void;
  openInBackground(url: string): void;
  copy(text: string): void;
  saveImage(url: string): void;
  search(query: string): void;
  /** Put the selected text into the research notebook. */
  keep(text: string): void;
}

type MenuParams = Pick<
  ContextMenuParams,
  'linkURL' | 'srcURL' | 'mediaType' | 'isEditable' | 'selectionText'
>;

const EDIT_ITEMS: MenuItemConstructorOptions[] = [
  { label: 'Geri al', role: 'undo' },
  { type: 'separator' },
  { label: 'Kes', role: 'cut' },
  { label: 'Kopyala', role: 'copy' },
  { label: 'Yapıştır', role: 'paste' },
  { label: 'Tümünü seç', role: 'selectAll' },
];

/** Right-click menu. Addresses come from the page, so only HTTP(S) targets are offered. */
export function buildPageMenu(
  params: MenuParams,
  actions?: PageMenuActions,
): MenuItemConstructorOptions[] {
  if (params.isEditable) return EDIT_ITEMS;
  const selection = cleanPlainText(params.selectionText, MAX_QUERY_LENGTH);
  const groups: MenuItemConstructorOptions[][] = [];
  if (actions && isAllowedNavigationUrl(params.linkURL)) {
    const url = params.linkURL;
    groups.push([
      { label: 'Bağlantıyı yeni sekmede aç', click: () => actions.openInBackground(url) },
      { label: 'Bağlantı adresini kopyala', click: () => actions.copy(url) },
    ]);
  }
  if (actions && params.mediaType === 'image' && isAllowedNavigationUrl(params.srcURL)) {
    const url = params.srcURL;
    groups.push([{ label: 'Görseli kaydet…', click: () => actions.saveImage(url) }]);
  }
  if (selection) {
    const short = selection.length > 30 ? `${selection.slice(0, 29)}…` : selection;
    groups.push([
      { label: 'Kopyala', role: 'copy' },
      ...(actions
        ? [
            {
              // "&" marks a keyboard mnemonic in native menus.
              label: `“${short.replaceAll('&', '&&')}” için bağlam ara`,
              click: () => actions.search(selection),
            },
            {
              label: 'Deftere ekle',
              click: () => actions.keep(cleanPlainText(params.selectionText, MAX_NOTEBOOK_QUOTE)),
            },
          ]
        : []),
    ]);
  }
  if (actions && groups.length === 0)
    groups.push([
      { label: 'Geri', enabled: actions.canGoBack, click: () => actions.back() },
      { label: 'İleri', enabled: actions.canGoForward, click: () => actions.forward() },
      { label: 'Yenile', click: () => actions.reload() },
      {
        label: actions.reading ? 'Okuma modundan çık' : 'Okuma modunda aç',
        click: () => actions.toggleReader(),
      },
      { label: 'Sayfayı PDF olarak kaydet…', click: () => actions.savePdf() },
    ]);
  return groups.flatMap((group, i) => (i ? [{ type: 'separator' as const }, ...group] : group));
}

export interface TabMenuState {
  hasWebPage: boolean;
  muted: boolean;
  /** Position in the tab strip and number of tabs. */
  index: number;
  count: number;
}

export interface TabMenuActions {
  reload(): void;
  duplicate(): void;
  toggleMute(): void;
  close(): void;
  closeOthers(): void;
  closeRight(): void;
}

export function buildTabMenu(
  { hasWebPage, muted, index, count }: TabMenuState,
  actions: TabMenuActions,
): MenuItemConstructorOptions[] {
  return [
    { label: 'Yenile', enabled: hasWebPage, click: () => actions.reload() },
    { label: 'Sekmeyi çoğalt', enabled: hasWebPage, click: () => actions.duplicate() },
    {
      label: muted ? 'Sesi aç' : 'Sesi kapat',
      enabled: hasWebPage,
      click: () => actions.toggleMute(),
    },
    { type: 'separator' },
    { label: 'Kapat', click: () => actions.close() },
    { label: 'Diğerlerini kapat', enabled: count > 1, click: () => actions.closeOthers() },
    { label: 'Sağdakileri kapat', enabled: index < count - 1, click: () => actions.closeRight() },
  ];
}
