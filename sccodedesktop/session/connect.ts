/**
 * The person's hand on the outside services: what the window lists and every change it makes.
 * Those they connected (`mcp.json`) and those a project's own file names, each with how it stands: running in a
 * session now, or what was last known of it (kept in `derived/`, so opening the window starts nothing).
 *
 * The window never sees a key: it is told the names of those there are, and gives a new one in place of an old.
 * What cannot be done is a kind (`ServiceRefused`), for the window to say in its own words.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  approvalOf, approveServices, changeService, expandService, joinLine, pastedServices, projectServices, readServices, readSignIn, rulesNow, setProjectService, splitLine, writeSignIn,
  type Home, type ProjectServices, type Rule, type Services, type ServiceSettings,
} from '@sccode/home/store';
import { commandPath, connectServer, endTogether, lockOf, openedTo, personsEnvironment, placesFor, programMissed, ruling, signIn, SignInTrouble, signOut, START_MS, unfenced, withoutKeys, type Confinement, type Environment, type Offer, type Server, type SignInKind, type TroubleKind, type Why } from '@sccode/hands';

import { holdsKey } from './notes.ts';
import { PRESETS, presetOf, seenAt, settingsOf, type Preset } from './presets.ts';
import { keysOf, namedInCode, projectServiceName, whatItStarts, type ServiceNow } from './services.ts';

/** Why it is not there: the kind of trouble, its settings that cannot be used, or a sign-in that came to nothing. */
export interface ServiceWhy {
  readonly kind: TroubleKind | SignInKind | 'settings';
  readonly detail?: string;
  /** The same in whole words, for the agent. */
  readonly words?: string;
  /** The last its program printed, where it says more. */
  readonly said?: string;
}

/** The one call that shows whether what is behind a service answers, and what came of it (`presets.ts`). */
export interface ServiceTried {
  readonly tool: string;
  readonly ok: boolean;
  readonly text: string;
}

/** One known beforehand, as the window lists it. */
export interface PresetView {
  readonly id: string;
  readonly title: string;
  readonly by: string;
  readonly version: string;
  readonly license: string;
  readonly page: string;
  /** What it is started with, the folders it writes in, the names of the variables it is given. */
  readonly line: string;
  readonly writes: readonly string[];
  readonly sets: readonly string[];
  /** What has to be on this computer; `at`: where it was found. */
  readonly needs: readonly { readonly name: string; readonly page: string; readonly at?: string }[];
  readonly program: { readonly name: string; readonly least: string; readonly page: string; readonly at?: string };
  readonly part: { readonly name: string; readonly version: string };
  /** The service of the person's that is this one. */
  readonly as?: string;
}

export interface ServiceTool {
  readonly name: string;
  readonly description: string;
  /** Whether it is asked about: only reads, asks, allowed or refused by the person's rule. */
  readonly may: 'free' | 'asks' | 'allowed' | 'never';
}

/** A variable or a header it is given: its name; what it says only when that is where to read it (`${TOKEN}`). */
export interface ServiceKey {
  readonly name: string;
  readonly reads?: string;
}

export interface ServiceView {
  readonly name: string;
  /** What code calls it, when not by its name. */
  readonly called?: string;
  /** What the person's rules call it, when not by its name: a project's own. */
  readonly ruled?: string;
  /** Named by the project's own file. */
  readonly project?: true;
  /** What it runs, or where it is. */
  readonly line: string;
  readonly command?: { readonly command: string; readonly args: string; readonly cwd?: string; readonly unconfined?: true; readonly writes?: readonly string[] };
  readonly address?: { readonly url: string; readonly events?: true; readonly client?: string; readonly scope?: string };
  readonly keys: readonly ServiceKey[];
  /**
   * `connected`: running in a session now. `ready`: it answered when it was last asked. `idle`: not started yet.
   * `asks`, `refused`: the project's, waiting for the person's yes, or told no.
   */
  readonly state: 'idle' | 'starting' | 'connected' | 'ready' | 'failed' | 'sign-in' | 'signing-in' | 'asks' | 'refused' | 'off';
  readonly why?: ServiceWhy;
  readonly tools?: readonly ServiceTool[];
  /** When it last answered, or did not. */
  readonly at?: string;
  /** One known beforehand, and what the call that tries it came to when it was last tested. */
  readonly preset?: string;
  readonly tried?: ServiceTried;
  /** What its program printed last, while it is being tested. */
  readonly said?: string;
  /** Since when the person is signed in to it. */
  readonly signedIn?: string;
  /** The project's, when the person's own of the same name is the one used. */
  readonly covered?: true;
}

export interface ServiceList {
  readonly services: readonly ServiceView[];
  /** Why the person's file cannot be read. */
  readonly problem?: string;
  /** The project's own file, when it has one: what the person said of it as it is, and the mark of its content. */
  readonly project?: { readonly path: string; readonly hash: string; readonly said: 'yes' | 'no' | 'new' | 'changed'; /** What it would start, in the words the lock asks with. */ readonly starts: string; readonly problem?: string };
  /** Those known beforehand (`presets.ts`), connected or not. */
  readonly presets: readonly PresetView[];
  /** Whether commands are shut in on this computer. */
  readonly confined: boolean;
}

/** One as the person writes it. A key given as text is kept, given as null goes, not named stays as it is. */
export type ServiceEdit =
  | { readonly command: string; /** As one line, taken apart here; or each as it is, the command then too. */ readonly args: string | readonly string[]; readonly cwd?: string; readonly unconfined?: boolean; /** The folders it writes in besides; not given, they stay as they are. */ readonly writes?: readonly string[]; readonly env: Readonly<Record<string, string | null>> }
  | { readonly url: string; readonly events?: boolean; readonly headers: Readonly<Record<string, string | null>>; readonly client?: { readonly id?: string; readonly secret?: string; readonly scope?: string } };

export interface ServiceTested {
  readonly ms: number;
  readonly tools: readonly ServiceTool[];
  readonly why?: ServiceWhy;
  readonly tried?: ServiceTried;
}

export interface ServicesRead {
  readonly services: readonly { readonly name: string; readonly line: string; readonly keys: readonly ServiceKey[]; /** One of that name is there. */ readonly there?: true }[];
  readonly problems: Readonly<Record<string, string>>;
}

export type ServiceRefusedKind =
  /** Not a name code can call. */
  | 'name'
  | 'command'
  | 'address'
  | 'there'
  | 'gone'
  /** The pasted text. */
  | 'empty'
  | 'not-json'
  | 'nothing'
  /** The project's file is no longer what was shown. */
  | 'changed'
  /** The project's, before the person said yes. */
  | 'asks'
  | SignInKind;

export class ServiceRefused extends Error {
  readonly kind: ServiceRefusedKind;
  constructor(kind: ServiceRefusedKind, detail = '') {
    super(detail);
    this.kind = kind;
  }
}

export interface ConnectSetup {
  readonly home: Home;
  readonly confinement: Confinement;
  readonly now: () => Date;
  readonly env?: Environment;
  readonly fetch?: typeof fetch;
  /** The project's folders, from its repository's root down to it. */
  readonly folders: (project: string) => readonly string[];
  /** The services the open sessions have, with each session's project. */
  readonly running: () => readonly { readonly project: string; readonly services: readonly ServiceNow[] }[];
  /** Something about them is no longer what it was. */
  readonly changed: () => void;
  /** The settings of one were changed, turned off or taken away: a session that has it running ends it. */
  readonly set?: () => void;
}

/** One that is being tried: what it printed so far, whether a session asked for it, and what ends it. */
interface Trying {
  readonly said: () => string;
  readonly asked: boolean;
  readonly close: () => void;
}

interface Seen {
  /** What it was then, its keys aside: changed, none of this holds. */
  readonly mark: string;
  readonly at: string;
  readonly why?: ServiceWhy;
  /** What came of a sign-in: one is still wanted. */
  readonly signIn?: true;
  readonly tools?: readonly Offer[];
  readonly tried?: ServiceTried;
}

const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const PRINTED_MS = 300;
/** What the one call that tries a service may take: a program that is busy answers later, and is then tested again. */
const TRY_MS = 60_000;
/** The most that is kept of an answer that is only to show that there is one. */
const TRIED_TEXT = 2_000;

/** Its command or its address, without a key that is written into it. */
const lineOf = (settings: ServiceSettings): string => {
  const clean = keysOut(settings);
  return 'url' in settings ? clean(settings.url) : joinLine([settings.command, ...(settings.args ?? []).map(clean)]);
};
export const keysOut = (settings: ServiceSettings): ((text: string) => string) => withoutKeys(settings, holdsKey);
/** Only a value that says where it is read from is no key itself. */
const keysIn = (settings: ServiceSettings): ServiceKey[] => Object.entries(('url' in settings ? settings.headers : settings.env) ?? {}).map(([name, value]) => ({ name, ...(/^(?:Bearer )?\$\{\w+\}$/.test(value) ? { reads: value } : {}) }));
const markOf = (settings: ServiceSettings): string => {
  const { off: _off, ...rest } = settings;
  const plain = 'url' in rest ? { ...rest, headers: Object.keys(rest.headers ?? {}), oauth: rest.oauth?.clientId } : { ...rest, env: Object.keys(rest.env ?? {}) };
  return createHash('sha256').update(JSON.stringify(plain)).digest('hex').slice(0, 16);
};

/** Why a server is not there, as it is kept: what was still starting when its time was over was too slow. */
const whySaid = ({ kind, text, detail = '', said = '' }: Why): ServiceWhy => ({ kind: kind === 'starting' ? 'slow' : kind, ...(detail === '' ? {} : { detail }), words: text, ...(said === '' || said === detail ? {} : { said }) });

function presetView(preset: Preset, env: Environment, own: Services['services']): PresetView {
  const { id, title, by, version, license, page, needs, program, part } = preset;
  const settings = settingsOf(preset, env);
  const at = seenAt(program.places[process.platform] ?? [], env);
  const as = Object.entries(own).find(([, one]) => 'command' in one && one.preset === id)?.[0];
  return {
    ...{ id, title, by, version, license, page, part },
    line: lineOf(settings),
    writes: settings.writes ?? [],
    sets: Object.keys(settings.env ?? {}),
    needs: needs.map(({ command, name, page: from }) => {
      const found = commandPath(command, env, '/');
      return { name, page: from, ...(found === undefined ? {} : { at: found }) };
    }),
    program: { name: program.name, least: program.least, page: program.page, ...(at === undefined ? {} : { at }) },
    ...(as === undefined ? {} : { as }),
  };
}

/** Where a session starts its services, what it shuts them in, and what ends the test it asked for. */
export interface TestedAs {
  readonly cwd: string;
  readonly confine: (argv: readonly string[], writes: readonly string[]) => string[];
  readonly signal: AbortSignal;
}

export interface Connections {
  list(project: string | undefined): Promise<ServiceList>;
  read(text: string): ServicesRead;
  paste(text: string, names: readonly string[], replace: boolean): void;
  save(name: string, service: ServiceEdit, add: boolean): void;
  /** What `save` would keep; refused as it would be. */
  wouldKeep(name: string, service: ServiceEdit, add: boolean): ServiceSettings;
  /** Keeps one known beforehand, by its own name when none is given; the name it has then. */
  preset(id: string, name?: string): Promise<string>;
  /** What one known beforehand is connected with on this computer. */
  settingsOf(preset: Preset): Promise<ServiceSettings>;
  /** One of the person's as it is kept, for what is to be changed in it: its keys go nowhere but into its settings. */
  kept(name: string): ServiceSettings | undefined;
  /** Why the settings of one of the person's cannot be used, when they cannot. */
  problem(name: string): string | undefined;
  remove(name: string): Promise<void>;
  set(name: string, on: boolean, project: string | undefined): void;
  approve(project: string, hash: string, allow: boolean): void;
  /**
   * Starts it, asks for its tools, ends it: one that is kept, or (`service`) as the person has it in the form. `as`: as
   * a session would start it, in its project and shut in as it is; another test of the same one goes on beside it.
   */
  test(name: string, project: string | undefined, service: ServiceEdit | undefined, as?: TestedAs): Promise<ServiceTested>;
  /** Stops a test of it, or a sign-in to it. */
  stop(name: string, project: string | undefined): void;
  /** Begins a sign-in: the address for the person's browser. Undefined when it turned out to ask for none. */
  signIn(name: string, project: string | undefined, page: { readonly title: string; readonly done: string; readonly failed: string }): Promise<string | undefined>;
  signOut(name: string, project: string | undefined): Promise<void>;
  /** A session says how one of its services stands. */
  heard(project: string, service: ServiceNow): void;
  close(): void;
}

export function openConnections(setup: ConnectSetup): Connections {
  const { home, changed } = setup;
  const file = join(home.derived, 'services.json');
  /** What was last known of each, by whose it is and its name. */
  let known: Record<string, Seen> | undefined;
  const seen = (): Record<string, Seen> => {
    if (known !== undefined) return known;
    try {
      known = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Seen>;
    } catch {
      known = {};
    }
    return known;
  };
  const remember = (key: string, what: Seen | undefined): void => {
    const all = { ...seen() };
    if (what === undefined) delete all[key];
    else all[key] = what;
    known = all;
    try {
      writeFileSync(file, JSON.stringify(all));
    } catch {
      // Known until this program ends, then asked again.
    }
    changed();
  };
  const keyOf = (name: string, theirs: ProjectServices | undefined): string => `${theirs?.path ?? ''}\n${name}`;

  /** Being tried or signed in to now, by the same key: how each is stopped. */
  const trying = new Map<string, readonly Trying[]>();
  const triedNow = (key: string): readonly Trying[] => trying.get(key) ?? [];
  /** What a program prints is told while it is tried, a few times a second at most. */
  let telling: ReturnType<typeof setTimeout> | undefined;
  const tellSoon = (): void => {
    telling ??= setTimeout(() => ((telling = undefined), changed()), PRINTED_MS);
  };
  const signing = new Map<string, AbortController>();
  const environment = async (): Promise<Environment> => setup.env ?? (await personsEnvironment());

  const ofProject = (project: string | undefined): ProjectServices | undefined => (project === undefined ? undefined : projectServices(setup.folders(project), home));
  const ownServices = (): Services => {
    try {
      return readServices(home);
    } catch {
      return { services: {}, problems: {} };
    }
  };
  const rules = (): readonly Rule[] => rulesNow(home).rules;
  /** One that is kept, by its name; what the window may not have noticed is gone is said so. */
  const found = (name: string, project: string | undefined): { readonly settings: ServiceSettings; readonly theirs?: ProjectServices } => {
    const theirs = ofProject(project);
    const settings = project === undefined ? ownServices().services[name] : theirs?.services[name];
    if (settings === undefined) throw new ServiceRefused('gone', name);
    return { settings, ...(theirs === undefined ? {} : { theirs }) };
  };

  const toolsOf = (offers: readonly Offer[], name: string, theirs: ProjectServices | undefined, all: readonly Rule[]): ServiceTool[] => {
    const server = theirs === undefined ? name : projectServiceName(name, theirs.path);
    return offers.map((offer) => {
      const effect = ruling(all, { kind: 'service', what: '', server, tool: offer.name })?.effect;
      return { name: offer.name, description: offer.description, may: effect === 'deny' ? 'never' : offer.readsOnly ? 'free' : effect === 'allow' ? 'allowed' : 'asks' };
    });
  };

  const view = (name: string, settings: ServiceSettings, theirs: ProjectServices | undefined, about: { readonly env: Environment; readonly rules: readonly Rule[]; readonly running: ReadonlyMap<string, ServiceNow>; readonly said?: ReturnType<typeof approvalOf>; readonly covered: boolean; /** What code calls each that is turned on. */ readonly called: ReadonlyMap<string, string> }): ServiceView => {
    const key = keyOf(name, theirs);
    const kept = seen()[key];
    const last = kept?.mark === markOf(settings) ? kept : undefined;
    const now = about.running.get(key);
    const { settings: filled, missing } = expandService(settings, about.env);
    const grant = 'url' in filled ? readSignIn(home, filled.url) : undefined;
    const live = now !== undefined && (now.state === 'connected' || now.state === 'starting');
    const state = ((): ServiceView['state'] => {
      if (settings.off === true) return 'off';
      if (theirs !== undefined && about.said !== 'yes') return about.said === 'no' ? 'refused' : 'asks';
      if (signing.has(key)) return 'signing-in';
      if (trying.has(key)) return 'starting';
      if (live) return now.state as 'connected' | 'starting';
      if (missing.length > 0) return 'failed';
      if (last === undefined) return 'idle';
      if (last.why === undefined) return 'ready';
      return last.why.kind === 'sign-in' || last.signIn === true ? 'sign-in' : 'failed';
    })();
    const why: ServiceWhy | undefined = missing.length > 0 && state === 'failed' ? { kind: 'variables', detail: missing.join(', ') } : state === 'failed' || (state === 'sign-in' && last?.why?.kind !== 'sign-in') ? last?.why : undefined;
    const offers = live && now.offers.length > 0 ? now.offers : last?.tools;
    const called = settings.off === true ? name : (about.called.get(name) ?? name);
    return {
      name,
      ...(called === name ? {} : { called }),
      ...(theirs === undefined ? {} : { project: true, ruled: projectServiceName(name, theirs.path) }),
      line: lineOf(settings),
      ...('url' in settings
        ? { address: { url: settings.url, ...(settings.events === undefined ? {} : { events: settings.events }), ...(settings.oauth?.clientId === undefined ? {} : { client: settings.oauth.clientId }), ...(settings.oauth?.scope === undefined ? {} : { scope: settings.oauth.scope }) } }
        : { command: { command: settings.command, args: joinLine(settings.args ?? []), ...(settings.cwd === undefined ? {} : { cwd: settings.cwd }), ...(settings.unconfined === true ? { unconfined: true } : {}), ...(settings.writes === undefined ? {} : { writes: settings.writes }) } }),
      keys: keysIn(settings),
      state,
      ...(why === undefined ? {} : { why }),
      ...(offers === undefined ? {} : { tools: toolsOf(offers, name, theirs, about.rules) }),
      ...(last === undefined ? {} : { at: last.at }),
      ...('command' in settings && settings.preset !== undefined ? { preset: settings.preset } : {}),
      ...(last?.tried === undefined ? {} : { tried: last.tried }),
      ...(state === 'starting' && trying.has(key) ? { said: triedNow(key).at(-1)!.said() } : {}),
      ...(grant === undefined ? {} : { signedIn: grant.at }),
      ...(about.covered ? { covered: true } : {}),
    };
  };
  const broken = (problems: Readonly<Record<string, string>>, project: boolean): ServiceView[] => Object.entries(problems).map(([name, detail]) => ({ name, ...(project ? { project: true as const } : {}), line: '', keys: [], state: 'failed', why: { kind: 'settings', detail } }));

  /** The settings a form gives, with the keys it left as they are. */
  const settled = (service: ServiceEdit, before: ServiceSettings | undefined): ServiceSettings => {
    const keys = (given: Readonly<Record<string, string | null>>, old: Readonly<Record<string, string>> | undefined): Record<string, string> =>
      Object.fromEntries(Object.entries({ ...old, ...given }).filter((entry): entry is [string, string] => entry[1] !== null && entry[0].trim() !== '').map(([name, value]) => [name.trim(), value]));
    if ('url' in service) {
      const url = service.url.trim();
      if (!/^https?:\/\/[^\s/]/.test(url) && !/^\$\{\w+/.test(url)) throw new ServiceRefused('address', url);
      const had = before !== undefined && 'url' in before ? before : undefined;
      const headers = keys(service.headers, had?.headers);
      const { id, secret, scope } = service.client ?? {};
      const oauth = { ...(id === undefined || id.trim() === '' ? {} : { clientId: id.trim() }), ...(scope === undefined || scope.trim() === '' ? {} : { scope: scope.trim() }) };
      const clientSecret = secret ?? (oauth.clientId !== undefined && oauth.clientId === had?.oauth?.clientId ? had.oauth.clientSecret : undefined);
      return { url, ...(service.events === true ? { events: true } : {}), ...(Object.keys(headers).length === 0 ? {} : { headers }), ...(Object.keys(oauth).length === 0 ? {} : { oauth: { ...oauth, ...(clientSecret === undefined || clientSecret === '' ? {} : { clientSecret }) } }) };
    }
    const had = before !== undefined && 'command' in before ? before : undefined;
    // Copied from a page, the whole line often lands in the first field. A program whose path has a space in it is one: what it was already, or what is there.
    const line = service.command.trim();
    const [command, ...first] = typeof service.args === 'string' && service.args.trim() === '' && /\s/.test(line) && line !== had?.command && !existsSync(line) ? splitLine(line) : [line];
    if (command === undefined || command === '') throw new ServiceRefused('command');
    const args = [...first, ...(typeof service.args === 'string' ? splitLine(service.args) : service.args)];
    const env = keys(service.env, had?.env);
    const writes = (service.writes ?? had?.writes ?? []).map((one) => one.trim()).filter((one) => one !== '');
    const cwd = service.cwd?.trim();
    return { command, ...(args.length === 0 ? {} : { args }), ...(Object.keys(env).length === 0 ? {} : { env }), ...(cwd === undefined || cwd === '' ? {} : { cwd }), ...(service.unconfined === true ? { unconfined: true } : {}), ...(writes.length === 0 ? {} : { writes }), ...(had?.preset === undefined ? {} : { preset: had.preset }) };
  };

  const wouldKeep = (name: string, service: ServiceEdit, add: boolean): ServiceSettings => {
    const { services, problems } = ownServices();
    const before = services[name];
    if (add && !NAME.test(name)) throw new ServiceRefused('name', name);
    if (add && before !== undefined) throw new ServiceRefused('there', name);
    if (!add && before === undefined && problems[name] === undefined) throw new ServiceRefused('gone', name);
    return { ...settled(service, before), ...(before?.off === true ? { off: true } : {}) };
  };

  /** Starts it as a session would, in the project or an empty folder, and asks for its tools. */
  const tried = async (key: string, name: string, settings: ServiceSettings, project: string | undefined, as?: TestedAs): Promise<{ readonly ms: number; readonly offers: readonly Offer[]; readonly why?: ServiceWhy; readonly tried?: ServiceTried }> => {
    const env = await environment();
    const { settings: filled, missing } = expandService(settings, env);
    if (missing.length > 0) return { ms: 0, offers: [], why: { kind: 'variables', detail: missing.join(', '), words: `${name} needs ${missing.join(', ')}, not set in the environment` } };
    const asks = 'command' in settings ? presetOf(settings.preset)?.asks : undefined;
    const at = as?.cwd ?? project;
    const own = at === undefined ? mkdtempSync(join(tmpdir(), 'sccode-service-')) : undefined;
    const places = placesFor({ project: at ?? own!, home: home.root });
    const began = Date.now();
    let stopped = false;
    // What the person keeps from being read or written is kept from it here too.
    const lock = lockOf({ places, confinement: setup.confinement, mode: () => (asks === undefined ? 'read-only' : 'trust'), ask: async () => undefined, rules: () => rules().filter((rule) => rule.path !== undefined) });
    const server = connectServer(name, filled, {
      isKey: holdsKey,
      // Nothing is called but what the record of a preset names, which only looks, whether the service says so or not.
      lock,
      cwd: at ?? own!,
      files: own ?? home.derived,
      env,
      confine: as?.confine ?? ((argv, writes) => setup.confinement.wrap(argv, openedTo(lock.places, writes))),
      callMs: TRY_MS,
      printed: tellSoon,
      ...(setup.fetch === undefined ? {} : { fetch: setup.fetch }),
      ...('url' in filled ? { auth: keysOf(home, filled.url, setup.fetch) } : {}),
    });
    // Begun anew in the window, the one before is over; a session's own goes on, and is ended with its call.
    for (const other of triedNow(key)) if (as === undefined && !other.asked) other.close();
    let give: () => void = () => undefined;
    const over = new Promise<void>((done) => (give = done));
    const mine: Trying = { said: server.said, asked: as !== undefined, close: () => ((stopped = true), give(), server.close()) };
    as?.signal.addEventListener('abort', mine.close, { once: true });
    trying.set(key, [...triedNow(key), mine]);
    if (as?.signal.aborted === true) mine.close();
    changed();
    try {
      // An address that does not answer goes on being asked: nobody waits for that once it is stopped.
      const tools = await Promise.race([server.tools(START_MS), over]);
      const why = server.why();
      const offers = server.offers();
      const ms = Date.now() - began;
      if (stopped) return { ms, offers: [], why: { kind: 'stopped' } };
      if (why?.kind === 'no-command') programMissed();
      const hand = asks === undefined ? undefined : tools?.[offers.findIndex((offer) => offer.name === asks.tool)];
      const stop = new AbortController();
      const answered = hand === undefined ? undefined : await Promise.race([hand.run(asks!.args, { signal: stop.signal, call: '', gate: () => undefined, live: () => undefined }), over]);
      if (stopped) {
        stop.abort();
        return { ms, offers: [], why: { kind: 'stopped' } };
      }
      const text = answered === undefined ? undefined : (answered.text ?? answered.parts?.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') ?? '');
      return { ms, offers, ...(why === undefined ? {} : { why: whySaid(why) }), ...(text === undefined ? {} : { tried: { tool: asks!.tool, ok: answered!.ok, text: unfenced(text).slice(0, TRIED_TEXT) } }) };
    } finally {
      server.close();
      as?.signal.removeEventListener('abort', mine.close);
      const others = triedNow(key).filter((other) => other !== mine);
      if (others.length === 0) trying.delete(key);
      else trying.set(key, others);
      // Once it has let go of it: on Windows a program holds the folder it was started in until it has ended, a moment
      // from now, and nothing here may wait for that. A folder left behind says nothing of the service.
      if (own !== undefined) void rm(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => undefined);
      changed();
    }
  };
  /** Tries one that is kept, and remembers what came of it. */
  const triedKept = async (name: string, project: string | undefined, as?: TestedAs): Promise<ServiceTested> => {
    const { settings, theirs } = found(name, project);
    if (theirs !== undefined && approvalOf(home, theirs) !== 'yes') throw new ServiceRefused('asks', name);
    const key = keyOf(name, theirs);
    const { ms, offers, why, tried: answered } = await tried(key, name, settings, project, as);
    const more = answered === undefined ? {} : { tried: answered };
    if (why?.kind !== 'stopped') remember(key, { mark: markOf(settings), at: setup.now().toISOString(), ...(why === undefined ? { tools: offers } : { why }), ...more });
    return { ms, tools: toolsOf(offers, name, theirs, rules()), ...(why === undefined ? {} : { why }), ...more };
  };
  /** Nothing said of it before holds any more. */
  const forget = (key: string): void => {
    for (const one of triedNow(key)) one.close();
    signing.get(key)?.abort();
    setup.set?.();
    remember(key, undefined);
  };

  const pasted = (text: string): Services => {
    const read = pastedServices(text);
    if (typeof read === 'string') throw new ServiceRefused(read);
    return read;
  };

  return {
    async list(project) {
      let own: Services = { services: {}, problems: {} };
      let problem: string | undefined;
      try {
        own = readServices(home);
      } catch (error) {
        problem = (error as Error).message;
      }
      const theirs = ofProject(project);
      const said = theirs === undefined ? undefined : approvalOf(home, theirs);
      const running = new Map<string, ServiceNow>();
      for (const session of setup.running()) for (const service of session.services) {
        const key = keyOf(service.name, service.project ? ofProject(session.project) : undefined);
        if (running.get(key)?.state !== 'connected') running.set(key, service);
      }
      const called = new Map([...namedInCode(own.services, theirs)].map(([key, one]) => [one.name, key]));
      const about = { env: await environment(), rules: rules(), running, called };
      return {
        services: [
          ...Object.entries(own.services).map(([name, settings]) => view(name, settings, undefined, { ...about, covered: false })),
          ...broken(own.problems, false),
          ...(theirs === undefined ? [] : Object.entries(theirs.services).map(([name, settings]) => view(name, settings, theirs, { ...about, said: said!, covered: own.services[name] !== undefined && own.services[name].off !== true }))),
          ...(theirs === undefined ? [] : broken(theirs.problems, true)),
        ],
        ...(problem === undefined ? {} : { problem }),
        presets: PRESETS.map((preset) => presetView(preset, about.env, own.services)),
        ...(theirs === undefined ? {} : { project: { path: theirs.path, hash: theirs.hash, said: said!, starts: whatItStarts(theirs), ...(theirs.problem === undefined ? {} : { problem: theirs.problem }) } }),
        confined: setup.confinement.working,
      };
    },
    read(text) {
      const { services, problems } = pasted(text);
      const own = ownServices().services;
      return { services: Object.entries(services).map(([name, settings]) => ({ name, line: lineOf(settings), keys: keysIn(settings), ...(own[name] === undefined ? {} : { there: true }) })), problems };
    },
    paste(text, names, replace) {
      const { services } = pasted(text);
      const own = ownServices().services;
      const chosen = names.map((name) => [name, services[name]] as const);
      for (const [name, settings] of chosen) {
        if (settings === undefined) throw new ServiceRefused('gone', name);
        if (own[name] !== undefined && !replace) throw new ServiceRefused('there', name);
      }
      for (const [name, settings] of chosen) {
        changeService(home, name, settings);
        forget(keyOf(name, undefined));
      }
    },
    wouldKeep,
    save(name, service, add) {
      changeService(home, name, wouldKeep(name, service, add));
      forget(keyOf(name, undefined));
    },
    settingsOf: async (preset) => settingsOf(preset, await environment()),
    async preset(id, name = id) {
      const preset = presetOf(id);
      if (preset === undefined) throw new ServiceRefused('gone', id);
      const settings = settingsOf(preset, await environment());
      if (!NAME.test(name)) throw new ServiceRefused('name', name);
      if (ownServices().services[name] !== undefined) throw new ServiceRefused('there', name);
      changeService(home, name, settings);
      forget(keyOf(name, undefined));
      return name;
    },
    kept: (name) => ownServices().services[name],
    problem: (name) => ownServices().problems[name],
    async remove(name) {
      const before = ownServices().services[name];
      changeService(home, name, undefined);
      forget(keyOf(name, undefined));
      // Its sign-in goes with it, unless another of theirs is at the same address.
      if (before !== undefined && 'url' in before && !Object.values(ownServices().services).some((one) => 'url' in one && one.url === before.url)) await endSignIn(before);
    },
    set(name, on, project) {
      const theirs = ofProject(project);
      if (theirs === undefined) changeService(home, name, { off: !on });
      else setProjectService(home, theirs, name, on);
      if (!on) stopOne(keyOf(name, theirs));
      setup.set?.();
      changed();
    },
    approve(project, hash, allow) {
      const theirs = ofProject(project);
      if (theirs === undefined || theirs.hash !== hash) throw new ServiceRefused('changed');
      approveServices(home, theirs, allow, setup.now());
      setup.set?.();
      changed();
    },
    async test(name, project, service, as) {
      if (service === undefined) return triedKept(name, project, as);
      // As it is in the form, with the keys kept that the form does not show; nothing of it is kept.
      const { ms, offers, why } = await tried(`draft\n${name}`, name, settled(service, ownServices().services[name]), undefined);
      return { ms, tools: toolsOf(offers, name, undefined, rules()), ...(why === undefined ? {} : { why }) };
    },
    stop(name, project) {
      stopOne(keyOf(name, ofProject(project)));
      stopOne(`draft\n${name}`);
    },
    async signIn(name, project, page) {
      const { settings, theirs } = found(name, project);
      if (!('url' in settings)) throw new ServiceRefused('no-sign-in', name);
      if (theirs !== undefined && approvalOf(home, theirs) !== 'yes') throw new ServiceRefused('asks', name);
      const key = keyOf(name, theirs);
      const { settings: filled } = expandService(settings, await environment());
      const url = (filled as { readonly url: string }).url;
      // Where to sign in is in what it answers without a key.
      const { why } = await tried(key, name, settings, project);
      if (why === undefined) {
        await triedKept(name, project);
        return undefined;
      }
      if (why.kind === 'stopped') throw new ServiceRefused('stopped');
      if (why.kind !== 'sign-in') {
        remember(key, { mark: markOf(settings), at: setup.now().toISOString(), why });
        throw new ServiceRefused(why.kind === 'unreachable' ? 'unreachable' : 'no-sign-in', why.detail);
      }
      signing.get(key)?.abort();
      const stop = new AbortController();
      signing.set(key, stop);
      changed();
      return new Promise((done, fail) => {
        const over = (): void => {
          if (signing.get(key) === stop) signing.delete(key);
        };
        const oauth = 'url' in settings ? settings.oauth : undefined;
        signIn({ url, page, signal: stop.signal, open: done, ...(why.detail === undefined ? {} : { asks: why.detail }), ...(oauth === undefined ? {} : { client: oauth }), ...(setup.fetch === undefined ? {} : { fetch: setup.fetch }) }).then(
          async (grant) => {
            over();
            writeSignIn(home, url, grant);
            // Its tools, now that it can be asked for them.
            await triedKept(name, project).catch(() => changed());
          },
          (error: unknown) => {
            over();
            const trouble = error instanceof SignInTrouble ? error : new SignInTrouble('failed', (error as Error).message);
            remember(key, { mark: markOf(settings), at: setup.now().toISOString(), signIn: true, why: trouble.kind === 'stopped' ? { kind: 'sign-in' } : { kind: trouble.kind, detail: trouble.message } });
            // Nobody hears this once the address was given.
            fail(new ServiceRefused(trouble.kind, trouble.message));
          },
        );
      });
    },
    async signOut(name, project) {
      const { settings, theirs } = found(name, project);
      await endSignIn(settings);
      remember(keyOf(name, theirs), { mark: markOf(settings), at: setup.now().toISOString(), why: { kind: 'sign-in' } });
    },
    heard(project, service) {
      const theirs = service.project ? ofProject(project) : undefined;
      const settings = service.project ? theirs?.services[service.name] : ownServices().services[service.name];
      if (settings === undefined) return;
      const failed = service.state === 'failed' || service.state === 'sign-in';
      if (service.state !== 'connected' && !failed) return changed();
      const key = keyOf(service.name, theirs);
      const mark = markOf(settings);
      const before = seen()[key];
      // What the program behind it answered is known until it is tested again.
      remember(key, { mark, at: setup.now().toISOString(), ...(failed && service.why !== undefined ? { why: whySaid(service.why) } : { tools: service.offers, ...(before?.mark === mark && before.tried !== undefined ? { tried: before.tried } : {}) }) });
    },
    close() {
      clearTimeout(telling);
      endTogether(() => {
        for (const all of trying.values()) for (const one of all) one.close();
      });
      for (const stop of signing.values()) stop.abort();
    },
  };

  function stopOne(key: string): void {
    for (const one of triedNow(key)) one.close();
    signing.get(key)?.abort();
  }
  /** The keys go from here at once; the service is told in its own time. */
  async function endSignIn(settings: ServiceSettings): Promise<void> {
    const { settings: filled } = expandService(settings, await environment());
    const grant = 'url' in filled ? readSignIn(home, filled.url) : undefined;
    if (grant === undefined) return;
    writeSignIn(home, grant.url, undefined);
    void signOut(grant, setup.fetch);
  }
}
