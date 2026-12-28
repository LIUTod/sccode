// Builds what the desktop loads: the main process and the preload (bundled for Electron's Node) and the window's page
// (bundled for its browser). The host is not built: Electron's own Node runs the sources (`src/host/index.ts`).

import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { writeLicences } from './licences.mjs';
import { onlyPlaced } from './scripts/placed.mjs';
import { wornStyles } from './scripts/worn.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'out');
const production = process.env.NODE_ENV === 'production';
/** `SCCODE_CHECKS=0`: for what goes out, without the self-test and the pictures for checking. */
const checks = { CHECKS: JSON.stringify(process.env.SCCODE_CHECKS !== '0') };

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'renderer'), { recursive: true });

const common = { absWorkingDir: here, bundle: true, sourcemap: 'linked', logLevel: 'warning', legalComments: 'none', minify: production, metafile: true, define: checks };

const main = { ...common, entryPoints: ['src/main/index.ts'], outfile: 'out/main.js', platform: 'node', format: 'esm', target: 'node24', external: ['electron'] };
/** The main process' sources that look for files by their own place, and find them: the preload and the page beside `out/main.js`; where the sources lie (`codeStamp`), which only the relay asks while developing. */
const PLACED = ['src/main/index.ts', '../service/stamp.ts'];

const built = await Promise.all([
  build(main),
  // A sandboxed preload is a classic script.
  build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'out/preload.cjs', platform: 'node', format: 'cjs', target: 'node24', external: ['electron'] }),
  build({
    ...common,
    entryPoints: ['src/renderer/main.tsx'],
    outfile: 'out/renderer/app.js',
    platform: 'browser',
    // A classic script: pages loaded from files run it without module rules.
    format: 'iife',
    target: 'chrome140',
    jsx: 'automatic',
    loader: { '.png': 'dataurl' },
    plugins: [wornStyles],
    // The page's library in its fast form unless its checks are asked for: with them each streamed word costs twice as much.
    define: { ...checks, 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV === 'development' ? 'development' : 'production') },
  }),
  // Engines too large to load with the window, loaded the first time an answer (or a terminal) needs one (`src/renderer/engines.ts`).
  build({ ...common, entryPoints: ['src/renderer/engines/katex.ts'], outfile: 'out/renderer/katex.js', platform: 'browser', format: 'iife', target: 'chrome140' }),
  build({ ...common, entryPoints: ['src/renderer/engines/diagram.ts'], outfile: 'out/renderer/diagram.js', platform: 'browser', format: 'iife', target: 'chrome140' }),
  build({ ...common, entryPoints: ['src/renderer/engines/terminal.ts'], outfile: 'out/renderer/terminal.js', platform: 'browser', format: 'iife', target: 'chrome140' }),
  // The page's worker: colouring files and comparing long texts off its thread (`src/renderer/offpage.ts`).
  build({ ...common, entryPoints: ['src/renderer/engines/offpage.ts'], outfile: 'out/renderer/offpage.js', platform: 'browser', format: 'iife', target: 'chrome140' }),
]);
await onlyPlaced(main, PLACED);
writeLicences(built.map(({ metafile }) => metafile), here, out);
cpSync(join(here, 'src/renderer/index.html'), join(out, 'renderer/index.html'));
// The formula engine's style sheet and the fonts it names (the window's Chromium reads woff2).
mkdirSync(join(out, 'renderer/katex/fonts'), { recursive: true });
const katex = join(here, 'node_modules/katex/dist');
cpSync(join(katex, 'katex.min.css'), join(out, 'renderer/katex/katex.min.css'));
for (const font of readdirSync(join(katex, 'fonts')).filter((name) => name.endsWith('.woff2'))) cpSync(join(katex, 'fonts', font), join(out, 'renderer/katex/fonts', font));
