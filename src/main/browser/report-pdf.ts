import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, session } from 'electron';

/** Print the report in a hidden window that has no scripts, no network and no stored data. */
export async function printReport(html: string): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'context-report-'));
  const file = path.join(dir, 'report.html');
  const url = pathToFileURL(file).toString();
  const isolated = session.fromPartition('report-print');
  isolated.webRequest.onBeforeRequest((details, callback) =>
    callback({ cancel: details.url !== url }),
  );
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    await writeFile(file, html, { mode: 0o600 });
    await window.loadFile(file);
    return await window.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;text-align:center;font-size:8px;color:#666"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    window.destroy();
    await rm(dir, { recursive: true, force: true });
  }
}
