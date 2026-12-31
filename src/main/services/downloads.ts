/** Every program the first setup may download. Versions, sizes and digests are fixed here. */
export interface Download {
  url: string;
  size: number;
  sha: string;
}
const target = (platform: NodeJS.Platform, arch: string) => `${platform}-${arch}`;

export const SEARCH_SOURCE: Download = {
  url: 'https://codeload.github.com/searxng/searxng/tar.gz/520f91eae68a3344ee7ae88809c52df5eaa80c11',
  size: 7089773,
  sha: '8b906f4dea21fdad8a8f46f10d0e2b8d94b6897c456934f1760b5048741096fd',
};

/** uv brings its own Python, so nothing has to be installed on the computer first. */
export const PYTHON_VERSION = '3.12.16';
const uv = (name: string, size: number, sha: string): Download => ({
  url: `https://github.com/astral-sh/uv/releases/download/0.14.0/uv-${name}`,
  size,
  sha,
});
const UV: Record<string, Download> = {
  'linux-x64': uv(
    'x86_64-unknown-linux-gnu.tar.gz',
    17300110,
    '5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9',
  ),
  'linux-arm64': uv(
    'aarch64-unknown-linux-gnu.tar.gz',
    16372297,
    '8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef',
  ),
  'darwin-x64': uv(
    'x86_64-apple-darwin.tar.gz',
    17705571,
    '07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45',
  ),
  'darwin-arm64': uv(
    'aarch64-apple-darwin.tar.gz',
    14761448,
    '9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1',
  ),
  'win32-x64': uv(
    'x86_64-pc-windows-msvc.zip',
    15809813,
    '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f',
  ),
};

const ollama = (name: string, size: number, sha: string): Download => ({
  url: `https://github.com/ollama/ollama/releases/download/v0.40.26/ollama-${name}`,
  size,
  sha,
});
const macModel = ollama(
  'darwin.tgz',
  199141603,
  '9398294c675959cbe0e01aa87682dc01efd36a38d307eaa7ce1ba4bae040ab3c',
);
const MODEL: Record<string, Download> = {
  'linux-x64': ollama(
    'linux-amd64.tar.zst',
    1757318934,
    'af4d3fd9162092b20626fcf1c28903d45fffe4b32a58a10343121467122a802d',
  ),
  'linux-arm64': ollama(
    'linux-arm64.tar.zst',
    1822722683,
    '9be76f2e6c315b9d60b4a4bdcf6620e91bb742ab238f0daffb71a4c8e110aaaa',
  ),
  'darwin-x64': macModel,
  'darwin-arm64': macModel,
  'win32-x64': ollama(
    'windows-amd64.zip',
    1812044673,
    '29af00634c3e9122d0c48bc4973b96b5a1fd62ce359b0a25043c36c522bfc891',
  ),
};

export const uvDownload = (platform = process.platform, arch: string = process.arch) =>
  UV[target(platform, arch)];
export const modelDownload = (platform = process.platform, arch: string = process.arch) =>
  MODEL[target(platform, arch)];
/** The model itself, fetched by Ollama. */
export const QWEN_BYTES = 4_700_000_000;
