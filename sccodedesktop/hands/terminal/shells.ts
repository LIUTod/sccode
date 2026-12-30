/**
 * The shells terminals run, and the environment they run in.
 *
 * - The person's terminal is their own: their login shell with their own start-up files, as their other terminal
 * starts it, so PATH, prompt and aliases are the ones they know.
 * - The agent's is a plain one: the same shell without the person's start-up files, with a prompt that marks where it
 * begins and ends, when a command starts, how it ended and in which folder (OSC 133 and OSC 7, the marks shells
 * already use for this). So what stands at the prompt is known exactly, for the lock; prompts that draw themselves,
 * and words a plugin suggests in grey, are never taken for a command.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join, win32 } from 'node:path';

import { programAt } from '@sccode/home/store';

import { bashOnWindows, valueOf } from '../gitbash.ts';
import type { Environment } from '../shell.ts';

export interface ShellChoice {
  readonly path: string;
  readonly name: string;
}

/** How a terminal starts: the program with its arguments, and what is added to its environment. */
export interface Start {
  readonly argv: readonly string[];
  readonly env: Environment;
}

type Exists = (path: string) => boolean;

/** `zsh` for `/bin/zsh`, `pwsh` for `C:\…\pwsh.exe`. */
export const shellName = (path: string): string => (path.split(/[\\/]/).at(-1) ?? path).replace(/\.exe$/i, '').toLowerCase();

const loginShell = (): string | null => {
  try {
    return userInfo().shell;
  } catch {
    // A user the system has no entry for.
    return null;
  }
};

const windowsShells = (env: Environment): string[] => {
  const files = valueOf(env, 'ProgramFiles') ?? 'C:\\Program Files';
  const root = valueOf(env, 'SystemRoot') ?? 'C:\\Windows';
  const local = valueOf(env, 'LOCALAPPDATA');
  return [
    win32.join(files, 'PowerShell', '7', 'pwsh.exe'),
    ...(local === undefined ? [] : [win32.join(local, 'Microsoft', 'WindowsApps', 'pwsh.exe')]),
    win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  ];
};

/** The shell a terminal of the person's runs when they chose none: their login shell; on Windows PowerShell 7, 5.1, then cmd. */
export function personsShell(platform: string = process.platform, env: Environment = process.env, exists: Exists = existsSync, login: string | null = loginShell()): string {
  if (platform === 'win32') return windowsShells(env).find(exists) ?? valueOf(env, 'ComSpec') ?? programAt('cmd', env, 'win32');
  return [login, env['SHELL']].find((path): path is string => typeof path === 'string' && path !== '' && exists(path)) ?? '/bin/sh';
}

/** The shells on this computer to choose from, the person's own first. */
export function shellsHere(platform: string = process.platform, env: Environment = process.env, exists: Exists = existsSync, login: string | null = loginShell()): ShellChoice[] {
  const own = personsShell(platform, env, exists, login);
  const bash = platform === 'win32' ? bashOnWindows(env, exists) : undefined;
  const others =
    platform === 'win32'
      ? [...windowsShells(env), valueOf(env, 'ComSpec') ?? 'C:\\Windows\\System32\\cmd.exe', ...(bash === undefined ? [] : [bash]), win32.join(valueOf(env, 'SystemRoot') ?? 'C:\\Windows', 'System32', 'wsl.exe')]
      : ['/bin/zsh', '/usr/bin/zsh', '/bin/bash', '/usr/bin/bash', ...['fish', 'nu', 'pwsh'].flatMap((name) => ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'].map((folder) => `${folder}/${name}`))];
  const seen = new Set<string>();
  return [own, ...others.filter(exists)].flatMap((path) => {
    const name = shellName(path);
    if (seen.has(name)) return [];
    seen.add(name);
    return [{ path, name }];
  });
}

/** How the person's shell starts. `plain`: without their start-up files and history (trying the app must not touch them). */
export function personsStart(shell: string, platform: string = process.platform, plain = false): Start {
  const name = shellName(shell);
  if (plain) {
    const quiet: Readonly<Record<string, readonly string[]>> = { zsh: ['-f'], bash: ['--noprofile', '--norc'], fish: ['--no-config', '--private'], pwsh: ['-NoLogo', '-NoProfile'], powershell: ['-NoLogo', '-NoProfile'] };
    return { argv: [shell, ...(quiet[name] ?? [])], env: { HISTFILE: platform === 'win32' ? '' : '/dev/null' } };
  }
  if (platform === 'win32') return { argv: [shell, ...(name === 'pwsh' || name === 'powershell' ? ['-NoLogo'] : name === 'bash' ? ['--login', '-i'] : [])], env: {} };
  // Elsewhere the session's environment already comes from a login; on macOS an app's does not, so the shell is the login.
  return { argv: platform === 'darwin' ? [shell, '-l'] : [shell], env: {} };
}

const ZSH = `# sccode's own terminals: no start-up files of the person's, a prompt that marks itself.
unset ZDOTDIR HISTFILE
setopt no_beep no_bang_hist interactive_comments
PROMPT_EOL_MARK=''
precmd() { local code=$?; print -n "\\e]133;D;\${code}\\a\\e]7;file://\${HOST}\${PWD}\\a" }
preexec() { print -n '\\e]133;C\\a' }
PROMPT=$'%{\\e]133;A\\a%}%~ %# %{\\e]133;B\\a%}'
unset RPROMPT
bindkey -e
`;

export const BASH = `# sccode's own terminals: no start-up files of the person's, a prompt that marks itself.
unset HISTFILE
set +H
if [ -n "\${SCCODE_FIRST-}" ]; then PATH=$SCCODE_FIRST:$PATH; unset SCCODE_FIRST; fi
PS1='\\[\\e]133;D;$?\\a\\e]7;file://$HOSTNAME$PWD\\a\\e]133;A\\a\\]\\w \\$ \\[\\e]133;B\\a\\]'
if [ "\${BASH_VERSINFO[0]}" -gt 4 ] || { [ "\${BASH_VERSINFO[0]}" -eq 4 ] && [ "\${BASH_VERSINFO[1]}" -ge 4 ]; }; then PS0='\\e]133;C\\a'
else trap 'printf "\\033]133;C\\007"' DEBUG; fi
`;

const FISH = [
  'set -g fish_autosuggestion_enabled 0',
  'set -g fish_greeting',
  'function fish_prompt; set -l code $status; printf "\\e]133;D;%s\\a\\e]7;file://%s%s\\a\\e]133;A\\a%s > \\e]133;B\\a" $code $hostname $PWD (prompt_pwd); end',
  'function fish_right_prompt; end',
  'function __sccode_run --on-event fish_preexec; printf "\\e]133;C\\a"; end',
].join('; ');

const POWERSHELL = `function global:prompt { $ok = $?; $code = $global:LASTEXITCODE; if ($ok) { $code = 0 } elseif (-not $code) { $code = 1 }; $e = [char]27; $b = [char]7; $at = $PWD.ProviderPath -replace '\\\\','/'; "$e]133;D;$code$b$e]7;file:///$at$b$e]133;A$($b)PS $($PWD.ProviderPath)> $e]133;B$b" }
if (Get-Module -ListAvailable PSReadLine) { Import-Module PSReadLine; Set-PSReadLineOption -HistorySaveStyle SaveNothing; try { Set-PSReadLineOption -PredictionSource None } catch {} }
$global:sccodeRead = $function:PSConsoleHostReadLine
if ($global:sccodeRead) { function global:PSConsoleHostReadLine { $line = & $global:sccodeRead; [Console]::Write("$([char]27)]133;C$([char]7)"); $line } }
`;

/** Writes a start-up file where it is not there as it should be; its path. */
function kept(place: string, name: string, text: string): string {
  const path = join(place, name);
  if (!existsSync(path) || readFileSync(path, 'utf8') !== text) {
    mkdirSync(place, { recursive: true });
    writeFileSync(path, text);
  }
  return path;
}

/**
 * How the agent's shell starts: `shell` when its prompt can be set, otherwise zsh, bash or sh. `place`: where the
 * start-up files it reads are kept, a folder no command can write (else one could change what the next terminal runs).
 */
export function agentsStart(shell: string, place: string, env: Environment, platform: string = process.platform, exists: Exists = existsSync): Start {
  const name = shellName(shell);
  if (name === 'zsh') {
    kept(place, '.zshrc', ZSH);
    return { argv: [shell, '-d', '-i'], env: { ...env, ZDOTDIR: place } };
  }
  if (name === 'bash') return { argv: [shell, '--noprofile', '--rcfile', kept(place, 'bashrc', BASH), '-i'], env };
  if (name === 'fish') return { argv: [shell, '--no-config', '--private', '-i', '--init-command', FISH], env };
  if (name === 'pwsh' || name === 'powershell') return { argv: [shell, '-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', Buffer.from(POWERSHELL, 'utf16le').toString('base64')], env };
  // These cannot say when a command starts, so nothing is marked: what runs is asked of the system.
  if (['sh', 'dash', 'ash', 'ksh', 'mksh'].includes(name)) return { argv: [shell, '-i'], env: { ...env, ENV: '', PS1: '$ ' } };
  if (platform === 'win32') return agentsStart(programAt('powershell', env, 'win32'), place, env, platform, exists);
  return agentsStart(['/bin/zsh', '/bin/bash', '/usr/bin/bash'].find(exists) ?? '/bin/sh', place, env, platform, exists);
}

/** What the program that opened sccode, or sccode itself, left in the environment that is not true of this terminal. */
const NOT_OURS = /^(?:ELECTRON_|SCCODE_|SCREAM_|TERM_|ITERM_|VSCODE_|KITTY_|WEZTERM_|ALACRITTY_|GHOSTTY_|WT_|VTE_)|^(?:NODE_USE_ENV_PROXY|TMUX|TMUX_PANE|STY|WINDOW|WINDOWID|TERMCAP|TERMINFO|COLUMNS|LINES|LC_TERMINAL|LC_TERMINAL_VERSION|KONSOLE_VERSION|INSIDE_EMACS|OLDPWD|SHLVL|_)$/;

/** The locale's name as the system writes it (`zh_CN.UTF-8`), when it has it. */
function localeHere(platform: string, exists: Exists, language: string): string {
  if (platform !== 'darwin') return 'C.UTF-8';
  const { language: speech, region } = new Intl.Locale(language);
  const name = `${speech}_${region ?? ''}.UTF-8`;
  return region !== undefined && exists(`/usr/share/locale/${name}`) ? name : 'en_US.UTF-8';
}

/**
 * The environment of a terminal, from `base`: what it can do is said (256 colours, true colour), what another program
 * left there about itself is taken out, and a UTF-8 locale is given where there is none — an app opened from the Dock
 * has none, and a shell then shows Chinese as bytes.
 */
export function terminalEnvironment(base: Environment, platform: string = process.platform, exists: Exists = existsSync, language: string = Intl.DateTimeFormat().resolvedOptions().locale): Environment {
  const env: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(base)) if (value !== undefined && !NOT_OURS.test(name)) env[name] = value;
  env['TERM'] = 'xterm-256color';
  env['COLORTERM'] = 'truecolor';
  env['TERM_PROGRAM'] = 'sccode';
  if (platform !== 'win32' && !['LC_ALL', 'LC_CTYPE', 'LANG'].some((name) => (env[name] ?? '') !== '')) env['LANG'] = localeHere(platform, exists, language);
  return env;
}
