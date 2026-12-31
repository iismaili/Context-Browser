import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';

const files = {
  search: {
    url: 'https://codeload.github.com/searxng/searxng/tar.gz/520f91eae68a3344ee7ae88809c52df5eaa80c11',
    size: 7089773,
    sha: '8b906f4dea21fdad8a8f46f10d0e2b8d94b6897c456934f1760b5048741096fd',
  },
  model: {
    url: 'https://github.com/ollama/ollama/releases/download/v0.40.26/ollama-linux-amd64.tar.zst',
    size: 1757318934,
    sha: 'af4d3fd9162092b20626fcf1c28903d45fffe4b32a58a10343121467122a802d',
  },
};
type Tool = keyof typeof files;
export type Progress = (message: string, done?: number, total?: number) => void;
export class SetupError extends Error {}
export const components = (profile: string) => path.join(profile, 'components-v1');

async function run(
  cwd: string,
  cmd: string,
  args: string[],
  signal: AbortSignal,
  problem: string,
  packages?: Progress,
) {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['ignore', packages ? 'pipe' : 'ignore', 'ignore'],
      detached: true,
      env: { PATH: '/usr/bin:/bin', HOME: process.env['HOME'], LANG: 'C.UTF-8' },
    });
    if (packages && child.stdout) {
      const lines = createInterface({ input: child.stdout });
      const names = new Set<string>();
      lines.on('line', (line) => {
        const name = /^Collecting ([a-zA-Z0-9_.-]{1,64})/.exec(line)?.[1];
        if (name) {
          names.add(name);
          packages('Arama paketleri hazırlanıyor · ' + names.size + ' paket');
        }
        if (line.startsWith('Installing collected packages')) packages('Arama paketleri kuruluyor');
      });
    }
    const cancel = () => {
      if (child.pid)
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* The command already exited. */
        }
    };
    signal.addEventListener('abort', cancel, { once: true });
    child.once('error', () => reject(new SetupError(problem)));
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel);
      if (code === 0) resolve();
      else reject(new SetupError(problem));
    });
  });
  signal.throwIfAborted();
}

export async function checkFile(file: string, sha: string, signal: AbortSignal) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { signal })) hash.update(bytes as Buffer);
  return hash.digest('hex') === sha;
}
async function download(root: string, tool: Tool, signal: AbortSignal, progress: Progress) {
  const { url, size, sha } = files[tool];
  const file = path.join(root, sha + '.part');
  const bytes = async () => (existsSync(file) ? (await stat(file)).size : 0);
  const label = tool === 'search' ? 'SearXNG indiriliyor' : 'Ollama indiriliyor';
  const report = async () => progress(label, await bytes(), size);
  if ((await bytes()) < size) {
    await report();
    const timer = setInterval(() => void report().catch(() => clearInterval(timer)), 350);
    try {
      await run(
        root,
        '/usr/bin/curl',
        [
          '-q',
          '--fail',
          '--location',
          '--proto',
          '=https',
          '--connect-timeout',
          '20',
          '--speed-limit',
          '1024',
          '--speed-time',
          '90',
          '--retry',
          '2',
          '--max-filesize',
          String(size),
          ...(tool === 'model' ? ['-C', '-'] : []),
          '-o',
          file,
          url,
        ],
        signal,
        'İndirme kesildi. Bağlantını kontrol edip tekrar dene.',
      );
    } finally {
      clearInterval(timer);
    }
  }
  progress('Dosya bütünlüğü kontrol ediliyor');
  if (!(await checkFile(file, sha, signal))) {
    await rm(file);
    throw new SetupError('Dosya doğrulanamadı. Kurulmadı. Tekrar indirerek dene.');
  }
  return file;
}

export async function checkSpace(folder: string, needed: number) {
  const disk = await statfs(folder);
  if (disk.bavail * disk.bsize < needed)
    throw new SetupError(
      'Yeterli boş alan yok. En az ' + Math.ceil(needed / 1e9) + ' GB boş alan gerekiyor.',
    );
}
export async function installTool(
  profile: string,
  appPath: string,
  tool: Tool,
  signal: AbortSignal,
  progress: Progress,
) {
  if (process.platform !== 'linux' || (tool === 'model' && process.arch !== 'x64'))
    throw new SetupError('Bu bileşenin otomatik kurulumu Fedora x86-64 için kullanılabilir.');
  const root = components(profile);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const dest = path.join(root, tool);
  if (existsSync(dest))
    throw new SetupError('Kurulu bileşen başlatılamadı. Yerel servisleri kontrol et.');
  await checkSpace(root, tool === 'model' ? 5300000000 : 600000000);
  const archive = await download(root, tool, signal, progress);
  const stage = await mkdtemp(path.join(root, '.stage-'));
  try {
    progress('Arşiv açılıyor');
    await run(
      stage,
      '/usr/bin/tar',
      [
        '--extract',
        '--file',
        archive,
        '--no-same-owner',
        '--no-same-permissions',
        ...(tool === 'search' ? ['--strip-components=1'] : []),
      ],
      signal,
      'Arşiv açılamadı. tar ve zstd kurulumunu kontrol et.',
    );
    if (tool === 'search') {
      const client = path.join(stage, 'searx/network/client.py');
      await writeFile(
        client,
        (await readFile(client, 'utf8')).replace(
          'DEFAULT_IMPERSONATE = "chrome"',
          'DEFAULT_IMPERSONATE = "none"',
        ),
      );
      const config = await readFile(path.join(appPath, 'packaging/searxng-settings.yml'), 'utf8');
      await writeFile(
        path.join(stage, 'settings.yml'),
        config.replace('CHANGE_ME', randomBytes(32).toString('hex')),
        { mode: 0o600 },
      );
      progress('Arama ortamı hazırlanıyor');
      await run(
        stage,
        '/usr/bin/python3.12',
        ['-m', 'venv', '.venv'],
        signal,
        'Python 3.12 ortamı oluşturulamadı. Fedora paket bağımlılıklarını kontrol et.',
      );
      progress('Arama için gereken Python paketleri indiriliyor');
      await run(
        stage,
        path.join(stage, '.venv/bin/python'),
        [
          '-m',
          'pip',
          '--isolated',
          'install',
          '--only-binary=:all:',
          '--disable-pip-version-check',
          '-r',
          'requirements.txt',
          '-r',
          'requirements-server.txt',
        ],
        signal,
        'Arama paketleri kurulamadı. İnternet bağlantını ve Python 3.12 kurulumunu kontrol et.',
        progress,
      );
      await run(
        stage,
        path.join(stage, '.venv/bin/python'),
        ['-m', 'granian', '--version'],
        signal,
        'Arama sunucusu doğrulanamadı.',
      );
    } else {
      await run(
        stage,
        path.join(stage, 'bin/ollama'),
        ['--version'],
        signal,
        'Ollama bu bilgisayarda başlatılamadı.',
      );
    }
    signal.throwIfAborted();
    await rename(stage, dest);
    await rm(archive, { force: true });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function readPull(stream: Readable, progress: Progress) {
  let success = false;
  for await (const line of createInterface({ input: stream })) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as {
      status?: unknown;
      error?: unknown;
      completed?: unknown;
      total?: unknown;
    };
    if (row.error) throw new SetupError('Model indirilemedi. Bağlantını ve boş alanı kontrol et.');
    if (row.status === 'success') success = true;
    else if (typeof row.total === 'number' && row.total > 0)
      progress(
        'Qwen 2.5 · Model katmanı indiriliyor',
        typeof row.completed === 'number' ? row.completed : 0,
        row.total,
      );
    else
      progress(
        row.status === 'pulling manifest' ? 'Model bilgileri alınıyor' : 'Model doğrulanıyor',
      );
  }
  if (!success) throw new SetupError('Model indirmesi yarıda kaldı. Tekrar dene.');
}
export async function pullModel(port: number, signal: AbortSignal, progress: Progress) {
  progress('Ollama’ya bağlanılıyor');
  const response = await fetch('http://127.0.0.1:' + port + '/api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'qwen2.5:7b', stream: true }),
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body)
    throw new SetupError('Ollama model indirme isteğini kabul etmedi.');
  await readPull(Readable.fromWeb(response.body as ReadableStream<Uint8Array>), progress);
}
