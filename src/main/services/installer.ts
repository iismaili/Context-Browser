import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { createZstdDecompress } from 'node:zlib';
import {
  modelDownload,
  PYTHON_VERSION,
  SEARCH_SOURCE,
  uvDownload,
  type Download,
} from './downloads';

/** search: SearXNG. model: Ollama. answers: the Python packages of the research engine. */
export type Tool = 'search' | 'model' | 'answers';
export type Progress = (message: string, done?: number, total?: number) => void;
export class SetupError extends Error {}

const windows = process.platform === 'win32';
export const components = (profile: string) => path.join(profile, 'components-v1');
/** Python of an environment made by this installer. */
export const environmentPython = (folder: string) =>
  path.join(folder, windows ? '.venv/Scripts/python.exe' : '.venv/bin/python');
/** The archives of Ollama are laid out differently on each system. */
export const ollamaProgram = (folder: string) =>
  path.join(
    folder,
    windows ? 'ollama.exe' : process.platform === 'darwin' ? 'ollama' : 'bin/ollama',
  );

const STALL_MS = 90_000;
const ATTEMPTS = 3;
const PASSED = [
  'PATH HOME USER LANG TMPDIR HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY https_proxy http_proxy no_proxy',
  'SystemRoot SystemDrive windir ComSpec PATHEXT TEMP TMP USERPROFILE LOCALAPPDATA APPDATA ProgramData',
].flatMap((names) => names.split(' '));

interface Command {
  cwd: string;
  signal: AbortSignal;
  problem: string;
  env?: NodeJS.ProcessEnv;
  input?: (stdin: NodeJS.WritableStream) => Promise<void>;
}

/** Run a program to its end; cancelling also ends everything it started. */
async function run(cmd: string, args: string[], { cwd, signal, problem, env, input }: Command) {
  signal.throwIfAborted();
  const passed = PASSED.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []));
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'],
      detached: !windows,
      windowsHide: true,
      env: { ...(Object.fromEntries(passed) as NodeJS.ProcessEnv), PYTHONUTF8: '1', ...env },
    });
    let said = '';
    child.stderr?.on('data', (text: Buffer) => (said = (said + text.toString()).slice(-2000)));
    const cancel = () => {
      if (!child.pid) return;
      if (windows)
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }).on(
          'error',
          () => child.kill(),
        );
      else
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* The command already exited. */
        }
    };
    signal.addEventListener('abort', cancel, { once: true });
    child.once('error', (cause) => reject(new SetupError(problem, { cause })));
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel);
      if (code === 0) resolve();
      else reject(new SetupError(problem, { cause: `${path.basename(cmd)} ${code}: ${said}` }));
    });
    if (input && child.stdin) input(child.stdin).catch(cancel);
  });
  signal.throwIfAborted();
}

export async function checkFile(file: string, sha: string, signal: AbortSignal) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { signal })) hash.update(bytes as Buffer);
  return hash.digest('hex') === sha;
}

/** Get the missing rest of a file. A server that cannot continue sends it from the start. */
export async function fetchRest(
  file: string,
  { url, size }: Pick<Download, 'url' | 'size'>,
  signal: AbortSignal,
  report: (done: number) => void,
) {
  const have = existsSync(file) ? (await stat(file)).size : 0;
  const stalled = new AbortController();
  let timer = setTimeout(() => stalled.abort(), STALL_MS);
  try {
    const response = await fetch(url, {
      headers: have ? { Range: `bytes=${have}-` } : {},
      signal: AbortSignal.any([signal, stalled.signal]),
    });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const continued = response.status === 206;
    let done = continued ? have : 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, next) {
        clearTimeout(timer);
        timer = setTimeout(() => stalled.abort(), STALL_MS);
        done += chunk.length;
        report(done);
        next(done > size ? new Error('Larger than expected') : null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
      count,
      createWriteStream(file, { flags: continued ? 'a' : 'w' }),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function download(
  root: string,
  source: Download,
  label: string,
  signal: AbortSignal,
  progress: Progress,
) {
  const { size, sha } = source;
  const file = path.join(root, sha + '.part');
  const bytes = async () => (existsSync(file) ? (await stat(file)).size : 0);
  if ((await bytes()) > size) await rm(file);
  let shown = 0;
  const report = (done: number) => {
    if (Date.now() - shown < 350) return;
    shown = Date.now();
    progress(label, done, size);
  };
  progress(label, await bytes(), size);
  for (let attempt = 1; (await bytes()) < size; attempt++) {
    try {
      await fetchRest(file, source, signal, report);
    } catch {
      signal.throwIfAborted();
    }
    if ((await bytes()) < size && attempt >= ATTEMPTS)
      throw new SetupError('İndirme kesildi. Bağlantını kontrol edip tekrar dene.');
  }
  progress('Dosya bütünlüğü kontrol ediliyor');
  if (!(await checkFile(file, sha, signal))) {
    await rm(file);
    throw new SetupError('Dosya doğrulanamadı. Kurulmadı. Tekrar indirerek dene.');
  }
  return file;
}

async function extract(archive: string, url: string, stage: string, signal: AbortSignal) {
  const zstd = url.endsWith('.zst');
  const tar = windows
    ? path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32/tar.exe')
    : 'tar';
  // Both the GNU and the BSD program (Windows, macOS) understand these options.
  // A relative path, as the one of Windows cannot open every letter a user name may have.
  const args = ['-x', '-o', '-f', zstd ? '-' : path.relative(stage, archive)];
  if (url === SEARCH_SOURCE.url) args.push('--strip-components=1', '--exclude=*/utils/*');
  else if (url.includes('/uv-') && !url.endsWith('.zip')) args.push('--strip-components=1');
  await run(tar, args, {
    cwd: stage,
    signal,
    problem: 'Arşiv açılamadı. Boş alanı kontrol edip tekrar dene.',
    ...(zstd
      ? {
          input: (stdin) =>
            pipeline(createReadStream(archive), createZstdDecompress(), stdin, { signal }),
        }
      : {}),
  });
}

export async function checkSpace(folder: string, needed: number) {
  const disk = await statfs(folder);
  if (disk.bavail * disk.bsize < needed)
    throw new SetupError(
      'Yeterli boş alan yok. En az ' + Math.ceil(needed / 1e9) + ' GB boş alan gerekiyor.',
    );
}

/** Virus scanners hold new programs open for a moment on Windows. */
async function moveInto(stage: string, dest: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(stage, dest);
    } catch (error) {
      if (!windows || attempt >= 20) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

/** Fill a folder beside its final place, so a half installation is never used. */
async function build(root: string, name: string, fill: (stage: string) => Promise<void>) {
  const dest = path.join(root, name);
  const stage = await mkdtemp(path.join(root, '.stage-'));
  try {
    await fill(stage);
    await rm(dest, { recursive: true, force: true, maxRetries: 5 });
    await moveInto(stage, dest);
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function patch(file: string, from: string, to: string) {
  const text = await readFile(file, 'utf8');
  if (!text.includes(from)) throw new SetupError('Arama sunucusu hazırlanamadı.');
  await writeFile(file, text.replace(from, to));
}

/** An environment with its own Python; the Python of the computer is neither needed nor changed. */
async function environment(
  root: string,
  stage: string,
  requirements: string[],
  signal: AbortSignal,
  progress: Progress,
) {
  const source = uvDownload();
  if (!source) throw new SetupError('Bu işlemci türü için otomatik kurulum yok.');
  const uv = path.join(root, 'uv', windows ? 'uv.exe' : 'uv');
  if (!existsSync(uv)) {
    const archive = await download(root, source, 'Kurulum aracı indiriliyor', signal, progress);
    await build(root, 'uv', (folder) => extract(archive, source.url, folder, signal));
    await rm(archive, { force: true });
  }
  const cache = path.join(root, 'uv-cache');
  const call = (args: string[], problem: string) =>
    run(uv, args, {
      cwd: stage,
      signal,
      problem,
      env: {
        UV_PYTHON_INSTALL_DIR: path.join(root, 'python'),
        UV_PYTHON_PREFERENCE: 'only-managed',
        UV_PYTHON_INSTALL_BIN: '0',
        UV_PYTHON_INSTALL_REGISTRY: '0',
        UV_CACHE_DIR: cache,
        UV_NO_CONFIG: '1',
      },
    });
  const network = 'İnternet bağlantını ve boş alanı kontrol edip tekrar dene.';
  try {
    progress('Python hazırlanıyor');
    await call(['python', 'install', PYTHON_VERSION], 'Python kurulamadı. ' + network);
    await call(['venv', '--python', PYTHON_VERSION, '.venv'], 'Python ortamı oluşturulamadı.');
    progress('Python paketleri indiriliyor ve kuruluyor');
    await call(
      [
        ...['pip', 'install', '--python', environmentPython(stage), '--only-binary', ':all:'],
        ...requirements.flatMap((file) => ['-r', file]),
      ],
      'Paketler kurulamadı. ' + network,
    );
  } finally {
    await rm(cache, { recursive: true, force: true, maxRetries: 5 });
  }
}

export interface Folders {
  profile: string;
  appPath: string;
  /** Folder of the research engine, null when the app came without it. */
  engine: string | null;
}

export async function installTool(
  { profile, appPath, engine }: Folders,
  tool: Tool,
  signal: AbortSignal,
  progress: Progress,
) {
  const root = components(profile);
  await mkdir(root, { recursive: true, mode: 0o700 });
  if (tool === 'model') {
    const source = modelDownload();
    if (!source) throw new SetupError('Bu işlemci türü için otomatik kurulum yok.');
    await checkSpace(root, source.size * 3);
    const archive = await download(root, source, 'Ollama indiriliyor', signal, progress);
    await build(root, tool, async (stage) => {
      progress('Arşiv açılıyor');
      await extract(archive, source.url, stage, signal);
      await run(ollamaProgram(stage), ['--version'], {
        cwd: stage,
        signal,
        problem: 'Ollama bu bilgisayarda başlatılamadı.',
      });
    });
    await rm(archive, { force: true });
    return;
  }
  await checkSpace(root, 1_000_000_000);
  if (tool === 'answers') {
    if (!engine) throw new SetupError('Yanıt motoru bulunamadı. Uygulamayı yeniden kur.');
    await build(root, 'engine', (stage) =>
      environment(root, stage, [path.join(engine, 'requirements.txt')], signal, progress),
    );
    return;
  }
  const archive = await download(root, SEARCH_SOURCE, 'SearXNG indiriliyor', signal, progress);
  await build(root, tool, async (stage) => {
    await extract(archive, SEARCH_SOURCE.url, stage, signal);
    await patch(
      path.join(stage, 'searx/network/client.py'),
      'DEFAULT_IMPERSONATE = "chrome"',
      'DEFAULT_IMPERSONATE = "none"',
    );
    // Windows has no such module; it only names the user in one error message.
    await patch(
      path.join(stage, 'searx/valkeydb.py'),
      '\nimport pwd\n',
      '\ntry:\n    import pwd\nexcept ImportError:\n    pwd = None\n',
    );
    const config = await readFile(path.join(appPath, 'packaging/searxng-settings.yml'), 'utf8');
    await writeFile(
      path.join(stage, 'settings.yml'),
      config.replace('CHANGE_ME', randomBytes(32).toString('hex')),
      { mode: 0o600 },
    );
    const lists = ['requirements.txt', 'requirements-server.txt'];
    await environment(root, stage, lists, signal, progress);
    await run(environmentPython(stage), ['-c', 'import granian, searx.valkeydb'], {
      cwd: stage,
      signal,
      problem: 'Arama sunucusu doğrulanamadı.',
      env: { SEARXNG_SETTINGS_PATH: path.join(stage, 'settings.yml') },
    });
  });
  await rm(archive, { force: true });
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
