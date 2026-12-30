import { randomUUID } from 'node:crypto';
import { session, type Session } from 'electron';
import type { ReaderStyle } from '../../shared/reader';
import { buildReaderPage, readerPageCsp, readerStyleCss, type ReaderArticle } from './reader-page';

const SCHEME = 'context-reader';
/** In memory only, so pictures are requested without the sign-ins and cookies of the user. */
const READER_PARTITION = 'context-reader';

const pages = new Map<string, { html: string; csp: string }>();
let configured = false;

function readerSession(): Session {
  const isolated = session.fromPartition(READER_PARTITION);
  if (configured) return isolated;
  configured = true;
  isolated.protocol.handle(SCHEME, (request) => {
    const page = pages.get(new URL(request.url).hostname);
    if (!page) return new Response('', { status: 404 });
    return new Response(page.html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': page.csp,
        'Referrer-Policy': 'no-referrer',
      },
    });
  });
  // The page itself and its pictures are all it may ever load.
  isolated.webRequest.onBeforeRequest(({ url, resourceType }, callback) =>
    callback({ cancel: !(url.startsWith(`${SCHEME}://`) || resourceType === 'image') }),
  );
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  isolated.on('will-download', (event) => event.preventDefault());
  return isolated;
}

/** The article text is markup this app wrote; scripts are off in this view regardless. */
export function readerWebPreferences(): Electron.WebPreferences {
  return {
    session: readerSession(),
    javascript: false,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    navigateOnDragDrop: false,
  };
}

/** Shows one article in web contents made with `readerWebPreferences`. */
export class ReaderDocument {
  private readonly id = randomUUID();
  private styleKey: Promise<string> | null = null;

  constructor(private readonly contents: Electron.WebContents) {}

  async show(article: ReaderArticle, address: string, style: ReaderStyle): Promise<void> {
    const nonce = randomUUID();
    pages.set(this.id, {
      html: buildReaderPage(article, address, style, nonce),
      csp: readerPageCsp(nonce),
    });
    await this.contents.loadURL(`${SCHEME}://${this.id}/`);
  }

  /** Keeps the reading position, unlike loading the page again. */
  async setStyle(style: ReaderStyle): Promise<void> {
    const previous = this.styleKey;
    this.styleKey = this.contents.insertCSS(readerStyleCss(style));
    await this.styleKey;
    if (previous) await this.contents.removeInsertedCSS(await previous);
  }

  dispose(): void {
    pages.delete(this.id);
  }
}
