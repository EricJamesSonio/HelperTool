import { esc } from './highlight.js';

const EXT_ICON = {
  js: ['JS', '--yellow'],
  mjs: ['JS', '--yellow'],
  cjs: ['JS', '--yellow'],
  jsx: ['JSX', '--blue'],
  ts: ['TS', '--blue'],
  tsx: ['TSX', '--blue'],
  json: ['{}', '--yellow'],
  css: ['#', '--blue'],
  scss: ['S', '--purple'],
  less: ['L', '--blue'],
  html: ['<>', '--red'],
  htm: ['<>', '--red'],
  vue: ['V', '--green'],
  md: ['MD', '--accent'],
  py: ['PY', '--blue'],
  php: ['PHP', '--purple'],
  yml: ['Y', '--red'],
  yaml: ['Y', '--red'],
  env: ['.E', '--yellow'],
  sh: ['$', '--green'],
  svg: ['SV', '--yellow'],
  png: ['IMG', '--purple'],
  jpg: ['IMG', '--purple'],
  jpeg: ['IMG', '--purple'],
  jfif: ['IMG', '--purple'],
  gif: ['IMG', '--purple'],
  webp: ['IMG', '--purple'],
  avif: ['IMG', '--purple'],
  bmp: ['IMG', '--purple'],
  ico: ['IMG', '--purple'],
  mp4: ['VID', '--purple'],
  m4v: ['VID', '--purple'],
  webm: ['VID', '--purple'],
  ogv: ['VID', '--purple'],
  mov: ['VID', '--purple'],
  mkv: ['VID', '--purple'],
  avi: ['VID', '--purple'],
  mp3: ['AUD', '--green'],
  wav: ['AUD', '--green'],
  ogg: ['AUD', '--green'],
  flac: ['AUD', '--green'],
  m4a: ['AUD', '--green'],
  aac: ['AUD', '--green'],
  opus: ['AUD', '--green'],
  pdf: ['PDF', '--red'],
  ttf: ['Aa', '--text-muted'],
  otf: ['Aa', '--text-muted'],
  woff: ['Aa', '--text-muted'],
  woff2: ['Aa', '--text-muted'],
  zip: ['ZIP', '--yellow'],
  sql: ['DB', '--accent'],
  wasm: ['W', '--purple'],
  txt: ['TXT', '--text-muted'],
  log: ['LOG', '--text-muted'],
  lock: ['LK', '--text-muted'],
  prisma: ['P', '--purple'],
  go: ['GO', '--blue'],
  rs: ['RS', '--red'],
  java: ['J', '--red'],
  gitignore: ['G', '--red'],
  dockerignore: ['DK', '--blue'],
  ps1: ['PS', '--blue'],
  bat: ['BAT', '--green'],
  toml: ['T', '--yellow'],
  ini: ['INI', '--text-muted'],
  xml: ['<>', '--yellow'],
  c: ['C', '--blue'],
  cpp: ['C++', '--blue'],
  cs: ['C#', '--green'],
};
EXT_ICON.csv = ['CSV', '--green'];
EXT_ICON.tsv = ['TSV', '--green'];


const NAME_ICON = {
  'package.json': ['{}', '--green'],
  'package-lock.json': ['{}', '--text-muted'],
  'dockerfile': ['DK', '--blue'],
  'readme.md': ['i', '--blue'],
  '.docignore': ['G', '--red'],
};
const ICON_GROUP = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'ts', json: 'json',
  css: 'css', scss: 'css', less: 'css', html: 'html', htm: 'html', xml: 'html', vue: 'vue',
  md: 'md', py: 'py', php: 'php', sh: 'sh', bat: 'sh', ps1: 'sh',
  yml: 'cfg', yaml: 'cfg', env: 'cfg', toml: 'cfg', ini: 'cfg', gitignore: 'cfg', dockerignore: 'cfg', lock: 'cfg', prisma: 'cfg', wasm: 'cfg',
  sql: 'sql', svg: 'img', png: 'img', jpg: 'img', jpeg: 'img', jfif: 'img', gif: 'img', webp: 'img', avif: 'img', bmp: 'img', ico: 'img',
  mp4: 'vid', m4v: 'vid', webm: 'vid', ogv: 'vid', mov: 'vid', mkv: 'vid', avi: 'vid',
  mp3: 'aud', wav: 'aud', ogg: 'aud', flac: 'aud', m4a: 'aud', aac: 'aud', opus: 'aud',
  pdf: 'pdf', zip: 'zip', go: 'go', rs: 'rs', java: 'java', c: 'c', cpp: 'c', cs: 'c',
  txt: 'txt', log: 'txt', ttf: 'font', otf: 'font', woff: 'font', woff2: 'font',
};
ICON_GROUP.csv = 'sh';
ICON_GROUP.tsv = 'sh';



export function fileIcon(name) {
  const lower = String(name || '').toLowerCase();
  const i = lower.lastIndexOf('.');
  const ext = lower.indexOf('.env') === 0 ? 'env' : (i < 0 ? '' : lower.slice(i + 1));
  const ic = NAME_ICON[lower] || EXT_ICON[ext] || ['.', '--text-muted'];
  const g = ICON_GROUP[ext] || (lower === 'dockerfile' ? 'cfg' : '');
  return '<span class="ide-fi" data-g="' + g + '" style="color:var(' + ic[1] + ')">' + esc(ic[0]) + '</span>';
}
EXT_ICON.db = ['DB', '--green'];
EXT_ICON.db3 = ['DB', '--green'];
EXT_ICON.sqlite = ['DB', '--green'];
EXT_ICON.sqlite3 = ['DB', '--green'];
ICON_GROUP.db = 'sql';
ICON_GROUP.db3 = 'sql';
ICON_GROUP.sqlite = 'sql';
ICON_GROUP.sqlite3 = 'sql';
