/**
 * The person's servers from code: library entries by which the agent sees which there are and how each stands, and adds
 * one from the conversation, as the person does on the page of the servers (`servers.ts` does both). What it works on
 * for them is watched from then on, and stays with the project.
 *
 * Each takes a yes of theirs, in every mode. What ssh asks for, a password or whether a key is the right one, is asked
 * of them in the window and goes to ssh alone: it is not in the call, the record, or what the model is told.
 */

import type { Decision, Lock } from '@sccode/hands';
import { fenced } from '@sccode/hands';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import type { ServerAsked, ServersForSessions, ServerView } from './servers.ts';

export interface ServerHandsSetup {
  readonly servers: Pick<ServersForSessions, 'stand' | 'meant' | 'enter'>;
  readonly lock: Lock;
  /** Those the session is joined to, by name. */
  readonly joined: () => readonly string[];
  readonly join: (name: string) => void;
  /** Puts to the person what ssh asks; null: they would rather not; undefined: no one is there. */
  readonly ask: (what: ServerAsked, signal: AbortSignal) => Promise<string | null | undefined>;
}

const share = (of: number): string => `${String(Math.round(of * 100))}%`;

/** How one stands, in words. */
function stands(one: ServerView): string {
  const read = one.readings.map(({ id, of, at }) => `${id}${at === undefined || at === '/' ? '' : ` ${at}`} ${share(of)}`).join(', ');
  const { trouble } = one;
  const wrong = trouble === undefined ? '' : trouble.what === 'service' ? `; ${trouble.name} failed` : `; its ${trouble.what} is over what the person set`;
  switch (one.state) {
    case 'off':
      return 'not watched, as the person set it';
    case 'comes':
      return one.asks === undefined ? 'not read yet' : 'waits for the person to sign in to it, in the window';
    case 'away':
      return `cannot be reached${one.since === undefined ? '' : ` since ${one.since}`}`;
    default:
      return `${read === '' ? 'is there; how it stands cannot be read' : read}${wrong}`;
  }
}
/** Which one it is: its address only where the session is joined to it. */
const which = (one: ServerView, joined: boolean): string => {
  const about = [...(joined ? [one.address] : []), ...(one.system === undefined || one.system === '' ? [] : [one.system])];
  return `${one.name}${about.length === 0 ? '' : ` (${about.join(', ')})`}`;
};
const reached = (one: ServerView): string =>
  one.apart === true
    ? 'No command gets there from here: it takes a password, which ssh on this system cannot hand on to commands. With a key it does.'
    : `From the next command on, \`ssh ${one.name} '<command>'\` runs a command there, signed in already; scp, sftp and rsync take that name too.`;

/** Of machines a command signed in to that are none of the person's servers. */
export const unlistedNews = (machines: readonly string[]): string =>
  `${machines.join(', ')}: ${machines.length === 1 ? 'not one' : 'none'} of the person's servers in sccode. server.add makes it one with their yes: it is watched in the window from then on, this session is joined to it, and what ssh asks for, a password too, is asked of them there.`;

export function serverHands({ servers, lock, joined, join, ask }: ServerHandsSetup): Hand[] {
  const one = (name: string): ServerView | undefined => servers.stand().find((it) => it.name === name);
  /** The person's yes; undefined when they gave it. */
  const asked = async (how: 'adds' | 'joins', what: string, not: string, ctx: HandContext): Promise<HandResult | undefined> => {
    const decision: Decision = await lock.check({ kind: 'server', how, what }, ctx.signal);
    if (ctx.signal.aborted) return { ok: false, text: `${not}: stopped.` };
    await ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });
    return decision.allow ? undefined : { ok: false, text: `${not}. ${decision.note ?? 'The lock said no.'}` };
  };

  const list: Hand = {
    name: 'server.list',
    description: "The person's servers: which there are, how each stands, and which this session is joined to.",
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    concurrent: true,
    async run(): Promise<HandResult> {
      const its = new Set(joined());
      const all = servers.stand();
      if (all.length === 0) return { ok: true, text: 'The person has no server in sccode.' };
      return { ok: true, text: all.map((it) => `- ${which(it, its.has(it.name))}: ${stands(it)}.${its.has(it.name) ? ' This session is joined to it.' : ''}`).join('\n') };
    },
  };

  const add: Hand = {
    name: 'server.add',
    description:
      "Add a server to the person's, where it is watched from then on, and join this session to it; one of theirs already is only joined. Needs their yes. What ssh asks for, a password or whether the key it shows is the right one, is asked of them in the window: a password does not go in a call.",
    parameters: {
      type: 'object',
      properties: {
        at: { type: 'string', description: 'As ssh takes it: root@192.0.2.10, with a port root@192.0.2.10:2222, or a host of their ssh settings; or the name of one of theirs.' },
        key: { type: 'string', description: 'The path of the file of a key, where the person named one.' },
      },
      required: ['at'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const { at, key } = raw as { readonly at: string; readonly key?: string };
      const typed = at.trim();
      const meant = servers.meant(typed, key);
      if ('not' in meant) return { ok: false, text: meant.not === 'key' ? `Not added: there is no such file of a key${key === undefined ? '' : `: ${key}`}.` : `Not added: ${typed === '' ? 'nothing was given' : typed} is no address ssh takes. One looks like root@192.0.2.10, or root@192.0.2.10:2222 with a port.` };
      if ('there' in meant) {
        const its = one(meant.there);
        if (its === undefined) return { ok: false, text: `Not joined: ${meant.there} is not there any more.` };
        if (joined().includes(its.name)) return { ok: true, text: `This session is joined to ${which(its, true)} already. ${reached(its)}` };
        const no = await asked('joins', `${its.name} (${its.address})`, 'Not joined', ctx);
        if (no !== undefined) return no;
        join(its.name);
        return { ok: true, text: `This session is joined to ${which(its, true)}, one of the person's already. ${reached(its)}` };
      }
      const no = await asked('adds', [meant.address, ...(meant.key === undefined ? [] : [`the file of its key: ${meant.key}`])].join('\n'), 'Not added', ctx);
      if (no !== undefined) return no;
      const came = await servers.enter(typed, { ...(key === undefined ? {} : { key }), signal: ctx.signal, ask });
      if ('why' in came) return { ok: false, text: `Not added: ${meant.address}: ${came.why}.${came.said === undefined ? '' : `\n${fenced('ssh', came.said)}`}` };
      join(came.name);
      const its = one(came.name);
      return { ok: true, text: `Added: ${its === undefined ? came.name : which(its, true)}. It is one of the person's now and watched, and this session is joined to it.${its === undefined ? '' : ` ${reached(its)}`}` };
    },
  };
  return [list, add];
}
