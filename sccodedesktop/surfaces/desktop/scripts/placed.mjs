// A bundled source finds nothing by its own place: `import.meta.url` is the bundle's there, and a file that lies beside
// the source (`new URL('./x', import.meta.url)`) does not lie beside the bundle. The main process that reads one as it
// loads does not start. So the build stops on any that is not known to be right there.
import { build } from 'esbuild';

/**
 * The sources that ask for their own place in what is left of the program once what nothing uses is taken out, each as
 * the bundler names it (from `absWorkingDir`, with `/`). `options`: as the program is built.
 */
export async function placed(options) {
  // Not as it goes out: the bundler writes over each source's part where it is from, but not in a small bundle.
  const { outputFiles } = await build({ ...options, minify: false, sourcemap: false, metafile: false, legalComments: 'none', write: false });
  const found = new Set();
  let source = '';
  for (const line of outputFiles[0].text.split('\n')) {
    source = /^\s*\/\/ (\S.*\.[cm]?[jt]sx?)$/.exec(line)?.[1] ?? source;
    if (line.includes('import.meta.url')) found.add(source);
  }
  return [...found].sort();
}

/** Stops the build, naming them, when others than the `known` ones do. */
export async function onlyPlaced(options, known) {
  const others = (await placed(options)).filter((source) => !known.includes(source));
  if (others.length > 0) throw new Error(`${options.entryPoints.join(', ')}, bundled, takes in sources that look for files by their own place, where the bundle has none:\n${others.map((source) => `  ${source}`).join('\n')}\nTake in less (a part that needs no such file), or name the source in build.mjs if what it looks for is there.`);
}
