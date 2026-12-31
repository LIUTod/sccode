/**
 * What stands on the workbench's stage (`stage.tsx`, `stageall.tsx`), worked out from what the host says: which sessions,
 * and whether all of them or one. Of all of them, a card for each, and at their head the one thing most worth knowing
 * now. Of one, the agent at its head, a card for each member that took part in the turn, or, where it works alone, for
 * each thing it reached for (files, commands, pages, services), what waits for the person in the card it belongs to, and
 * the tokens of the turn by who used them. Pure, so what is shown can be checked without a window.
 */

import type { MemberView, SessionSummary } from '@sccode/session/protocol';
import { didWords, kindOfStep, longWords, step } from '@sccode/session/words';

import { askedFor } from './approving.ts';
import { nowOf, WAITING_DOTS, WAITING_TAGS, type Doings, type WaitingRow } from './benchrows.ts';
import { namesIn } from './changed.ts';
import { dotOf, isGoing, standsOf, wordOf, type BranchState } from './crewview.ts';
import { endedWell, endWord } from './endwords.ts';
import { projectName } from './foldername.ts';
import { goalPill } from './goalview.ts';
import { phrase, t } from './i18n.ts';
import { AND } from './justended.ts';
import type { KeyWhat } from './keyed.ts';
import { stepLine } from './onserver.ts';
import { getPrefs } from './prefs.ts';
import { TIMED_MS, tookOf, type BriefStep } from './stepview.ts';
import { called } from './tabwords.ts';
import type { Answers } from './wentof.ts';

type Doing = Doings[string];
type Went = Answers;
type Reaches = NonNullable<Doing['did']>;
/** What the person said to a session last. */
export type Said = NonNullable<Doing['person']>;
/** For how long: it goes on since then, or it took so long. */
export type Lasted = { readonly since: string } | { readonly took: string };
export type Reach = keyof Reaches;

/** A session with something under way or before the person; `since`: when that began. */
export interface Going {
  readonly session: string;
  readonly since?: string | undefined;
}

/**
 * The sessions that stand on the stage, each in its place from when it came there: another that begins comes after them,
 * and one that has ended keeps its place. `had`: those that stood there; none when the workbench is opened, which begins
 * with what goes on, the one that began first before the others.
 */
export function stoodOn(had: readonly string[], going: readonly Going[], known: (session: string) => boolean): readonly string[] {
  const came = [...going].sort((a, b) => ((a.since ?? '~') < (b.since ?? '~') ? -1 : (a.since ?? '~') > (b.since ?? '~') ? 1 : a.session < b.session ? -1 : 1)).map((one) => one.session);
  const next = [...new Set([...had, ...came])].filter(known);
  return next.length === had.length && next.every((one, at) => one === had[at]) ? had : next;
}

/** So many stand there at rest, and those that ended so long before the last are of another time. */
const [RESTS, SAME_TIME_MS] = [5, 2 * 60 * 60_000];
/** With nothing under way, the sessions that ended last, in one stretch of work: the latest first. */
export function restsOn(ended: readonly { readonly session: string; readonly at: string }[]): readonly string[] {
  const latest = [...ended].sort((a, b) => (a.at > b.at ? -1 : a.at < b.at ? 1 : 0));
  return latest.filter((one) => Date.parse(latest[0]!.at) - Date.parse(one.at) <= SAME_TIME_MS).slice(0, RESTS).map((one) => one.session);
}

/** All of them, a line each, or what goes on in one. */
export type View = 'all' | { readonly session: string };
/** What the stage shows: the session the person looks into (`into`), else all of them. */
export const viewOf = ({ into, stood, known }: { readonly into: string | undefined; readonly stood: readonly string[]; readonly known: (session: string) => boolean }): View | undefined =>
  into !== undefined && known(into) ? { session: into } : stood.length > 0 ? 'all' : undefined;

/** What the person opened, or closed (no `session`), while `by` was open by itself. */
export interface Chosen {
  readonly session?: string | undefined;
  readonly by?: string | undefined;
}
/** The line that is open by itself: what waits for the person, the longest first; of those at work none, but one that works alone; at rest what they have not read, else what ended last. */
export function openOf(cards: readonly SessionCard[], unread: (session: string) => boolean): string | undefined {
  const asks = cards.filter((card) => card.ask?.card !== undefined).sort((a, b) => ((a.asked ?? '') < (b.asked ?? '') ? -1 : (a.asked ?? '') > (b.asked ?? '') ? 1 : 0));
  const first = asks[0] ?? cards.find((card) => card.ask !== undefined);
  if (first !== undefined) return first.key;
  const works = cards.filter((card) => !card.slim);
  if (works.length > 0) return works.length === 1 ? works[0]!.key : undefined;
  const latest = [...cards].sort((a, b) => ((a.over ?? '') > (b.over ?? '') ? -1 : 1));
  return (latest.find((card) => unread(card.key)) ?? latest[0])?.key;
}
/** The one line that is open: the person's choice while it stands there; what they closed stays closed till another would open by itself. */
export const openNow = (chosen: Chosen | undefined, by: string | undefined, stood: readonly string[]): string | undefined =>
  chosen === undefined ? by : chosen.session !== undefined ? (stood.includes(chosen.session) ? chosen.session : by) : chosen.by === by ? undefined : by;

export interface StageNode {
  readonly key: string;
  /** `ask`: what waits for the person and belongs to no other card. `behind`: a command that runs in the background. */
  readonly kind: 'member' | 'ask' | 'behind' | Reach;
  readonly name: string;
  /** It is over: a narrow card, with what it came to. */
  readonly slim: boolean;
  /** A step of it is under way. */
  readonly busy: boolean;
  readonly steps: readonly BriefStep[];
  readonly member?: MemberView;
  /** Tokens it used in this turn. */
  readonly tokens?: number;
  /** What was done, by kind, and how often. */
  readonly counts?: string;
  readonly since?: string;
  readonly ask?: WaitingRow;
}
/** A part of the turn's tokens; `node`: whose card it is of. */
export interface StagePart {
  readonly key: string;
  readonly name: string;
  readonly tokens: number;
}

export interface Stage {
  /** A turn runs. */
  readonly live: boolean;
  /** There is something `stop` ends: a turn, members at work, or what would go on by itself. A command in the background is stopped where they are listed. */
  readonly stops: boolean;
  /** `later`: nothing runs, and it goes on by itself. */
  readonly state: 'waiting' | 'running' | 'later' | 'over';
  readonly dot: string;
  readonly word: string;
  readonly since?: string;
  readonly over?: string;
  /** What the agent is at, and for how long. */
  readonly now: string;
  readonly lasted?: Lasted;
  readonly person?: Said;
  /** With members: what it used itself. */
  readonly own?: number;
  readonly total: number;
  readonly parts: readonly StagePart[];
  readonly nodes: readonly StageNode[];
  /** Tokens left of the session's budget. */
  readonly left?: number;
  /** The turn is over, and how it went is known. */
  readonly went?: Went;
}

const REACHES: Readonly<Record<Reach, string>> = { files: phrase('文件'), commands: phrase('命令|reach'), web: phrase('网页'), services: phrase('MCP 服务') };

/** A step as the host tells it in short, as the words for steps take it. */
export const asCall = ({ id, tool, args, ok, ms, ...more }: NonNullable<Reaches[Reach]>['lately'][number]): BriefStep => ({ id, tool, args, nested: [], ...(ok === undefined ? {} : { result: { ok, ...(ms === undefined ? {} : { ms }) } }), ...more }) as BriefStep;
const open = (steps: readonly BriefStep[]): boolean => steps.some((one) => one.result === undefined);

/** Whose step it is that is asked about; none: it stands in a card of its own. */
const ASKS: Readonly<Partial<Record<KeyWhat, Reach>>> = {
  run: 'commands', unread: 'commands', type: 'commands', outward: 'commands', 'outward-there': 'commands', server: 'commands', unconfined: 'commands', 'unconfined-terminal': 'commands', network: 'commands', 'print-keys': 'commands', home: 'commands',
  read: 'files', write: 'files', 'write-outside': 'files', 'write-folder': 'files', 'read-keys': 'files', 'write-keys': 'files',
  page: 'web',
  service: 'services', services: 'services', 'services-changed': 'services',
};
const asksIn = ({ card }: WaitingRow): Reach | undefined => (card?.kind !== 'key' || card.questions[0].member !== undefined ? undefined : ASKS[askedFor(card.questions[0].text).what]);

/**
 * What a session does, of what the host says of it and what it did last. `live`: a turn runs. Between turns one is all the
 * same under way: while it closes (`ending`), or a goal goes from one turn to the next, what it did last stands.
 */
export function atNow({ now, last, ending }: { readonly now: Doing | undefined; readonly last: Doing | undefined; readonly ending: boolean }): { readonly doing: Doing | undefined; readonly live: boolean } {
  if (now?.between !== true) return { doing: now, live: now?.turn !== undefined };
  return { doing: last !== undefined && (ending || last.goal !== undefined) ? last : now, live: true };
}

/** The command in the background that has run longest, and how many beside it. */
const behindOf = (doing: Doing | undefined): StageNode[] =>
  doing?.behind === undefined ? [] : [{ key: 'behind', kind: 'behind', name: t('后台命令'), slim: false, busy: true, steps: [behindStep(doing.behind)], since: doing.behind.began, ...(doing.jobs! > 1 ? { counts: t('另有 {n} 条', { n: doing.jobs! - 1 }) } : {}) }];
const behindStep = ({ command, began }: NonNullable<Doing['behind']>): BriefStep => asCall({ id: `behind ${began}`, tool: 'shell', args: { command }, began });

/** Whether a member has ended only a moment ago. */
const leaves = ({ session, working }: MemberView, stays: string): boolean => !working && stays.split(AND).includes(session);

/**
 * `doing`: what it does now, or did last while how the turn went is not here yet (`live` says which). `rows`: what of it
 * waits for the person. `crew`: its members as they stand; `stays`: those at work, and those that were until a moment ago,
 * by their sessions (`justended.ts`).
 */
export function stageOf({ summary, doing, live, went, crew = [], stays = '', rows }: { readonly summary: SessionSummary | undefined; readonly doing?: Doing | undefined; readonly live: boolean; readonly went?: Went | undefined; readonly crew?: readonly MemberView[] | undefined; readonly stays?: string; readonly rows: readonly WaitingRow[] }): Stage {
  const over = !live && went !== undefined;
  const turn = over ? went.turn : doing?.turn;
  const did: Reaches = (over ? went.did : doing?.did) ?? {};
  const used = over ? went.used : doing?.used;
  const spent = (over ? went.spent : doing?.members?.used) ?? {};
  const budget = live ? doing?.budget : (went?.budget ?? doing?.budget);
  const left = budget === undefined ? {} : { left: Math.max(0, budget.tokens - budget.spent) };

  // Those of this turn: one given its work in an earlier one, and done with it, is not of it.
  const now = new Map(crew.map((one) => [one.session, one]));
  const of = over ? (went.members ?? []).map((one) => now.get(one.session) ?? one) : [];
  const its = [...of, ...crew.filter((one) => !of.some((had) => had.session === one.session) && (one.working || leaves(one, stays) || (turn !== undefined && one.began !== undefined && one.began >= turn.since && !over)))];

  const asked = [...rows];
  const take = (which: (row: WaitingRow) => boolean): { readonly ask?: WaitingRow } => {
    const at = asked.findIndex(which);
    return at < 0 ? {} : { ask: asked.splice(at, 1)[0]! };
  };
  const members = its.map((member): StageNode => {
    const ask = take(({ card }) => card?.questions[0].member === member.name);
    return { key: member.session, kind: 'member', name: member.name, slim: !member.working && ask.ask === undefined, busy: member.working && open(member.lately), steps: member.lately, member, tokens: spent[member.session] ?? 0, ...ask };
  });
  // Where members work, the agent waits for them, and its own step is said in its card; alone, its steps are the cards.
  const alone = members.every((one) => one.slim) && !(over && members.length > 0);
  const behind = behindOf(doing);
  const reached = !alone || (over && behind.length > 0)
    ? []
    : (Object.entries(did) as [Reach, NonNullable<Reaches[Reach]>][]).map(([reach, { counts, lately }]): StageNode => {
        const steps = lately.map(asCall);
        const busy = live && open(steps);
        const ask = busy ? take((row) => asksIn(row) === reach) : {};
        return { key: reach, kind: reach, name: t(REACHES[reach]), slim: !live, busy, steps, counts: didWords(counts, getPrefs().language), ...ask };
      });
  const others = asked.map((ask): StageNode => ({ key: ask.key, kind: 'ask', name: t(WAITING_TAGS[ask.kind]), slim: false, busy: false, steps: [], ask }));

  const own = used === undefined ? 0 : used.read + used.cached + used.written;
  const crewed = members.length > 0;
  const parts: StagePart[] = crewed
    ? [{ key: 'lead', name: t('主会话'), tokens: own }, ...members.map((one) => ({ key: one.key, name: one.name, tokens: one.tokens! }))]
    : used === undefined
      ? []
      : [
          { key: 'cached', name: t('缓存'), tokens: used.cached },
          { key: 'read', name: t('输入|tokens'), tokens: used.read },
          { key: 'written', name: t('输出'), tokens: used.written },
        ];

  const at = (waits: string | undefined): Pick<Stage, 'state' | 'dot' | 'word' | 'now'> => {
    const working = its.filter((one) => one.working).length;
    if (waits !== undefined) return { state: 'waiting', dot: 'waiting', word: t('待处理'), now: waits };
    if (live) return { state: 'running', dot: 'running', word: t('运行中'), now: working > 0 && doing?.step?.tool === 'member' ? t('等待 {n} 个成员', { n: working }) : (nowOf(doing!, summary?.project ?? '')[0] ?? t('正在生成回复')) };
    const goes = doing === undefined || doing.turn !== undefined ? undefined : nowOf(doing, summary?.project ?? '')[0];
    const runs = working > 0 || doing?.jobs !== undefined;
    if (goes !== undefined) return { state: 'later', dot: runs ? 'running' : 'hold', word: runs ? t('运行中') : t('等待中'), now: goes };
    const end = went ?? summary?.last;
    if (end === undefined || end.state === 'running') return { state: 'over', dot: 'unread', word: t('已结束'), now: t('已结束') };
    return { state: 'over', dot: endedWell(end) ? 'ok' : end.state === 'failed' || end.state === 'lost' ? 'bad' : 'unread', word: endWord(end), now: endWord(end) };
  };
  const [first] = rows;
  const who = first?.card?.questions[0].member;
  const how = at(first === undefined ? undefined : who === undefined ? t(WAITING_TAGS[first.kind]) : t('{name} {what}', { name: who, what: t(WAITING_TAGS[first.kind]) }));
  const latest = live ? doing?.lately?.at(-1) : undefined;
  const ended = (over ? went.over : undefined) ?? summary?.last?.at;
  const since = first !== undefined ? askedAt(first) : latest?.ok === undefined ? latest?.began : undefined;
  const person = over ? went.person : doing?.person;
  return {
    ...how,
    ...(since !== undefined ? { lasted: { since } } : how.state === 'over' && turn !== undefined && ended !== undefined ? { lasted: { took: betweenOf(turn.since, ended) } } : {}),
    ...(person === undefined ? {} : { person }),
    live,
    stops: live || (doing !== undefined && doing.turn === undefined && (doing.goal !== undefined || doing.resumeAt !== undefined || its.some((one) => one.working))),
    ...(turn === undefined ? {} : { since: turn.since }),
    ...(over && went.over !== undefined ? { over: went.over } : {}),
    ...(crewed ? { own } : {}),
    total: own + members.reduce((sum, one) => sum + one.tokens!, 0),
    parts,
    nodes: [...others, ...members, ...reached, ...behind],
    ...left,
    ...(over ? { went } : {}),
  };
}

/** Since when what is asked waits; an older service does not say. */
const askedAt = ({ card }: WaitingRow): string | undefined => card?.questions[0].at;
const betweenOf = (since: string, over: string): string => longWords(Date.parse(over) - Date.parse(since), getPrefs().language);

/** One of its steps on a session's card; `who`: the member whose it is. */
export interface CardStep {
  readonly call: BriefStep;
  readonly who?: string;
}
/** A member of the turn under way, on a line of its own under its session's (`stageopen.tsx`): told as its branch in the conversation is. */
export interface Mate {
  readonly key: string;
  readonly name: string;
  readonly state: BranchState;
  readonly dot: string;
  /** Why it does nothing yet, or how it ended, where the dot does not say it. */
  readonly word?: string;
  /** What it is at, or did last. */
  readonly step?: BriefStep;
  /** When it was given its task; and when that was over, which an older service does not say. */
  readonly began?: string;
  readonly over?: string;
  /** Another with each step that begins in it, and as it is told more; none once it has ended. */
  readonly sign?: string;
}
function mateOf({ key, name, ask, steps, member }: StageNode): Mate {
  const { working, began, over, latest } = member!;
  const asks = working ? ask : undefined;
  const stands = standsOf(member!, asks !== undefined);
  const word = wordOf(stands);
  const last = steps.at(-1);
  return {
    key,
    name,
    state: stands.state,
    dot: asks === undefined ? dotOf(stands) : WAITING_DOTS[asks.kind],
    ...(word === undefined ? {} : { word }),
    ...(began === undefined ? {} : { began }),
    ...(working || over === undefined ? {} : { over }),
    ...(!isGoing(stands) ? {} : { sign: `${last?.id ?? 'given'} ${latest?.text ?? ''}`, ...(last === undefined ? {} : { step: last }) }),
  };
}

/** What a session is at, as the head of the stage says it. */
export interface Now {
  /** The step of it, or of its members, that began last; none yet; none, but a command in the background; it waits to go on by itself. */
  readonly kind: 'step' | 'turn' | 'behind' | 'later';
  /** The same while it is the same step. */
  readonly id: string;
  /** A file by its name alone; `whole`: with its folder. */
  readonly words: string;
  readonly whole: string;
  /** Empty where that is not said. */
  readonly began: string;
  readonly lasted?: Lasted;
}
/** A session among all of them, on a card of its own. */
export interface SessionCard {
  readonly key: string;
  readonly title: string;
  /** Its project's folder. */
  readonly where?: string;
  readonly state: Stage['state'];
  readonly dot: string;
  readonly word: string;
  readonly slim: boolean;
  /** Undefined: it is over. */
  readonly now?: Now;
  readonly steps: readonly CardStep[];
  readonly person?: Said;
  readonly ask?: WaitingRow;
  /** Where it has no step to show: what it is at. */
  readonly rests?: string;
  /** How many members it has, while they are at work: not each has a line on the card. */
  readonly crew?: string;
  /** Its members, while the turn goes on; and how many more of them have ended, or stand in line, than there is room for. */
  readonly mates: readonly Mate[];
  readonly others?: { readonly over: number; readonly inLine: number };
  /** With members: what it did itself since it gave out the last task. */
  readonly own: readonly CardStep[];
  /** What kind of work it is, or how far: a goal's rounds, its list, a scheduled task, a command in the background. */
  readonly fact?: string;
  /** Tokens of this turn; of a goal, all it has used. */
  readonly tokens: number;
  /** It has gone on since then, and for so many seconds before that. */
  readonly since?: string;
  readonly before: number;
  readonly over?: string;
  /** Nothing is under way in it: since when. */
  readonly at?: string;
  /** As the stage has it. */
  readonly stops: boolean;
  /** Since when it waits for the person; an older service does not say. */
  readonly asked?: string;
  /** Changes with each step that begins in it. */
  readonly sign: string;
  readonly said?: string;
  readonly files: number;
}

/** Its object is a file or a folder: of its path the name is what tells it apart. */
export const onFile = (call: BriefStep): boolean => ['read', 'edit', 'write'].includes(kindOfStep(call));
function stepNow(call: BriefStep, project: string): Omit<Now, 'kind'> {
  const { began, result } = call;
  const { verb, object } = step(call, project, getPrefs().language, result !== undefined);
  const said = (its: string): string => stepLine({ verb, object: its });
  const lasted: Lasted | undefined = result === undefined ? (began === undefined ? undefined : { since: began }) : result.ms === undefined || result.ms < TIMED_MS ? undefined : { took: tookOf(result.ms) };
  return { id: call.id, words: said(onFile(call) ? namesIn(object).name || object : object), whole: said(object), began: began ?? '', ...(lasted === undefined ? {} : { lasted }) };
}

/** `live` and the others as for `stageOf`, which says how the session stands. */
export function cardOf(given: Parameters<typeof stageOf>[0] & { readonly session: string }): SessionCard {
  const { session, summary, doing, went, live, rows } = given;
  const stage = stageOf(given);
  const slim = stage.state === 'over';
  const goal = slim ? undefined : doing?.goal;
  const crew = stage.nodes.filter((one) => one.kind === 'member');
  const working = crew.filter((one) => one.member!.working);
  const own = live ? (doing?.lately ?? []).map(asCall) : [];
  /** When the last of them was given its task. */
  const gave = crew.reduce((last, { member }) => (member!.began !== undefined && member!.began > last ? member!.began : last), '');
  const steps: CardStep[] = working.length > 0 ? working.flatMap((one) => (one.steps.length === 0 ? [] : [{ call: one.steps.at(-1)!, who: one.name }])).slice(0, 5) : own.length > 0 ? own.map((call) => ({ call })) : slim || doing?.behind === undefined ? [] : [{ call: behindStep(doing.behind) }];
  const { todo, members } = doing ?? {};
  const project = summary?.project ?? '';
  const [atWork, all] = [members?.working ?? 0, crew.length];
  /** Said where there is no step: members may have none yet, as many are at work as the computer has room for. */
  const rests = !live ? stage.word : atWork === 0 ? t('正在生成回复') : working.length > 0 && working.every((one) => one.member!.inLine === true) ? t('{n} 个成员排队中', { n: working.length }) : t('等待 {n} 个成员', { n: atWork });
  const newest = [...own, ...working.flatMap((one) => one.steps)].reduce<BriefStep | undefined>((last, one) => (last === undefined || (one.began ?? '') >= (last.began ?? '') ? one : last), undefined);
  const at = (kind: 'turn' | 'later', words: string): Now => ({ kind, id: kind, words, whole: words, began: '' });
  const now: Now | undefined = slim ? undefined : newest !== undefined ? { kind: 'step', ...stepNow(newest, project) } : live ? at('turn', rests) : doing?.behind !== undefined ? { kind: 'behind', ...stepNow(behindStep(doing.behind), project) } : at('later', stage.word);
  const fact =
    rows.length > 1
      ? t('另有 {n} 项待处理', { n: rows.length - 1 })
      : goal !== undefined
        ? goalPill({ text: goal.text, budget: goal.budget, state: goal.state, from: 0 }, goal.used)
        : live && todo !== undefined
          ? t('待办 {done}/{all}', { done: todo.done, all: todo.all })
          : doing?.learns !== undefined && summary?.titleBy !== 'learning'
            ? t('自行学习')
            : doing?.turn?.by === 'schedule' && doing.learns === undefined
              ? t('定时任务')
              : !live && doing?.behind !== undefined
                ? doing.jobs! > 1 ? t('{n} 条后台命令', { n: doing.jobs! }) : t('后台命令')
                : undefined;
  const ended = stage.over ?? summary?.last?.at;
  // Its time goes on while something does; of one that waits with nothing under way, when it came to that.
  const since = live ? stage.since : (doing?.behind?.began ?? (slim ? stage.since : undefined));
  return {
    key: session,
    title: called(summary),
    ...(summary === undefined || summary.project === '' ? {} : { where: projectName(summary.belongs ?? summary.project) }),
    state: stage.state,
    dot: stage.dot,
    word: stage.word,
    slim,
    ...(now === undefined ? {} : { now }),
    steps,
    ...(stage.person === undefined ? {} : { person: stage.person }),
    ...(rows[0] === undefined ? {} : { ask: rows[0] }),
    ...(steps.length > 0 ? {} : { rests }),
    ...(atWork === 0 ? {} : { crew: t('{n} 个成员', { n: all }) }),
    ...matesOf(slim && !crew.some((one) => leaves(one.member!, given.stays ?? '')) ? [] : crew),
    own: slim || crew.length === 0 ? [] : own.filter(({ began }) => began !== undefined && began > gave).map((call) => ({ call })),
    ...(fact === undefined ? {} : { fact }),
    tokens: goal?.used.tokens ?? (live || slim ? stage.total : 0),
    ...(since === undefined ? {} : { since }),
    // An older service still at work does not say it.
    before: (goal?.worked as number | undefined) ?? 0,
    ...(ended === undefined || live ? {} : slim ? { over: ended } : since === undefined ? { at: ended } : {}),
    stops: stage.stops,
    ...(rows[0] === undefined || askedAt(rows[0]) === undefined ? {} : { asked: askedAt(rows[0]) }),
    sign: [...working.map((one) => one.steps.at(-1)?.id ?? ''), own.at(-1)?.id ?? ''].join(' '),
    ...(went?.said === undefined || !slim ? {} : { said: went.said }),
    files: slim ? (went?.files?.count ?? 0) : 0,
  } as SessionCard;
}

/** What stands at the head of all the sessions. */
export interface Head {
  readonly kind: 'waiting' | 'busy' | 'over';
  /** The same while the same thing is said. */
  readonly id: string;
  /** Whose card it is about. */
  readonly session?: string;
  readonly words: string;
  readonly whole: string;
  readonly lasted?: Lasted;
}
const NOWS: readonly Now['kind'][] = ['step', 'turn', 'behind', 'later'];
const waitsFor = ([first, ...others]: readonly WaitingRow[]): Head | undefined => {
  if (first === undefined) return undefined;
  const what = others.every((row) => row.kind === first.kind) ? t(WAITING_TAGS[first.kind]) : t('待处理');
  const words = `${what}${others.length === 0 ? '' : ` ${String(others.length + 1)}`} · ${first.title}`;
  const since = askedAt(first);
  return { kind: 'waiting', id: first.key, session: first.session, words, whole: words, ...(since === undefined ? {} : { lasted: { since } }) };
};
/**
 * The one thing most worth knowing now: of the steps held on an answer of the person's the one that has waited longest;
 * with none, the step that began last, wherever that was; with nothing under way, what else is left to them (a goal that
 * is blocked, a step that was refused); else that all is over, and how long the longest took. `waiting`: all that waits.
 * Undefined while the cards do not say it yet.
 */
export function headOf(cards: readonly SessionCard[], waiting: readonly WaitingRow[]): Head | undefined {
  const waits = waiting.filter((row) => cards.some((card) => card.key === row.session));
  const held = waits.filter((row) => row.card !== undefined).sort((a, b) => a.card!.questions[0].question - b.card!.questions[0].question);
  if (held.length > 0) return waitsFor(held);
  let [at, now]: [SessionCard?, Now?] = [];
  for (const card of cards) {
    if (card.now === undefined || card.state === 'waiting') continue;
    const nearer = now === undefined ? -1 : NOWS.indexOf(card.now.kind) - NOWS.indexOf(now.kind);
    if (nearer < 0 || (nearer === 0 && card.now.began > now!.began)) [at, now] = [card, card.now];
  }
  if (at === undefined || now === undefined) {
    if (waits.length > 0 || cards.length === 0 || !cards.every((card) => card.slim)) return waitsFor(waits);
    const took = Math.max(...cards.map(({ since, over, before }) => (since === undefined || over === undefined ? 0 : before * 1000 + Date.parse(over) - Date.parse(since))));
    return { kind: 'over', id: 'over', words: t('全部结束'), whole: t('全部结束'), ...(took <= 0 ? {} : { lasted: { took: longWords(took, getPrefs().language) } }) };
  }
  return { kind: 'busy', id: `${at.key} ${now.id}`, session: at.key, words: `${at.title} · ${now.words}`, whole: `${at.title} · ${now.whole}`, ...(now.lasted === undefined ? {} : { lasted: now.lasted }) };
}

/** What the head says, and since when. */
export interface Told {
  readonly head: Head;
  readonly at: number;
}
/** So long a step stands there before another takes its place. */
export const STAYS_MS = 1600;
/**
 * What it says next, `now` being the latest: the same goes on with how long it lasts; what waits and the end of all come
 * at once; of steps that begin one after another only the last is said. `works`: whether that session goes on, whose step
 * would stand there for nothing.
 */
export function toldNext(had: Told | undefined, now: Head | undefined, time: number, works: (session: string) => boolean): Told | undefined {
  if (now === undefined) return had;
  if (had?.head.id === now.id) return JSON.stringify(had.head) === JSON.stringify(now) ? had : { ...had, head: now };
  if (had?.head.kind === 'busy' && now.kind === 'busy' && time - had.at < STAYS_MS && works(had.head.session!)) return had;
  return { head: now, at: time };
}

/** The least a card with its steps is wide. */
const FULL = 208;
const GAP = 12;
/** How wide the card with the result is, held against one with its steps (`styles/stage.css`). */
export const RESULT = 2.1;
/** The same of a member's card that is over. */
export const SLIM = 0.46;
/** What is asked for leave stands in its card whole, with what is to be known of it: that one is wider. */
export const asksLeave = (ask: WaitingRow | undefined): boolean => ask?.card?.kind === 'key';
export const shareOf = ({ slim, ask }: { readonly slim: boolean; readonly ask?: WaitingRow | undefined }): number => (slim ? SLIM : asksLeave(ask) ? 1.5 : 1);
/** Side by side while each has its room; else under each other. */
export function wayOf(width: number, shares: readonly number[]): 'across' | 'down' {
  const room = (width - GAP * (shares.length - 1)) / shares.reduce((sum, one) => sum + one, 0);
  return width >= 2 * FULL && (shares.length === 0 || room >= FULL) ? 'across' : 'down';
}

/** So many cards stand in the stage at once, those that are over first left out: they are told by their number. */
const MOST = 12;
export function shownOf(nodes: readonly StageNode[]): { readonly shown: readonly StageNode[]; readonly more: number } {
  if (nodes.length <= MOST) return { shown: nodes, more: 0 };
  const over = nodes.filter((one) => one.slim);
  const out = new Set(over.slice(0, nodes.length - MOST));
  return { shown: nodes.filter((one) => !out.has(one)), more: out.size };
}
/** As many of its members under a session's line; after those that are over the last of those in line are left out: each at work is seen. */
function matesOf(crew: readonly StageNode[]): Pick<SessionCard, 'mates' | 'others'> {
  const { shown, more } = shownOf(crew);
  const out = new Set(shown.length <= MOST ? [] : shown.filter(({ ask, member }) => ask === undefined && member!.inLine === true).slice(MOST - shown.length));
  return { mates: shown.filter((one) => !out.has(one)).map(mateOf), ...(more + out.size === 0 ? {} : { others: { over: more, inLine: out.size } }) };
}
/** Of so many a dot is seen where the line is closed, beside the number of all; of more, those that have ended are left out first. */
const HEADS = 6;
export function headsOf(mates: readonly Mate[]): readonly Mate[] {
  const out = new Set([...mates.filter((one) => !isGoing(one)), ...mates.filter(isGoing).reverse()].slice(0, Math.max(0, mates.length - HEADS)));
  return mates.filter((one) => !out.has(one));
}

/** What the bar's whole length stands for, and where on it the budget ends: at what the turn comes to when the rest is used. */
export function scaleOf(total: number, left: number | undefined): { readonly max: number; readonly mark?: number } {
  if (left === undefined) return { max: Math.max(1, total) };
  const mark = total + left;
  return { max: Math.max(1, mark * 1.15, total * 1.04), mark };
}
/** To two figures: what a hand sets on a bar is no more exact. */
const unitOf = (n: number): number => (n < 100 ? 1 : 10 ** (Math.floor(Math.log10(n)) - 1));
export const rounded = (n: number): number => Math.max(0, Math.round(n / unitOf(n)) * unitOf(n));
/** Keys move the end of the budget by this share of what the bar stands for, and always by what its figures show. */
const BY_KEY = 0.02;
export const nudged = (left: number, by: number, max: number): number => rounded(Math.max(0, left + by * Math.max(unitOf(left), max * BY_KEY)));
/** How strong each part of the bar is drawn, from the first to the last. */
export const inkOf = (at: number, of: number): number => (of <= 1 ? 82 : Math.round(82 - (56 * at) / Math.max(4, of - 1)));
