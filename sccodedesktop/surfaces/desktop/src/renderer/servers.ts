/**
 * The person's servers, as the window knows them (`session/servers.ts`): how each stands, the one on its way in, and
 * which is looked at. What is said of them is in `serverwords.ts`; the service reads them often while someone looks.
 */

import { useEffect } from 'react';

import type { KnownHost, ReadingView, ServerComing, ServerView } from '@sccode/session/requests/servers';

import type { Doings } from './benchrows.ts';
import { bridge } from './bridge.ts';
import { failure, type Asking } from './client.ts';
import { t } from './i18n.ts';
import { keyOf } from './keyed.ts';
import { onServer, servers } from './onserver.ts';
import { openPage } from './saved.ts';
import { newsWords, notAddedWords, projectNames } from './serverwords.ts';
import { useEvery } from './still.ts';
import { actions, getState, notify, onConnected, onNotice } from './store.ts';

export type { KnownHost, ReadingView, ServerComing, ServerView };
export { onServer, servers, sshOf } from './onserver.ts';

/** Asks, and says at the top what could not be done. */
async function told(request: Asking): Promise<Awaited<ReturnType<typeof actions.ask>> | undefined> {
  const answer = await actions.ask(request);
  const problem = failure(answer);
  if (problem === undefined) return answer;
  actions.fail(t('服务器操作未完成'), problem);
  return undefined;
}

export async function loadServers(near = false): Promise<void> {
  const answer = await actions.ask({ kind: 'servers', ...(near ? { near } : {}) });
  if ('servers' in answer && !('session' in answer)) servers.set({ list: answer.servers, coming: answer.coming });
}
export async function loadKnown(): Promise<void> {
  const answer = await actions.ask({ kind: 'server-known' });
  if ('known' in answer) servers.set({ known: answer.known });
}
onConnected(() => void loadServers());

onNotice((notice) => {
  if (notice.notice === 'server-news') {
    // Which it is, what happened, and whose work that is.
    const its = servers.get().list.find(({ name }) => name === notice.server);
    const parts = [newsWords(notice.news), ...(its === undefined || its.projects.length === 0 ? [] : [projectNames(its)])];
    notify([notice.server, ...(its?.ip === undefined || its.ip === notice.server ? [] : [its.ip])].join(' · '), parts.join(' · '), () => showServer(notice.server));
    return;
  }
  if (notice.notice !== 'servers') return;
  const { list, coming, adding, open } = servers.get();
  const by = new Map([...list, ...notice.changed].map((one) => [one.name, one]));
  // Its state was read: the one on its way in is one of them, and its page is where they are.
  const came = coming !== undefined && notice.coming === undefined && notice.names.includes(coming.name) && !list.some(({ name }) => name === coming.name);
  servers.set({ list: notice.names.flatMap((name) => by.get(name) ?? []), coming: notice.coming, ...(came && adding ? { open: coming.name, adding: false } : { open: open !== undefined && notice.names.includes(open) ? open : undefined }) });
  if (notice.names.some((name) => !by.has(name))) void loadServers();
});

const LOOKS_EVERY_MS = 10_000;
/** They are on the screen: read often for as long. */
export function useServersNear(): void {
  const tick = useEvery(LOOKS_EVERY_MS);
  useEffect(() => void loadServers(true), [tick]);
}
/** How one stands once it was read again, or after a while all the same; undefined: it is not there. */
export async function readAgain(server: string, ms = 7000): Promise<ServerView | undefined> {
  await loadServers(true);
  await new Promise<void>((done) => {
    const stop = onNotice((notice) => void (notice.notice === 'servers' && notice.changed.some(({ name }) => name === server) && over()));
    const timer = setTimeout(() => over(), ms);
    const over = (): void => {
      clearTimeout(timer);
      stop();
      done();
    };
  });
  return servers.get().list.find(({ name }) => name === server);
}

// ---------- what the person does

/** The page of one, where no button of the window was pressed for it (`machines.tsx`). */
function showServer(name: string): void {
  const { active, panels } = getState();
  servers.set({ open: name, adding: false });
  if (panels[active]?.tool !== 'servers') actions.togglePanel('servers');
}

const under = new Set<string>();
/** Pressed again before it is done, it is done once. */
async function once(what: string, run: () => Promise<void>): Promise<void> {
  if (under.has(what)) return;
  under.add(what);
  try {
    await run();
  } finally {
    under.delete(what);
  }
}
/** The project a new session about one is for: the one in front where that works with it, else the one that did last. */
export const projectFor = ({ projects }: Pick<ServerView, 'projects'>, front: string | undefined): string | undefined => (front !== undefined && projects.includes(front) ? front : (projects[0] ?? front));

export const serverActions = {
  /** `key`: the file of a key that was chosen for it. */
  async add(to: string, known = false, key?: string): Promise<void> {
    servers.set({ notAdded: undefined });
    const answer = await told({ kind: 'server-add', to, ...(known ? { known } : {}), ...(key === undefined ? {} : { key }) });
    if (answer !== undefined && 'serverNot' in answer && answer.serverNot !== undefined) servers.set({ notAdded: notAddedWords(answer.serverNot) });
  },
  /** A host of the person's own ssh settings is taken out of the list of those to add: at once, for it can be put back. */
  async unlist(name: string): Promise<void> {
    const list = async (which: { readonly out: string } | { readonly back: string }): Promise<boolean> => {
      const answer = await told({ kind: 'server-known', ...which });
      if (answer === undefined || !('known' in answer)) return false;
      servers.set({ known: answer.known });
      return true;
    };
    if (await list({ out: name })) actions.done(t('已移除 {name}', { name }), { act: { label: t('撤销'), run: () => void list({ back: name }) } });
  },
  /** No value: what ssh asks is not answered. */
  answer: (server: string | undefined, value?: string): void => void told({ kind: 'server-answer', ...(server === undefined ? {} : { server }), ...(value === undefined ? {} : { value }) }),
  leave: (): void => void told({ kind: 'server-do', what: 'leave' }),
  act: (server: string, what: 'retry' | 'hush' | 'listens' | 'remove'): void => void told({ kind: 'server-do', server, what }),
  change: async (server: string, patch: Extract<Asking, { kind: 'server-change' }>['patch']): Promise<boolean> => (await told({ kind: 'server-change', server, patch })) !== undefined,
  /** To another address, and by another key where one was chosen or taken away (null): why not, in words; empty: it was said at the top; undefined: it is. */
  async move(server: string, to: string, key?: string | null): Promise<string | undefined> {
    const answer = await told({ kind: 'server-change', server, patch: { to, ...(key === undefined ? {} : { key }) } });
    return answer === undefined ? '' : 'serverNot' in answer && answer.serverNot !== undefined ? notAddedWords(answer.serverNot) : undefined;
  },
  project: (server: string, project: string, off = false): void => void told({ kind: 'server-project', server, project, ...(off ? { off } : {}) }),
  async join(session: string, server: string): Promise<boolean> {
    return (await told({ kind: 'session-servers', session, join: server })) !== undefined;
  },
  unjoin: (session: string, server: string): void => void told({ kind: 'session-servers', session, leave: server }),
  /** A page on it, in the system's browser. */
  async page(server: string, address: string): Promise<void> {
    const answer = await told({ kind: 'server-address', server, address });
    if (answer !== undefined && 'address' in answer) await openPage(answer.address);
  },
  /** A port of it on this computer: whether it is there. */
  port: async (server: string, port: number): Promise<boolean> => (await told({ kind: 'server-port', server, port })) !== undefined,
  portOff: (server: string, here: number): void => void told({ kind: 'server-port', server, port: here, off: true }),
  /** A new session, joined to it from the start. */
  begin: (server: string, project: string | undefined): Promise<void> =>
    once(`begin ${server}`, async () => {
      const id = await actions.newSession(project);
      if (id !== undefined) await serverActions.join(id, server);
    }),
  /** A terminal on it, in the page of the session in front; with none there, in a new one's. */
  terminal: (server: string): Promise<void> =>
    once(`terminal ${server}`, async () => {
      const its = servers.get().list.find(({ name }) => name === server);
      const where = getState().sessions[getState().active]?.project ?? its?.projects[0] ?? getState().projects[0] ?? (await bridge.pickFolder());
      if (where === undefined) return;
      const session = getState().sessions[getState().active]?.id ?? (await actions.newSession(where));
      if (session === undefined) return;
      const answer = await told({ kind: 'server-terminal', server, project: getState().sessions[session]?.project ?? where });
      if (answer === undefined || !('terminal' in answer)) return;
      await actions.ask({ kind: 'terminal-front', session, pick: answer.terminal.id });
      actions.showTool(session, 'terminal');
    }),
};

// ---------- how one stands

/** A reading over its line now. */
export const overLine = ({ of, line }: Pick<ReadingView, 'of' | 'line'>): boolean => of >= line;
/** The reading that is what is wrong with it; undefined: something else is, or nothing. */
export const overIn = ({ trouble, readings }: ServerView): ReadingView | undefined => readings.find(({ id }) => id === trouble?.what);

export type Look = 'live' | 'bad' | 'wait' | 'ok' | 'off';
const LOOKS: Readonly<Record<ServerView['state'], Look>> = { comes: 'live', ok: 'ok', over: 'wait', away: 'bad', off: 'off' };
/** `doing`: something of a session goes on there, or it is being looked into: `wait` where that waits for the person. */
export const lookOf = ({ state, asks }: Pick<ServerView, 'state' | 'asks'>, doing?: 'live' | 'wait'): Look => (asks !== undefined || doing === 'wait' ? 'wait' : state === 'over' || state === 'away' ? (doing ?? LOOKS[state]) : state === 'ok' ? (doing ?? 'ok') : LOOKS[state]);
/** The person is needed: something is wrong with it, or ssh asks for what only they know. */
export const needs = ({ state, asks }: Pick<ServerView, 'state' | 'asks'>): boolean => state === 'over' || state === 'away' || asks !== undefined;
export const needing = (list: readonly ServerView[]): number => list.filter(needs).length;
/** Those that call for the person: no more of one they want to hear no more of until it is over. */
export const calling = (list: readonly ServerView[]): number => list.filter((one) => needs(one) && one.quiet !== true).length;
export const TONE: Readonly<Record<Look, 'bad' | 'wait' | 'live' | undefined>> = { live: 'live', bad: 'bad', wait: 'wait', ok: undefined, off: undefined };
export const DOT: Readonly<Record<Look, string>> = { live: 'running', bad: 'bad', wait: 'waiting', ok: 'ok', off: 'unread' };

/** What the lock asks about runs on servers of the person's: on which, and what; `joins`: a yes joins the session to them. */
export function askedThere(why: string): { readonly server: string; readonly command: string; readonly joins: boolean } | undefined {
  const { what, subject, servers: names } = keyOf(why);
  if (what !== 'join' && what !== 'outward' && what !== 'run') return undefined;
  const far = onServer(subject);
  const server = names?.join(t('、')) ?? far?.server;
  return server === undefined ? undefined : { server, command: far?.command ?? subject, joins: what === 'join' };
}

/** Steps of a session at work on servers now, by server. */
export const workIn = (doing: Doings[string] | undefined): ReadonlyMap<string, NonNullable<Doings[string]['lately']>[number]> =>
  new Map(
    (doing?.lately ?? []).flatMap((step) => {
      const far = step.ok !== undefined || step.tool !== 'shell' || typeof step.args['command'] !== 'string' ? undefined : onServer(step.args['command']);
      return far === undefined ? [] : [[far.server, { ...step, args: { ...step.args, command: far.command } }] as const];
    }),
  );
/** Those at which a session runs something now. */
export const atWork = (doing: Doings): ReadonlySet<string> => new Set(Object.values(doing).flatMap((one) => [...workIn(one).keys()]));
