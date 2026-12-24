// The app's icon, painted from the mark (src/main/platform/mark.ts) into what each system reads: icon.icns (macOS),
// icon.ico (Windows), icons/<size>.png (Linux). The mark is on a plate of ink: macOS keeps the plate inside a margin with
// a shadow under it, as its own icons are; Windows and Linux draw no plate of their own, so it fills nearly all there.
// The mark is drawn anew at each size, heavier and larger as it gets small, never scaled down from a big picture.
// node scripts/icons.mjs [folder] dist/icons when none is given
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mark, moved, paint, png } from '../src/main/platform/mark.ts';

const TOP = [44, 47, 57];
const BOTTOM = [20, 22, 27];
const between = (from, to, share) => from.map((one, at) => one + (to[at] - one) * Math.max(0, Math.min(1, share)));

/** The plate's outline: straight sides, corners that begin to bend early and bend gradually; `half` from its middle to its side. */
const plate = (cx, cy, half) => {
  const corner = 0.62 * half;
  return (x, y) => {
    const [a, b] = [Math.abs(x - cx) - half + corner, Math.abs(y - cy) - half + corner];
    return a <= 0 || b <= 0 ? Math.max(a, b) - corner : (a ** 2.9 + b ** 2.9) ** (1 / 2.9) - corner;
  };
};

export const iconAt = (size, system) => {
  // How much of the picture the plate takes, how much of the plate the mark takes, and how heavy it is.
  const share = system === 'mac' ? 824 / 1024 : size <= 32 ? 1 : 0.94;
  const [room, stroke, dot] = size <= 20 ? (system === 'mac' ? [0.98, 2.2, 1.5] : [0.8, 2.5, 1.65]) : size <= 32 ? [0.76, 2.2, 1.55] : size <= 64 ? [0.7, 2, 1.45] : [0.66, 1.9, 1.4];
  const half = 10 * share;
  const middle = system === 'mac' ? 10 : 10 - (1 - share) * 1.5;
  const outline = plate(10, middle, half);
  const scale = share * room;
  const drawn = moved(mark(stroke, dot), 10 - 10.15 * scale, middle - 10 * scale, scale);
  const depth = (y) => (y - middle + half) / (2 * half);
  const pixel = 20 / size;
  const layers = [];
  // Under the plate, where there is room for it: soft, and a little lower than the plate.
  if (share < 1) {
    const [down, blur] = system === 'mac' ? [0.22, 0.55] : [0.16, 0.4];
    const under = plate(10, middle + down, half);
    layers.push({ shape: () => -20, ink: (x, y) => [0, 0, 0, 0.34 * Math.exp(-((Math.max(0, under(x, y)) / blur) ** 2))] });
  }
  layers.push({ shape: outline, ink: (x, y) => [...between(TOP, BOTTOM, depth(y) * 0.92 + (x - 10) / 60 + 0.04), 1] });
  // Light along the plate's upper edge, gone by its middle: it keeps the plate's outline on a dark dock.
  if (size >= 32) {
    const width = Math.max(pixel, 0.09);
    layers.push({ shape: (x, y) => Math.abs(outline(x, y) + width / 2) - width / 2, ink: (_x, y) => [255, 255, 255, 0.26 * Math.max(0, 1 - depth(y) * 1.7) + 0.05] });
  }
  layers.push({ shape: drawn, ink: [244, 246, 250, 1] });
  return paint(size, layers);
};

/** macOS's older small sizes: four channels one after another, each packed (runs of the same byte are counted). */
function argb({ width, height, rgba }) {
  const parts = [Buffer.from('ARGB', 'latin1')];
  for (const channel of [3, 0, 1, 2]) {
    const bytes = Array.from({ length: width * height }, (_, at) => rgba[at * 4 + channel]);
    for (let at = 0; at < bytes.length; ) {
      let same = 1;
      while (same < 130 && bytes[at + same] === bytes[at]) same += 1;
      if (same >= 3) {
        parts.push(Buffer.from([same + 125, bytes[at]]));
        at += same;
        continue;
      }
      const start = at;
      while (at < bytes.length && at - start < 128 && !(bytes[at] === bytes[at + 1] && bytes[at] === bytes[at + 2])) at += 1;
      parts.push(Buffer.from([at - start - 1, ...bytes.slice(start, at)]));
    }
  }
  return Buffer.concat(parts);
}

export function icns() {
  const entry = (type, body) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32BE(body.length + 8, 4);
    return Buffer.concat([head, body]);
  };
  const of = (size) => iconAt(size, 'mac');
  const entries = [
    entry('ic04', argb(of(16))),
    entry('ic05', argb(of(32))),
    ...[['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]].map(([type, size]) => entry(type, png(of(size)))),
  ];
  return entry('icns', Buffer.concat(entries));
}

/** Windows: every size its shell asks for at 100 to 400 percent; plain bitmaps, but the largest, which is a PNG. */
export function ico() {
  const pictures = [16, 20, 24, 32, 40, 48, 64, 128, 256].map((size) => {
    const picture = iconAt(size, 'windows');
    if (size === 256) return { size, body: png(picture) };
    const head = Buffer.alloc(40);
    head.writeUInt32LE(40, 0);
    head.writeInt32LE(size, 4);
    // Twice its height: the colours, then a mask of one bit a pixel (all shown; the opacity is in the colours).
    head.writeInt32LE(size * 2, 8);
    head.writeUInt16LE(1, 12);
    head.writeUInt16LE(32, 14);
    const pixels = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) {
        const from = (y * size + x) * 4;
        const to = ((size - 1 - y) * size + x) * 4;
        pixels.set([picture.rgba[from + 2], picture.rgba[from + 1], picture.rgba[from], picture.rgba[from + 3]], to);
      }
    return { size, body: Buffer.concat([head, pixels, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]) };
  });
  const list = Buffer.alloc(6 + 16 * pictures.length);
  list.writeUInt16LE(1, 2);
  list.writeUInt16LE(pictures.length, 4);
  let offset = list.length;
  pictures.forEach(({ size, body }, at) => {
    const row = 6 + 16 * at;
    list.set([size % 256, size % 256], row);
    list.writeUInt16LE(1, row + 4);
    list.writeUInt16LE(32, row + 6);
    list.writeUInt32LE(body.length, row + 8);
    list.writeUInt32LE(offset, row + 12);
    offset += body.length;
  });
  return Buffer.concat([list, ...pictures.map(({ body }) => body)]);
}

export function writeIcons(folder) {
  mkdirSync(join(folder, 'icons'), { recursive: true });
  writeFileSync(join(folder, 'icon.icns'), icns());
  writeFileSync(join(folder, 'icon.ico'), ico());
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) writeFileSync(join(folder, 'icons', `${size}x${size}.png`), png(iconAt(size, 'linux')));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'icons'));
  writeIcons(folder);
  console.log(folder);
}
