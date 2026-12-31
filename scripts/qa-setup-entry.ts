/** Run by qa-setup.mjs: really installs the parts into an empty profile and starts them. */
import { execFileSync } from 'node:child_process';
import { statSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  components,
  environmentPython,
  installTool,
  type Tool,
} from '../src/main/services/installer';
import { localServices, probe } from '../src/main/services/local-services';
import { ServiceSupervisor, type ServiceDefinition } from '../src/main/services/supervisor';

const [, , root = '', profile = '', ...flags] = process.argv;
const engine = path.join(root, 'engine');
const signal = new AbortController().signal;
// Other ports than the app's, so a running Context Browser is neither used nor disturbed.
const PORTS = { search: 28888, answers: 28767, model: 21529 };

const sizeOf = (folder: string): number =>
  readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((item) => item.isFile())
    .reduce((sum, item) => sum + statSync(path.join(item.parentPath, item.name)).size, 0);

let supervisor: ServiceSupervisor | null = null;
async function main() {
  const tools: Tool[] = flags.includes('--no-model')
    ? ['search', 'answers']
    : ['search', 'answers', 'model'];
  for (const tool of tools) {
    const start = Date.now();
    let last = '';
    await installTool({ profile, appPath: root, engine }, tool, signal, (message) => {
      if (message !== last) console.log(`  ${tool}: ${message}`);
      last = message;
    });
    console.log(`INSTALLED ${tool} in ${Math.round((Date.now() - start) / 1000)} s`);
  }
  console.log(`SIZE ${Math.round(sizeOf(components(profile)) / 1e6)} MB`);

  const at = (port: number) => `http://127.0.0.1:${port}`;
  const probes: Record<string, ServiceDefinition['probe']> = {
    search: () => probe(`${at(PORTS.search)}/healthz`, (body) => body.trim() === 'OK'),
    model: () => probe(`${at(PORTS.model)}/api/version`, (body) => body.includes('version')),
    answers: () => probe(`${at(PORTS.answers)}/health`, (body) => body.includes('model')),
  };
  const definitions = localServices(
    {
      env: { ...process.env, CONTEXT_BROWSER_ENGINE_DIR: engine },
      home: os.homedir(),
      appPath: root,
      resourcesPath: root,
      userData: profile,
      hasPackages: () => false,
    },
    PORTS.model,
  )
    .filter(({ id }) => tools.includes(id))
    .map((service) => ({
      ...service,
      args: service.args.map((arg) => (arg === '8888' ? String(PORTS.search) : arg)),
      env: { ...service.env, CONTEXT_AI_ANSWER_PORT: String(PORTS.answers) },
      probe: probes[service.id]!,
    }));
  for (const { id, command } of definitions)
    if (!command?.startsWith(components(profile))) throw new Error(`${id} uses ${command}`);

  const active = new ServiceSupervisor(definitions);
  supervisor = active;
  active.start();
  await Promise.all(definitions.map(({ id }) => active.ready(id, 60_000)));
  console.log('STATES', JSON.stringify(active.list()));
  if (active.list().some(({ state }) => state !== 'running')) throw new Error('Not running');

  // Search engines may refuse the address of a build machine, so the count is only shown.
  const reply = await fetch(`${at(PORTS.search)}/search?q=ankara&format=json`);
  const found = (await reply.json()) as { results: unknown[]; unresponsive_engines: unknown[] };
  if (!reply.ok) throw new Error(`Search HTTP ${reply.status}`);
  console.log(`SEARCH ${found.results.length} results`, JSON.stringify(found.unresponsive_engines));

  const python = environmentPython(path.join(components(profile), 'engine'));
  const page = execFileSync(
    python,
    [
      '-c',
      `import sys; sys.path.insert(0,'evaluation')
from auto_search import read_page, shutil
print('page', len(read_page('https://tr.wikipedia.org/wiki/Ankara')[1]))
shutil.which = lambda name: None
rows = read_page('https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf')[1]
print('pdf', rows[0]['text'])`,
    ],
    { cwd: engine, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } },
  );
  console.log('ENGINE', page.trim().replaceAll(/\s+/g, ' '));

  await active.stop();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  for (const { id, probe: ask } of definitions)
    if ((await ask()) === 'up') throw new Error(`${id} still runs after the app closed`);
  console.log('SETUP_PASS');
}
main().catch(async (error: unknown) => {
  console.error(error);
  await supervisor?.stop();
  process.exit(1);
});
