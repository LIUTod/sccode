/**
 * What the window of skills and outside services knows, and what the person does there. The lists are kept between
 * openings, so the window opens with what it last showed and is put right when the host answers; the host tells when a
 * service's state changes, and a turn's end may have brought a skill. Nothing is asked while the window is shut.
 */

import type { Looked, Response, ServiceEdit, ServiceList, ServiceTested, ServiceView, SkillFrom, SkillGone, SkillView } from '@sccode/session/protocol';

import { bridge } from './bridge.ts';
import { failure } from './client.ts';
import { refusedWords } from './extendwords.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import type { PresetView } from './servicechain.ts';
import { wholeAt, type Rule } from './servicerules.ts';
import { ruleRefused } from './settings/came.ts';
import { firstOf } from './skillorder.ts';
import { actions, BENCH, getState, onConnected, onNotice, useStore } from './store.ts';

export type Part = 'skills' | 'services';

/** An installation on its way: where from, what was brought, which of it. */
export type Installing =
  | { readonly step: 'address'; readonly address: string; readonly why?: string }
  | { readonly step: 'looking'; readonly from: SkillFrom }
  | { readonly step: 'looked'; readonly looked: Looked; readonly chosen: readonly string[]; readonly busy: boolean; readonly why?: string };

export interface SkillList {
  readonly skills: readonly SkillView[];
  /** Removed ones that can be put back. */
  readonly gone: readonly SkillGone[];
  /** Changes are kept in the history. */
  readonly kept: boolean;
  /** Why they are not. */
  readonly problem?: string | undefined;
  /** A skill's scripts are shut in. */
  readonly confined: boolean;
}

interface Extending {
  readonly part: Part;
  readonly project: string | undefined;
  readonly skills: SkillList | undefined;
  readonly services: ServiceList | undefined;
  readonly installing: Installing | undefined;
  /** What was chosen in each list: a skill by its path, a server by `keyOf`. None: the first there is. */
  readonly open: string | undefined;
  readonly server: string | undefined;
  /** The skill that is shown while none was chosen, by its path, from when the window opened. */
  readonly first: string | undefined;
  /** What adds one is shown in their place. */
  readonly adding: boolean;
  /** What the agent is to write or connect, half written: there again when something else was looked at in between. */
  readonly want: Readonly<Record<Part, string>>;
  /** The person's rules, once read: which servers run without asking. */
  readonly rules: readonly Rule[] | undefined;
  /** The session the agent was last given each trouble in, by what it is of; empty while that one is being opened. */
  readonly mending: Readonly<Record<string, string>>;
}

export const extending = live<Extending>({ part: 'skills', project: undefined, skills: undefined, services: undefined, installing: undefined, open: undefined, server: undefined, first: undefined, adding: false, want: { skills: '', services: '' }, rules: undefined, mending: {} });
export const showPart = (part: Part): void => extending.set({ part, adding: false });
/** A server in the list: the person's own and the project's may have one name. */
export const keyOf = (service: Pick<ServiceView, 'name' | 'project'>): string => `${service.project === true ? 'project' : 'own'}/${service.name}`;
/** One known beforehand that is not connected, in the same list. */
export const presetKey = (preset: Pick<PresetView, 'id'>): string => `preset/${preset.id}`;

/** The project the window is about: the session's in front, or the latest one. */
export const projectNow = (): string | undefined => {
  const state = getState();
  return state.active === BENCH ? state.projects[0] : (state.sessions[state.active]?.project ?? state.projects[0]);
};
const about = (): { readonly project?: string } => {
  const { project } = extending.get();
  return project === undefined ? {} : { project };
};

async function askSkills(): Promise<void> {
  const { project } = extending.get();
  const answer = await actions.ask({ kind: 'skills', ...about() });
  if (extending.get().project !== project) return;
  // A service from before this version, still running, says nothing of those removed.
  if ('skillList' in answer) extending.set(({ first }) => ({ first: firstOf(answer.skillList, first)?.path, skills: { skills: answer.skillList, gone: (answer.gone as readonly SkillGone[] | undefined) ?? [], kept: answer.kept, problem: answer.problem, confined: answer.confined } }));
  else actions.fail(t('未能读取技能'), failure(answer));
}
async function askServices(): Promise<void> {
  const { project } = extending.get();
  const answer = await actions.ask({ kind: 'services', ...about() });
  if (extending.get().project !== project) return;
  // A service from before this version, still running, knows none beforehand.
  if ('serviceList' in answer) extending.set({ services: { ...answer.serviceList, presets: (answer.serviceList.presets as ServiceList['presets'] | undefined) ?? [] } });
  else actions.fail(t('未能读取 MCP 服务'), failure(answer));
}

/** Asked again while an answer is on its way: once more after it, however many times it was wanted. */
const once = (work: () => Promise<void>): (() => Promise<void>) => {
  let now: Promise<void> | undefined;
  let again = false;
  return () => {
    if (now !== undefined) {
      again = true;
      return now;
    }
    const run = async (): Promise<void> => {
      do {
        again = false;
        await work();
      } while (again);
    };
    return (now = run().finally(() => (now = undefined)));
  };
};
async function askRules(): Promise<void> {
  const rules = rulesIn(await actions.ask({ kind: 'rules' }));
  if (rules !== undefined) extending.set({ rules });
}
/** The rules an answer holds; undefined where they were not read: not the same as none. */
const rulesIn = (answer: Response): readonly Rule[] | undefined => ('rules' in answer && !('problem' in answer && typeof answer.problem === 'string') ? answer.rules : undefined);
export const refreshSkills = once(askSkills);
export const refreshServices = once(askServices);
const refreshRules = once(askRules);

const refreshAll = (): void => {
  void refreshSkills();
  void refreshServices();
  void refreshRules();
};
/** The window is there. */
let watching = false;
/** The window is shown for a project; returns: it is shut. */
export function watch(project: string | undefined): () => void {
  extending.set({ first: undefined, ...(extending.get().project === project ? {} : { project, services: undefined, skills: undefined }) });
  watching = true;
  refreshAll();
  const over = onNotice((notice) => {
    if (notice.notice === 'services') void refreshServices();
    else if (notice.notice === 'turn' && !notice.running) {
      void refreshSkills();
      void refreshRules();
    }
  });
  return () => {
    watching = false;
    over();
  };
}
// The service is back: what was being tested, or signed in to, went with it.
onConnected(() => {
  if (watching) refreshAll();
});

/** Asks for something to be done; why it was not, in the person's words, or undefined when it was. */
async function done(request: Parameters<typeof actions.ask>[0]): Promise<string | undefined> {
  const answer = await actions.ask(request);
  return 'refused' in answer ? refusedWords(answer.refused) : failure(answer);
}
/** The same, said at the top of the window when it was not done. */
const did = async (request: Parameters<typeof actions.ask>[0]): Promise<boolean> => {
  const why = await done(request);
  actions.fail(t('更改未生效'), why);
  return why === undefined;
};

// ---------- skills

/** Its switch moves at once and comes back when it could not be done. What was pressed is chosen: it stays in front wherever it stands in the list then. */
export async function turnSkill(skill: SkillView, on: boolean): Promise<void> {
  extending.set(({ skills }) => ({ open: skill.path, ...(skills === undefined ? {} : { skills: { ...skills, skills: skills.skills.map((one) => (one.path === skill.path ? turned(one, on) : one)) } }) }));
  // One the program set aside is put back; one the person turned off is turned on.
  if (on && skill.aside !== undefined) await did({ kind: 'skill-back', skill: folderOf(skill) });
  if (!on || skill.off !== undefined) await did({ kind: 'skill-set', path: skill.path, on, ...about() });
  await refreshSkills();
}
/** What the program did to it is taken back: in use again, or again what it was changed to. */
export async function backSkill(skill: SkillView): Promise<void> {
  extending.set({ open: skill.path });
  await did({ kind: 'skill-back', skill: folderOf(skill) });
  await refreshSkills();
}
/** One of the home's by its folder in `skills/`. */
const folderOf = (skill: SkillView): string => skill.where.replace(/^skills\/|\/$/g, '');
const turned = (skill: SkillView, on: boolean): SkillView => {
  const { off: _off, aside: _aside, harm: _harm, ...rest } = skill;
  return on ? rest : { ...rest, off: new Date().toISOString() };
};
export async function removeSkill(skill: { readonly path: string }): Promise<void> {
  await did({ kind: 'skill-remove', path: skill.path });
  await refreshSkills();
}
/** A version of one in place of what it is now, or of one that was removed. */
export async function bringVersion(skill: SkillView | SkillGone, version: string): Promise<void> {
  await did({ kind: 'skill-version', skill: 'skill' in skill ? skill.skill : folderOf(skill), version });
  await refreshSkills();
}

/** Brings one and shows it before anything is put in place. */
export async function lookAt(from: SkillFrom): Promise<void> {
  const looking: Installing = { step: 'looking', from };
  extending.set({ installing: looking });
  const answer = await actions.ask({ kind: 'skill-look', from });
  if (extending.get().installing !== looking) {
    // Stopped, or another begun, while it was on its way.
    if ('skillLooked' in answer) void actions.ask({ kind: 'skill-drop', ticket: answer.skillLooked.ticket });
    return;
  }
  if ('skillLooked' in answer) {
    const looked = answer.skillLooked;
    // Those that work and are new; one that would replace another is for the person to choose, unless it is the only one.
    const chosen = looked.skills.filter((one) => one.problem === undefined && (one.there === undefined || looked.skills.length === 1)).map((one) => one.folder);
    return extending.set({ installing: { step: 'looked', looked, chosen, busy: false } });
  }
  const why = 'refused' in answer ? refusedWords(answer.refused) : failure(answer);
  if ('address' in from) return extending.set({ installing: { step: 'address', address: from.address, ...(why === undefined ? {} : { why }) } });
  extending.set({ installing: undefined });
  actions.fail(t('未能安装技能'), why);
}
export async function pickAndLook(what: 'folder' | 'archive'): Promise<void> {
  const path = (await bridge.call('extend.pick', what)) as string | undefined;
  if (path === undefined) return;
  await lookAt(/\.(?:zip|skill)$/i.test(path) ? { file: path } : { folder: path });
}
/** Lets go of what was brought, or stops bringing it. */
export function dropInstalling(): void {
  const { installing } = extending.get();
  extending.set({ installing: undefined });
  if (installing?.step === 'looked') void actions.ask({ kind: 'skill-drop', ticket: installing.looked.ticket });
  else if (installing?.step === 'looking') void actions.ask({ kind: 'skill-drop' });
}
export async function install(): Promise<void> {
  const { installing } = extending.get();
  if (installing?.step !== 'looked' || installing.busy || installing.chosen.length === 0) return;
  const { looked, chosen } = installing;
  const replace = looked.skills.some((one) => one.there === true && chosen.includes(one.folder));
  extending.set({ installing: { step: 'looked', looked, chosen, busy: true } });
  const answer = await actions.ask({ kind: 'skill-install', ticket: looked.ticket, folders: chosen, ...(replace ? { replace } : {}) });
  const why = 'refused' in answer ? refusedWords(answer.refused) : failure(answer);
  extending.set({ installing: why === undefined ? undefined : { step: 'looked', looked, chosen, busy: false, why } });
  await refreshSkills();
  if (!('installed' in answer)) return;
  // What was brought is shown, unless the person went on to something else meanwhile.
  const one = extending.get().skills?.skills.find((skill) => answer.installed.includes(skill.folder));
  if (one !== undefined) extending.set(({ part, adding }) => (part === 'skills' && adding ? { adding: false, open: one.path } : {}));
}
// ---------- outside services

const at = (service: ServiceView): { readonly name: string; readonly project?: string } => ({ name: service.name, ...(service.project === true ? about() : {}) });

export async function turnService(service: ServiceView, on: boolean): Promise<void> {
  extending.set(({ services }) => (services === undefined ? {} : { services: { ...services, services: services.services.map((one) => (one === service ? { ...one, state: on ? 'idle' : 'off' } : one)) } }));
  await did({ kind: 'service-set', ...at(service), on });
  await refreshServices();
}
/** What came of it is in the list, by the host's notice. */
export const testService = (service: ServiceView): Promise<boolean> => did({ kind: 'service-test', ...at(service) });
export const stopService = (service: ServiceView): Promise<boolean> => did({ kind: 'service-stop', ...at(service) });
export const removeService = (service: ServiceView): Promise<boolean> => did({ kind: 'service-remove', name: service.name }).finally(() => void refreshServices());
export const signOut = (service: ServiceView): Promise<boolean> => did({ kind: 'service-sign-out', ...at(service) });
export async function signIn(service: ServiceView): Promise<void> {
  const page = { title: t('登录 {name}', { name: service.name }), done: t('登录完成，可以关闭此页。'), failed: t('登录未完成，返回 sccode 重试。') };
  const answer = await actions.ask({ kind: 'service-sign-in', ...at(service), page });
  if ('signIn' in answer) {
    const { address } = answer.signIn;
    await bridge.call('extend.sign-in', address).catch((error: unknown) => actions.fail(t('未能打开链接'), error instanceof Error ? error.message : String(error), address));
  }
  // Why it did not begin is in its row; this is for what the host itself could not do.
  else if (!('refused' in answer)) actions.fail(t('登录未完成'), failure(answer));
}
export async function approveProject(allow: boolean): Promise<void> {
  const { project, services } = extending.get();
  if (project === undefined || services?.project === undefined) return;
  await did({ kind: 'service-approve', project, hash: services.project.hash, allow });
  await refreshServices();
}

/** The one just added is shown, unless the person went on to something else meanwhile. */
const showNew = (name: string): void => extending.set(({ part, adding }) => (part === 'services' && adding ? { adding: false, server: keyOf({ name }) } : {}));

/** Keeps one as the form has it, then tries it, so its row says whether it works. */
export async function saveService(name: string, service: ServiceEdit, add: boolean): Promise<string | undefined> {
  const why = await done({ kind: 'service-save', name, service, ...(add ? { add } : {}) });
  await refreshServices();
  if (why !== undefined) return why;
  if (add) showNew(name);
  void actions.ask({ kind: 'service-test', name });
  return undefined;
}
export async function pasteServices(text: string, names: readonly string[], replace: boolean): Promise<string | undefined> {
  const why = await done({ kind: 'service-paste', text, names, ...(replace ? { replace } : {}) });
  await refreshServices();
  if (why !== undefined) return why;
  if (names[0] !== undefined) showNew(names[0]);
  for (const name of names) void actions.ask({ kind: 'service-test', name });
  return undefined;
}
/** Tries one as the form has it; nothing of it is kept. */
export async function tryService(name: string, service: ServiceEdit): Promise<ServiceTested | string> {
  const answer = await actions.ask({ kind: 'service-test', name, service });
  if ('serviceTested' in answer) return answer.serviceTested;
  return 'refused' in answer ? refusedWords(answer.refused) : (failure(answer) ?? '');
}

/** Those being connected: pressed twice, one is connected once. */
const connecting = new Set<string>();
/** One known beforehand is connected, then tried: what came of it is in the list. */
export async function addPreset(preset: PresetView): Promise<void> {
  if (connecting.has(preset.id)) return;
  connecting.add(preset.id);
  const why = await done({ kind: 'service-preset', preset: preset.id }).finally(() => connecting.delete(preset.id));
  await refreshServices();
  if (why !== undefined) return actions.fail(t('未能安装 {name}', { name: preset.title }), why);
  const service = extending.get().services?.services.find((one) => one.project !== true && one.preset === preset.id);
  if (service === undefined) return;
  extending.set(({ part, server }) => (part === 'services' && (server === undefined || server === presetKey(preset)) ? { server: keyOf(service) } : {}));
  void testService(service);
}

/** Every tool of a server runs without asking from now on, or is asked about as before. `name`: what the rules call it. */
export async function letWhole(name: string, on: boolean): Promise<void> {
  // By its place, so the rules are read again: another may have come or gone since.
  const now = await actions.ask({ kind: 'rules' });
  // Not read is not the same as none: nothing is known to have changed, so nothing is shown to have.
  const rules = rulesIn(now);
  if (rules === undefined) return actions.fail(t('更改未生效'), ruleRefused(now) ?? t('发生错误'));
  const place = wholeAt(rules, name);
  if (on === place >= 0) return void extending.set({ rules });
  const answer = await actions.ask(on ? { kind: 'add-rule', rule: { allow: 'service', tool: name } } : { kind: 'rules', remove: place });
  actions.fail(t('更改未生效'), ruleRefused(answer));
  const left = rulesIn(answer);
  if (left !== undefined) extending.set({ rules: left });
  await refreshServices();
}

// ---------- given to the agent

/** Set while a session is being opened for it: pressed twice, one is opened. */
let beginning = false;
/** What the person wants is written, or connected, by the agent in a new session, and that one is gone to: it may have something to ask. */
export async function beginWant(part: Part): Promise<void> {
  const want = extending.get().want[part].trim();
  if (want === '' || beginning || actions.lacksModel()) return;
  beginning = true;
  try {
    const project = projectNow() ?? (await bridge.pickFolder());
    if (project === undefined) return;
    const session = await actions.begin(project, part === 'skills' ? t('新建一个技能，用途是：{want}', { want }) : t('接入一个 MCP 服务，完成后测试连接：{want}', { want }));
    if (session === undefined) return;
    extending.set((now) => ({ want: { ...now.want, [part]: '' } }));
    await actions.open(session);
  } finally {
    beginning = false;
  }
}

/** What a trouble is known by: a project's server by its project too, as two may have one of the same name. */
export const troubleKey = (service: Pick<ServiceView, 'name' | 'project'>): string => (service.project === true ? `${keyOf(service)} ${extending.get().project ?? ''}` : keyOf(service));
/** What is wrong with one is given to the agent, in a new session behind the one in front. */
export async function handOverTo(key: string, words: string, project = projectNow()): Promise<void> {
  const { mending } = extending.get();
  if (mending[key] === '' || actions.lacksModel()) return;
  const put = (session: string | undefined): void =>
    extending.set((now) => {
      const { [key]: _was, ...rest } = now.mending;
      return { mending: session === undefined ? rest : { ...rest, [key]: session } };
    });
  put('');
  const where = project ?? (await bridge.pickFolder());
  put(where === undefined ? mending[key] : ((await actions.begin(where, words)) ?? mending[key]));
}
/** How that goes on; undefined: it was not given to it. */
export function useMending(key: string): { readonly session: string; readonly is: 'running' | 'waits' | 'ended' } | undefined {
  const session = extending.use((now) => now.mending[key]);
  const is = useStore((state) => {
    if (session === undefined) return undefined;
    if (session === '') return 'running';
    if (state.questions.some((one) => one.session === session)) return 'waits';
    return (state.sessions[session]?.running ?? state.summaries.find((one) => one.id === session)?.running) === true ? 'running' : 'ended';
  });
  return session === undefined || is === undefined ? undefined : { session, is };
}
/** Words to begin with, in the input of a new session: the person adds what is missing and sends them. */
export async function tryInSession(words: string): Promise<void> {
  if ((await actions.newSession(projectNow())) !== undefined) actions.putDraft(words);
}
