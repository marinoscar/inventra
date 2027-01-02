// The household objects of the capture evaluation set, drawn as SVG. Every object is
// invented and unbranded. A drawing fills the box [0, w] x [0, h]; its base is y = h.

/** Darker (amount < 0) or lighter (amount > 0) version of a `#rrggbb` colour. */
export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v) => Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => mix(v).toString(16).padStart(2, '0')).join('')}`;
}

let gradientId = 0;
export const resetIds = () => {
  gradientId = 0;
};

/** A left-lit gradient: returns its definition and the paint that uses it. */
function lit(color, vertical = false) {
  const id = `g${(gradientId += 1)}`;
  const axis = vertical ? 'x1="0" y1="0" x2="0" y2="1"' : 'x1="0" y1="0" x2="1" y2="0"';
  return {
    def: `<linearGradient id="${id}" ${axis}><stop offset="0" stop-color="${shade(color, -0.15)}"/><stop offset="0.3" stop-color="${shade(color, 0.28)}"/><stop offset="1" stop-color="${shade(color, -0.4)}"/></linearGradient>`,
    fill: `url(#${id})`,
  };
}

const rect = (x, y, w, h, fill, r = 0, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
const ellipse = (cx, cy, rx, ry, fill, extra = '') => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const line = (d, color, width, extra = '') => path(d, 'none', `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}`);
export const text = (x, y, value, size, color = '#222', extra = '') =>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans" font-weight="bold" font-size="${size}" text-anchor="middle" fill="${color}" ${extra}>${value}</text>`;

/** A solid body: gradient fill with its definition. */
function body(color, make, vertical) {
  const paint = lit(color, vertical);
  return paint.def + make(paint.fill);
}
const box3 = (x, y, w, h, color, r = 6) => body(color, (f) => rect(x, y, w, h, f, r));
/** A standing cylinder with a visible top. */
const cylinder = (x, y, w, h, color, top = shade(color, 0.35)) =>
  body(color, (f) => path(`M${x} ${y} v${h} a${w / 2} ${w / 10} 0 0 0 ${w} 0 v${-h} z`, f)) + ellipse(x + w / 2, y, w / 2, w / 10, top);

const STEEL = '#9aa1a8';
const DARK = '#2e3237';
const WOOD = '#b27c45';

/** A printed paper label with up to three lines. */
function label(cx, y, w, lines, size = 20) {
  const h = lines.length * (size + 8) + 12;
  return rect(cx - w / 2, y, w, h, '#f4f1e8', 4) + lines.map((value, i) => text(cx, y + (i + 1) * (size + 8), value, size)).join('');
}

export const DRAW = {
  // ---- tools
  hammer: { w: 120, h: 270, draw: () => box3(47, 60, 28, 205, WOOD, 10) + box3(45, 180, 32, 88, DARK, 12) + box3(18, 28, 82, 44, '#6f767e', 8) + body('#6f767e', (f) => path('M20 30 C2 28 -2 48 6 68 C12 50 16 48 24 48 Z', f)) },
  screwdriver: { w: 60, h: 280, draw: ({ color = '#c8362f' }) => box3(25, 110, 10, 160, STEEL, 2) + path('M25 268 L30 280 L35 268 Z', shade(STEEL, -0.3)) + box3(8, 5, 44, 115, color, 20) + [20, 30, 40].map((x) => line(`M${x} 30 v70`, shade(color, -0.4), 3)).join('') },
  wrench: { w: 90, h: 270, draw: () => box3(32, 60, 26, 190, STEEL, 12) + body(STEEL, (f) => path('M45 2 C10 2 2 40 20 66 L70 66 C88 44 84 12 62 4 L60 32 L34 40 L30 8 Z', f)) + ellipse(45, 55, 16, 8, shade(STEEL, -0.45)) + ellipse(45, 230, 7, 7, DARK) },
  drill: { w: 260, h: 250, draw: ({ color = '#2f6f4e' }) => box3(2, 66, 50, 14, STEEL, 2) + box3(45, 55, 34, 36, DARK, 6) + box3(74, 30, 170, 88, color, 30) + body(color, (f) => path('M130 112 L185 112 L172 200 L125 200 Z', f)) + box3(112, 96, 16, 34, '#d8382c', 6) + box3(108, 198, 86, 48, DARK, 8) + [170, 190, 210].map((x) => line(`M${x} 52 v44`, shade(color, -0.45), 6)).join('') },
  tapeMeasure: { w: 170, h: 130, draw: ({ color = '#e0b422' }) => rect(110, 106, 60, 18, '#f2d34a') + [118, 128, 138, 148, 158].map((x) => line(`M${x} 106 v8`, '#222', 2)).join('') + box3(5, 5, 130, 122, color, 40) + ellipse(68, 66, 34, 34, DARK) + ellipse(68, 66, 12, 12, STEEL) },
  pliers: { w: 130, h: 250, draw: () => line('M55 120 C30 170 25 200 28 238', '#c8362f', 24) + line('M75 120 C100 170 105 200 102 238', '#c8362f', 24) + body(STEEL, (f) => path('M48 10 L62 10 L66 100 L90 128 L74 140 L48 112 Z M68 10 L82 10 L82 112 L56 140 L40 128 L64 100 Z', f)) + ellipse(65, 115, 10, 10, DARK) },
  handSaw: { w: 380, h: 140, draw: () => body(STEEL, (f) => path(`M100 30 L376 62 L376 88 L100 118 Z`, f)) + line(`M104 116 ${Array.from({ length: 27 }, (_, i) => `L${109 + i * 10} ${123 - i * 1.15} L${114 + i * 10} ${115 - i * 1.15}`).join(' ')}`, shade(STEEL, -0.35), 2) + body(WOOD, (f) => path('M5 30 Q5 10 30 12 L110 24 L112 124 L30 136 Q5 138 8 110 Z M35 52 Q28 74 36 100 L70 96 L70 56 Z', f, 'fill-rule="evenodd"')) },
  utilityKnife: { w: 250, h: 70, draw: ({ color = '#d9862b' }) => path('M190 22 L248 36 L196 48 Z', '#c3c8cd') + line('M205 28 l8 16 M222 31 l8 12', '#777', 2) + box3(5, 14, 195, 44, color, 14) + box3(80, 8, 40, 14, DARK, 4) },
  level: { w: 400, h: 70, draw: ({ color = '#d6a71f' }) => box3(2, 8, 396, 56, color, 5) + [70, 200, 330].map((x) => rect(x - 28, 22, 56, 28, DARK, 12) + rect(x - 20, 28, 40, 16, '#bfe36a', 8) + ellipse(x + 2, 36, 8, 7, '#f4ffd8')).join('') },
  // ---- lighting and batteries
  ledBulb: { w: 120, h: 180, draw: () => body('#e9e6da', (f) => path('M60 4 C110 4 126 66 94 100 C84 111 82 118 82 128 L38 128 C38 118 36 111 26 100 C-6 66 10 4 60 4 Z', f)) + box3(38, 126, 44, 40, STEEL, 4) + [134, 144, 154].map((y) => line(`M38 ${y} L82 ${y + 4}`, shade(STEEL, -0.4), 3)).join('') + ellipse(60, 170, 12, 8, DARK) },
  bulbBox: { w: 170, h: 220, draw: ({ lines = ['LED BULB', 'E26  9 W', '2700 K'] }) => box3(5, 5, 160, 212, '#4a6f9c', 6) + label(85, 22, 134, lines, 19) + ellipse(85, 158, 30, 30, '#f3ecc6') + rect(70, 184, 30, 20, STEEL, 3) },
  tableLamp: { w: 210, h: 300, draw: ({ color = '#e8dcc0' }) => ellipse(105, 286, 62, 13, shade(DARK, 0.1)) + box3(97, 100, 16, 186, STEEL, 3) + body(color, (f) => path('M52 8 L158 8 L205 130 Q105 150 5 130 Z', f)) + ellipse(105, 8, 53, 8, shade(color, -0.25)) + line('M165 286 C200 290 190 260 208 262', DARK, 5) },
  batteryAA: { w: 56, h: 200, draw: ({ color = '#33495f', size = 'AA', extra = [] }) => box3(19, 2, 18, 14, STEEL, 3) + box3(3, 14, 50, 182, color, 9) + rect(3, 30, 50, 34, shade('#d9a531', 0)) + text(28, 118, size, 24, '#fff') + extra.map((value, i) => text(28, 150 + i * 22, value, 12, '#fff')).join('') + text(28, 52, '+', 22) },
  battery9V: { w: 110, h: 180, draw: () => ellipse(32, 20, 16, 13, STEEL) + ellipse(78, 20, 20, 15, shade(STEEL, -0.2)) + ellipse(78, 20, 9, 7, DARK) + box3(6, 26, 98, 150, '#3d3f45', 8) + rect(6, 60, 98, 70, '#c9a227') + text(55, 108, '9V', 38) },
  coinCell: { w: 110, h: 110, draw: () => body(STEEL, (f) => ellipse(55, 55, 52, 52, f)) + ellipse(55, 55, 42, 42, 'none', `stroke="${shade(STEEL, -0.25)}" stroke-width="3"`) + text(55, 52, 'CR2032', 17) + text(55, 76, '3V  +', 15) },
  batteryPack: { w: 240, h: 260, draw: ({ size = 'AA', lines = [] }) => rect(4, 4, 232, 252, '#d7dde2', 12) + ellipse(120, 24, 24, 9, '#6b7076') + [0, 1, 2, 3].map((i) => `<g transform="translate(${18 + i * 53} 44) scale(0.82)">${DRAW.batteryAA.draw({ size })}</g>`).join('') + (lines.length ? label(120, 210 - (lines.length - 1) * 26, 214, lines, 18) : '') },
  // ---- filters and hardware
  filter: { w: 300, h: 380, draw: ({ lines = ['16 x 25 x 1 in', 'MERV 8'] }) => box3(2, 2, 296, 376, '#b9a37a', 4) + rect(22, 22, 256, 336, '#eef0ea') + Array.from({ length: 16 }, (_, i) => path(`M${22 + i * 16} 22 h8 v336 h-8 z`, '#cfd3c9')).join('') + line('M22 22 L278 358 M278 22 L22 358', '#b9a37a', 6) + label(150, 150, 210, lines, 22) },
  screw: { w: 40, h: 150, draw: () => box3(14, 20, 12, 108, STEEL, 2) + path('M14 128 L20 148 L26 128 Z', shade(STEEL, -0.2)) + Array.from({ length: 9 }, (_, i) => line(`M11 ${44 + i * 10} L29 ${50 + i * 10}`, shade(STEEL, -0.35), 3)).join('') + box3(3, 5, 34, 18, STEEL, 6) + line('M12 10 h16', DARK, 4) },
  nail: { w: 30, h: 160, draw: () => box3(12, 12, 7, 132, STEEL, 1) + path('M12 144 L15.5 158 L19 144 Z', shade(STEEL, -0.2)) + ellipse(15, 11, 14, 6, shade(STEEL, 0.1)) },
  anchor: { w: 44, h: 130, draw: () => box3(6, 4, 32, 14, '#d8c9a3', 3) + body('#d8c9a3', (f) => path('M12 16 L32 16 L28 126 L16 126 Z', f)) + [34, 54, 74, 94].map((y) => line(`M8 ${y + 8} L15 ${y} M36 ${y + 8} L29 ${y}`, '#b9a77c', 5)).join('') + line('M22 60 v66', '#8d7f5c', 3) },
  pipeFitting: { w: 170, h: 170, draw: () => body('#b8733d', (f) => path('M20 20 H70 V85 Q70 100 85 100 H150 V150 H80 Q20 150 20 90 Z', f)) + box3(14, 10, 62, 22, '#c98a52', 4) + box3(138, 94, 22, 62, '#c98a52', 4) + ellipse(45, 11, 26, 7, DARK) },
  screwJar: { w: 190, h: 250, draw: ({ seed = 3 }) => { let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const heap = Array.from({ length: 130 }, () => { const x = 28 + r() * 134; const y = 105 + r() * 128; return `<g transform="translate(${x} ${y}) rotate(${r() * 360}) scale(0.34) translate(-20 -75)">${DRAW.screw.draw()}</g>`; }).join(''); return rect(12, 40, 166, 206, '#cfe3ea', 22, 'opacity="0.55"') + heap + rect(12, 40, 166, 206, 'none', 22, 'stroke="#eaf6fa" stroke-width="5"') + line('M30 70 v150', '#ffffff', 9, 'opacity="0.6"') + box3(28, 8, 134, 40, '#8a9097', 8); } },
  // ---- supplies
  paintCan: { w: 190, h: 230, draw: ({ color = '#2f62a8', lines = ['PAINT', '1 gal'] }) => line('M12 44 C20 -20 170 -20 178 44', STEEL, 5) + cylinder(10, 45, 170, 170, '#c4c9ce') + ellipse(95, 45, 70, 12, color) + body(color, (f) => path('M10 80 v100 a85 17 0 0 0 170 0 v-100 a85 17 0 0 1 -170 0 z', f)) + label(95, 112, 120, lines, 22) },
  tapeRoll: { w: 180, h: 110, draw: ({ color = '#8d9197' }) => body(color, (f) => path('M4 40 v30 a86 36 0 0 0 172 0 v-30 z', f)) + ellipse(90, 40, 86, 36, shade(color, 0.25)) + ellipse(90, 40, 40, 17, '#a58a63') + ellipse(90, 42, 30, 11, '#4a4038') },
  bottle: { w: 120, h: 260, draw: ({ color = '#4d9a7f', lines = [] }) => box3(42, 4, 36, 32, '#e9e9e4', 5) + body(color, (f) => path('M44 34 h32 C76 60 112 66 112 100 V238 Q112 254 96 254 H24 Q8 254 8 238 V100 C8 66 44 60 44 34 Z', f)) + (lines.length ? label(60, 124, 94, lines, 13) : '') },
  sprayBottle: { w: 140, h: 270, draw: ({ color = '#7fb7d9' }) => box3(55, 50, 30, 30, '#eee', 3) + body('#e8e8e8', (f) => path('M30 20 H110 V48 H80 L80 52 H58 L50 40 H20 V28 Z', f)) + line('M82 52 C96 70 96 86 88 98', '#d5d5d5', 10) + body(color, (f) => path('M55 78 h30 C90 110 122 120 122 160 V252 Q122 266 108 266 H32 Q18 266 18 252 V160 C18 120 50 110 55 78 Z', f), false) },
  paperTowel: { w: 140, h: 240, draw: () => cylinder(8, 25, 124, 200, '#e6e4df') + ellipse(70, 25, 24, 7, '#8f7a58') + [70, 120, 170].map((y) => line(`M8 ${y} a62 13 0 0 0 124 0`, '#bdbab2', 2, 'stroke-dasharray="4 6"')).join('') },
  sponge: { w: 180, h: 90, draw: ({ color = '#e3c53c' }) => box3(6, 8, 168, 28, '#3f7d4a', 10) + box3(6, 30, 168, 56, color, 12) + [[30, 50], [62, 68], [95, 48], [128, 70], [152, 52]].map(([x, y]) => ellipse(x, y, 6, 4, shade(color, -0.35))).join('') },
  // ---- appliances
  toaster: { w: 260, h: 190, draw: ({ color = '#b9bec4' }) => line('M250 150 C290 160 260 196 300 186', DARK, 6) + box3(8, 30, 240, 145, color, 42) + rect(46, 36, 160, 12, DARK, 5) + rect(46, 56, 160, 10, DARK, 5) + box3(228, 70, 26, 18, DARK, 5) + ellipse(210, 130, 16, 16, DARK) + line('M210 130 l8 -10', '#fff', 3) + box3(28, 172, 40, 14, DARK, 4) + box3(190, 172, 40, 14, DARK, 4) },
  kettle: { w: 220, h: 240, draw: ({ color = '#c13b34' }) => line('M190 220 C230 228 200 246 240 240', DARK, 6) + line('M160 60 C220 50 226 160 170 180', DARK, 20) + body(color, (f) => path('M52 50 H162 L184 206 Q108 226 30 206 Z M52 70 L8 52 L40 112 Z', f)) + box3(46, 32, 122, 22, DARK, 9) + ellipse(107, 26, 18, 10, DARK) + box3(30, 208, 158, 22, DARK, 8) },
  microwave: { w: 400, h: 240, draw: () => box3(4, 10, 392, 215, '#c9cdd1', 12) + rect(24, 32, 262, 170, DARK, 8) + rect(44, 50, 222, 134, '#15181b', 6) + line('M60 70 L120 60', '#55606a', 8) + rect(310, 34, 70, 34, '#123', 4) + text(345, 58, '0:00', 20, '#7ee0a0') + [0, 1, 2, 3].flatMap((r) => [0, 1, 2].map((c) => rect(310 + c * 24, 82 + r * 24, 20, 18, '#7b8187', 3))).join('') + box3(310, 184, 70, 22, '#6e747a', 5) + rect(30, 224, 40, 10, DARK) + rect(330, 224, 40, 10, DARK) },
  fan: { w: 240, h: 320, draw: () => line('M160 306 C210 300 190 326 236 314', DARK, 6) + ellipse(120, 302, 78, 16, '#d9dcdf') + box3(108, 210, 24, 94, '#d9dcdf', 5) + ellipse(120, 112, 108, 108, '#e6e9eb') + [0, 72, 144, 216, 288].map((a) => `<path transform="rotate(${a} 120 112)" d="M120 112 C90 70 96 24 128 20 C160 40 150 88 120 112 Z" fill="#6d9bb8"/>`).join('') + Array.from({ length: 18 }, (_, i) => `<line x1="120" y1="112" x2="120" y2="4" stroke="#8c9298" stroke-width="2" transform="rotate(${i * 20} 120 112)"/>`).join('') + ellipse(120, 112, 108, 108, 'none', 'stroke="#8c9298" stroke-width="6"') + ellipse(120, 112, 62, 62, 'none', 'stroke="#8c9298" stroke-width="2"') + ellipse(120, 112, 22, 22, '#d9dcdf') },
  iron: { w: 280, h: 180, draw: ({ color = '#6a54a3' }) => line('M262 90 C300 70 270 20 310 20', DARK, 6) + body(color, (f) => path('M10 150 C40 90 100 60 260 66 L266 150 Z', f)) + line('M90 72 C110 10 230 10 244 68', shade(color, -0.2), 26) + box3(10, 146, 262, 20, STEEL, 6) + ellipse(170, 110, 20, 20, '#eee') },
  blender: { w: 180, h: 320, draw: () => line('M145 292 C185 290 160 324 200 314', DARK, 6) + body('#cfe3ea', (f) => path('M40 40 H140 L124 200 H56 Z', f), false) + line('M142 60 C178 60 172 150 130 156', '#b7ccd4', 14) + [80, 110, 140, 170].map((y) => line(`M56 ${y} h18`, '#6b8790', 3)).join('') + box3(36, 12, 108, 30, DARK, 8) + body('#444950', (f) => path('M50 198 H130 L158 306 H22 Z', f)) + ellipse(90, 260, 17, 17, STEEL) },
  // ---- kitchen
  mug: { w: 160, h: 150, draw: ({ color = '#d9d4c7' }) => line('M112 40 C166 30 164 112 108 112', shade(color, -0.15), 16) + cylinder(12, 18, 110, 122, color, shade(color, -0.35)) },
  pot: { w: 300, h: 200, draw: ({ color = '#9aa1a8' }) => box3(2, 74, 40, 18, DARK, 7) + box3(258, 74, 40, 18, DARK, 7) + cylinder(35, 62, 230, 120, color) + body(color, (f) => path('M35 58 Q150 0 265 58 Q150 84 35 58 Z', f)) + box3(126, 14, 48, 22, DARK, 9) },
  fryingPan: { w: 360, h: 150, draw: () => box3(215, 46, 142, 24, DARK, 11) + body('#3a3e44', (f) => path('M8 60 L36 128 Q120 152 204 128 L232 60 Z', f)) + ellipse(120, 60, 112, 32, '#565c63') + ellipse(120, 64, 94, 24, '#26292d') },
  cuttingBoard: { w: 320, h: 220, draw: () => box3(6, 12, 308, 200, WOOD, 26) + [50, 90, 125, 165].map((y, i) => line(`M14 ${y} C90 ${y - 14 + i * 6} 200 ${y + 18} 306 ${y - 6}`, shade(WOOD, -0.22), 3)).join('') + ellipse(278, 46, 15, 15, '#4b3522') },
  plates: { w: 260, h: 110, draw: ({ n = 5, color = '#e8e8e2' }) => Array.from({ length: n }, (_, i) => { const y = 96 - i * 15; return path(`M8 ${y - 8} Q20 ${y + 10} 70 ${y + 11} H190 Q240 ${y + 10} 252 ${y - 8} Z`, shade(color, -0.22)) + ellipse(130, y - 8, 122, 13, color, 'stroke="#9a9a92" stroke-width="2"'); }).join('') },
  glassJar: { w: 150, h: 220, draw: () => rect(12, 36, 126, 180, '#cfe6ee', 24, 'opacity="0.6" stroke="#f2fbff" stroke-width="5"') + line('M30 60 v130', '#fff', 10, 'opacity="0.7"') + box3(22, 6, 106, 34, '#b99a5a', 7) },
  bowl: { w: 240, h: 130, draw: ({ color = '#3f7f8c' }) => body(color, (f) => path('M8 32 Q20 122 90 124 H150 Q220 122 232 32 Z', f)) + ellipse(120, 32, 112, 24, shade(color, 0.3)) + ellipse(120, 36, 96, 17, shade(color, -0.25)) },
  measuringJug: { w: 200, h: 230, draw: ({ mark = '1 L' }) => line('M150 60 C204 60 198 160 146 164', '#c8e0e8', 16) + path('M20 24 L6 12 H156 L142 214 Q90 228 36 214 Z', '#d6eef6', 'opacity="0.65" stroke="#f4fcff" stroke-width="5"') + [70, 100, 130, 160, 190].map((y) => line(`M50 ${y} h34`, '#b03030', 4)).join('') + text(100, 55, mark, 34, '#b03030') },
  // ---- furniture
  chair: { w: 220, h: 340, draw: ({ color = WOOD }) => box3(28, 10, 22, 326, color, 6) + box3(170, 10, 22, 326, color, 6) + box3(40, 24, 140, 30, color, 6) + box3(40, 80, 140, 24, color, 6) + box3(18, 170, 184, 30, color, 8) + box3(40, 198, 16, 130, shade(color, -0.2), 4) + box3(164, 198, 16, 130, shade(color, -0.2), 4) + box3(48, 270, 124, 12, color, 3) },
  stool: { w: 200, h: 220, draw: ({ color = WOOD }) => line('M60 45 L30 214 M140 45 L170 214 M100 45 V200', shade(color, -0.2), 18) + line('M45 140 H155', color, 10) + box3(20, 26, 160, 30, color, 10) + ellipse(100, 27, 80, 16, shade(color, 0.25)) },
  sideTable: { w: 340, h: 240, draw: ({ color = WOOD }) => box3(40, 50, 22, 186, shade(color, -0.15), 4) + box3(278, 50, 22, 186, shade(color, -0.15), 4) + box3(8, 20, 324, 36, color, 6) + box3(52, 54, 236, 46, shade(color, -0.08), 3) + ellipse(170, 76, 10, 10, DARK) },
  bookshelf: { w: 280, h: 380, draw: ({ color = WOOD }) => box3(6, 6, 268, 368, color, 4) + [26, 142, 258].map((y) => rect(26, y, 228, 100, shade(color, -0.5))).join('') },
  // ---- electronics
  remote: { w: 90, h: 280, draw: () => box3(6, 4, 78, 272, '#2a2d31', 30) + ellipse(45, 34, 13, 13, '#c8362f') + ellipse(45, 92, 30, 30, '#54595f') + ellipse(45, 92, 12, 12, '#8a9097') + [0, 1, 2, 3].flatMap((r) => [0, 1, 2].map((c) => ellipse(25 + c * 20, 150 + r * 28, 7, 7, '#a7adb3'))).join('') },
  router: { w: 300, h: 200, draw: () => line('M50 130 L34 12 M250 130 L266 12 M150 130 V20', DARK, 13) + box3(8, 128, 284, 58, '#33373d', 14) + [40, 66, 92, 118].map((x) => ellipse(x, 158, 6, 6, '#6fe08a')).join('') },
  usbCable: { w: 280, h: 180, draw: () => line('M38 130 C20 20 210 5 225 80 C240 160 90 170 80 100 C75 55 180 45 180 95 C180 140 120 135 125 105 M225 80 C232 120 225 140 245 150', DARK, 11) + box3(18, 125, 40, 34, '#666c73', 6) + rect(27, 158, 22, 16, STEEL, 7) + `<g transform="rotate(35 252 155)">${box3(232, 142, 40, 28, '#666c73', 6)}${rect(271, 147, 20, 18, STEEL, 7)}</g>` },
  headphones: { w: 240, h: 240, draw: ({ color = '#34383e' }) => line('M40 150 C20 -20 220 -20 200 150', color, 22) + box3(12, 128, 62, 100, color, 28) + box3(166, 128, 62, 100, color, 28) + box3(62, 140, 24, 76, '#7b8187', 10) + box3(154, 140, 24, 76, '#7b8187', 10) },
  keyboard: { w: 420, h: 160, draw: () => box3(4, 10, 412, 140, '#c3c7cc', 12) + [0, 1, 2, 3].flatMap((r) => Array.from({ length: 13 }, (_, c) => rect(18 + c * 30 + r * 2, 22 + r * 28, 25, 22, '#f4f5f6', 4))).join('') + rect(110, 134, 190, 12, '#f4f5f6', 4) },
  mouse: { w: 120, h: 180, draw: () => body('#3a3e44', (f) => path('M60 6 C110 6 114 60 114 110 C114 160 90 176 60 176 C30 176 6 160 6 110 C6 60 10 6 60 6 Z', f)) + line('M60 8 V76 M8 82 Q60 96 112 82', '#16181a', 3) + rect(52, 30, 16, 34, '#a7adb3', 7) },
  calculator: { w: 160, h: 240, draw: () => box3(6, 4, 148, 232, '#55606b', 14) + rect(20, 20, 120, 46, '#b9d4b0', 4) + text(100, 54, '0.', 28) + [0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((c) => rect(20 + c * 31, 82 + r * 37, 26, 28, c === 3 ? '#d9862b' : '#e5e8eb', 5))).join('') },
  // ---- general
  book: { w: 70, h: 260, draw: ({ color = '#8c3b46' }) => box3(4, 4, 62, 252, color, 4) + rect(4, 30, 62, 10, '#e3cf9a') + rect(4, 210, 62, 10, '#e3cf9a') },
  ball: { w: 180, h: 180, draw: ({ color = '#d96a2b' }) => body(color, (f) => ellipse(90, 90, 86, 86, f)) + line('M4 90 H176 M90 4 V176 M30 28 C70 60 70 120 30 152 M150 28 C110 60 110 120 150 152', DARK, 4) },
  umbrella: { w: 120, h: 340, draw: ({ color = '#31508c' }) => body(color, (f) => path('M60 30 L96 240 Q60 258 24 240 Z', f)) + line('M60 30 L48 245 M60 30 L76 245', shade(color, -0.45), 3) + line('M60 8 V30 M60 248 V300 C60 336 100 334 100 306', DARK, 11) },
  basket: { w: 280, h: 200, draw: () => line('M50 80 C60 -10 220 -10 230 80', '#9a7440', 16) + body('#b58c52', (f) => path('M12 74 H268 L232 194 H48 Z', f)) + [96, 120, 144, 168].map((y) => line(`M${20 + (y - 74) * 0.3} ${y} H${260 - (y - 74) * 0.3}`, '#7d5c2f', 6, 'stroke-dasharray="22 10"')).join('') + box3(6, 66, 268, 18, '#a67f46', 8) },
  cardboardBox: { w: 320, h: 240, draw: ({ lines = [], size = 22 }) => box3(8, 44, 304, 192, '#b98d57', 3) + body('#caa06a', (f) => path('M8 44 L44 10 H276 L312 44 Z', f)) + rect(140, 10, 40, 74, '#d9c08c') + lines.map((value, i) => text(160, 130 + i * (size + 12), value, size, '#2a1d0e')).join('') },
  pottedPlant: { w: 220, h: 300, draw: () => [-60, -32, -8, 18, 42, 66].map((a, i) => ellipse(110, 130, 24, 88, i % 2 ? '#3f7d4a' : '#55995c', `transform="rotate(${a} 110 205)"`)).join('') + body('#b5603a', (f) => path('M50 196 H170 L154 296 H66 Z', f)) + box3(42, 184, 136, 24, '#c56d45', 4) },
  towel: { w: 300, h: 240, draw: ({ color = '#7d8f9f' }) => body(color, (f) => path('M10 40 Q80 0 150 34 Q220 60 292 20 L300 234 Q220 214 160 236 Q90 250 0 226 Z', f)) + line('M60 50 C50 120 80 170 60 225 M160 55 C150 120 190 170 170 228 M240 50 C250 100 225 180 250 220', shade(color, -0.35), 7) },
};
