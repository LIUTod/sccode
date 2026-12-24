// The terminal's drawing engine, built on its own (`build.mjs`) and loaded the first time a terminal is shown (`engines.ts`).
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';

const offered = { Terminal, FitAddon, SearchAddon, Unicode11Addon, WebLinksAddon, WebglAddon };
export type TerminalEngine = typeof offered;

(window as unknown as { __sccodeTerminal?: TerminalEngine }).__sccodeTerminal = offered;
