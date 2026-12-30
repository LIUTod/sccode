/**
 * The person's own editors and terminals: which are on this computer, and how a file is opened in one, at a line where
 * there is one, or a project's folder. Found by what the system knows of (macOS), where they install themselves and `PATH` (Windows), `PATH`
 * (Linux). The file's path is always an argument of its own, or the folder a program starts in: never part of a command
 * line, never read by a shell.
 */

import { execFile, spawn } from 'node:child_process';
import { lstatSync, readdirSync } from 'node:fs';
import { extname, posix, win32 } from 'node:path';

/** What opening with the system would run rather than show, by name; on Windows scripts too, and elsewhere those marked as programs. */
const RUNS = /\.(app|command|tool|terminal|workflow|action|scpt|scptd|applescript|pkg|mpkg|dmg|exe|com|bat|cmd|msi|msp|scr|pif|cpl|ps1|psm1|vbs|vbe|jse|wsf|wsh|hta|reg|lnk|url|webloc|fileloc|inetloc|jar|desktop|appimage|run|deb|rpm)$/i;
const SCRIPT = /\.(sh|bash|zsh|fish|ksh|csh|js|py|pyw|pyz|rb|pl|php)$/i;
export const runsWhenOpened = (name: string, mode: number): boolean => RUNS.test(name) || (process.platform === 'win32' ? SCRIPT.test(name) : (mode & 0o111) !== 0 && (extname(name) === '' || SCRIPT.test(name)));

export interface Opener {
  readonly id: string;
  /** What the person knows it by. */
  readonly name: string;
  readonly kind: 'editor' | 'terminal';
  /** The application (macOS), or its program. */
  readonly at: string;
  /** Takes files only: a folder is no project to it. */
  readonly files?: true;
}
export interface Target {
  readonly path: string;
  /** The folder it is in: where a terminal begins. */
  readonly folder: string;
  readonly line?: number;
}
export interface Launch {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  /** Windows: the arguments as they are written here, for what begins a console window; none of them is from outside. */
  readonly verbatim?: true;
}
/** What finding them asks of the computer. */
export interface Computer {
  readonly platform: 'darwin' | 'win32' | 'linux';
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly exists: (path: string) => boolean;
  readonly list: (folder: string) => readonly string[];
  /** macOS: where the applications of these names are (`com.apple.Terminal`), for those there are. */
  readonly applications: (ids: readonly string[]) => Promise<Readonly<Record<string, string>>>;
}

/** How an editor is told the line; those of one maker take the same words. */
const AT_LINE = {
  code: (path: string, line?: number) => (line === undefined ? [path] : ['-g', `${path}:${String(line)}`]),
  after: (path: string, line?: number) => [line === undefined ? path : `${path}:${String(line)}`],
  jetbrains: (path: string, line?: number) => [...(line === undefined ? [] : ['--line', String(line)]), path],
  dash: (path: string, line?: number) => [...(line === undefined ? [] : ['-l', String(line)]), path],
  joined: (path: string, line?: number) => [...(line === undefined ? [] : [`-n${String(line)}`]), path],
  plus: (path: string, line?: number) => [...(line === undefined ? [] : [`+${String(line)}`]), path],
} as const;

interface Editor {
  readonly id: string;
  readonly name: string;
  /** Not known to open a folder as a project. */
  readonly files?: true;
  readonly how: keyof typeof AT_LINE;
  /** macOS: its names to the system, the program in it that takes a file and a line; without one it is opened with arguments. */
  readonly mac?: { readonly ids: readonly string[]; readonly programs?: readonly string[] };
  /** Windows: under the folders programs install to; beside a script of its own on `PATH`; one of a maker that has a folder for every version. */
  readonly windows?: { readonly at?: readonly string[]; readonly beside?: readonly [script: string, program: string]; readonly versions?: string };
  readonly linux?: readonly string[];
}
const BIN = 'Contents/Resources/app/bin';
const jetbrains = (id: string, name: string, mac: readonly string[], program = id): Editor => ({ id, name, how: 'jetbrains', mac: { ids: mac }, windows: { versions: `bin\\${program}64.exe` }, linux: [program] });
const EDITORS: readonly Editor[] = [
  { id: 'vscode', name: 'VS Code', how: 'code', mac: { ids: ['com.microsoft.VSCode'], programs: [`${BIN}/code`] }, windows: { at: ['Microsoft VS Code\\Code.exe'], beside: ['code.cmd', '..\\Code.exe'] }, linux: ['code'] },
  { id: 'vscode-insiders', name: 'VS Code Insiders', how: 'code', mac: { ids: ['com.microsoft.VSCodeInsiders'], programs: [`${BIN}/code`, `${BIN}/code-insiders`] }, windows: { at: ['Microsoft VS Code Insiders\\Code - Insiders.exe'], beside: ['code-insiders.cmd', '..\\Code - Insiders.exe'] }, linux: ['code-insiders'] },
  { id: 'cursor', name: 'Cursor', how: 'code', mac: { ids: ['com.todesktop.230313mzl4w4u92'], programs: [`${BIN}/cursor`, `${BIN}/code`] }, windows: { at: ['cursor\\Cursor.exe'] }, linux: ['cursor'] },
  { id: 'windsurf', name: 'Windsurf', how: 'code', mac: { ids: ['com.exafunction.windsurf'], programs: [`${BIN}/windsurf`, `${BIN}/code`] }, windows: { at: ['Windsurf\\Windsurf.exe'] }, linux: ['windsurf'] },
  { id: 'vscodium', name: 'VSCodium', how: 'code', mac: { ids: ['com.vscodium'], programs: [`${BIN}/codium`, `${BIN}/code`] }, windows: { at: ['VSCodium\\VSCodium.exe'], beside: ['codium.cmd', '..\\VSCodium.exe'] }, linux: ['codium'] },
  { id: 'zed', name: 'Zed', how: 'after', mac: { ids: ['dev.zed.Zed'], programs: ['Contents/MacOS/cli'] }, windows: { at: ['Zed\\Zed.exe'] }, linux: ['zed', 'zeditor'] },
  { id: 'sublime', name: 'Sublime Text', how: 'after', mac: { ids: ['com.sublimetext.4', 'com.sublimetext.3'], programs: ['Contents/SharedSupport/bin/subl'] }, windows: { at: ['Sublime Text\\sublime_text.exe', 'Sublime Text 3\\sublime_text.exe'] }, linux: ['subl'] },
  jetbrains('idea', 'IntelliJ IDEA', ['com.jetbrains.intellij', 'com.jetbrains.intellij.ce']),
  jetbrains('webstorm', 'WebStorm', ['com.jetbrains.WebStorm']),
  jetbrains('pycharm', 'PyCharm', ['com.jetbrains.pycharm', 'com.jetbrains.pycharm.ce']),
  jetbrains('goland', 'GoLand', ['com.jetbrains.goland']),
  jetbrains('phpstorm', 'PhpStorm', ['com.jetbrains.PhpStorm']),
  jetbrains('rubymine', 'RubyMine', ['com.jetbrains.rubymine']),
  jetbrains('clion', 'CLion', ['com.jetbrains.CLion']),
  jetbrains('rustrover', 'RustRover', ['com.jetbrains.rustrover']),
  jetbrains('rider', 'Rider', ['com.jetbrains.rider']),
  { id: 'android-studio', name: 'Android Studio', how: 'jetbrains', mac: { ids: ['com.google.android.studio'] }, windows: { at: ['Android\\Android Studio\\bin\\studio64.exe'] }, linux: ['android-studio'] },
  { id: 'xcode', name: 'Xcode', how: 'dash', mac: { ids: ['com.apple.dt.Xcode'], programs: ['Contents/Developer/usr/bin/xed'] } },
  { id: 'notepadpp', name: 'Notepad++', files: true, how: 'joined', windows: { at: ['Notepad++\\notepad++.exe'] } },
  { id: 'kate', name: 'Kate', files: true, how: 'dash', linux: ['kate'] },
  { id: 'gedit', name: 'gedit', files: true, how: 'plus', linux: ['gedit'] },
];

interface Terminal {
  readonly id: string;
  readonly name: string;
  /** macOS: opened with the folder as a document is, or (`args`) told it. */
  readonly mac?: { readonly id: string; readonly args?: (folder: string) => readonly string[] };
  readonly linux?: { readonly program: string; readonly args: (folder: string) => readonly string[] };
}
const TERMINALS: readonly Terminal[] = [
  { id: 'terminal', name: 'Terminal', mac: { id: 'com.apple.Terminal' } },
  { id: 'iterm', name: 'iTerm2', mac: { id: 'com.googlecode.iterm2' } },
  { id: 'ghostty', name: 'Ghostty', mac: { id: 'com.mitchellh.ghostty' }, linux: { program: 'ghostty', args: (folder) => [`--working-directory=${folder}`] } },
  { id: 'warp', name: 'Warp', mac: { id: 'dev.warp.Warp-Stable' } },
  { id: 'kitty', name: 'kitty', mac: { id: 'net.kovidgoyal.kitty', args: (folder) => ['--directory', folder] }, linux: { program: 'kitty', args: (folder) => ['--directory', folder] } },
  { id: 'wezterm', name: 'WezTerm', mac: { id: 'com.github.wez.wezterm', args: (folder) => ['start', '--cwd', folder] }, linux: { program: 'wezterm', args: (folder) => ['start', '--cwd', folder] } },
  { id: 'alacritty', name: 'Alacritty', mac: { id: 'org.alacritty', args: (folder) => ['--working-directory', folder] }, linux: { program: 'alacritty', args: (folder) => ['--working-directory', folder] } },
  { id: 'gnome-terminal', name: 'GNOME Terminal', linux: { program: 'gnome-terminal', args: (folder) => [`--working-directory=${folder}`] } },
  { id: 'konsole', name: 'Konsole', linux: { program: 'konsole', args: (folder) => ['--workdir', folder] } },
  { id: 'xfce4-terminal', name: 'Xfce Terminal', linux: { program: 'xfce4-terminal', args: (folder) => [`--working-directory=${folder}`] } },
];

const systemAt = (env: Computer['env'], ...parts: readonly string[]): string => win32.join(env['SystemRoot'] ?? env['SYSTEMROOT'] ?? 'C:\\Windows', 'System32', ...parts);

function onWindows({ env, exists, list }: Computer): Opener[] {
  const local = env['LOCALAPPDATA'];
  const installed = [local === undefined ? undefined : win32.join(local, 'Programs'), env['ProgramFiles'], env['ProgramFiles(x86)']].filter((root) => root !== undefined);
  const onPath = (env['Path'] ?? env['PATH'] ?? '').split(';').map((one) => one.replace(/^"(.*)"$/, '$1')).filter((one) => win32.isAbsolute(one));
  const firstOf = (paths: readonly string[]): string | undefined => paths.find(exists);
  const editors = EDITORS.flatMap((editor): Opener[] => {
    const { at = [], beside, versions } = editor.windows ?? {};
    // The newest of a maker's versions side by side; the maker's own installer puts each under the person's programs.
    const makers = versions === undefined ? [] : installed.flatMap((root) => [win32.join(root, 'JetBrains'), root]).flatMap((folder) => [...list(folder)].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((name) => win32.join(folder, name, versions)));
    const found = firstOf([
      ...at.flatMap((one) => installed.map((root) => win32.join(root, one))),
      ...(beside === undefined ? [] : onPath.flatMap((folder) => (exists(win32.join(folder, beside[0])) ? [win32.join(folder, beside[1])] : []))),
      ...makers,
    ]);
    return found === undefined ? [] : [{ id: editor.id, name: editor.name, kind: 'editor', at: found, ...(editor.files === true ? { files: true as const } : {}) }];
  });
  const terminals: readonly (readonly [string, string, readonly string[]])[] = [
    ['windows-terminal', 'Windows Terminal', [...(local === undefined ? [] : [win32.join(local, 'Microsoft', 'WindowsApps', 'wt.exe')]), ...onPath.map((folder) => win32.join(folder, 'wt.exe'))]],
    ['powershell', 'PowerShell', [systemAt(env, 'WindowsPowerShell', 'v1.0', 'powershell.exe')]],
    ['git-bash', 'Git Bash', [...installed.map((root) => win32.join(root, 'Git', 'git-bash.exe')), ...onPath.map((folder) => win32.join(folder, 'git-bash.exe'))]],
  ];
  return [...editors, ...terminals.flatMap(([id, name, paths]): Opener[] => ((found) => (found === undefined ? [] : [{ id, name, kind: 'terminal', at: found }]))(firstOf(paths)))];
}

export async function findOpeners(computer: Computer): Promise<Opener[]> {
  if (computer.platform === 'win32') return onWindows(computer);
  if (computer.platform === 'darwin') {
    const known = await computer.applications([...EDITORS.flatMap((one) => one.mac?.ids ?? []), ...TERMINALS.flatMap((one) => (one.mac === undefined ? [] : [one.mac.id]))]);
    const of = (id: string, kind: Opener['kind'], ids: readonly string[]): Opener[] => ((at) => (at === undefined ? [] : [{ id, name: calledAt(at), kind, at }]))(ids.map((one) => known[one]).find((one) => one !== undefined));
    return [...EDITORS.flatMap((one) => of(one.id, 'editor', one.mac?.ids ?? [])), ...TERMINALS.flatMap((one) => of(one.id, 'terminal', one.mac === undefined ? [] : [one.mac.id]))];
  }
  const folders = (computer.env['PATH'] ?? '').split(':').filter((one) => posix.isAbsolute(one));
  const of = (id: string, name: string, kind: Opener['kind'], programs: readonly string[], files?: true): Opener[] => ((at) => (at === undefined ? [] : [{ id, name, kind, at, ...(files === true ? { files } : {}) }]))(programs.flatMap((program) => folders.map((folder) => posix.join(folder, program))).find(computer.exists));
  return [...EDITORS.flatMap((one) => of(one.id, one.name, 'editor', one.linux ?? [], one.files)), ...TERMINALS.flatMap((one) => of(one.id, one.name, 'terminal', one.linux === undefined ? [] : [one.linux.program]))];
}

/** macOS: as the person sees it in the Finder and the Dock. Not by the name in this table: one built from another can keep that one's identity. */
function calledAt(application: string): string {
  const name = posix.basename(application, '.app');
  return name.replace(/^Visual Studio Code/, 'VS Code').replace(' - ', ' ');
}

const OPEN = '/usr/bin/open';

export function launchOf(opener: Opener, target: Target, { platform, env, exists }: Pick<Computer, 'platform' | 'env' | 'exists'>): Launch {
  const { path, folder, line } = target;
  if (opener.kind === 'editor') {
    const editor = EDITORS.find((one) => one.id === opener.id)!;
    const args = AT_LINE[editor.how](path, line);
    if (platform !== 'darwin') return { command: opener.at, args };
    const { programs } = editor.mac!;
    if (programs === undefined) return { command: OPEN, args: ['-na', opener.at, '--args', ...args] };
    const program = programs.map((one) => `${opener.at}/${one}`).find(exists);
    // Its own program is not where it is known to be: the application takes the file, though not the line.
    return program === undefined ? { command: OPEN, args: ['-a', opener.at, path] } : { command: program, args };
  }
  if (platform === 'win32') {
    if (opener.id === 'windows-terminal') return { command: opener.at, args: ['-d', '.'], cwd: folder };
    if (opener.id === 'git-bash') return { command: opener.at, args: [], cwd: folder };
    // A console window of its own is `start`'s to make. The path is not among its words, only the folder it runs in.
    return { command: systemAt(env, 'cmd.exe'), args: ['/d', '/c', 'start', '""', `"${opener.at}"`], cwd: folder, verbatim: true };
  }
  const terminal = TERMINALS.find((one) => one.id === opener.id)!;
  if (platform === 'linux') return { command: opener.at, args: terminal.linux!.args(folder), cwd: folder };
  return { command: OPEN, args: terminal.mac!.args === undefined ? ['-a', opener.at, folder] : ['-na', opener.at, '--args', ...terminal.mac!.args(folder)] };
}

/** One that fails does so at once; one that goes on after this long is the person's from then on. */
const TELLS_MS = 2500;

export function start({ command, args, cwd, verbatim }: Launch, wait = TELLS_MS): Promise<void> {
  // As the system would start it, not as something of this application's own.
  const { ELECTRON_RUN_AS_NODE: _node, ELECTRON_NO_ATTACH_CONSOLE: _console, ...env } = process.env;
  // On macOS each of them hands the file over and ends, so what it says can be read. Elsewhere it is the editor itself:
  // a pipe closed under it later would end it at its next word.
  const hears = process.platform === 'darwin';
  return new Promise((done, fail) => {
    const child = spawn(command, args, { ...(cwd === undefined ? {} : { cwd }), env, detached: true, stdio: ['ignore', 'ignore', hears ? 'pipe' : 'ignore'], windowsVerbatimArguments: verbatim === true });
    let said = '';
    const over = (): void => {
      clearTimeout(timer);
      child.stderr?.destroy();
      child.unref();
    };
    const timer = setTimeout(() => (over(), done()), wait);
    child.stderr?.setEncoding('utf8').on('data', (text: string) => (said = `${said}${text}`.slice(-2000)));
    child.on('error', (error) => (over(), fail(error)));
    child.on('close', (code) => {
      over();
      if (code === 0 || code === null) done();
      else fail(new Error(said.trim().split('\n').at(-1) || `${command} ended with ${String(code)}`));
    });
  });
}

/** Asked of the system in one go, by the names given as arguments. */
const WHERE = `ObjC.import('AppKit'); function run(ids) { const space = $.NSWorkspace.sharedWorkspace; return JSON.stringify(Object.fromEntries(ids.map((id) => [id, space.URLForApplicationWithBundleIdentifier(id)]).filter(([, url]) => !url.isNil()).map(([id, url]) => [id, ObjC.unwrap(url.path)]))); }`;

export const thisComputer = (): Computer => ({
  platform: process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux',
  env: process.env,
  // Not followed: the terminal's program on Windows is a name the system keeps, which cannot be read.
  exists: (path) => {
    try {
      return !lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  },
  list: (folder) => {
    try {
      return readdirSync(folder);
    } catch {
      return [];
    }
  },
  applications: (ids) =>
    new Promise((done) => {
      execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', WHERE, ...ids], { timeout: 10_000 }, (error, out) => {
        try {
          done(error === null ? (JSON.parse(out) as Record<string, string>) : {});
        } catch {
          done({});
        }
      });
    }),
});
