// The parts every mock is made of. Colours are the dark column of
// docs/branding/README.md; change them there and in apps/web/src/theme.ts too.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const fontDir = join(dirname(require.resolve('@fontsource-variable/hanken-grotesk/package.json')), 'files');
const font = readFileSync(join(fontDir, 'hanken-grotesk-latin-wght-normal.woff2')).toString('base64');

const PATHS = {
  ask: '<path d="M4 4h16v12H9l-5 4z"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  home: '<path d="m3 11 9-8 9 8M5 9.500V21h5v-6h4v6h5V9.500"/>',
  gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100"/>',
  shield: '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/>',
  camera: '<path d="M4 7h4l1.500-2.500h5L16 7h4v12H4z"/><circle cx="12" cy="13" r="3.500"/>',
  up: '<path d="M12 20V5M5 12l7-7 7 7"/>', right: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', check: '<path d="m4 12 5.500 5.500L20 7"/>',
  pencil: '<path d="m4 20 1-5L16 4l4 4L9 19z"/>', back: '<path d="m15 5-7 7 7 7"/>',
  pin: '<path d="M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12z"/><circle cx="12" cy="9" r="2.500"/>',
  doc: '<path d="M6 3h8l4 4v14H6zM9 11h6M9 15h6"/>', search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 5 5"/>',
  undo: '<path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3"/>', link: '<path d="M10 14 20 4M14 4h6v6M18 14v6H4V6h6"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>', clip: '<path d="m20 11-8.500 8.500a5 5 0 0 1-7-7L13 4a3.300 3.300 0 0 1 5 5l-8.500 8.500a1.700 1.700 0 0 1-2.500-2.500L15 7"/>',
  cart: '<path d="M3 4h3l2.500 11H18l2.500-8H7"/><circle cx="10" cy="19.500" r="1.300"/><circle cx="17" cy="19.500" r="1.300"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', copy: '<path d="M8 8h12v12H8zM16 8V4H4v12h4"/>', more: '<path d="M5 12h.1M12 12h.1M19 12h.1" stroke-width="3"/>',
};
export const icon = (name, size = 20) =>
  `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;

// Flat drawings of invented things. Never a photo of a real one.
const ART = {
  drill: '<path d="M70 32h22v8H70z" fill="#a9b7b5"/><path d="M92 34h16v4H92z" fill="#dfe7e5"/><path d="M14 20h58v30H14z" fill="#e3b93c"/><path d="M14 20h28v30H14z" fill="#f3cb52"/><path d="M52 27h12v4H52zM52 35h12v4H52z" fill="#8f7420"/><path d="M22 50h22l-5 34H19z" fill="#c29a2b"/><path d="M44 54h6v9h-7z" fill="#39474a"/><path d="M10 82h38v17H10z" fill="#3d5054"/><path d="M10 82h19v17H10z" fill="#4b6267"/>',
  bulb: '<path d="M60 10a34 34 0 0 0-20 61v11h40V71a34 34 0 0 0-20-61z" fill="#ffe49a"/><path d="M60 10a34 34 0 0 1 20 61v11H60z" fill="#f3c24e"/><path d="M42 86h36v8H42zM46 98h28v8H46z" fill="#a9b7b5"/>',
  hammer: '<path d="M54 40h12v68H54z" fill="#c89a63"/><path d="M60 40h6v68h-6z" fill="#a87c49"/><path d="M26 18h56l12 12-4 4-12-4v10H26z" fill="#a9b7b5"/><path d="M26 18h16v22H26z" fill="#dfe7e5"/>',
  finder: '<rect x="36" y="12" width="48" height="96" rx="12" fill="#4b6267"/><path d="M60 12h12a12 12 0 0 1 12 12v72a12 12 0 0 1-12 12H60z" fill="#3d5054"/><rect x="45" y="24" width="30" height="24" rx="4" fill="#bfe3c4"/><circle cx="60" cy="74" r="10" fill="#f3cb52"/>',
  bits: '<rect x="14" y="30" width="92" height="62" rx="8" fill="#3d5054"/><path d="M14 60h92v24a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8z" fill="#4b6267"/><path d="M26 40h5v36h-5zM40 40h5v36h-5zM54 40h6v36h-6zM69 40h7v36h-7zM85 40h8v36h-8z" fill="#dfe7e5"/>',
  gloves: '<path d="M30 46V24a6 6 0 0 1 12 0v-8a6 6 0 0 1 12 0v6a6 6 0 0 1 12 0v6a6 6 0 0 1 12 0v32l10-10c6-5 13 2 9 8L78 88v18H36V88z" fill="#c8553d"/><path d="M36 88h42v18H36z" fill="#f2e7cf"/>',
};
export const art = (name, size = 52, extra = '') =>
  `<span class="thumb" style="width:${size}px;height:${size}px;${extra}"><svg viewBox="0 0 120 120" width="76%" height="76%">${ART[name]}</svg></span>`;
export const drawing = (name, x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">${ART[name]}</g>`;

// A stand-in for a real photo of any shape: [width, height, backdrop, drawing, x, y, scale].
const SHOTS = {
  drill: [400, 300, 'bench', 'drill', 95, 42, 1.85], finder: [300, 420, 'wall', 'finder', 70, 150, 1.35], bulb: [480, 270, 'shelf', 'bulb', 250, 96, 1.05],
  hammer: [420, 300, 'dark', 'hammer', 110, 50, 1.7], bits: [360, 360, 'white', 'bits', 48, 48, 2.2], gloves: [300, 400, 'bench', 'gloves', 45, 90, 1.75],
  bulbs: [480, 270, 'dark'], label: [420, 260, 'label'], drillbox: [360, 300, 'box'], drillback: [300, 300, 'wall', 'drill', 60, 90, 1.6], receipt: [300, 560, 'receipt'],
};
const BACK = {
  bench: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#5a5954"/><path d="M0 0h${w}L0 ${h * 0.5}z" fill="#6a6962"/><path d="M0 ${h * 0.78}h${w}v${h}H0z" fill="#c89a63"/><path d="M0 ${h * 0.93}h${w}v${h}H0z" fill="#9a7444"/>`,
  wall: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#8d9a94"/><path d="M0 0h${w * 0.5}v${h}H0z" fill="#9aa7a1"/><path d="M20 20h90v70H20z" fill="#dcc79f"/>`,
  shelf: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#4f5b5d"/><path d="M0 ${h * 0.84}h${w}v${h}H0z" fill="#c89a63"/><path d="M26 120h80v107H26z" fill="#c8553d"/><path d="M120 150h70v77h-70z" fill="#dcc79f"/><path d="M400 90h60v137h-60z" fill="#a9b7b5"/>`,
  dark: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#232321"/><path d="M0 ${h * 0.8}h${w}v${h}H0z" fill="#332a1f"/>`,
  white: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#fafaf8"/>`,
  box: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#4f5b5d"/><path d="M0 ${h * 0.84}h${w}v${h}H0z" fill="#c89a63"/><path d="M60 70h240v182H60z" fill="#26241f"/><path d="M60 70h240v46H60z" fill="#ffd02e"/><text x="80" y="104" font-size="30" font-weight="800" fill="#26241f">HALDEN</text>${drawing('drill', 110, 122, 1.15)}`,
  label: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#3d5054"/><rect x="30" y="34" width="360" height="192" rx="12" fill="#f2e7cf"/><text x="54" y="86" font-size="34" font-weight="800" fill="#26241f">HALDEN</text><text x="54" y="126" font-size="24" fill="#26241f">HD-18  18 V</text><text x="54" y="160" font-size="18" fill="#5f5b51">SN HX-0000-EXAMPLE</text><path d="M54 178h6v32h-6zM66 178h12v32H66zM84 178h4v32h-4zM96 178h14v32H96zM118 178h6v32h-6zM132 178h12v32h-12zM152 178h5v32h-5zM166 178h14v32h-14z" fill="#26241f"/>`,
  receipt: (w, h) => `<path d="M0 0h${w}v${h}H0z" fill="#f6f3ea"/><text x="30" y="60" font-size="26" font-weight="800" fill="#26241f">Northgate</text><text x="30" y="90" font-size="18" fill="#5f5b51">Order NG-20418</text>${[130, 165, 200, 235, 300, 335, 370, 435, 470].map((y, i) => `<path d="M30 ${y}h${120 + (i % 3) * 24}M220 ${y}h50" stroke="#8a8576" stroke-width="7"/>`).join('')}<path d="M30 268h240M30 402h240" stroke="#cfc9b8" stroke-width="2"/>`,
};
// fit: 'cover' fills the frame, keeping \`at\` (the thing) in view; 'contain' shows all of it.
export const shot = (name, { fit = 'cover', at = 'xMidYMid', style = '' } = {}) => {
  const [w, h, back, item, x, y, k] = SHOTS[name];
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" style="display:block;${style}" preserveAspectRatio="${at} ${fit === 'cover' ? 'slice' : 'meet'}">${BACK[back](w, h)}${item ? drawing(item, x, y, k) : ''}${name === 'bulbs' ? [0, 1, 2, 3, 4, 5, 6, 7].map((i) => drawing('bulb', 22 + (i % 4) * 108, i < 4 ? 6 : 112, 0.95)).join('') : ''}</svg>`;
};
export const frame = (inner, w, h, { r = 14, bg = '#292929', extra = '' } = {}) => `<div style="position:relative;width:${w};height:${h};border-radius:${r}px;overflow:hidden;background:${bg};flex:none;${extra}">${inner}<div style="position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)"></div></div>`;

const box = (n, x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="none" stroke="#ffd02e" stroke-width="3"/><circle cx="${x + 2}" cy="${y + 2}" r="13" fill="#ffd02e"/><text x="${x + 2}" y="${y + 7}" text-anchor="middle" font-size="14" font-weight="700" fill="#211a00">${n}</text>`;
export const garage = (boxes) => `<svg viewBox="0 0 716 430" width="100%" style="display:block" preserveAspectRatio="xMidYMid slice">
<path d="M0 0h716v330H0z" fill="#4a4a48"/><path d="M0 0h716L0 90z" fill="#565651"/><path d="M0 330h716v100H0z" fill="#333"/>
<path d="M40 70h190v12H40zM40 150h190v12H40zM40 230h190v12H40z" fill="#c89a63"/><path d="M46 60h8v210h-8zM216 60h8v210h-8z" fill="#8b6a40"/>
<path d="M66 36h50v34H66z" fill="#3d5054"/><path d="M126 46h70v24h-70z" fill="#c8553d"/><path d="M64 112h62v38H64z" fill="#dcc79f"/><path d="M140 122h34v28h-34z" fill="#a9b7b5"/><path d="M70 196h110v34H70z" fill="#4b6267"/>
<path d="M276 220h230v14H276z" fill="#c89a63"/><path d="M288 234h14v106h-14zM480 234h14v106h-14z" fill="#8b6a40"/><path d="M296 60h190v110H296z" fill="#3b3b39"/>${drawing('hammer', 310, 66, 0.75)}${drawing('finder', 392, 72, 0.7)}<path d="M326 190h64v30h-64z" fill="#e3b93c"/>
<path d="M552 110h124v230H552z" fill="#b8452f"/><path d="M614 110h62v230h-62z" fill="#a03a27"/><path d="M604 200h4v40h-4zM620 200h4v40h-4z" fill="#dfe7e5"/>
${boxes ? box(1, 30, 24, 206, 250) + box(2, 268, 182, 246, 162) + box(3, 542, 100, 144, 250) : ''}</svg>`;
export const bench = `<svg viewBox="0 0 716 430" width="100%" style="display:block" preserveAspectRatio="xMidYMid slice"><path d="M0 0h716v430H0z" fill="#4a4a48"/><path d="M0 0h716L0 120z" fill="#565651"/><path d="M0 345h716v85H0z" fill="#c89a63"/><path d="M0 385h716v45H0z" fill="#8b6a40"/><ellipse cx="330" cy="350" rx="170" ry="12" fill="#6d5230"/>${drawing('drill', 190, 30, 3.15)}<rect x="222" y="300" width="84" height="26" rx="3" fill="#f2e7cf"/><path d="M230 308h56M230 317h38" stroke="#8c3a22" stroke-width="4"/></svg>`;

export const invoice = `<div class="paper"><div class="row"><b style="font-size:19px">Northgate Hardware</b><span>Invoice</span></div>
<div class="row dim" style="margin-top:14px"><span>Order <mark>NG-20418</mark></span><span>Invoice <mark>77-3051</mark></span></div><div class="row dim"><span><mark>December 12, 2026</mark></span><span>Paid by card</span></div>
<hr><div class="row"><span><em>1</em> Halden HD-18 drill, 18 V</span><b>129.00</b></div><div class="row"><span><em>2</em> Drill bit set, 21 pieces</span><b>24.50</b></div><div class="row"><span><em>3</em> Work gloves, large × 2</span><b>18.00</b></div>
<hr><div class="row dim"><span>Shipping</span><span>6.00</span></div><div class="row dim"><span>Tax</span><span>12.00</span></div><div class="row"><b>Total USD</b><b>189.50</b></div>
<hr><div class="dim">Returns accepted until <mark>January 30, 2027</mark>.</div></div>`;

export const receipt = `<div class="paper"><div style="text-align:center"><b style="font-size:19px">Northgate Hardware</b><div class="dim"><mark>12/12/2026</mark> 10:42</div><div class="dim">Receipt <mark>NG-8830</mark></div></div>
<hr><div class="row"><span><em>1</em> HLDN BIT <mark>21PC</mark></span><b>24.50</b></div><div class="row"><span><em>2</em> LED A19 E26 <mark>4PK</mark></span><b>18.00</b></div><div class="row dim"><span style="padding-left:26px"><mark>QTY 2</mark> @ 9.00</span></div><div class="row"><span><em>3</em> WRK GLV LTHR LG</span><b>21.00</b></div><div class="row dim"><span style="padding-left:26px"><mark>QTY 3</mark> @ 7.00</span></div>
<hr><div class="row dim"><span>Tax</span><span>5.08</span></div><div class="row"><b>Total USD</b><b>68.58</b></div>
<hr><div class="dim" style="text-align:center">Returns until <mark>01/30/2027</mark></div></div>`;

export const button = (label, { ic, main, small, grow } = {}) => `<span class="btn${main ? ' main' : ''}${small ? ' small' : ''}"${grow ? ' style="flex:1"' : ''}>${ic ? icon(ic, 18) : ''}${label}</span>`;
export const chip = (label, kind = '') => `<span class="chip ${kind}">${label}</span>`;
export const field = (label, value, note = '', cls = '') => `<div class="field ${cls}"><label>${label}</label><div class="in">${value}</div>${note ? `<small>${note}</small>` : ''}</div>`;
export const tile = (name, kind = '') => `<span class="tile ${kind}">${icon(name)}</span>`;
export const row = (lead, title, sub, end = '') => `<div class="item">${lead}<div class="grow"><b>${title}</b><div class="dim">${sub}</div></div>${end}</div>`;
export const card = (title, body, end = '', cls = '') => `<section class="card ${cls}">${title ? `<header><h3>${title}</h3>${end}</header>` : ''}${body}</section>`;
export const me = (text) => `<div class="me">${text}</div>`;

const logo = `<svg width="30" height="30" viewBox="0 0 30 30"><rect width="30" height="30" rx="7" fill="#2b2b2b"/><rect x="6" y="6" width="8" height="8" rx="2.200" fill="#fff"/><rect x="16" y="6" width="8" height="8" rx="2.200" fill="#8c8c88"/><rect x="6" y="16" width="8" height="8" rx="2.200" fill="#8c8c88"/><rect x="16" y="16" width="8" height="8" rx="2.200" fill="#ffd02e"/></svg>`;
// The destinations the MVP ships (apps/web/src/config/navigation.ts).
const NAV = [['ask', 'Ask'], ['box', 'Inventory'], ['home', 'Properties'], ['gear', 'Settings']];
export const desktop = (active, body) => page(`<div class="desk"><nav><div class="brand">${logo}Inventra</div>${NAV.map(([i, n]) => `<div class="nav${n === active ? ' on' : ''}">${icon(i)}${n}</div>`).join('')}<hr><div class="nav">${icon('shield')}Administration</div></nav><main>${body}</main></div>`);
export const phone = (title, body, foot = '', { bar, back = true } = {}) => page(`<div class="phone"><header class="top">${back ? icon('back', 26) : logo}<h2>${title}</h2></header><div class="scroll">${body}</div>${foot ? `<footer>${foot}</footer>` : ''}${bar ? `<div class="bar">${NAV.map(([i, n]) => `<span class="${n === bar ? 'on' : ''}">${icon(i, 22)}${n}</span>`).join('')}</div>` : ''}</div>`);
export const composer = (text, filled) => `<div class="composer"><span class="sq">${icon('camera')}</span><span class="sq plain">${icon('clip')}</span><span class="grow ${filled ? '' : 'dim'}">${text}</span><span class="sq go">${icon('up')}</span></div>`;

const page = (body) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:HG;src:url(data:font/woff2;base64,${font});font-weight:100 900}
*{box-sizing:border-box;margin:0}body{background:#131313;color:#f4f4f2;font:400 16px/1.450 HG;-webkit-font-smoothing:antialiased}b{font-weight:600}
h1{font-size:31px;font-weight:800;letter-spacing:-.02em;line-height:1.200}h2{font-size:21px;font-weight:800;letter-spacing:-.02em}h3{font-size:18px;font-weight:700}
.dim{color:#b3b3af;font-size:14px}.grow{flex:1;min-width:0}.i{flex:none}hr{border:0;border-top:1px solid #3d3d3d;margin:14px 0}
.desk{display:flex;width:1440px;min-height:900px}nav{width:216px;border-right:1px solid #3d3d3d;padding:20px 14px;flex:none}.brand{display:flex;gap:10px;align-items:center;font-size:20px;font-weight:700;padding:0 10px 20px}
.nav{display:flex;gap:12px;align-items:center;height:44px;border-radius:12px;padding:0 13px;color:#b3b3af;margin-bottom:4px}.nav.on{background:#42350a;color:#ffd02e;font-weight:600}
main{flex:1;padding:28px 40px 40px;min-width:0}.head{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-bottom:24px}.cols{display:grid;gap:20px;align-items:start}.stack{display:grid;gap:20px}
.card{background:#1d1d1d;border:1px solid #3d3d3d;border-radius:20px;padding:20px}.card>header{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.card.in2{background:#292929;border:0;border-radius:16px;padding:16px}
.item{display:flex;gap:14px;align-items:center;padding:12px 0;border-top:1px solid #3d3d3d}.card.in2 .item:first-of-type{border-top:0}
.thumb,.tile{display:inline-flex;align-items:center;justify-content:center;background:#292929;border-radius:12px;flex:none}.card.in2 .thumb{background:#1d1d1d}.tile{width:40px;height:40px;color:#b3b3af}.tile.y{background:#42350a;color:#ffd02e}.tile.o{background:#4a2518;color:#ff9466}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;height:44px;padding:0 17px;border:1px solid #4a4a4a;border-radius:13px;font-weight:600;white-space:nowrap}.btn.main{background:#ffd02e;border-color:#ffd02e;color:#211a00}.btn.small{height:36px;padding:0 13px;font-size:14px}.btns{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.chip{display:inline-block;padding:3px 10px;border-radius:99px;background:#333;color:#d6d6d2;font-size:13px;font-weight:600;white-space:nowrap}.chip.y{background:#42350a;color:#ffd02e}.chip.o{background:#4a2518;color:#ff9466}
.field label{display:block;font-size:13px;color:#b3b3af;margin-bottom:5px}.field .in{background:#292929;border:1px solid #454545;border-radius:12px;padding:10px 13px;min-height:44px;display:flex;align-items:center;gap:8px;justify-content:space-between}.field small{display:block;color:#b3b3af;font-size:13px;margin-top:5px}.field.y .in{border-color:#ffd02e}.fields{display:grid;gap:13px}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.me{background:#42350a;border-radius:17px 17px 4px 17px;padding:11px 16px;margin:0 0 16px auto;width:fit-content;max-width:82%}.talk p{margin-bottom:14px}.attach{margin:0 0 6px auto;width:fit-content;display:flex;gap:10px;align-items:center;background:#292929;border-radius:14px;padding:8px 14px 8px 8px}
.composer{display:flex;gap:10px;align-items:center;background:#292929;border:1px solid #3d3d3d;border-radius:19px;padding:8px}.sq{width:44px;height:44px;border-radius:12px;background:#42350a;color:#ffd02e;display:flex;align-items:center;justify-content:center;flex:none}.sq.plain{background:none;color:#b3b3af;width:30px}.sq.go{background:#ffd02e;color:#211a00}
.photo{border-radius:20px;overflow:hidden;position:relative}.kv{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid #3d3d3d}.kv span:first-child{color:#b3b3af}.kv>span:last-child{font-weight:600;text-align:right}
.tick{width:24px;height:24px;border-radius:7px;background:#ffd02e;color:#211a00;display:flex;align-items:center;justify-content:center;flex:none}.tick.off{background:none;border:2px solid #6b6b67}
.num{width:26px;height:26px;border-radius:50%;background:#ffd02e;color:#211a00;font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center;flex:none}.src{color:#ffd02e;font-size:13px;display:inline-flex;gap:5px;align-items:center}
.paper{background:#f2efe6;color:#26241f;border-radius:14px;padding:30px;font-size:15px}.paper .row{display:flex;justify-content:space-between;padding:5px 0}.paper .dim{color:#5f5b51}.paper hr{border-color:#cfc9b8}.paper mark{background:#ffe08a;color:inherit;border-radius:4px;padding:1px 4px}.paper em{display:inline-flex;width:20px;height:20px;border-radius:50%;background:#ffd02e;font:700 12px HG;align-items:center;justify-content:center;margin-right:6px}
.phone{width:390px;min-height:844px;display:flex;flex-direction:column}.top{display:flex;gap:14px;align-items:center;padding:24px 16px 14px}.scroll{padding:0 16px 16px;flex:1}footer{padding:12px 16px 24px;display:flex;gap:10px;align-items:center}footer .composer{flex:1}.bar{display:flex;justify-content:space-around;border-top:1px solid #3d3d3d;padding:10px 0 18px;font-size:12px;color:#b3b3af}.bar span{display:grid;justify-items:center;gap:3px}.bar .on{color:#ffd02e;font-weight:600}
.toast{display:flex;align-items:center;gap:12px}
</style>${body}`;
