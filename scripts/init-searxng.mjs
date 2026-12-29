/** Prepare a private, local SearXNG configuration; never start a service or contact the network. */
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = path.join(root, '.user-data', 'searxng');
const config = path.join(runtime, 'config');
const data = path.join(runtime, 'data');

const origin = 'http://127.0.0.1:8080';

try {
  await mkdir(config, { recursive: true, mode: 0o700 });
  await mkdir(data, { recursive: true, mode: 0o700 });

  // Keep the generated secret out of tracked source, arguments and console output.
  const settings = [
    'use_default_settings: true',
    'general:',
    '  debug: false',
    'search:',
    '  formats:',
    '    - html',
    '    - json',
    'server:',
    '  base_url: "' + origin + '"',
    '  secret_key: "' + randomBytes(32).toString('hex') + '"',
    '  public_instance: false',
    '  limiter: false',
    '  image_proxy: false',
    '',
  ].join('\n');
  await writeFile(path.join(config, 'settings.yml'), settings, {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('R10_CONFIG_READY: .user-data/searxng/config/settings.yml');
  console.log('Local origin: ' + origin + ' (service not started)');
} catch (error) {
  if (error?.code === 'EEXIST') {
    console.error('R10_CONFIG_EXISTS: existing settings preserved; review before starting.');
    process.exitCode = 2;
  } else {
    console.error('R10_CONFIG_FAILED: could not prepare the local configuration.');
    process.exitCode = 1;
  }
}
