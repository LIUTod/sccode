/**
 * Engines too large to load with the window: the formula engine, the diagram engine and the terminal's are built as files
 * of their own (`build.mjs`) and loaded the first time an answer, or a terminal, needs one. A failed load is tried again the next time.
 */

interface Engine {
  /** The script, next to the window's page. */
  readonly script: string;
  /** A style sheet it needs, if any. */
  readonly style?: string;
  /** Where the script leaves what it offers. */
  readonly global: string;
}

const ENGINES = {
  katex: { script: 'katex.js', style: 'katex/katex.min.css', global: '__sccodeKatex' },
  diagram: { script: 'diagram.js', global: '__sccodeDiagram' },
  terminal: { script: 'terminal.js', global: '__sccodeTerminal' },
} as const satisfies Record<string, Engine>;

export type EngineName = keyof typeof ENGINES;

const loading = new Map<EngineName, Promise<unknown>>();

/** The engine, loaded once; undefined when it cannot be (no page here, or its file failed to load). */
export function engine<T>(name: EngineName): Promise<T | undefined> {
  if (typeof document === 'undefined') return Promise.resolve(undefined);
  const spec: Engine = ENGINES[name];
  const had = (window as unknown as Record<string, unknown>)[spec.global];
  if (had !== undefined) return Promise.resolve(had as T);
  let pending = loading.get(name);
  if (pending === undefined) {
    if (spec.style !== undefined) {
      const sheet = document.createElement('link');
      sheet.rel = 'stylesheet';
      sheet.href = spec.style;
      document.head.append(sheet);
    }
    pending = new Promise<unknown>((done) => {
      const script = document.createElement('script');
      script.src = spec.script;
      script.onload = () => done((window as unknown as Record<string, unknown>)[spec.global]);
      script.onerror = () => {
        script.remove();
        loading.delete(name);
        done(undefined);
      };
      document.head.append(script);
    });
    loading.set(name, pending);
  }
  return pending as Promise<T | undefined>;
}
