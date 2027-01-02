#!/usr/bin/env node
// Pictures of the real CLI for apps/cli/README.md: runs the built CLI in tmux,
// reads the screen back with its colours and draws it as a PNG.
//
//   npm run build --workspace=cli && node scripts/cli-screens.mjs
//   node scripts/cli-screens.mjs --from <capture.ansi> --title "..." --out <file.png>
//
// The second form draws a saved `tmux capture-pane -e -p` capture, for a run
// that needs a server (an install, an update). Needs tmux and Playwright.
// Every value on screen is invented: the CLI runs with an empty home folder.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'apps/cli/docs/images');
const CLI = join(ROOT, 'apps/cli/dist/cli.js');
const { cliName } = JSON.parse(readFileSync(join(ROOT, 'packages/shared/identity.json'), 'utf8'));
const { chromium } = createRequire(import.meta.url)('playwright');

// The brand's dark theme (docs/branding/README.md).
const COLORS = { bg: '#131313', bar: '#1d1d1d', line: '#3d3d3d', text: '#f4f4f2', dim: '#8f8f8b' };
const ANSI16 = ['#3d3d3d', '#ff6b81', '#7ee2a8', '#ff9466', '#86adff', '#f2a0cc', '#7fd6e0', '#d6d6d2', '#8f8f8b', '#ff8a9b', '#9ceebf', '#ffd02e', '#a9c5ff', '#f7bddb', '#a5e6ee', '#ffffff'];

const escapeHtml = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function color256(n) {
  if (n < 16) return ANSI16[n];
  if (n >= 232) return `rgb(${Array(3).fill(8 + (n - 232) * 10)})`;
  const level = (v) => (v === 0 ? 0 : 55 + v * 40);
  return `rgb(${[Math.floor((n - 16) / 36), Math.floor((n - 16) / 6) % 6, (n - 16) % 6].map(level)})`;
}

/** SGR-coloured text to HTML spans. Other escape sequences are dropped. */
function toHtml(ansi) {
  let style = {};
  let html = '';
  for (const part of ansi.replace(/\u001b\][^\u0007\u001b]*(\u0007|\u001b\\)/g, '').split(/(\u001b\[[0-9;:]*[A-Za-z])/)) {
    const sgr = /^\u001b\[([0-9;:]*)m$/.exec(part);
    if (sgr) {
      const codes = (sgr[1] || '0').split(/[;:]/).map(Number);
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c === 0) style = {};
        else if (c === 1) style.bold = true;
        else if (c === 2) style.dim = true;
        else if (c === 7) style.inverse = true;
        else if (c === 27) style.inverse = false;
        else if (c === 22) style.bold = style.dim = false;
        else if (c === 39) delete style.fg;
        else if (c >= 30 && c <= 37) style.fg = ANSI16[c - 30];
        else if (c >= 90 && c <= 97) style.fg = ANSI16[c - 82];
        else if (c === 38 && codes[i + 1] === 2) (style.fg = `rgb(${codes.slice(i + 2, i + 5)})`), (i += 4);
        else if (c === 38 && codes[i + 1] === 5) (style.fg = color256(codes[i + 2])), (i += 2);
      }
    } else if (part && !part.startsWith('\u001b')) {
      const fg = style.fg ?? (style.dim ? COLORS.dim : COLORS.text);
      const css = style.inverse ? `color:${COLORS.bg};background:${fg}` : `color:${fg}`;
      html += `<span style="${css}${style.bold ? ';font-weight:700' : ''}">${escapeHtml(part)}</span>`;
    }
  }
  return html;
}

const page = (title, body) => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:transparent}
#w{display:inline-block;background:${COLORS.bg};border:1px solid ${COLORS.line};border-radius:12px;overflow:hidden}
#b{background:${COLORS.bar};border-bottom:1px solid ${COLORS.line};height:36px;display:flex;align-items:center;justify-content:center;position:relative;font:13px sans-serif;color:${COLORS.dim}}
#b i{position:absolute;left:16px;width:11px;height:11px;border-radius:3px;background:#ffd02e}
pre{margin:0;padding:20px 24px;font:14px/16px 'DejaVu Sans Mono',monospace}</style>
<div id="w"><div id="b"><i></i>${escapeHtml(title)}</div><pre>${body}</pre></div>`;

async function draw(browser, { ansi, title, out }) {
  const tab = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1600, height: 1000 } });
  await tab.setContent(page(title, toHtml(ansi.replace(/\s+$/, ''))));
  mkdirSync(dirname(out), { recursive: true });
  await tab.locator('#w').screenshot({ path: out, omitBackground: true });
  await tab.close();
  console.log(out);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);

// An invented household for the inventory commands' pictures.
const DRAWER = { id: 'd', path: ['Lake cabin', 'Utility room', 'Drawer 2'] };
const HALL = { id: 'h', path: ['Lake cabin', 'Hall closet'] };
const row = (productId, name, places) => ({ productId, assetId: null, name, unit: 'each', totalQuantity: places.reduce((sum, p) => sum + p.quantity, 0), places, unplacedQuantity: 0 });
const BULB = row('91443f5d-2a1d-4170-afc4-3fb57179b1b5', 'E26 bulb', [{ ...DRAWER, quantity: 4 }, { ...HALL, quantity: 2 }]);
const AA = row('77538469-872f-4902-8d8b-460e3aafabff', 'AA batteries', [{ ...DRAWER, quantity: 8 }]);
const lot = (id, productId, quantity) => ({ id, productId, quantity, placeId: 'd', place: { id: 'd', propertyName: 'Lake cabin', path: ['Utility room', 'Drawer 2'] } });
const place = (name, path, lots) => ({ id: name, name, kind: 'room', depth: path.length, path, contents: { lots, assets: 0 } });
const paged = (items) => ({ items, total: items.length });
const ANSWERS = {
  '/search': paged([BULB]),
  '/inventory': paged([AA]),
  '/properties': paged([{ id: 'p', name: 'Lake cabin', kind: 'cabin' }]),
  '/properties/p/places': [place('Hall closet', ['Hall closet'], 1), place('Utility room', ['Utility room'], 0), place('Drawer 2', ['Utility room', 'Drawer 2'], 2)],
  [`/products/${AA.productId}`]: { id: AA.productId, name: AA.name, unit: 'each', totalQuantity: 8, lots: [lot('l', AA.productId, 8)] },
  '/movements/use': { movement: { id: '0912a32a-170f-4eaa-9a36-6c654475c0a4', quantity: 2, lines: [] }, lots: [lot('l', AA.productId, 6)], total: 6 },
};
const household = createServer((request, response) => {
  const path = new URL(request.url, 'http://x').pathname.replace(/^\/api/, '');
  response.writeHead(ANSWERS[path] ? 200 : 404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ data: ANSWERS[path] }));
});

/** One CLI run in its own tmux server: `keys` are typed one by one, then the screen is read. */
async function capture({ name, args = [], commands, server = false, keys = [], columns = 84, rows = 32, loggedIn = false, wait = 1500, lines }) {
  const home = mkdtempSync(join(tmpdir(), 'cli-screens-'));
  const socket = `cli-screens-${process.pid}-${name}`;
  const tmux = (...a) => execFileSync('tmux', ['-L', socket, ...a], { encoding: 'utf8' });
  if (loggedIn) {
    mkdirSync(join(home, `.${cliName}`), { mode: 0o700 });
    writeFileSync(join(home, `.${cliName}`, 'config.json'), JSON.stringify({ serverUrl: 'https://inventra.example.test', token: 'pat_example' }), { mode: 0o600 });
  }
  const env = { HOME: home, PATH: process.env.PATH, LANG: 'C.UTF-8', COLORTERM: 'truecolor', [`${cliName.toUpperCase()}_NO_UPDATE_CHECK`]: '1' };
  if (server) Object.assign(env, { [`${cliName.toUpperCase()}_SERVER_URL`]: `http://127.0.0.1:${household.address().port}`, [`${cliName.toUpperCase()}_TOKEN`]: 'pat_example' });
  const quote = (words) => words.map((word) => `'${word}'`).join(' ');
  const base = ['env', '-i', ...Object.entries({ ...env, TERM: 'tmux-256color' }).map(([k, v]) => `${k}=${v}`), 'node', CLI];
  // `commands` are typed one after another, each under its own prompt line.
  const quoted = commands
    ? commands.map((words) => `printf '%s\\n' '$ ${cliName} ${words.map((w) => (w.includes(' ') ? `"${w}"` : w)).join(' ')}'; ${quote([...base, ...words])}; echo`).join('; ')
    : quote([...base, ...args]);
  try {
    tmux('-f', '/dev/null', 'new-session', '-d', '-x', String(columns), '-y', String(rows), `${quoted}; sleep 30`);
    tmux('set', '-g', 'status', 'off');
    await sleep(wait);
    for (const key of keys) {
      tmux('send-keys', key);
      await sleep(400);
    }
    return tmux('capture-pane', '-e', '-p').split('\n').slice(0, lines).join('\n');
  } finally {
    try {
      tmux('kill-server');
    } catch {
      // Already gone.
    }
    rmSync(home, { recursive: true, force: true });
  }
}

const SCREENS = [
  { name: 'menu', title: cliName },
  { name: 'menu-logged-in', title: `${cliName}, logged in`, loggedIn: true },
  { name: 'server', title: `${cliName}, Server`, keys: ['1'] },
  { name: 'deploy', title: `${cliName}, Deploy`, keys: ['1', '1'] },
  { name: 'find', title: `${cliName} find`, server: true, commands: [['find', 'e26 bulb']] },
  { name: 'use', title: `${cliName} use`, server: true, commands: [['use', 'AA batteries', '--quantity', '2']] },
  { name: 'places', title: `${cliName} places`, server: true, commands: [['places']] },
  { name: 'narrow', title: cliName, columns: 44 },
  { name: 'help', title: `${cliName} --help`, args: ['--help'], rows: 44 },
  { name: 'doctor', title: `${cliName} deploy doctor`, args: ['deploy', 'doctor'], columns: 110, rows: 80, wait: 8000, lines: 33 },
];

const browser = await chromium.launch();
await new Promise((done) => household.listen(0, '127.0.0.1', done));
try {
  if (arg('--from')) await draw(browser, { ansi: readFileSync(arg('--from'), 'utf8'), title: arg('--title') ?? cliName, out: resolve(arg('--out')) });
  else {
    const only = arg('--only')?.split(',');
    const wanted = SCREENS.filter((screen) => !only || only.includes(screen.name));
    const shots = await Promise.all(wanted.map(async (screen) => ({ ...screen, ansi: await capture(screen) })));
    for (const shot of shots) await draw(browser, { ansi: shot.ansi, title: shot.title, out: join(OUT, `${shot.name}.png`) });
  }
} finally {
  household.close();
  await browser.close();
}
