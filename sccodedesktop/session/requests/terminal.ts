/**
 * The host's part of one area: terminals (`hands/terminal/`, kept by the host for every session). A face lists those
 * of a project, opens the person's, types, gives a new size, renames, closes, and follows one: a picture of its
 * screen first, then what is written. Which one is in front in each session's window is decided here (`../front.ts`).
 */

import { existsSync } from 'node:fs';

import { personsShell, personsStart, personsThere, real, shellName, shellsHere, terminalEnvironment, type Colors, type ShellChoice, type Terminal, type TerminalView, type Told } from '@sccode/hands';
import { farAt, type FarServer } from '@sccode/home/store';

import { again, frontAfter, NO_FRONT, type Front, type FrontEvent } from '../front.ts';
import type { HostArea, HostParts } from './kit.ts';

export type Requests =
  /** The project's terminals, and which is in front in this session's window; without a project, all there are. */
  | { readonly kind: 'terminals'; readonly project?: string; readonly session?: string }
  /**
   * A terminal of the person's, in the project's folder or `cwd` (where one that ended stood), with their login shell or
   * one of `terminal-shells`. For a project on a server it is there; `on`: another that ended was on this one.
   */
  | { readonly kind: 'terminal-open'; readonly project: string; readonly session: string; readonly cwd?: string; readonly on?: string; readonly shell?: string; readonly cols?: number; readonly rows?: number }
  | { readonly kind: 'terminal-shells' }
  /** What the person typed or pasted, as the keyboard sends it. */
  | { readonly kind: 'terminal-write'; readonly terminal: string; readonly data: string }
  | { readonly kind: 'terminal-resize'; readonly terminal: string; readonly cols: number; readonly rows: number }
  | { readonly kind: 'terminal-rename'; readonly terminal: string; readonly name: string }
  | { readonly kind: 'terminal-clear'; readonly terminal: string }
  | { readonly kind: 'terminal-close'; readonly terminal: string }
  /** The person took over a terminal of the agent's by typing in it; here they give it back. */
  | { readonly kind: 'terminal-give-back'; readonly terminal: string }
  /** Follows one, under a name the face gives (`terminal-output` carries it). `colors`: what programs that ask are told. */
  | { readonly kind: 'terminal-follow'; readonly terminal: string; readonly follow: string; readonly colors?: Colors }
  /** How many characters of what it was told the face has drawn, since the beginning; no more is sent than it can draw. */
  | { readonly kind: 'terminal-seen'; readonly follow: string; readonly characters: number }
  | { readonly kind: 'terminal-unfollow'; readonly follow: string }
  /** What the person did about which is in front: chose one, did something in it, came into it or left it, pinned it. */
  | { readonly kind: 'terminal-front'; readonly session: string; readonly pick?: string; readonly touch?: string; readonly held?: boolean; readonly pinned?: boolean };

/** Which terminal is in front in a session's window. `elsewhere`: the one the agent works in, when that is another. */
export interface TerminalFront {
  readonly front?: string;
  readonly pinned: boolean;
  readonly elsewhere?: string;
}

export type Answers =
  /** `project`: as the notices name it (a folder reached through a link has one name here). */
  | ({ readonly project?: string; readonly terminals: readonly TerminalView[] } & TerminalFront)
  | { readonly terminal: TerminalView }
  | { readonly shells: readonly ShellChoice[] }
  | Record<never, never>;

export type Notices =
  | { readonly notice: 'terminals'; readonly project: string; readonly terminals: readonly TerminalView[] }
  | ({ readonly notice: 'terminal-output'; readonly follow: string } & Told)
  /** Another is in front now. `show`: the agent asked for the person to see it. */
  | ({ readonly notice: 'terminal-front'; readonly session: string; readonly show?: true } & TerminalFront);

/** Followings kept at once: a face that went away without a word leaves its own behind, and the oldest go. */
const MOST_FOLLOWED = 64;

/** The folder a terminal on a server stands in as long as its shell does not say: the account's own. */
const OWN = '~';
/** A terminal of the person's on a server: ssh as they would type it, in a folder there. */
export function openedOn({ terminals, servers, setup }: HostParts, project: string, which: string | FarServer, folder = OWN, size: { readonly cols?: number; readonly rows?: number } = {}): Terminal {
  const name = typeof which === 'string' ? which : which.server;
  const argv = servers.terminal(which, folder === OWN ? undefined : personsThere(folder));
  if (argv === undefined) throw new Error(`there is no server ${name}`);
  return terminals.open({ project, cwd: folder, on: { server: name }, by: 'person', name, shell: 'sh', start: { argv, env: terminalEnvironment(setup.env ?? process.env) }, confined: false, ...size });
}

export function terminal(parts: HostParts): HostArea<Requests, Answers> {
  const { terminals, tell } = parts;
  const followed = new Map<string, { readonly terminal: string; readonly seen: (characters: number) => void; readonly close: () => void }>();
  /** By session: which is in front, its project, and when that is looked at again. */
  const fronts = new Map<string, { front: Front; timer?: ReturnType<typeof setTimeout> }>();

  const views = (project?: string): TerminalView[] => terminals.list(project).map((one) => one.view());
  const known = (id: string): Terminal => {
    const one = terminals.get(id);
    if (one === undefined) throw new Error('that terminal is closed');
    return one;
  };
  const told = ({ id, pinned, wanted }: Front): TerminalFront => ({ ...(id === undefined ? {} : { front: id }), pinned, ...(wanted === undefined ? {} : { elsewhere: wanted }) });

  const happened = (session: string, event: FrontEvent): Front => {
    const entry = fronts.get(session) ?? { front: NO_FRONT };
    fronts.set(session, entry);
    const was = told(entry.front);
    const now = parts.now().getTime();
    entry.front = frontAfter(entry.front, event, now);
    clearTimeout(entry.timer);
    const wait = again(entry.front, now);
    if (wait === undefined) delete entry.timer;
    else {
      // Once, when it may move; nothing runs while the agent works in the one shown.
      entry.timer = setTimeout(() => void happened(session, { kind: 'time' }), wait + 1);
      entry.timer.unref();
    }
    const is = told(entry.front);
    const show = event.kind === 'show' && is.front === event.id;
    if (show || JSON.stringify(is) !== JSON.stringify(was)) tell({ notice: 'terminal-front', session, ...is, ...(show ? { show: true } : {}) });
    return entry.front;
  };

  const stopHearing = terminals.on((event) => {
    if (event.kind === 'changed') tell({ notice: 'terminals', project: event.project, terminals: views(event.project) });
    else if (event.kind === 'acts' || event.kind === 'show') happened(event.session, { kind: event.kind, id: event.terminal.id });
    else if (event.kind === 'closed') {
      const { id, project, n } = event.terminal;
      for (const [follow, one] of followed) {
        if (one.terminal !== id) continue;
        one.close();
        followed.delete(follow);
      }
      // The one before it takes its place, else the one after.
      const rest = terminals.list(project);
      const next = (rest.filter((one) => one.n < n).at(-1) ?? rest[0])?.id;
      for (const session of fronts.keys()) happened(session, { kind: 'gone', id, ...(next === undefined ? {} : { next }) });
    }
  });

  return {
    kinds: ['terminals', 'terminal-open', 'terminal-shells', 'terminal-write', 'terminal-resize', 'terminal-rename', 'terminal-clear', 'terminal-close', 'terminal-give-back', 'terminal-follow', 'terminal-seen', 'terminal-unfollow', 'terminal-front'],
    async handle(request) {
      switch (request.kind) {
        case 'terminals': {
          if (request.project === undefined || request.session === undefined) return { terminals: views(), pinned: false };
          const project = real(request.project);
          const list = terminals.list(project);
          // Not in the window yet: the last one that is the person's or this session's.
          const front = fronts.get(request.session)?.front ?? NO_FRONT;
          const first = front.id === undefined ? (list.filter((one) => one.by === 'person' || one.session === request.session).at(-1) ?? list.at(-1)) : undefined;
          return { project, terminals: views(project), ...told(first === undefined ? front : happened(request.session, { kind: 'picks', id: first.id })) };
        }
        case 'terminal-open': {
          const project = real(request.project);
          if (!existsSync(project)) throw new Error(`the project folder is not there: ${request.project}`);
          const size = { ...(request.cols === undefined ? {} : { cols: request.cols }), ...(request.rows === undefined ? {} : { rows: request.rows }) };
          const place = farAt(parts.home, project);
          const which = place ?? request.on;
          if (which !== undefined) {
            const one = openedOn(parts, project, which, request.cwd ?? place?.folder, size);
            happened(request.session, { kind: 'picks', id: one.id });
            return { terminal: one.view() };
          }
          const env = parts.setup.env ?? process.env;
          const shell = request.shell ?? parts.setup.shell ?? personsShell(process.platform, env);
          if (request.shell !== undefined && !shellsHere(process.platform, env).some((one) => one.path === request.shell)) throw new Error(`${request.shell} is not a shell of this computer`);
          const start = personsStart(shell, process.platform, parts.setup.plainShells === true);
          const one = terminals.open({
            project,
            cwd: request.cwd === undefined ? project : real(request.cwd),
            by: 'person',
            shell,
            start: { argv: start.argv, env: { ...terminalEnvironment(env), ...start.env } },
            confined: false,
            ...size,
          });
          happened(request.session, { kind: 'picks', id: one.id });
          return { terminal: one.view() };
        }
        case 'terminal-shells':
          return { shells: shellsHere(process.platform, parts.setup.env ?? process.env).map((one) => ({ ...one, name: shellName(one.path) })) };
        case 'terminal-write':
          known(request.terminal).type(request.data);
          for (const [session, { front }] of fronts) if (front.id === request.terminal) happened(session, { kind: 'touches', id: request.terminal });
          return {};
        case 'terminal-resize':
          known(request.terminal).resize(request.cols, request.rows);
          return {};
        case 'terminal-rename':
          known(request.terminal).rename(request.name);
          return {};
        case 'terminal-clear':
          known(request.terminal).clear();
          return {};
        case 'terminal-close':
          await terminals.close(known(request.terminal).id, 'person');
          return {};
        case 'terminal-give-back':
          known(request.terminal).giveBack();
          return {};
        case 'terminal-follow': {
          const one = known(request.terminal);
          followed.get(request.follow)?.close();
          followed.delete(request.follow);
          for (const old of [...followed.keys()].slice(0, Math.max(0, followed.size + 1 - MOST_FOLLOWED))) {
            followed.get(old)?.close();
            followed.delete(old);
          }
          if (request.colors !== undefined) one.screen.colors = request.colors;
          const { follow } = request;
          followed.set(follow, { terminal: one.id, ...one.follow((event) => tell({ notice: 'terminal-output', follow, ...event })) });
          return {};
        }
        case 'terminal-seen':
          followed.get(request.follow)?.seen(request.characters);
          return {};
        case 'terminal-unfollow':
          followed.get(request.follow)?.close();
          followed.delete(request.follow);
          return {};
        case 'terminal-front': {
          const { session, pick, touch, held, pinned } = request;
          if (pick !== undefined) happened(session, { kind: 'picks', id: known(pick).id });
          if (touch !== undefined) happened(session, { kind: 'touches', id: touch });
          if (held !== undefined) happened(session, { kind: 'holds', on: held });
          if (pinned !== undefined) happened(session, { kind: 'pins', on: pinned });
          return {};
        }
      }
    },
    close() {
      stopHearing();
      for (const { timer } of fronts.values()) clearTimeout(timer);
      for (const one of followed.values()) one.close();
      followed.clear();
    },
  };
}
