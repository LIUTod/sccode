/** The page's door to the computer, as the preload hands it over (`src/preload/index.ts`). */

export interface Bridge {
  readonly platform: string;
  /** Drawn off screen for a picture of the layout, after the steps of its script (base64 JSON). */
  readonly shot: boolean;
  readonly shotScript: string;
  /** Walking through its parts for the self-test (`selftest.mjs`): in which project, a picture at each step, the checks at the end. */
  readonly selftest: boolean;
  readonly selftestProject: string;
  /** Only these areas (`selftest/`); empty: the whole window. */
  readonly selftestAreas: readonly string[];
  /** Drawn off screen: nobody watches, so nothing is held for the eye. */
  readonly selftestHidden: boolean;
  selftestShot(name: string): Promise<string | undefined>;
  selftestSoFar(results: unknown): Promise<void>;
  selftestDone(results: unknown): Promise<void>;
  pickFolder(): Promise<string | undefined>;
  pickFiles(): Promise<string[]>;
  pathOf(file: File): string;
  openExternal(url: string): Promise<void>;
  showFile(path: string): Promise<void>;
  /** An area's own request to the main process (`src/main/areas/`), named `<area>.<what>`; each area gives it its types. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** What the main process tells an area as it happens; returns: stop listening. */
  on(name: string, listener: (value: unknown) => void): () => void;
  /** Saves text where the person chooses (a save dialog); the path, or undefined when they did not. */
  saveText(name: string, text: string): Promise<string | undefined>;
  /** The project's branch, how far ahead, how many paths not committed; undefined where it is not a repository. */
  gitState(project: string): Promise<{ readonly branch: string; readonly ahead: number; readonly changed: number } | undefined>;
  /** The person's settings as the main process keeps them (`prefs.json`); changes are sent back with setPrefs. */
  readonly prefs: Record<string, unknown>;
  /** The version ('' while developing) and where the home is. */
  readonly about: { readonly version?: string; readonly home?: string; readonly person?: string };
  setPrefs(patch: Record<string, unknown>): Promise<void>;
  /** Brings the window to the front (a notification was clicked). */
  focus(): Promise<void>;
  /** The menu asks for something to be opened. */
  onOpen(listener: (what: string) => void): void;
}

// No window when a module is tested under Node: the stand-in below.
const given = typeof window === 'undefined' ? undefined : (window as unknown as { sccode?: Bridge }).sccode;

export const bridge: Bridge = given ?? {
  platform: 'darwin',
  shot: false,
  shotScript: '',
  selftest: false,
  selftestProject: '',
  selftestAreas: [],
  selftestHidden: false,
  selftestShot: async () => undefined,
  selftestSoFar: async () => {},
  selftestDone: async () => {},
  pickFolder: async () => undefined,
  pickFiles: async () => [],
  pathOf: () => '',
  openExternal: async () => {},
  showFile: async () => {},
  gitState: async () => undefined,
  saveText: async () => undefined,
  call: async () => undefined,
  on: () => () => {},
  prefs: {},
  about: {},
  setPrefs: async () => {},
  focus: async () => {},
  onOpen: () => {},
};
