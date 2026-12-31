/**
 * What is given to the agent from a window of the whole app: a skill or an MCP server that does not work, one that is
 * wanted and not there, and a server of the person's that is not well (`windows/servers.tsx`), looked into in 默认. It is at work in a session with no tab, in 自动, and is told of where it was given
 * (`windows/handled.tsx`): its steps, what waits for the person, and what came of it. Its own word is not enough for
 * that: once it is over, the thing is looked at again. Followed with the window shut too. Not kept past this page: the
 * session is in the history then, and the thing stands as its list has it.
 */

import { useMemo } from 'react';

import type { Response, ServiceList, ServiceView, SkillView } from '@sccode/session/protocol';
import type { ServerView } from '@sccode/session/requests/servers';
import { plainLine } from '@sccode/session/titles';
import type { CallView, TurnView } from '@sccode/session/transcript';
import { meant } from '@sccode/session/words';

import { bench, refreshDoing } from './bench.ts';
import type { Doings } from './benchrows.ts';
import { bridge } from './bridge.ts';
import { cutOff } from './client.ts';
import { extending, keyOf, onListed, projectNow, refreshServices, refreshSkills, type Part } from './extending.ts';
import { followed, type MemberRecord } from './followed.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { isDone } from './mendingwords.ts';
import { lookOf, type Look } from './servicechain.ts';
import { readAgain, servers } from './servers.ts';
import { transcriptOf, turnsNow } from './steady.ts';
import { actions, getState, onConnected, onNotice, useStore } from './store.ts';

/** What it is given: an MCP server by its name, a server of the person's (`machine`) by its, a skill by its path, the file of the person's servers, or what they want, in their words. */
export interface About {
  readonly kind: 'server' | 'machine' | 'skill' | 'file' | `want-${Part}`;
  readonly name: string;
  /** Of a server that is a project's own: another project may have one of the same name. */
  readonly project?: string | undefined;
}
const keyFor = ({ kind, name, project = '' }: About): string => [kind, project, name].join('\n');

/** What it did since the person last said something to it. */
export interface Work {
  /** The latest of its steps, and how many there are. */
  readonly steps: readonly CallView[];
  readonly count: number;
  readonly since?: string | undefined;
  /** How long it took, once it is over. */
  readonly took?: number | undefined;
  /** What it said last, as one plain line. */
  readonly said: string;
  readonly last?: TurnView | undefined;
}
const NONE: Work = { steps: [], count: 0, said: '' };

/** How the thing stands once the work is over; `added`: the new skills by their paths, or servers by `keyOf`, that it made or connected. */
export interface Found {
  readonly look: Look;
  readonly added: readonly string[];
}

export interface Mending {
  readonly about: About;
  /** The folder it works in. */
  readonly project: string;
  /** None while it is being opened. */
  readonly session?: string | undefined;
  /** `rests`: no turn runs, and something it left at work begins the next; `tries`: all of it is over, and the thing is looked at again. */
  readonly is: 'begins' | 'works' | 'rests' | 'tries' | 'ended';
  readonly work: Work;
  /** The skills or servers there were before what is wanted, by the same names as `added`; none where that is not known. */
  readonly had?: readonly string[] | undefined;
  readonly found?: Found | undefined;
}
export const mendings = live<{ readonly all: Readonly<Record<string, Mending>> }>({ all: {} });
/** The records of those that are not over yet, by session; none of one that is being read. */
const records = new Map<string, MemberRecord>();

const at = (key: string): Mending | undefined => mendings.get().all[key];
const put = (key: string, one: Mending): void => mendings.set(({ all }) => ({ all: { ...all, [key]: one } }));
const drop = (key: string): void => {
  records.delete(at(key)?.session ?? '');
  mendings.set(({ all }) => ({ all: Object.fromEntries(Object.entries(all).filter(([other]) => other !== key)) }));
};

/** Asked again where the way to the service fell before it answered: each of these can be asked twice. */
async function sure(request: Parameters<typeof actions.ask>[0]): Promise<Response> {
  for (;;) {
    const answer = await actions.ask(request);
    if (!cutOff(answer)) return answer;
  }
}

/** So many of its steps are shown, and so much of what it said. */
const [STEPS, SAID] = [3, 600];
function workOf({ lines, running, unsaved }: MemberRecord): Work {
  const all = turnsNow(transcriptOf(lines).turns, running, unsaved);
  const turns = all.slice(Math.max(0, all.findLastIndex((turn) => turn.by === 'person')));
  const calls = turns.flatMap((turn) => turn.items.flatMap((item) => (item.kind === 'work' ? item.calls.flatMap(meant) : [])));
  const [first, last] = [turns[0], turns.at(-1)];
  const words = last?.items.findLast((item) => item.kind === 'words' && item.who === 'agent' && item.handoff !== true);
  const said = words?.kind !== 'words' ? '' : words.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  return {
    steps: calls.slice(-STEPS),
    count: calls.length,
    since: first?.started,
    took: first === undefined || last?.ended === undefined ? undefined : Date.parse(last.ended) - Date.parse(first.started),
    said: plainLine(said, SAID),
    last,
  };
}

/** Given to it, in the project named or the one in front. Pressed twice, it is given once. False: it did not get there. */
export async function handOverTo(about: About, words: string, project = projectNow()): Promise<boolean> {
  const key = keyFor(about);
  const before = at(key);
  if ((before !== undefined && before.is !== 'ended') || actions.lacksModel()) return false;
  const had = listed(about);
  put(key, { about, project: project ?? '', is: 'begins', work: NONE });
  let given: Mending | undefined;
  try {
    const where = project ?? (await bridge.pickFolder());
    const session = where === undefined ? undefined : about.kind === 'machine' ? await actions.beginApart(where, words, 'careful', about.name) : await actions.beginApart(where, words, 'ask');
    if (where !== undefined && session !== undefined) given = { about, project: where, session, is: 'works', work: NONE, had };
  } finally {
    if (given !== undefined) put(key, given);
    else if (before !== undefined) put(key, before);
    else drop(key);
  }
  if (given !== undefined) void read(key);
  if (given?.session !== undefined && about.kind === 'machine') void actions.ask({ kind: 'server-checked', server: about.name, session: given.session });
  return given !== undefined;
}
/** What is wanted in the input is written, or connected; the words stay there until they got to it. */
export async function beginWant(part: Part): Promise<void> {
  const typed = extending.get().want[part];
  const want = typed.trim();
  if (want === '') return;
  // How it goes on is told beside the input, also where that is shown only because there is nothing to list.
  extending.set({ adding: true });
  const got = await handOverTo({ kind: `want-${part}`, name: want }, part === 'skills' ? t('新建一个技能，用途是：{want}', { want }) : t('接入一个 MCP 服务，完成后测试连接：{want}', { want }));
  if (got) extending.set((now) => (now.want[part] === typed ? { want: { ...now.want, [part]: '' } } : {}));
}
/** What came of it was read. */
export const putAway = (about: About): void => drop(keyFor(about));

// ---------- while it is at work

/** Its record whole, to be followed from there. Where no tab has the session, the service has it for as long as something goes on in it. */
async function read(key: string): Promise<void> {
  const session = at(key)?.session;
  if (session === undefined) return;
  records.delete(session);
  const answer = await sure({ kind: 'open', session });
  if (!getState().tabs.includes(session)) void actions.ask({ kind: 'close', session });
  const now = at(key);
  if (now?.session !== session) return;
  if (!('lines' in answer)) return drop(key);
  const record: MemberRecord = { lines: answer.lines, running: answer.running, words: '', thinking: false, unsaved: answer.unsaved };
  records.set(session, record);
  put(key, { ...now, is: 'works', work: workOf(record), found: undefined });
  if (!answer.running) void over(key);
}

type At = Doings[string];
/** Nothing begins another turn of it: what is at work there still may be a server, or was let lie as the person stopped it. */
const isIdle = (doing: At | null): boolean => doing === null || (doing.turn === undefined && doing.between !== true && doing.awaits === undefined && doing.goal === undefined && doing.resumeAt === undefined);

onNotice((notice) => {
  if (!('session' in notice) || typeof notice.session !== 'string') return;
  const { session } = notice;
  const [key, now] = Object.entries(mendings.get().all).find(([, one]) => one.session === session) ?? [];
  if (key === undefined || now === undefined) return;
  // Told of with nothing to list, it was deleted.
  if (notice.notice === 'listed' && notice.summary === undefined) return drop(key);
  if (notice.notice === 'doing' && now.is === 'rests' && isIdle(notice.doing)) return void over(key);
  if (notice.notice !== 'fact' && notice.notice !== 'turn' && notice.notice !== 'unsaved') return;
  if (now.is === 'ended') {
    // Gone on with there, it goes on here too, but for one that was done with it.
    if (notice.notice === 'turn' && notice.running && !isDone(now)) void read(key);
    return;
  }
  const record = records.get(session);
  // Being read: the answer has in it whatever was told before it.
  if (record === undefined) return;
  const next = followed(record, notice);
  if (next === undefined) return void read(key);
  records.set(session, next);
  if (notice.notice === 'turn') {
    if (notice.running) return put(key, { ...now, is: 'works', work: workOf(next) });
    // Over already where the notice came twice.
    if (now.is === 'tries') return;
    const rests = notice.goesOn === true;
    put(key, { ...now, is: rests ? 'rests' : 'works', work: workOf(next) });
    if (!rests) void over(key);
  }
  // While the thing is looked at nothing of the work changes but by a new turn.
  else if (now.is !== 'tries') put(key, { ...now, work: workOf(next) });
});
// What was told while the way to the service was gone is in the record alone.
onConnected(() => {
  for (const [key, one] of Object.entries(mendings.get().all)) if (one.is === 'works' || one.is === 'rests') void read(key);
});

// ---------- once it is over

/** The session is let go of, and how the thing stands then is what came of it; nothing is said of one that is gone. */
async function over(key: string): Promise<void> {
  const now = at(key);
  if (now?.session === undefined) return;
  const { session } = now;
  const tries: Mending = { ...now, is: 'tries', found: undefined };
  put(key, tries);
  const stands = (): boolean => at(key) === tries;
  // The servers it started end with it: the port or the files of one may be what the next needs.
  if (!getState().tabs.includes(session)) await sure({ kind: 'close', session });
  const found = stands() ? await lookedAt(tries) : undefined;
  // What is said here and what the window lists is the same; and whether something of it goes on is known by then.
  if (stands()) await Promise.all([refreshServices(), refreshSkills(), refreshDoing()]);
  if (!stands()) return;
  if (found === undefined) return drop(key);
  records.delete(session);
  put(key, { ...tries, is: 'ended', found });
}

const servicesOf = async (project: string | undefined): Promise<ServiceList | undefined> => {
  const answer = await sure({ kind: 'services', ...(project === undefined ? {} : { project }) });
  return 'serviceList' in answer ? answer.serviceList : undefined;
};
const skillsOf = async (project: string): Promise<readonly SkillView[] | undefined> => {
  const answer = await sure({ kind: 'skills', project });
  return 'skillList' in answer ? answer.skillList : undefined;
};
const lookOfSkill = (skill: SkillView | undefined): Look | undefined => (skill === undefined ? undefined : skill.problem !== undefined ? 'bad' : skill.harm !== undefined || skill.aside !== undefined ? 'wait' : 'ok');
const lookOfFile = (list: ServiceList | undefined): Look | undefined => (list === undefined ? undefined : list.problem === undefined ? 'ok' : 'bad');
const isIt = ({ name, project }: About) => (service: ServiceView): boolean => service.name === name && (service.project === true) === (project !== undefined);

async function lookedAt(one: Mending): Promise<Found | undefined> {
  const { about, project } = one;
  if (about.kind === 'want-skills' || about.kind === 'want-services') return brought(one);
  if (about.kind === 'machine') return foundOf(lookOfMachine(await readAgain(about.name)));
  const look = about.kind === 'server' ? await tried(about) : about.kind === 'file' ? lookOfFile(await servicesOf(undefined)) : lookOfSkill((await skillsOf(project))?.find((skill) => skill.path === about.name));
  return foundOf(look);
}
const foundOf = (look: Look | undefined): Found | undefined => (look === undefined ? undefined : { look, added: [] });
/** `rest`: what was over its line is under it again, and not for long enough yet to be well. */
const lookOfMachine = (one: ServerView | undefined): Look | undefined =>
  one === undefined ? undefined : one.state === 'ok' ? 'ok' : one.state === 'off' ? 'off' : one.state === 'comes' ? 'live' : one.state === 'over' && one.trouble !== undefined && 'under' in one.trouble ? 'rest' : 'bad';

/** What there is since, of the kind that was wanted. Another may be put there meanwhile, by the person or by another session: its own is named in its steps. */
async function brought({ about, project, session = '', had }: Mending): Promise<Found> {
  const named = JSON.stringify((records.get(session)?.lines ?? []).flatMap((line) => (line.kind === 'call' ? [line.args] : [])));
  const isNew = (key: string, ...names: readonly string[]): boolean => had?.includes(key) === false && names.some((name) => named.includes(name));
  const found = (added: readonly string[], looks: readonly (Look | undefined)[]): Found => ({ look: looks.length > 0 && looks.every((look) => look === 'ok') ? 'ok' : 'rest', added });
  if (about.kind === 'want-skills') {
    const made = ((await skillsOf(project)) ?? []).filter((skill) => isNew(skill.path, skill.name, folderIn(skill)));
    return found(made.map(({ path }) => path), made.map(lookOfSkill));
  }
  const connected = ((await servicesOf(project))?.services ?? []).filter((service) => isNew(keyOf(service), service.name));
  return found(connected.map(keyOf), await Promise.all(connected.map(({ name, project: theirs }) => tried({ kind: 'server', name, project: theirs === true ? project : undefined }))));
}
/** The folder a skill is, by its name alone. */
const folderIn = ({ folder }: SkillView): string => folder.split(/[\\/]/).findLast((part) => part !== '') ?? folder;

/** A server is started once more as its test does it, and how it stands in the list then; undefined where it is gone, or the person took it in hand meanwhile. */
async function tried(about: About): Promise<Look | undefined> {
  const { name, project } = about;
  const itself = async (): Promise<ServiceView | undefined> => (await servicesOf(project))?.services.find(isIt(about));
  const before = await itself();
  if (before === undefined) return undefined;
  // Turned off, or not the one that is used: nothing is started for it.
  if (lookOf(before) === 'off') return 'off';
  const answer = await sure({ kind: 'service-test', name, ...(project === undefined ? {} : { project }) });
  const now = await itself();
  const its = now === undefined ? undefined : lookOf(now);
  if (its !== 'live') return its;
  // It is being started all the same: by another session, or by a test of the person's, which ends this one.
  const tested = 'serviceTested' in answer ? answer.serviceTested : undefined;
  return tested === undefined || tested.why?.kind === 'stopped' ? undefined : tested.why === undefined && tested.tried?.ok !== false ? 'ok' : 'bad';
}

/** What there is of the kind that is wanted, before it is there. */
function listed({ kind }: About): readonly string[] | undefined {
  const { skills, services } = extending.get();
  return kind === 'want-skills' ? skills?.skills.map((one) => one.path) : kind === 'want-services' ? services?.services.map(keyOf) : undefined;
}
/** How it stands in the lists the window has now; undefined where they do not say. */
function lookNow({ about, project }: Mending): Look | 'gone' | undefined {
  if (about.kind === 'machine') return lookOfMachine(servers.get().list.find(({ name }) => name === about.name)) ?? 'gone';
  const { skills, services, project: here } = extending.get();
  if (about.kind === 'skill') {
    return lookOfSkill(skills?.skills.find((one) => one.path === about.name)) ?? (skills === undefined || here !== project ? undefined : 'gone');
  }
  if (services === undefined || (about.project !== undefined && about.project !== here)) return undefined;
  if (about.kind === 'file') return lookOfFile(services);
  if (about.kind !== 'server') return undefined;
  const service = services.services.find(isIt(about));
  return service === undefined ? 'gone' : lookOf(service);
}
// What came of it is said for as long as the thing stands as it did then.
const compare = (): void => {
  for (const [key, one] of Object.entries(mendings.get().all)) {
    const now = one.is === 'ended' ? lookNow(one) : undefined;
    if (now === undefined || now === 'live' || now === one.found?.look) continue;
    // What it waited for, the person's yes to the project's servers, is given: it can be tried now.
    if (one.about.kind === 'server' && one.found?.look === 'wait' && now === 'rest') void over(key);
    // What was under its line again as the work was over has stayed so: well is what came of it.
    else if (one.about.kind === 'machine' && one.found?.look === 'rest' && now === 'ok') put(key, { ...one, found: foundOf(now) });
    else drop(key);
  }
};
onListed(compare);
onNotice((notice) => void (notice.notice === 'servers' && compare()));

// ---------- as a page shows it

export interface Shown extends Omit<Mending, 'is'> {
  /** `waits`: the person is asked for something. */
  readonly is: 'works' | 'waits' | 'tries' | 'ended';
  /** No turn of it runs, and the end of what it left in the background begins the next. */
  readonly behind?: At['awaits'];
}
/**
 * A turn that is over says itself that it goes on where what it left ends for sure. A command that went to the
 * background by its time may never end: the thing is looked at then, and this is said for as long as it runs. Not of
 * one that is done, whatever was left running for it.
 */
const behindOf = (one: Mending | undefined, doing: Doings): At['awaits'] => (one?.session === undefined || !(one.is === 'rests' || (one.is === 'ended' && !isDone(one))) ? undefined : doing[one.session]?.awaits);
/** How that goes on; undefined: it was not given to it, or what came of it does not hold any more. */
export function useMending(about: About): Shown | undefined {
  const key = keyFor(about);
  const mending = mendings.use((now) => now.all[key]);
  const session = mending?.session;
  const asks = useStore((state) => session !== undefined && state.questions.some((one) => one.session === session));
  const behind = bench.use(({ doing }) => behindOf(mending, doing));
  if (mending === undefined) return undefined;
  const { is } = mending;
  return { ...mending, behind, is: is === 'ended' && behind === undefined ? is : asks ? 'waits' : is === 'tries' && isTried(about) ? is : 'works' };
}
/** A server is started for it, which takes a while; a file is only read again. */
const isTried = ({ kind }: About): boolean => kind === 'server' || kind === 'want-services';
const isWant = (part: Part) => ({ about }: Mending): boolean => about.kind === `want-${part}`;
/** What was asked for in the input of a part, the latest first. */
export function useWants(part: Part): readonly About[] {
  const all = mendings.use((now) => now.all);
  return useMemo(() => Object.values(all).filter(isWant(part)).map(({ about }) => about).reverse(), [all, part]);
}
/** Whether any of those is still at work. */
export function useWanting(part: Part): boolean {
  const all = mendings.use((now) => now.all);
  return bench.use(({ doing }) => Object.values(all).some((one) => isWant(part)(one) && (one.is !== 'ended' || behindOf(one, doing) !== undefined)));
}
