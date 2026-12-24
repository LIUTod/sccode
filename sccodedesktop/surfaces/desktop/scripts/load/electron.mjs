// The app as it is (out/main.js) in a real window that is never put on the screen, for measuring it (../load.mjs):
// drawn by the graphics processor like one in front, and taking real keys, wheels and compositions, but no one sees
// it. Started by app.mjs with a channel to it; nothing of the app is changed for this but how its window is made.
import { registerHooks } from 'node:module';

import { app } from 'electron';

// Electron tells of an error with a box on the screen: here it is told in words, and that is the end.
const failed = (error) => {
  console.error(error);
  process.exit(1);
};
process.on('uncaughtException', failed);
process.on('unhandledRejection', failed);

const shim = `
import { BrowserWindow as Real } from 'electron?real';
export * from 'electron?real';
export { default } from 'electron?real';
export function BrowserWindow(options) {
  // Counted as hidden until something watches it (\`visible\` below): as one covered whole, or put away in the tray.
  const window = new Real({ ...options, show: false, paintWhenInitiallyHidden: false });
  for (const put of ['show', 'showInactive', 'focus', 'maximize', 'minimize', 'restore', 'moveTop', 'setFullScreen']) window[put] = () => undefined;
  globalThis.measured = window;
  return window;
}
Object.setPrototypeOf(BrowserWindow, Real);
`;
registerHooks({
  resolve: (name, context, next) => (name === 'electron?real' ? next('electron', context) : name === 'electron' && context.parentURL?.endsWith('/out/main.js') ? { url: 'measured:electron', format: 'module', shortCircuit: true } : next(name, context)),
  load: (url, context, next) => (url === 'measured:electron' ? { format: 'module', source: shim, shortCircuit: true } : next(url, context)),
});

app.dock?.hide();
const page = () => globalThis.measured?.webContents;
let heard = () => undefined;
const does = {
  /** The page's debugger, without a port: \`method\` and its \`params\`. */
  page: async ({ method, params }) => {
    const { debugger: link } = page();
    if (!link.isAttached()) {
      link.attach('1.3');
      link.on('message', (_event, said, what) => heard(said, what));
    }
    return link.sendCommand(method, params);
  },
  /** In front and with the focus, or hidden. */
  visible: ({ on }) => does.page({ method: 'Emulation.setFocusEmulationEnabled', params: { enabled: on } }),
  loaded: () => page() !== undefined && !page().isLoading(),
  size: ({ width, height }) => globalThis.measured.setContentSize(width, height),
  processes: () => app.getAppMetrics().map(({ pid, type, name, cpu, memory }) => ({ pid, type, name, seconds: cpu.cumulativeCPUUsage ?? 0, wakeups: cpu.idleWakeupsPerSecond, megabytes: (memory.privateBytes ?? memory.workingSetSize) / 1024 })),
  drawnBy: () => app.getGPUFeatureStatus().gpu_compositing,
};
const send = (message) => process.connected && process.send(message, () => undefined);
heard = (event, params) => send({ event, params });
process.on('message', async ({ id, what, ...rest }) => {
  try {
    send({ id, value: await does[what](rest) });
  } catch (error) {
    send({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
process.on('disconnect', () => process.exit(0));

await import('../../out/main.js').catch(failed);
