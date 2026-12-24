// Put into the page before its own code, to count what it leaves waiting: timers that repeat, and those still to come.
export const COUNTED = `(() => {
  const waiting = { repeat: new Set(), once: new Set() };
  const { setInterval: every, clearInterval: stop, setTimeout: after, clearTimeout: cancel } = window;
  window.setInterval = (what, ms, ...rest) => { const id = every(what, ms, ...rest); waiting.repeat.add(id); return id; };
  window.setTimeout = (what, ms, ...rest) => { const id = after((...given) => { waiting.once.delete(id); typeof what === 'function' ? what(...given) : undefined; }, ms, ...rest); waiting.once.add(id); return id; };
  window.clearInterval = window.clearTimeout = (id) => { waiting.repeat.delete(id); waiting.once.delete(id); stop(id); cancel(id); };
  window.timersNow = () => ({ repeat: waiting.repeat.size, once: waiting.once.size });
})()`;
