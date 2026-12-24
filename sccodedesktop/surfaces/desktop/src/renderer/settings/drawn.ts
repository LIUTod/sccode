/**
 * The wallpapers sccode draws itself (设置 → 外观 → 壁纸), by code, for the light theme and for the
 * dark: three of light alone, and five made of the wordmark's two parts, an open arc and the dot in its
 * opening. No pictures are shipped. Each is one SVG: sharp at any size, drawn once by the window and then only laid out.
 */

export type DrawnId = 'aurora' | 'mist' | 'night' | 'arc' | 'orbit' | 'tide' | 'dusk' | 'field';
export const LIGHTS: readonly DrawnId[] = ['aurora', 'mist', 'night'];
export const MARKS: readonly DrawnId[] = ['arc', 'orbit', 'tide', 'dusk', 'field'];
export const DRAWN: readonly DrawnId[] = [...LIGHTS, ...MARKS];

const WIDE = 1600;
const HIGH = 1000;
/** The wordmark's proportions (`app.tsx`, the mark: radius 6.2, a gap of 84 degrees, a dot of 1.3 on the circle). */
const GAP = 84;
const DOT = 1.3 / 6.2;

const n = (value: number): string => String(Math.round(value * 10) / 10);
const at = (cx: number, cy: number, r: number, degrees: number): readonly [number, number] => [cx + r * Math.cos((degrees * Math.PI) / 180), cy + r * Math.sin((degrees * Math.PI) / 180)];

/** An open arc about a point; `turn` is where its opening looks, 0 to the right. */
function arc(cx: number, cy: number, r: number, turn = 0, gap = GAP): string {
  const [x1, y1] = at(cx, cy, r, turn - gap / 2);
  const [x2, y2] = at(cx, cy, r, turn + gap / 2);
  return `M${n(x1)} ${n(y1)}A${n(r)} ${n(r)} 0 1 0 ${n(x2)} ${n(y2)}`;
}
const dot = (cx: number, cy: number, r: number, fill: string, more = ''): string => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"${more}/>`;
const stops = (list: readonly (readonly [number, string, number?])[]): string => list.map(([offset, colour, opacity]) => `<stop offset="${String(offset)}" stop-color="${colour}"${opacity === undefined ? '' : ` stop-opacity="${String(opacity)}"`}/>`).join('');
const linear = (id: string, x1: number, y1: number, x2: number, y2: number, list: readonly (readonly [number, string, number?])[]): string => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">${stops(list)}</linearGradient>`;
const radial = (id: string, cx: number, cy: number, r: number, list: readonly (readonly [number, string, number?])[]): string => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}">${stops(list)}</radialGradient>`;
const sheet = (defs: string, body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDE)}" height="${String(HIGH)}" viewBox="0 0 ${String(WIDE)} ${String(HIGH)}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>`;
const ground = (fill: string): string => `<rect width="${String(WIDE)}" height="${String(HIGH)}" fill="${fill}"/>`;

/** A soft light: an ellipse, its middle and its size as shares of the picture, gone at `end` of the way out (a style's `radial-gradient(rx ry at x y, colour, transparent end)`). */
const glow = (id: string, x: number, y: number, rx: number, ry: number, colour: string, end: number): string =>
  `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${n(x * WIDE)} ${n(y * HIGH)}) scale(${n(rx * WIDE)} ${n(ry * HIGH)})"><stop offset="0" stop-color="${colour}"/><stop offset="${String(end)}" stop-color="${colour}" stop-opacity="0"/></radialGradient>`;
/** A slope across the whole picture at an angle, as a style's `linear-gradient(<angle>deg, …)` lays it. */
const slope = (id: string, degrees: number, list: readonly (readonly [number, string])[]): string => {
  const angle = (degrees * Math.PI) / 180;
  const half = (Math.abs(WIDE * Math.sin(angle)) + Math.abs(HIGH * Math.cos(angle))) / 2;
  const [dx, dy] = [Math.sin(angle) * half, -Math.cos(angle) * half];
  return linear(id, WIDE / 2 - dx, HIGH / 2 - dy, WIDE / 2 + dx, HIGH / 2 + dy, list);
};

/** Three lights over a slope: warm, blue and green. */
function theAurora(dark: boolean): string {
  const [warm, blue, green] = dark ? ['#7a3a2b', '#27457e', '#1d5a4d'] : ['#ffb59c', '#9ec1ff', '#86d7c4'];
  return sheet(
    slope('g', 135, dark ? [[0, '#2c2240'], [1, '#18283a']] : [[0, '#dcc8fb'], [1, '#c4e6fb']]) + glow('w', 0.12, 0.18, 0.55, 0.65, warm!, 0.62) + glow('b', 0.88, 0.12, 0.5, 0.6, blue!, 0.6) + glow('e', 0.78, 0.88, 0.55, 0.6, green!, 0.6),
    ['g', 'e', 'b', 'w'].map((id) => ground(`url(#${id})`)).join(''),
  );
}

/** One slope of grey blue, lighter towards the ground. */
const theMist = (dark: boolean): string => sheet(slope('g', 165, dark ? [[0, '#232a3a'], [0.55, '#46506b'], [1, '#9aa3ba']] : [[0, '#f3f5f9'], [0.55, '#d5dbe7'], [1, '#a9b4cb']]), ground('url(#g)'));

/** One light high on the left, and the dark (or the early day) around it. */
const theNight = (dark: boolean): string => {
  const [near, far] = dark ? ['#2a3a72', '#0c0f1e'] : ['#e9edfb', '#aab6d8'];
  return sheet(
    `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${n(0.28 * WIDE)} ${n(0.18 * HIGH)}) scale(${n(0.7 * WIDE)} ${n(0.9 * HIGH)})"><stop offset="0" stop-color="${near!}"/><stop offset="1" stop-color="${far!}"/></radialGradient>`,
    ground('url(#g)'),
  );
};

/** One mark, larger than the window: the arc runs out of it, the dot sits in its opening. */
function theArc(dark: boolean): string {
  const [cx, cy, r] = [980, 560, 470];
  const wide = 156;
  const [x, y] = at(cx, cy, r, -28);
  return sheet(
    linear('g', 0, 0, 1600, 1000, dark ? [[0, '#0b1120'], [1, '#111a30']] : [[0, '#eef2fa'], [1, '#d9e3f5']]) +
      linear('a', cx + r, cy - r, cx - r, cy + r, dark ? [[0, '#6f9bff'], [0.5, '#2a54c4'], [1, '#142a63']] : [[0, '#2f6bf0'], [0.55, '#7fa8f8'], [1, '#cfdffb']]) +
      radial('d', x - 26, y - 30, DOT * r * 1.5, dark ? [[0, '#ffc766'], [1, '#ec8f1c']] : [[0, '#ffb268'], [1, '#f07f2c']]),
    ground('url(#g)') + `<path d="${arc(cx, cy, r, -28)}" fill="none" stroke="url(#a)" stroke-width="${String(wide)}" stroke-linecap="round"/>` + dot(x, y, DOT * r, 'url(#d)'),
  );
}

/** Many thin arcs about one point, each opening elsewhere, a dot in every opening; one of them is the waiting colour. */
function theOrbit(dark: boolean): string {
  const [cx, cy] = [1120, 430];
  const ink = dark ? '#aebbd6' : '#4c5a76';
  let body = '';
  for (let k = 0; k < 17; k += 1) {
    const r = 58 + k * 62 + k * k * 1.7;
    // The golden angle: no two neighbours open the same way.
    const turn = (200 + k * 137.5) % 360;
    const gap = Math.max(16, 84 - k * 5);
    const [x, y] = at(cx, cy, r, turn);
    const faint = Math.max(0.2, 0.86 - k * 0.042);
    body += `<path d="${arc(cx, cy, r, turn, gap)}" fill="none" stroke="${ink}" stroke-opacity="${String(Math.round(faint * 66) / 100)}" stroke-width="${n(2 + k * 0.12)}" stroke-linecap="round"/>`;
    body += k === 5 ? dot(x, y, 15, dark ? '#f5a524' : '#e8791f') : dot(x, y, 5 + (k % 3) * 2, ink, ` fill-opacity="${String(Math.round(faint * 100) / 100)}"`);
  }
  return sheet(radial('g', cx, cy, 1500, dark ? [[0, '#20283a'], [0.45, '#151b29'], [1, '#0d111b']] : [[0, '#ffffff'], [0.5, '#eef1f7'], [1, '#dde3ee']]), ground('url(#g)') + body);
}

/** Rows of arcs lying over each other like water, opening upward, and one dot over them. */
function theTide(dark: boolean): string {
  const rows = 9;
  const r = 132;
  const defs = linear('g', 0, 0, 0, HIGH, dark ? [[0, '#0a1a20'], [1, '#0c2a2e']] : [[0, '#f0f7f5'], [1, '#d3ebe6']]);
  const water = dark ? ['#12383c', '#134348', '#155055', '#185e62', '#1b6b6e', '#1f7a7a', '#248a87', '#2b9a93', '#35aba0'] : ['#dcf0ec', '#cbe8e3', '#b8dfd9', '#a3d5ce', '#8ccac2', '#75beb6', '#5db1a9', '#46a39b', '#31948d'];
  let body = dot(1210, 262, 74, dark ? '#e9f4ee' : '#ffffff') + dot(1210, 262, 74, dark ? '#f5c56a' : '#f2a65a', ' fill-opacity="0.9"');
  for (let row = 0; row < rows; row += 1) {
    const y = 470 + row * 76;
    const shift = row % 2 === 0 ? 0 : r;
    for (let x = -r + shift - 2 * r; x < WIDE + 2 * r; x += 2 * r) {
      body += dot(x, y + r * 0.55, r, water[row]!);
      for (const [k, share] of [0.72, 0.44].entries()) body += `<path d="${arc(x, y + r * 0.55, r * share, 90, 180)}" fill="none" stroke="${dark ? '#0a1a20' : '#ffffff'}" stroke-opacity="${dark ? '0.34' : '0.5'}" stroke-width="${n(7 - k * 2)}"/>`;
    }
  }
  return sheet(defs, ground('url(#g)') + body);
}

/** Arcs standing on the horizon one inside the other, warm to the middle, the dot rising in them. The ground comes up as haze: a line drawn there lies level with the top of the input over it, and reads as a part of it. */
function theDusk(dark: boolean): string {
  const [cx, cy] = [900, 880];
  const bands = dark ? ['#1c1730', '#2a1d3f', '#43254d', '#662f54', '#8e3f53', '#b7574c', '#d97a48'] : ['#f3e6f1', '#f3d9e6', '#f6ccd4', '#fbbfba', '#ffb49c', '#ffb07f', '#ffbc72'];
  let body = ground(dark ? '#141226' : '#f1eef7');
  bands.forEach((colour, k) => {
    body += dot(cx, cy, 900 - k * 118, colour);
  });
  body += dot(cx, cy - 92, 78, dark ? '#ffd9a0' : '#fff4dc');
  const land = dark ? '#100e1e' : '#dcd6ea';
  body += `<rect y="${String(cy - 180)}" width="${String(WIDE)}" height="${String(HIGH - cy + 180)}" fill="url(#haze)"/>`;
  return sheet(linear('haze', 0, cy - 180, 0, cy + 60, [[0, land, 0], [1, land]]), body);
}

/** A field of small marks, each turned by where it stands: a wind over it. */
function theField(dark: boolean): string {
  const step = 80;
  const ink = dark ? '#8fa6d8' : '#5a6f9e';
  let body = '';
  for (let row = 0; row * step < HIGH + step; row += 1) {
    for (let col = 0; col * step < WIDE + step; col += 1) {
      const x = col * step + (row % 2 === 0 ? 0 : step / 2);
      const y = row * step + 20;
      const wind = Math.sin(x / 330 + y / 560) * 92 + Math.cos(y / 270 - x / 760) * 74;
      const near = 0.5 + 0.5 * Math.sin(x / 420 - y / 300 + 1);
      const r = 9 + near * 11;
      const [dx, dy] = at(x, y, r, wind);
      const strong = String(Math.round((0.16 + near * 0.62) * 100) / 100);
      body += `<path d="${arc(x, y, r, wind)}" fill="none" stroke="${ink}" stroke-opacity="${strong}" stroke-width="${n(r * 0.3)}" stroke-linecap="round"/>`;
      body += dot(dx, dy, r * DOT, near > 0.93 ? (dark ? '#f5a524' : '#e8791f') : ink, near > 0.93 ? '' : ` fill-opacity="${strong}"`);
    }
  }
  return sheet(linear('g', 0, 0, 1600, 1000, dark ? [[0, '#121726'], [1, '#0e1420']] : [[0, '#f4f6fb'], [1, '#e3e9f4']]), ground('url(#g)') + body);
}

const DRAW: Readonly<Record<DrawnId, (dark: boolean) => string>> = { aurora: theAurora, mist: theMist, night: theNight, arc: theArc, orbit: theOrbit, tide: theTide, dusk: theDusk, field: theField };
const kept = new Map<string, string>();

/** One of them, for a theme, as an address the window can show; made the first time it is asked for. */
export function drawnUrl(id: DrawnId, dark: boolean): string {
  const key = `${id}${dark ? '-dark' : ''}`;
  const found = kept.get(key) ?? `data:image/svg+xml,${encodeURIComponent(DRAW[id](dark))}`;
  kept.set(key, found);
  return found;
}
