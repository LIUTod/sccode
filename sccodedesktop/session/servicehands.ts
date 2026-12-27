/**
 * The outside services from code: library entries a script or the model reaches through the `sccode` command. What the
 * window can do with one the agent can do too (`connect.ts` does both), so that one that does not work is seen, and
 * mended, by whoever is at it. What it is told of one is what the person is told: how it stands, why, and what its
 * program printed last. Never a key: which there are, by name.
 *
 * Connecting one or changing it needs the person's yes, for its command runs on this computer from then on; turning
 * one off does not, nor taking away one that holds no key (its line is in the answer, to connect it again). Where
 * nothing is asked (`trust`) two things still are: a key the person gave going to another program or address, and a
 * program outside the sandbox, which could read the keys sccode keeps.
 */

import type { Decision, Lock } from '@sccode/hands';
import { fenced } from '@sccode/hands';
import type { ServiceSettings } from '@sccode/home/store';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { keysOut, ServiceRefused, type Connections, type PresetView, type ServiceEdit, type ServiceList, type ServiceTested, type ServiceTried, type ServiceView, type ServiceWhy, type TestedAs } from './connect.ts';
import { PRESETS, presetOf } from './presets.ts';
import { startsIn } from './services.ts';

export interface ServiceHandsSetup {
  readonly connections: Connections;
  readonly project: string;
  readonly lock: Lock;
  /** What this session shuts its services in. */
  readonly confine: TestedAs['confine'];
  /** This session tries it anew when it is next wanted. */
  readonly again: (name: string) => void;
}

const WINDOW = '「技能和 MCP 服务 / Skills and MCP servers」';
const recordGate = async (ctx: HandContext, decision: Decision): Promise<void> =>
  ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });

const whyOf = (why: ServiceWhy | undefined): string => why?.words ?? why?.detail ?? why?.kind ?? 'not known why';
const printed = (name: string, why: ServiceWhy | undefined): string[] => (why?.said === undefined ? [] : [`What its program printed last: ${fenced(`the outside service ${name}`, why.said)}`]);
const triedSaid = (name: string, tried: ServiceTried | undefined): string[] =>
  tried === undefined ? [] : [`${tried.tool}, the call that shows whether the program behind it answers, ${tried.ok ? 'was answered' : 'failed'}: ${fenced(`the outside service ${name}`, tried.text)}`];

function standing(one: ServiceView): string {
  switch (one.state) {
    case 'connected':
      return 'running in a session now';
    case 'ready':
      return `answered when last asked (${one.at ?? ''})`;
    case 'idle':
      return 'not started yet; it starts when it is first used';
    case 'starting':
      return `being tested now${one.said === undefined || one.said === '' ? '' : `; printed so far: ${one.said.split('\n').at(-1)!}`}`;
    case 'failed':
      return `does not work: ${whyOf(one.why)}`;
    case 'sign-in':
      return `waits for the person to sign in to it, in the window under ${WINDOW}`;
    case 'signing-in':
      return 'the person is signing in to it, in their browser';
    case 'asks':
      return "waits for the person's yes to this project's .mcp.json, asked when it is first used";
    case 'refused':
      return "the person said no to this project's .mcp.json; they can change that in the window";
    case 'off':
      return 'turned off';
  }
}
const lineFor = (one: ServiceView): string => {
  const tools = one.tools === undefined ? '' : `, ${String(one.tools.length)} tools`;
  const behind = one.tried?.ok === false && (one.state === 'ready' || one.state === 'connected') ? `; the program behind it did not answer when last tested` : '';
  return `- ${one.called ?? one.name}${one.project === true ? " (this project's)" : ''}: ${one.covered === true ? 'not used, the person has one of the same name' : `${standing(one)}${tools}${behind}`}. ${one.line}`;
};
const presetLine = (one: PresetView): string => `- ${one.id}: ${one.title}, version ${one.version} by ${one.by}${one.as === undefined ? '' : `; connected as ${one.as}`}`;

function listSaid(list: ServiceList): string {
  return [
    ...(list.problem === undefined ? [] : [`The person's services cannot be read: ${list.problem}`]),
    ...(list.services.length === 0 ? ['No outside services are connected.'] : list.services.map(lineFor)),
    '',
    `Presets, connected by name with service.add:`,
    ...list.presets.map(presetLine),
  ].join('\n');
}

/** The whole of one: how it stands, what it runs, which keys and folders it has, its tools; of a preset, what is behind it. */
function wholeOf(one: ServiceView): string {
  const { command, address } = one;
  const facts = presetOf(one.preset)?.facts;
  return [
    `${one.name}: ${standing(one)}.`,
    `${address === undefined ? 'Runs' : 'Is at'}: ${one.line}`,
    ...(command?.cwd === undefined ? [] : [`Starts in: ${command.cwd}`]),
    ...(command?.writes === undefined ? [] : [`Writes in, besides the project: ${command.writes.join(', ')}`]),
    ...(command?.unconfined === true ? ['Runs outside the sandbox.'] : []),
    ...(one.keys.length === 0 ? [] : [`${address === undefined ? 'Variables' : 'Headers'} it is given: ${one.keys.map(({ name, reads }) => (reads === undefined ? name : `${name} (${reads})`)).join(', ')}`]),
    ...printed(one.name, one.why),
    ...triedSaid(one.name, one.tried),
    ...(one.tools === undefined || one.tools.length === 0 ? [] : [`Tools: ${one.tools.map(({ name, may }) => (may === 'free' ? `${name} (only reads)` : may === 'allowed' ? `${name} (allowed by a rule)` : may === 'never' ? `${name} (refused by a rule)` : name)).join(', ')}. \`sccode list mcp.${one.called ?? one.name}\` has them with their arguments.`]),
    ...(facts === undefined ? [] : [`Of this preset: ${facts}`]),
  ].join('\n');
}

const presetWhole = ({ id, title, by, version, license, page, line, writes, needs, program }: PresetView): string =>
  [
    `${id}: a preset, not connected. ${title}, version ${version} by ${by}, ${license}, from ${page}`,
    `Runs: ${line}`,
    ...(writes.length === 0 ? [] : [`Writes in, besides the project: ${writes.join(', ')}`]),
    `On this computer: ${[...needs.map(({ name, at, page: from }) => `${name} ${at === undefined ? `not found (${from})` : `at ${at}`}`), `${program.name} ${program.at === undefined ? `not seen in its usual places (${program.page})` : `at ${program.at}`}`].join('; ')}.`,
    `Of this preset: ${presetOf(id)!.facts}`,
  ].join('\n');

function testSaid(name: string, { ms, tools, why, tried }: ServiceTested, facts: string | undefined): HandResult {
  if (why?.kind === 'stopped') return { ok: false, text: `${name}: the test was stopped before it had an answer.` };
  const ok = why === undefined && tried?.ok !== false;
  const lines = [
    why === undefined ? `${name} answered in ${(ms / 1000).toFixed(1)} s with ${String(tools.length)} tools; \`sccode list mcp.${name}\` has them.` : `${name} does not work: ${whyOf(why)}.${why.kind === 'sign-in' ? ` The person signs in to it in the window, under ${WINDOW}.` : ''}`,
    ...printed(name, why),
    ...triedSaid(name, tried),
    ...(ok || facts === undefined ? [] : [`Of this preset: ${facts}`]),
  ];
  return { ok, text: lines.join('\n') };
}

/** What cannot be kept, in words. */
const refusedSaid = (error: unknown): string => {
  if (!(error instanceof ServiceRefused)) return (error as Error).message;
  const { kind, message } = error;
  if (kind === 'name') return `a name is up to 64 letters, digits, - and _; ${JSON.stringify(message)} is not.`;
  if (kind === 'command') return 'it has neither a command nor an address.';
  if (kind === 'address') return `an address begins with http:// or https://; ${JSON.stringify(message)} does not.`;
  if (kind === 'there') return `there is one called ${message} already: service.change changes it.`;
  if (kind === 'gone') return `there is none called ${message}.`;
  return message === '' ? kind : message;
};

interface Given {
  readonly name?: string;
  readonly preset?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string | null>>;
  readonly cwd?: string;
  readonly writes?: readonly string[];
  readonly unconfined?: boolean;
  readonly url?: string;
  readonly headers?: Readonly<Record<string, string | null>>;
  readonly off?: boolean;
}

/** What a service is, as the arguments of `service.add` and `service.change` have it. */
const FIELDS = {
  command: { type: 'string', description: 'The program it is started with.' },
  args: { type: 'array', items: { type: 'string' }, description: 'Its arguments.' },
  env: { type: 'object', description: 'Variables it is given, by name. ${NAME} is read from the person\'s environment when it starts: a key of theirs is written so, or put in by them in the window.' },
  cwd: { type: 'string', description: 'Where it starts; the project by default.' },
  writes: { type: 'array', items: { type: 'string' }, description: 'Folders it writes in besides the project and tool caches (~/… or whole paths): opened to it, and nothing else is.' },
  unconfined: { type: 'boolean', description: 'Outside the sandbox altogether.' },
  url: { type: 'string', description: 'For one at an address: where it is.' },
  headers: { type: 'object', description: 'For one at an address: what is sent along; ${NAME} as in env.' },
} as const;
const ANY = ['command', 'args', 'env', 'cwd', 'writes', 'unconfined', 'url', 'headers'] as const;

/** `{"PORT": 8080}`: a value is text to a program, however it is written. */
const texts = (given: Readonly<Record<string, unknown>> | undefined): Record<string, string | null> => Object.fromEntries(Object.entries(given ?? {}).map(([name, value]) => [name, value === null || typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value)]));

/** One as it would be with what is given in place of what it has. */
function edited(given: Given, had: ServiceSettings | undefined): ServiceEdit {
  const [command, address] = [had !== undefined && 'command' in had ? had : undefined, had !== undefined && 'url' in had ? had : undefined];
  if (given.url !== undefined || (address !== undefined && given.command === undefined)) {
    return { url: given.url ?? address!.url, ...(address?.events === true && given.url === undefined ? { events: true } : {}), headers: texts(given.headers), ...(address?.oauth === undefined ? {} : { client: { ...(address.oauth.clientId === undefined ? {} : { id: address.oauth.clientId }), ...(address.oauth.scope === undefined ? {} : { scope: address.oauth.scope }) } }) };
  }
  const cwd = given.cwd ?? command?.cwd;
  return {
    command: given.command ?? command?.command ?? '',
    args: given.args?.map(String) ?? command?.args ?? [],
    env: texts(given.env),
    ...(cwd === undefined ? {} : { cwd }),
    ...((given.unconfined ?? command?.unconfined) === true ? { unconfined: true } : {}),
    ...(given.writes === undefined ? {} : { writes: given.writes }),
  };
}

const mapOf = (settings: ServiceSettings | undefined): Readonly<Record<string, string>> => (settings === undefined ? {} : ('url' in settings ? settings.headers : settings.env)) ?? {};
const originOf = (url: string): string => (URL.canParse(url) ? new URL(url).origin : url);
/** What keys it has now go to what it is to be, by name: to another program, or to another address. */
function keysGoing(had: ServiceSettings, next: ServiceSettings): string[] {
  const clean = keysOut(had);
  const kept = Object.entries(mapOf(next)).flatMap(([name, value]) => (mapOf(had)[name] === value && clean(value) !== value ? [name] : []));
  if ('url' in had) return !('url' in next) || originOf(had.url) === originOf(next.url) ? [] : [...kept, ...(next.oauth?.clientSecret === undefined ? [] : ['its client secret'])];
  if ('url' in next) return [];
  return [...kept, ...(next.args?.some((arg) => clean(arg) !== arg && had.args?.includes(arg) === true) === true ? ['one in its arguments'] : [])];
}
/** What the person gave it that is gone once it is: a key anywhere in it, or any value that is not a preset's own or read from their environment. */
function holds(had: ServiceSettings): boolean {
  const clean = keysOut(had);
  const own = 'command' in had ? mapOf(presetOf(had.preset)?.settings) : {};
  if (Object.entries(mapOf(had)).some(([name, value]) => own[name] !== value && !/^(?:Bearer )?\$\{\w+\}$/.test(value))) return true;
  return 'url' in had ? had.oauth?.clientSecret !== undefined || clean(had.url) !== had.url : had.args?.some((arg) => clean(arg) !== arg) === true;
}

export function serviceHands({ connections, project, lock, confine, again }: ServiceHandsSetup): Hand[] {
  /** Tested as this session would use it; a stop of the call ends the test. */
  const test = async (name: string, of: string | undefined, ctx: HandContext): Promise<HandResult> => {
    const tested = await connections.test(name, of, undefined, { cwd: project, confine, signal: ctx.signal });
    again(name);
    const kept = of === undefined ? connections.kept(name) : undefined;
    return testSaid(name, tested, kept !== undefined && 'command' in kept ? presetOf(kept.preset)?.facts : undefined);
  };
  /** The person's yes to what it is to be; undefined when they gave it. */
  const asked = async (how: 'adds' | 'changes' | 'removes' | 'ends', what: string, not: string, ctx: HandContext, always = false): Promise<HandResult | undefined> => {
    const decision = await lock.check({ kind: 'connect', how, what, ...(always ? { always } : {}) }, ctx.signal);
    if (ctx.signal.aborted) return { ok: false, text: `${not}: stopped.` };
    await recordGate(ctx, decision);
    return decision.allow ? undefined : { ok: false, text: `${not}. ${decision.note ?? 'The lock said no.'}` };
  };

  const list: Hand = {
    name: 'service.list',
    description: 'The outside services (MCP) there are, the person\'s, this project\'s and the presets: how each stands and what it runs. With a name, all of that one: why it does not work, what its program printed last, its folders, variables and tools.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, additionalProperties: false },
    concurrent: true,
    async run(raw): Promise<HandResult> {
      const { name } = raw as { name?: string };
      const all = await connections.list(project);
      if (name === undefined) return { ok: true, text: listSaid(all) };
      const found = all.services.filter((one) => one.name === name || one.called === name);
      if (found.length > 0) return { ok: true, text: found.map(wholeOf).join('\n\n') };
      const preset = all.presets.find((one) => one.id === name);
      if (preset !== undefined) return { ok: true, text: presetWhole(preset) };
      return { ok: false, text: `There is none called ${name}.\n${listSaid(all)}` };
    },
  };

  const add: Hand = {
    name: 'service.add',
    description: `Connect an outside service (MCP) for the person, in every project: a preset by its name (${PRESETS.map((one) => one.id).join(', ')}), a command, or an address. It is tested at once, and the answer says what came of it. Needs the person's yes.`,
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'What it is called in mcp.<name>.<tool>; a preset has its own.' }, preset: { type: 'string', enum: PRESETS.map((one) => one.id) }, ...FIELDS }, additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const given = raw as Given;
      const preset = presetOf(given.preset);
      const name = given.name ?? preset?.id;
      if (name === undefined) return { ok: false, text: 'Not connected: give it a name.' };
      if (connections.kept(name) !== undefined) return { ok: false, text: `Not connected: there is one called ${name} already: service.change changes it.` };
      if (connections.problem(name) !== undefined) return { ok: false, text: `Not connected: there is one called ${name} already, whose settings cannot be used (${connections.problem(name)!}): service.change sets it anew.` };
      if (preset !== undefined && ANY.some((field) => given[field] !== undefined)) return { ok: false, text: 'Not connected: a preset has its own command. service.change changes it afterwards.' };
      const edit = preset === undefined ? edited(given, undefined) : undefined;
      if (edit !== undefined && 'command' in edit && edit.command.trim() === '') return { ok: false, text: 'Not connected: give a preset, a command or a url.' };
      try {
        const next = preset === undefined ? connections.wouldKeep(name, edit!, true) : await connections.settingsOf(preset);
        const no = await asked('adds', startsIn(name, next, undefined, () => true), 'Not connected', ctx, 'command' in next && next.unconfined === true);
        if (no !== undefined) return no;
        if (preset !== undefined) await connections.preset(preset.id, name);
        else connections.save(name, edit!, true);
      } catch (error) {
        return { ok: false, text: `Not connected: ${refusedSaid(error)}` };
      }
      const { ok, text } = await test(name, undefined, ctx);
      return { ok, text: `Connected as ${name}.\n${text ?? ''}` };
    },
  };

  const change: Hand = {
    name: 'service.change',
    description: 'Change one of the person\'s outside services: only what is given (null takes a variable or a header away), or turn it off or on. It is tested at once; sessions that use it go on with it as it is then. Needs the person\'s yes, unless it is only turned off.',
    parameters: { type: 'object', properties: { name: { type: 'string' }, off: { type: 'boolean' }, ...FIELDS }, required: ['name'], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const given = raw as Given & { readonly name: string };
      const { name, off } = given;
      const had = connections.kept(name);
      const problem = connections.problem(name);
      if (had === undefined && problem === undefined) {
        const theirs = (await connections.list(project)).services.some((one) => one.name === name && one.project === true);
        return { ok: false, text: theirs ? `Not changed: ${name} is named by this project's .mcp.json; that file says what it is.` : `Not changed: there is none called ${name}.` };
      }
      const more = ANY.some((field) => given[field] !== undefined);
      if (!more && off === undefined) return { ok: false, text: `Not changed: give what is to be different: ${ANY.join(', ')} or off.` };
      if (had === undefined && given.command === undefined && given.url === undefined) return { ok: false, text: `Not changed: the settings of ${name} cannot be used (${problem!}): give all it is to be, a command or a url.` };
      if (!more && off === true) {
        const no = await asked('ends', name, 'Not turned off', ctx);
        if (no !== undefined) return no;
        connections.set(name, false, undefined);
        return { ok: true, text: `Turned off ${name}.` };
      }
      const edit = edited(given, had);
      try {
        const next = more ? connections.wouldKeep(name, edit, false) : had!;
        // The keys it has stay out of what is asked; what is given now is shown as it is.
        const clean = had === undefined ? undefined : keysOut(had);
        const then = startsIn(name, next, clean, (one) => mapOf(had)[one] !== mapOf(next)[one]);
        const until = had === undefined ? `until now its settings cannot be used (${problem!}); what they hold is gone then` : `until now ${had.off === true ? 'off, ' : ''}${startsIn(name, had, clean)}`;
        const runsOther = (['command', 'args', 'cwd', 'unconfined', 'url'] as const).some((field) => given[field] !== undefined) || Object.values(given.env ?? {}).some((value) => value !== null);
        const going = had === undefined || !runsOther ? [] : keysGoing(had, next);
        const always = had === undefined || going.length > 0 || (runsOther && 'command' in next && next.unconfined === true);
        const no = await asked('changes', [then, ...(going.length === 0 ? [] : [`the keys it has go to it: ${going.join(', ')}`]), until].join('\n'), 'Not changed', ctx, always);
        if (no !== undefined) return no;
        if (more) connections.save(name, edit, false);
        if (off !== undefined) connections.set(name, !off, undefined);
      } catch (error) {
        return { ok: false, text: `Not changed: ${refusedSaid(error)}` };
      }
      if (connections.kept(name)?.off === true) return { ok: true, text: `Changed ${name}. It is turned off.` };
      const { ok, text } = await test(name, undefined, ctx);
      return { ok, text: `Changed ${name}.\n${text ?? ''}` };
    },
  };

  const tests: Hand = {
    name: 'service.test',
    description: 'Start an outside service as it is set, ask for its tools and end it: whether it works, and if not why, with what its program printed last. Of a preset also whether the program behind it answers.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const { name } = raw as { name: string };
      const { services, project: theirs } = await connections.list(project);
      const one = services.find((service) => (service.name === name || service.called === name) && service.covered !== true);
      if (one === undefined) return { ok: false, text: `Not tested: there is none called ${name}.` };
      if (one.why?.kind === 'settings') return { ok: false, text: `Not tested: the settings of ${name} cannot be used: ${whyOf(one.why)}.${one.project === true ? " They are in this project's .mcp.json." : ' service.change sets it anew.'}` };
      // One that is turned off waits for their yes all the same.
      if (one.project === true && theirs !== undefined && theirs.said !== 'yes') return { ok: false, text: `Not tested: ${name} ${standing({ ...one, state: theirs.said === 'no' ? 'refused' : 'asks' })}.` };
      await ctx.gate({ allow: true, by: 'rule', rule: 'connected' });
      return test(one.name, one.project === true ? project : undefined, ctx);
    },
  };

  const remove: Hand = {
    name: 'service.remove',
    description: 'Take away one of the person\'s outside services. Needs their yes when it holds keys or a sign-in: those go with it.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const { name } = raw as { name: string };
      const had = connections.kept(name);
      const problem = connections.problem(name);
      if (had === undefined && problem === undefined) return { ok: false, text: `Not removed: there is none of the person's called ${name}.` };
      const one = (await connections.list(undefined)).services.find((service) => service.name === name);
      const what = had === undefined ? `${name}: its settings cannot be used (${problem!}), and may hold keys` : startsIn(name, had, keysOut(had));
      const no = await asked(had === undefined || one?.signedIn !== undefined || holds(had) ? 'removes' : 'ends', what, 'Not removed', ctx);
      if (no !== undefined) return no;
      await connections.remove(name);
      return { ok: true, text: `Removed ${what}` };
    },
  };

  return [list, add, change, tests, remove];
}
