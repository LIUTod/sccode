/**
 * What the model is told, in four layers: the floor, the seed, what it knows (notes), and
 * where it is. It is told in two pieces: the system text, the same in every session of this person's, and what holds
 * for this project and this session, before the conversation. Services keep the beginning of a request only as far as
 * it is the same, and the tools come after the system text: one path in it, and each new session paid for all of it.
 * `systemSections` is pure; `layersFor` reads this computer and the home.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { arch, release, version } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { real, type Mode } from '@sccode/hands';
import { textIn } from '@sccode/hands/encoding';
import { readNote, thereIn, type SessionFact, type ShownPart, type Told } from '@sccode/home/format';
import { readGrowth, type Home } from '@sccode/home/store';
import { sameSentence } from '@sccode/ruler/memory';

import { copyAt } from './copies.ts';
import { FLOOR } from './floor.ts';
import { formerly } from './foldersknown.ts';
import { INSTRUCTION_NAMES, instructedWords } from './instructed.ts';
import { notesShown, type NotesFile } from './known.ts';
import { findSkills, ofProject, skillsChanged, skillsText, type FoundSkill } from './skills.ts';
import { tidiedSince, type TidyOp } from './tidy.ts';
import { foundWords, seedHash } from './trial.ts';

/** Where the agent is: facts it cannot know by itself. */
export interface Surroundings {
  readonly today: Date;
  readonly timeZone: string;
  /** `macOS 26.5 (arm64)`, as said to the model. */
  readonly computer: string;
  readonly shell: string;
  readonly project: string;
  /** It lies on a server of the person's (`farground.ts`): `project` is its folder there, and so are the paths of its files. */
  readonly on?: OnServer;
  /** The branch, when the project is a git repository; `null` when it is not one. */
  readonly git: { readonly branch?: string } | null;
  /** The project is a copy of another folder's, made for this session (`copies.ts`). */
  readonly copy?: NonNullable<SessionFact['copy']>;
  /** What is in it (`inFolder`), as this part of the conversation begins. */
  readonly inProject?: string;
  /** Files of instructions for agents in folders below it (`instructed.ts`), as this part of the conversation begins. */
  readonly instructed?: readonly string[];
  /** The folders worked in beside it (`folders.ts`); what is in one (`inFolder`) and below it, as when it was first told. */
  readonly folders?: readonly { readonly path: string; readonly git: { readonly branch?: string } | null; readonly holds?: string; readonly instructed?: readonly string[] }[];
  /** The servers of the person's the session is joined to (`servers.ts`). */
  readonly servers?: readonly Server[];
  /** Those its project works with, and it is not joined to. */
  readonly serversNear?: readonly Server[];
  /** The others of theirs, by name. */
  readonly serversElse?: readonly string[];
  readonly lock: {
    readonly confined: boolean;
    /** Why commands are not shut in, when they are not. */
    readonly why?: string;
    readonly mode: Mode;
    /** No page is there for it (`SessionSetup.learning`). */
    readonly pages?: false;
  };
  readonly home: string;
  /** The skills there are (`skills.ts`): the home's, the project's, the person's shared ones. */
  readonly skills: readonly FoundSkill[];
  /** Instructions for agents the person and the project wrote, when there are any. */
  readonly instructions?: Instructions;
  /** What code can call through the sccode command, a line each. */
  readonly library?: readonly string[];
  /** Of the outside services this project names (`.mcp.json`), in a line. */
  readonly services?: string;
  /** This session is a member's: its task came from the lead agent, which calls it `name`; who else works as it begins. */
  readonly member?: { readonly name: string; readonly others: readonly { readonly name: string; readonly task: string }[] };
  /** Where the person reads the session: the sccode window, which draws the answers (`surfaces/desktop`). */
  readonly face?: 'window';
  /** The model that answers in this session, as the record writes it: `small (model-small)`. */
  readonly speaking?: string;
  /** The models set up, which a member can be given (`member`'s `model`). */
  readonly models?: readonly { readonly name: string; readonly model: string; readonly window?: number }[];
}

interface Server {
  readonly name: string;
  readonly address: string;
  readonly system?: string;
  /** It runs Windows, and what reads a command sent there, once that is known. */
  readonly windows?: true;
  readonly shell?: string;
  readonly apart?: true;
}
/** `shell`, `user`: the account's own there, once that was read; `away`: why nothing of it could be read. */
export interface OnServer extends Server {
  readonly shell?: string;
  readonly user?: string;
  readonly away?: string;
}

export interface Layers {
  readonly seed: string;
  /** The notes as the model is given them (`known.ts`). */
  readonly notes: Notes;
  /** The notes as their files have them: what came and went is told from these. */
  readonly noted?: Notes;
  /** What sccode did as it tidied them, from a moment on: told of a line that came or went. */
  readonly tidied?: (since: string) => readonly TidyOp[];
  /** Who made the seed what it is, from a moment on, where that is kept. */
  readonly seeded?: (since: string) => string | undefined;
  readonly surroundings: Surroundings;
}
interface Notes {
  readonly person?: string;
  readonly self?: string;
  readonly project?: string;
}

/** Instructions for agents, all together, are kept within this many characters: the broadest go first, and it is said. */
export const INSTRUCTIONS_CHARACTERS = 64_000;

export interface Instructions {
  /** Broadest first: the person's own, then each folder from the repository's root down to the project; then the same for each folder beside it. */
  readonly files: readonly { readonly path: string; readonly text: string }[];
  /** Files left out because together they were too long. */
  readonly left?: readonly string[];
}

export const stripComments = (text: string): string => text.replace(/<!--[\s\S]*?-->/g, '').trim();

function day(today: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(today);
}

const NO_GIT = ' (not a git repository)';
const GIT = ', a git repository';
const BESIDE = '- Beside the project: ';
const SERVERS = '- Servers of the person\'s this session works on: ';
const SERVERS_NEAR = '- Servers of the person\'s this project works with, this session not: ';
const SERVERS_ELSE = '- Other servers of the person\'s: ';
const NAMED_ELSE = 20;
/** Windows finds a program started by its name alone only as an `.exe`; the way there (`hands/servers/way.ts`) is a `.cmd`, which a shell finds. */
const FROM_CODE_ON_WINDOWS = "from code by way of a shell (`shell=True`): started directly, `ssh` is the system's own program, which does not know these names";
const PROJECT = '# This project';
const OF_PROJECT = '- The project: ';

/** The modes as the window calls them, in its two languages: the lock's own names for them are not the person's words, and the model passes on the name it is given. */
export const MODE_NAMES: Readonly<Record<Mode, string>> = {
  careful: '默认 / Default',
  ask: '自动 / Auto',
  trust: '完全放行 / Full access',
  'read-only': '只读 / Read-only',
};

/** The project, the folders beside it, and how the person has set this session. */
function project(s: Surroundings): string {
  const at = (path: string, git: Surroundings['git']): string => `${path}${git === null ? NO_GIT : `${GIT}${git.branch === undefined ? '' : ` on branch ${git.branch}`}`}.`;
  const lines = [`${OF_PROJECT}${at(s.on === undefined ? s.project : placed(s.project, s.on.name), s.git)}`];
  if (s.on !== undefined) lines.push(...onServer(s.on));
  if (s.copy !== undefined) {
    const { of, left = [], more = 0, waiting } = s.copy;
    const lacks = [...(left.length === 0 ? [] : [`what git ignores there (${left.join(', ')}${more === 0 ? '' : `, and ${String(more)} more`})`]), ...(waiting === undefined ? [] : [`what was not committed there (${String(waiting)} ${waiting === 1 ? 'file' : 'files'})`])];
    lines.push(`- That folder is a copy of ${of} made for this session: a git worktree with a branch of its own, written like any project though it lies in sccode's home. The person and other sessions work in ${of} itself; what is done here stays here until the person brings it over.${lacks.length === 0 ? '' : ` The copy began without ${lacks.join(' and without ')}.`}`);
  }
  for (const { path, git } of s.folders ?? []) lines.push(`${BESIDE}${at(path, git)} This session works in it as in the project.${s.copy === undefined ? '' : ' It is the folder itself, not a copy.'}`);
  const named = (servers: readonly Server[]): string => servers.map(({ name, address, system, windows, shell, apart }) => `${name} (${[address, ...(system === undefined || system === '' ? [] : [system]), ...(windows === undefined || shell === undefined ? [] : [`commands read by ${shell}`]), ...(apart === undefined ? [] : ['not reachable from here: it takes a password, which no command can give'])].join(', ')})`).join('; ');
  if (s.servers !== undefined) lines.push(`${SERVERS}${named(s.servers)}. \`ssh <name> '<command>'\` runs a command there, ${process.platform === 'win32' ? FROM_CODE_ON_WINDOWS : 'also from code'}; scp, sftp and rsync take the same names. What only looks there is not asked about; an undo does not bring back what was changed there.`);
  if (s.serversNear !== undefined) lines.push(`${SERVERS_NEAR}${named(s.serversNear)}. The first command there asks them, in every mode; a yes joins this session.`);
  if (s.serversElse !== undefined) {
    const more = s.serversElse.length - NAMED_ELSE;
    lines.push(`${SERVERS_ELSE}${s.serversElse.slice(0, NAMED_ELSE).join(', ')}${more > 0 ? `, and ${String(more)} more (server.list)` : ''}. \`ssh <name> '<command>'\` reaches one too: the first command there asks them, in every mode; a yes joins this session.`);
  }
  // Of one beginning in every mode, so that a change of mode is told as one line in place of another (`linesSince`).
  const lost = '(deleting what an undo does not bring back, a force push, a dropped database, publishing)';
  const keys = 'A file that holds keys (.env, a private key) is opened only with their yes; a search passes over it.';
  const its = (mode: Mode): string => `The mode is 「${MODE_NAMES[mode]}」`;
  const more = `more of ${s.on?.name ?? ''} than the project (a service started again, sudo, containers, packages, files elsewhere)`;
  const MODES: Readonly<Record<Mode, string>> = s.on !== undefined ? {
    'read-only': `${its('read-only')}: nothing is written, and a command that would do more than look is asked about. ${keys}`,
    trust: `${its('trust')}: what would need the person's yes runs without asking them.`,
    careful: `${its('careful')}: every change, command, action on a page and address on the network waits for the person's yes, unless one of their rules answers; reading files does not, nor do commands that only look (ls, grep, git status). No rule answers for a command that cannot be taken back ${lost}. ${keys}`,
    ask: `${its('ask')}: work in the project is not asked about. sccode asks the person about a command that changes ${more}, or something beyond that server (a push), unless one of their rules answers, and each time about one that cannot be taken back ${lost}; no rule answers for that. ${keys}`,
  } : {
    'read-only': `${its('read-only')}: the project and caches are not written, and nothing is changed beyond this computer${s.lock.pages === false ? '' : '; pages can be searched for and read'}. ${keys}`,
    trust: `${its('trust')}: what would need the person's yes runs without asking them (sccode's home stays closed).`,
    careful: `${its('careful')}: every change, command, action on a page and address on the network waits for the person's yes, unless one of their rules answers; reading files does not${s.lock.confined ? ', nor do commands that only look (ls, grep, git status)' : ''}. No rule answers for a command that cannot be taken back ${lost}. ${keys}`,
    ask: `${its('ask')}: sccode asks the person about a command that changes something beyond this computer (a push, a pull request), unless one of their rules answers, and each time about one that cannot be taken back ${lost}; no rule answers for that. ${keys}`,
  };
  lines.push(`- ${MODES[s.lock.mode]}`);
  if (s.services !== undefined) lines.push(`- ${s.services}`);
  return lines.join('\n');
}

/** How such a project is named, in what is told and for whoever reads that again (`partsTold`). */
export const placed = (folder: string, server: string): string => `${folder} on the server ${server}`;
function onServer({ name, address, system, shell, user, away }: OnServer): string[] {
  const its = [address, ...(system === undefined || system === '' ? [] : [system])].join(', ');
  return [
    `- ${name} (${its}) is where the project is, and where shell, read, write, edit and the terminals work: by its paths${shell === undefined ? '' : `, commands in ${shell}`}${user === undefined ? '' : `, ~ being ${user}`}. Nothing shuts commands in there, and a command ends with the connection, one in the background too: what is to stay is started as a service of the system's own. sccode is not on that server: Python, the browser and the pictures are of this computer, where the project's files are not. localhost in the browser and in web.fetch is ${name}, so what a service serves there is opened by its own address; from Python and to Python it is this computer. From Python, \`ssh ${name} '<command>'\` runs a command there.`,
    '- An undo puts back the files that write and edit changed; what commands changed there stays as it is.',
    ...(away === undefined ? [] : [`- ${name} was not reached as this was told: ${away}. What is in the project is not known here.`]),
  ];
}

function where(s: Surroundings): string {
  const lines: string[] = [
    `- This computer: ${s.computer}; ${s.on === undefined ? `commands run in ${s.shell}` : 'the project is on a server, and commands run there'}.`,
    s.on !== undefined
      ? `- Python runs on this computer${s.lock.confined ? ', in a system sandbox: it can write in temporary folders and tool caches' : `, not sandboxed (${s.lock.why ?? 'no sandbox'})`}. writable and unconfined have no effect on commands.`
      : s.lock.confined
      ? '- Commands run in a system sandbox: they can write in the project, temporary folders and tool caches. Writing anywhere else is refused, including a program\'s own folder in the user\'s home. writable opens the folders it names, unconfined all but sccode\'s home; both ask the person.'
      : `- Commands are not sandboxed on this computer (${s.lock.why ?? 'no sandbox'}): what a command writes outside the project is not refused. writable and unconfined have no effect here, except that the person is asked.`,
    ...(s.face === 'window' && s.member === undefined
      ? ['- The person reads this session in the sccode window, where answers are drawn as Markdown: tables, task lists, alerts (> [!NOTE], > [!TIP], > [!WARNING], > [!CAUTION]), math in $…$ and $$…$$; mermaid code blocks are drawn as diagrams. A file of the project named in inline code (`src/a.ts:42`) opens at that line when clicked. A question put with ask comes up as a card, its options chosen with one key; one written in an answer is only text.',
          '- The person can open terminals in that window, numbered together with yours (terminal.open). You can read theirs, not type into them; they see yours, and take one over by typing in it.',
          '- Pages you work on in the browser (browser.* from code) are shown to the person as they change, in a window beside the conversation, once they open it. They can take control of them (to sign in, for example) and give it back; your actions on a page wait until then.']
      : []),
    '- When this conversation nears the model\'s context limit, you are asked for a handoff and the work goes on from it; the record stays whole, and recall finds what was in it.',
    `- sccode's home is ${s.home}; nothing there can be written except your skills folder.`,
  ];
  if (s.models !== undefined && s.models.length > 0) {
    lines.push(`- Models (member's model): ${s.models.map((one) => `${one.name} (${one.model}${one.window === undefined ? '' : `, ${one.window.toLocaleString('en-US')} tokens`}${s.speaking === `${one.name} (${one.model})` ? '; yours now' : ''})`).join(', ')}.`);
  }
  if (s.library !== undefined && s.library.length > 0) {
    lines.push(
      s.on === undefined
        ? "- The `sccode` command, in the shell, reaches the library: `sccode call <name> '<json arguments>'` calls one, `sccode list <name, or how it begins>` shows its arguments. Only what is printed comes back to you."
        : '- In Python, sccode.call(name, args) reaches the library, and sccode.list(name, or how it begins) shows the arguments of one. Only what is printed comes back to you.',
    );
    for (const entry of s.library) lines.push(`  - ${entry}`);
  }
  return lines.join('\n');
}

/** What differs from one session of a project to the next, a member's too: last of all, after what is the same in each. */
function now(s: Surroundings): string {
  const lines = [`- Today is ${day(s.today, s.timeZone)} (${s.timeZone}).`];
  if (s.member !== undefined) {
    lines.push(
      `- You are a member named ${s.member.name}: the lead agent gave you the task (in <lead>…</lead>). Your last answer goes to it, with the names of the files you edited. You can ask the lead too: end with the question, and its answer comes to you here, with all of this in front of you. It may also send you words while you work. ask goes to the person, who may be watching.`,
    );
    if (s.member.others.length > 0) lines.push(`- Other members at work in this project as you begin: ${s.member.others.map((one) => `${one.name} (${one.task})`).join('; ')}`);
  }
  if (s.inProject !== undefined) lines.push(`${BEGAN_WITH}${s.inProject}`);
  const instructed = instructedWords(s.instructed ?? []);
  if (instructed !== undefined) lines.push(`${INSTRUCTED}${instructed}`);
  const beside = s.folders ?? [];
  for (const { path, holds, instructed: below = [] } of beside) {
    const named = instructedWords(below, among(BESIDE_INSTRUCTED, beside.length));
    if (holds !== undefined) lines.push(`- In ${path} as work there began: ${holds}`);
    if (named !== undefined) lines.push(`${instructedIn(path)}${named}`);
  }
  return lines.join('\n');
}

const NOW = '# Now';
/** True of the moment they were said: what came and went since is not told. */
const BEGAN_WITH = '- In the project as this began: ';
const instructedIn = (place: string): string => `- Folders of ${place} with instructions for agents of their own, named here, not shown: `;
const INSTRUCTED = instructedIn('the project');
/** Such a line up to what it says was there; undefined for any other. */
const momentOf = (line: string): string | undefined => /^- (?:In .+? as (?:this|work there) began|Folders of .+? with instructions for agents of their own, named here, not shown): /.exec(line)?.[0];

/**
 * The parts a conversation opened again was told, where its record does not have them (`partsTold`): when all that
 * differs from `now` is in the last of them, that one as it stands in the text it was told. Undefined otherwise.
 */
export function asTold(told: { readonly system: string; readonly here: string }, now: readonly Section[]): Section[] | undefined {
  const at = `\n\n${told.here}`.lastIndexOf(`\n\n${NOW}\n\n`);
  const rest = now.slice(0, -1);
  if (at === -1 || told.system !== systemText(rest) || told.here.slice(0, Math.max(0, at - 2)) !== hereText(rest)) return undefined;
  return [...rest, { ...now.at(-1)!, text: told.here.slice(at) }];
}

/** One part of what the model was told after the floor, as far as it is known by now: read back from the record, some have no words any more, or only a mark of them. */
export interface ToldSection {
  /** Its heading line (`# …`). */
  readonly heading: string;
  /** The whole of it, heading included. */
  readonly text?: string;
  readonly hash?: string;
  /** Of this project or this session: told before the conversation, not in the system text. */
  readonly here?: true;
  /** For a file of instructions: the file, which holds what it says. */
  readonly file?: string;
  /** For the notes: their lines as the files have them, each with what it is about; and when they were read. The text is empty with none. */
  readonly lines?: readonly { readonly about: string; readonly line: string }[];
  readonly at?: string;
}
/** The same as it is now. */
export interface Section extends ToldSection {
  readonly text: string;
  /** For a list: what is different in it from an earlier telling of it, instead of the whole; undefined, nothing. */
  readonly since?: (before: ToldSection, mine: readonly string[]) => string | undefined;
  /** For the seed: who changed it since it was told. */
  readonly whose?: (before: ToldSection) => string | undefined;
}

const ABOUT = { person: 'About the person', self: 'About how you work together', project: 'About this project' } as const;

/** What the model is told after the floor, part by part, each only when it has something in it: first what holds in every session, then what is of this project and this session. */
export function sectionsOf(layers: Layers): Section[] {
  const { surroundings: s, notes, noted = notes } = layers;
  const sections: Section[] = [];
  const add = (heading: string, body: string, more: Omit<Section, 'heading' | 'text'> = {}): void => {
    sections.push({ heading, text: `${heading}\n\n${body}`, ...more });
  };
  const facts = (heading: string, body: string, here?: true): void => add(heading, body, { ...(here === undefined ? {} : { here }), since: (before) => linesSince(before.text ?? '', body) });
  const known = (heading: string, about: readonly (readonly ['person' | 'self' | 'project', string])[], here?: true): void => {
    const bodies = about.flatMap(([key, title]) => ((body) => (body === '' ? [] : [here === true ? body : `## ${title}\n\n${body}`]))(stripComments(notes[key] ?? '')));
    const lines = about.flatMap(([key, title]) => stripComments(noted[key] ?? '').split('\n').filter((line) => line.trim() !== '').map((line) => ({ about: title, line })));
    const since = (before: ToldSection, mine: readonly string[]): string | undefined => cameAndWent(before.lines ?? [], lines, mine, () => layers.tidied?.(before.at ?? '') ?? []);
    sections.push({ heading, text: bodies.length === 0 ? '' : `${heading}\n\n${bodies.join('\n\n')}`, ...(here === undefined ? {} : { here }), lines, at: s.today.toISOString(), since });
  };
  // Of its own: a list that may be long is not told again whole because a mode or a day changed, nor for one skill.
  const skills = (heading: string, body: string, here?: true): void => add(heading, body, { ...(here === undefined ? {} : { here }), since: (before) => skillsChanged(before.text ?? '', `${heading}\n\n${body}`) });

  const seed = stripComments(layers.seed);
  if (seed !== '') add('# How you work (your seed, adjusted over time to this person)', seed, { at: s.today.toISOString(), whose: (before) => layers.seeded?.(before.at ?? '') });
  known('# What you know', [['person', ABOUT.person], ['self', ABOUT.self]]);
  facts('# Where you are', where(s));
  const own = join(s.home, 'skills');
  skills('# Skills', skillsText(own, s.skills.filter((one) => one.place !== 'project' && one.project === undefined)));

  const instructions = s.instructions;
  if (instructions !== undefined) {
    if (instructions.left !== undefined) add('# Instructions for agents', `Left out, the instructions together being longer than ${String(INSTRUCTIONS_CHARACTERS)} characters: ${instructions.left.join(', ')}`, { here: true });
    for (const file of instructions.files) add(`# Instructions for agents (${file.path})`, file.text, { here: true, file: file.path });
  }
  known('# What you know about this project', [['project', ABOUT.project]], true);
  const its = s.skills.filter(ofProject);
  if (skillsText(own, its, true) !== '') skills('# Skills of this project', skillsText(own, its, true), true);
  facts(PROJECT, project(s), true);
  facts(NOW, now(s), true);
  return sections;
}

const joined = (texts: readonly string[]): string => texts.filter((text) => text !== '').join('\n\n');
/** The system text: the floor, then what holds in every session. */
export const systemText = (sections: readonly Section[]): string => joined([FLOOR, ...sections.filter((one) => one.here !== true).map((one) => one.text)]);
/** What is told of this project and this session, before the conversation. */
export const hereText = (sections: readonly Section[]): string => joined(sections.filter((one) => one.here === true).map((one) => one.text));

const markOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);
/** What the record keeps of a part to tell what is different in it later, which `like` is told by: the notes' lines, a mark where all of it is told again or only its file is named, else its words. */
function keptOf(part: ToldSection, like: Section): Pick<ShownPart, 'notes' | 'hash' | 'text'> {
  if (like.lines !== undefined) {
    const notes: Record<string, string[]> = {};
    for (const { about, line } of part.lines ?? []) (notes[about] ??= []).push(line);
    return { notes };
  }
  return like.file === undefined && like.whose === undefined ? { text: part.text ?? '' } : { hash: part.hash ?? markOf(part.text ?? '') };
}
const alike = (was: ToldSection, now: Section): boolean => JSON.stringify(keptOf(was, now)) === JSON.stringify(keptOf(now, now));

/** What both texts are made of, for the record to have with them. */
export const partsShown = (sections: readonly Section[]): ShownPart[] =>
  sections.map((part) => ({ heading: part.heading, ...(part.here === undefined ? {} : { here: part.here }), chars: part.text.length, ...(part.file === undefined ? {} : { file: part.file }), ...(part.lines === undefined ? {} : keptOf(part, part)) }));
/** The parts that are different since, as the record keeps them. */
export function partsSince(before: readonly ToldSection[], now: readonly Section[]): ShownPart[] {
  const had = new Map(before.map((part) => [part.heading, part]));
  const there = new Set(now.map((part) => part.heading));
  const changed = now.filter((part) => ((was) => was === undefined || !alike(was, part))(had.get(part.heading)));
  return [
    ...changed.map((part): ShownPart => ({ heading: part.heading, ...(part.here === undefined ? {} : { here: part.here }), ...(part.file === undefined ? {} : { file: part.file }), ...keptOf(part, part) })),
    ...before.filter((part) => !there.has(part.heading)).map((part): ShownPart => ({ heading: part.heading, gone: true })),
  ];
}
/**
 * The parts a conversation was told by now, from its record, for one opened again to go on from. Undefined where the
 * record does not have them, or where little of it holds here: told another floor than this version's, or of another
 * project (gone on from in the project itself, its copy taken away).
 */
export function partsTold(told: Told | undefined, project: string): ToldSection[] | undefined {
  if (told?.begins !== FLOOR) return undefined;
  const its = told.parts.find((part) => part.heading === PROJECT)?.text;
  if (![NO_GIT, GIT].some((git) => its?.startsWith(`${PROJECT}\n\n${OF_PROJECT}${project}${git}`))) return undefined;
  return told.parts.map(({ notes, ...part }) => ({ ...part, ...(notes === undefined ? {} : { lines: Object.entries(notes).flatMap(([about, lines]) => lines.map((line) => ({ about, line }))) }) }));
}

/**
 * The lines of a part that are new or changed, and those gone with none in their place (one that begins with the same
 * words): the day, the mode or the branch is told in its own line, not with the whole library again. Undefined when
 * nothing differs.
 */
function linesSince(before: string, now: string): string | undefined {
  const [had, has] = [before.split('\n').slice(2), now.split('\n')];
  const told = new Set([BEGAN_WITH, INSTRUCTED, ...had.map(momentOf)]);
  const was = had.filter((line) => momentOf(line) === undefined);
  // Of a folder beside the project, once: with the folder.
  const is = has.filter((line) => ((moment) => moment === undefined || !told.has(moment))(momentOf(line)));
  // Of such a folder, the whole of its path: several begin alike.
  const about = (line: string): string => (line.startsWith(BESIDE) ? line.slice(0, Math.max(line.lastIndexOf(GIT), line.lastIndexOf(NO_GIT))) : line.trim().split(/\s+/, 3).join(' '));
  const came = is.filter((line) => !was.includes(line));
  // The last of the other servers is not gone when the session is joined to it: the line that came says where it is now.
  const moved = (line: string): boolean => line.startsWith(SERVERS_ELSE) && came.some((one) => one.startsWith(SERVERS) || one.startsWith(SERVERS_NEAR));
  const went = was.filter((line) => !is.includes(line) && !moved(line) && !came.some((one) => about(one) === about(line)));
  const parts = [...(came.length === 0 ? [] : [came.join('\n')]), ...(went.length === 0 ? [] : [`No longer so:\n${went.join('\n')}`])];
  return parts.length === 0 ? undefined : parts.join('\n\n');
}

/**
 * The notes that came and that went, under what each is about and whose doing it was, where that is known; undefined
 * when none did. Told from the lines as the files have them: a file under a note that changed meanwhile, or which notes
 * fit, is no change of the notes. `mine`: lines the model kept itself since, each maybe in place of an older one.
 */
function cameAndWent(before: NonNullable<Section['lines']>, after: NonNullable<Section['lines']>, mine: readonly string[], tidied: () => readonly TidyOp[]): string | undefined {
  const without = (from: typeof before, other: typeof before): typeof before => {
    const there = new Set(other.map((one) => `${one.about}\0${one.line}`));
    return from.filter((one) => !there.has(`${one.about}\0${one.line}`));
  };
  const said = mine.map((line) => readNote(line)?.text ?? line);
  const came = without(after, before).filter((one) => !mine.includes(one.line));
  const went = without(before, after).filter((one) => !said.some((text) => sameSentence(text, readNote(one.line)?.text ?? one.line)));
  if (came.length === 0 && went.length === 0) return undefined;
  const ops = tidied();
  const groups = new Map<string, string[]>();
  for (const [lines, whose] of [[came, cameBy], [went, wentBy]] as const) {
    for (const { about, line } of lines) {
      const head = `${about}, ${whose(line, about, ops)}`;
      groups.set(head, [...(groups.get(head) ?? []), line]);
    }
  }
  return [...groups].map(([head, lines]) => `${head}:\n${lines.join('\n')}`).join('\n\n');
}
/** Whether a file of notes, by its path in their folder, is the one about this. */
const isAbout = (file: string, about: string): boolean => (file === 'person.md' ? about === ABOUT.person : file === 'self.md' ? about === ABOUT.self : about === ABOUT.project);
function cameBy(line: string, about: string, ops: readonly TidyOp[]): string {
  if (ops.some((op) => op.op === 'move' && op.line === line && isAbout(op.to, about))) return 'moved here by sccode, tidying the notes';
  const by = readNote(line)?.by;
  return by === 'review' ? 'kept by sccode, looking back over a session' : by === 'person' ? 'written by the person' : 'new';
}
function wentBy(line: string, about: string, ops: readonly TidyOp[]): string {
  const op = ops.find((one) => (one.op === 'move' ? one.line === line && isAbout(one.from, about) : isAbout(one.file, about) && (one.op === 'merge' ? one.drop.includes(line) : one.line === line)));
  if (op === undefined) return 'no longer there';
  return op.op === 'move' ? 'moved to other notes by sccode, tidying the notes' : `let go by sccode, tidying the notes${op.op === 'merge' ? ' (another says the same)' : ''}`;
}

/**
 * What changed in what the model was told since a stretch began, said after the conversation instead:
 * each section that changed, whole, as it is now; of a list (the notes, the skills) only what is different; a
 * file of instructions only named, since the file holds it; a section gone, named. Sections whose heading is in `own`
 * changed by the model's own doing and are not said, nor are the notes it kept (`noted`, their lines). Undefined when nothing is to
 * be said.
 */
export function changedSections(before: readonly ToldSection[], after: readonly Section[], own: readonly string[] = [], noted: readonly string[] = []): string | undefined {
  const said: string[] = [];
  const mine = (heading: string): boolean => own.some((start) => heading.startsWith(start));
  for (const section of after) {
    if (mine(section.heading)) continue;
    const was = before.find((one) => one.heading === section.heading);
    if (was !== undefined && (was.text === undefined ? alike(was, section) : was.text === section.text)) continue;
    if (section.file !== undefined) said.push(`${section.heading}: ${was === undefined ? 'new' : 'changed'}; the file holds what it says now.`);
    else if (was !== undefined && section.since !== undefined) {
      const different = section.since(was, noted);
      if (different !== undefined) said.push(`${section.heading}, what is different:\n\n${different}`);
    }
    else {
      const whose = was === undefined ? undefined : section.whose?.(was);
      said.push(whose === undefined ? section.text : `${section.heading}, ${whose}:${section.text.slice(section.heading.length)}`);
    }
  }
  for (const section of before) {
    if (!mine(section.heading) && !after.some((one) => one.heading === section.heading)) said.push(`${section.heading}: no longer there.`);
  }
  if (said.length === 0) return undefined;
  return `Since this part of the conversation began, some of what you were told at its start has changed. As it is now:\n\n${said.join('\n\n')}`;
}

/** The file that holds what the agent knows about a project, also when asked from a copy of it: `notes/projects/<name>-<hash8>.md`. */
export function projectNotesFile(home: Home, folder: string): string {
  const project = copyAt(home, folder)?.of ?? folder;
  return join(home.notes, 'projects', `${basename(project)}-${createHash('sha256').update(project).digest('hex').slice(0, 8)}.md`);
}

const readIfThere = (path: string): string | undefined => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);
/** A file a person wrote with a program of theirs, in whatever encoding that uses: as the hands and the window read it. */
function writtenIn(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  const bytes = readFileSync(path);
  return textIn(bytes)?.text ?? bytes.toString('utf8');
}

/** The branch of the git repository that holds `project`, read from `.git/HEAD`; `null` when there is none. */
export function gitOf(project: string): { branch?: string } | null {
  for (let at = project; ; at = dirname(at)) {
    const dotGit = join(at, '.git');
    if (existsSync(dotGit)) {
      let head: string | undefined;
      try {
        // A worktree or submodule has a file pointing at its git folder.
        const gitDir = statSync(dotGit).isFile() ? readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/m)?.[1]?.trim() : dotGit;
        head = gitDir === undefined ? undefined : readIfThere(join(isAbsolute(gitDir) ? gitDir : join(at, gitDir), 'HEAD'));
      } catch {
        head = undefined;
      }
      const branch = head?.match(/^ref: refs\/heads\/(.+)$/m)?.[1]?.trim();
      return branch === undefined ? {} : { branch };
    }
    if (dirname(at) === at) return null;
  }
}

/** The folders from the root of the repository the project is in (the project itself when in none) down to it. */
export function foldersTo(project: string): string[] {
  // What stands here for a folder on a server is in no repository of this computer.
  if (thereIn(project) !== undefined) return [project];
  const chain: string[] = [];
  for (let at = project; ; at = dirname(at)) {
    chain.unshift(at);
    if (existsSync(join(at, '.git'))) return chain;
    if (dirname(at) === at) return [project];
  }
}

/**
 * Instructions for agents, as other agents read them too, so what a person wrote for them applies here: their own
 * (`~/.agents/AGENTS.md`, when `user` is given), then in each folder from the repository's root down to the project
 * the first of `AGENTS.md` and `CLAUDE.md`; so too for each of the `folders` worked in beside it. Those of folders below
 * these are only named (`instructed.ts`). Too long together: those of the folders beside it are left out first, then the
 * broadest; one file alone too long is cut, saying where the rest is. A file they take in (`@docs/rules.md`) stands before
 * the one that names it, and is left out before any that is there by its own name.
 */
export function instructionsFor(project: string, user?: string, folders: readonly string[] = []): Instructions | undefined {
  const named = (folder: string): string[] =>
    foldersTo(folder).flatMap((at) => {
      const name = INSTRUCTION_NAMES.find((candidate) => existsSync(join(at, candidate)));
      return name === undefined ? [] : [join(at, name)];
    });
  const taken = new Set<string>();
  const byOthers = new Set<string>();
  const read = (paths: readonly string[], within?: string): { path: string; text: string }[] =>
    paths.flatMap((path) => {
      if (taken.has(path)) return [];
      taken.add(path);
      const text = writtenIn(path)?.trim();
      if (text === undefined || text === '') return [];
      const root = within ?? real(foldersTo(dirname(path))[0]!);
      if (within !== undefined && !ofProject.includes(path)) byOthers.add(path);
      return [...read(namedIn(text, path, root), root), { path, text }];
    });
  const ofProject = [...theirs(user), ...named(project)];
  const own = read(ofProject);
  // Folders of one repository share what is above them.
  const beside = read([...new Set(folders.flatMap(named))].filter((path) => !ofProject.includes(path)));
  return within(own, beside, byOthers);
}
/**
 * The files such a file takes in: named alone on a line, `@docs/rules.md`, from its own folder. Only text inside the same
 * project: what a repository says is not to bring in a file of the person's from elsewhere.
 */
function namedIn(text: string, path: string, root: string): string[] {
  const code = /^ {0,3}(```|~~~)[^]*?^ {0,3}\1/gm;
  return [...text.replace(code, '').matchAll(/^[ \t]*(?:[-*][ \t]+)?@([^\s@]+\.(?:md|mdc|txt))[ \t\r]*$/gm)].flatMap(([, name]) => {
    const file = resolve(dirname(path), name!);
    const inside = relative(root, real(file));
    return inside === '' || inside.startsWith('..') || isAbsolute(inside) || !existsSync(file) || !statSync(file).isFile() ? [] : [file];
  });
}
/** The person's own. */
const theirs = (user: string | undefined): string[] => (user !== undefined && existsSync(join(user, '.agents', 'AGENTS.md')) ? [join(user, '.agents', 'AGENTS.md')] : []);
/** The person's own, then those a project on a server has, as they were read there. */
export const instructionsThere = (user: string | undefined, its: readonly { readonly path: string; readonly text: string }[]): Instructions | undefined =>
  within([...theirs(user).flatMap((path) => ((text) => (text === undefined || text === '' ? [] : [{ path, text }]))(writtenIn(path)?.trim())), ...its], []);
function within(own: { path: string; text: string }[], beside: { path: string; text: string }[], byOthers: ReadonlySet<string> = new Set()): Instructions | undefined {
  const left: string[] = [];
  let total = [...own, ...beside].reduce((sum, file) => sum + file.text.length, 0);
  while (own.length + beside.length > 1 && total > INSTRUCTIONS_CHARACTERS) {
    const from = beside.length > 0 ? beside : own;
    const [gone] = from.splice(Math.max(0, from.findIndex(({ path }) => byOthers.has(path))), 1) as [{ path: string; text: string }];
    left.push(gone.path);
    total -= gone.text.length;
  }
  const files = [...own, ...beside];
  if (files.length === 0) return undefined;
  const last = files[0]!;
  if (last.text.length > INSTRUCTIONS_CHARACTERS) {
    files[0] = { path: last.path, text: `${last.text.slice(0, INSTRUCTIONS_CHARACTERS)}\n\n[… ${String(last.text.length - INSTRUCTIONS_CHARACTERS)} more characters; the whole file is ${last.path}]` };
  }
  return { files, ...(left.length === 0 ? {} : { left }) };
}

/** What is in a folder is said within this many characters; of a folder in it with more entries than this, how many. */
const IN_FOLDER_CHARACTERS = 1_200;
const IN_FOLDER_NAMED = 8;
/** The same for the folders beside the project all together, and for the instructions named in them. */
const BESIDE_CHARACTERS = 900;
const BESIDE_INSTRUCTED = 600;
/** What each of so many has of it: a third at least. */
const among = (characters: number, many: number): number => Math.floor(characters / Math.min(3, Math.max(1, many)));
/** What is in one of so many folders beside the project. */
export const besideHolds = (folder: string, many: number): string | undefined => inFolder(folder, among(BESIDE_CHARACTERS, many));

/**
 * What is in a folder, in one line: `package.json, src/ (server.js, store/), test/ (31 entries)`. So the model sees what
 * a small project is made of, or which parts a large one has, without spending a step on it. Undefined when it cannot
 * be read. Hidden folders and `node_modules` are only named; the repository's own `.git` is left out. In less room than
 * a project has, so is one that does not fit with what it holds.
 */
export function inFolder(folder: string, characters = IN_FOLDER_CHARACTERS): string | undefined {
  const entries = (path: string): Entry[] | undefined => {
    try {
      return readdirSync(path, { withFileTypes: true }).map((entry) => ({ name: entry.name, dir: entry.isDirectory() }));
    } catch {
      return undefined;
    }
  };
  return holds(entries(folder), (name) => entries(join(folder, name)), characters);
}
export interface Entry {
  readonly name: string;
  readonly dir: boolean;
}
/** Whether what is in a folder of the project is said with it. */
export const isLookedIn = ({ name, dir }: Entry): boolean => dir && !name.startsWith('.') && name !== 'node_modules';
/** The same out of what is in it, wherever it lies; `inside`: what is in a folder of it, undefined when that cannot be read. */
export function holds(its: readonly Entry[] | undefined, inside: (name: string) => readonly Entry[] | undefined, characters = IN_FOLDER_CHARACTERS): string | undefined {
  // A name with a line break in it would read as a line of its own.
  const named = (entries: readonly Entry[]): { name: string; entry: Entry }[] =>
    entries
      .filter(({ name }) => name !== '.git' && name !== '.DS_Store' && !/[\p{Cc}\u2028\u2029]/u.test(name))
      .map((entry) => ({ name: entry.dir ? `${entry.name}/` : entry.name, entry }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
  if (its === undefined) return undefined;
  const all = named(its);
  if (all.length === 0) return 'nothing.';
  const said: string[] = [];
  let length = 0;
  for (const { name, entry } of all) {
    // One that cannot be read is only named.
    const within = isLookedIn(entry) ? inside(entry.name) : undefined;
    const has = within === undefined ? undefined : named(within);
    const whole = `${name}${has === undefined ? '' : has.length === 0 ? ' (empty)' : has.length > IN_FOLDER_NAMED ? ` (${String(has.length)} entries)` : ` (${has.map((one) => one.name).join(', ')})`}`;
    const next = characters < IN_FOLDER_CHARACTERS && length + whole.length > characters ? name : whole;
    if (length + next.length > characters) break;
    said.push(next);
    length += next.length + 2;
  }
  const more = all.length - said.length;
  return `${said.join(', ')}${more === 0 ? '' : `, and ${String(more)} more`}.`;
}

/** What a system says of itself; `file`: where macOS keeps its version. */
interface SystemSays {
  readonly platform: string;
  readonly release: string;
  readonly version: string;
  readonly arch: string;
  readonly file: string | undefined;
}

const systemSays = (): SystemSays => ({ platform: process.platform, release: release(), version: version(), arch: arch(), file: process.platform === 'darwin' ? readIfThere('/System/Library/CoreServices/SystemVersion.plist') : undefined });

/** This computer, as said to the model: the version its system goes by, which on macOS and Windows is not the kernel's. */
export function computerName(says: SystemSays = systemSays()): string {
  const macOS = /<key>ProductVersion<\/key>\s*<string>([^<]+)<\/string>/.exec(says.file ?? '')?.[1];
  const name = says.platform === 'darwin' ? (macOS === undefined ? `Darwin ${says.release}` : `macOS ${macOS}`) : says.platform === 'win32' ? (says.version.startsWith('Windows') ? says.version : `Windows ${says.release}`) : `${says.platform === 'linux' ? 'Linux' : says.platform} ${says.release}`;
  return `${name} (${says.arch})`;
}

/** The files of notes a session in `project` is told of, each as it is and as the model is given it (`known.ts`). */
export function notesOf(home: Home, project: string): { readonly key: keyof Notes; readonly file: NotesFile; readonly shown: string }[] {
  const files = ([['person', join(home.notes, 'person.md')], ['self', join(home.notes, 'self.md')], ['project', projectNotesFile(home, project)]] as const).flatMap(([key, path]) => {
    const text = readIfThere(path);
    return text === undefined ? [] : [{ key, file: { path, text, ...(key === 'project' ? { base: thereIn(project) === undefined ? project : null } : {}) } satisfies NotesFile }];
  });
  const shown = notesShown(files.map(({ file }) => file));
  return files.map((one, at) => ({ ...one, shown: shown[at]! }));
}

/** Who made the seed what it is now, by the last line about it in `growth.jsonl` since then. */
function seededBy(home: Home, since: string): string | undefined {
  const hash = seedHash(readIfThere(home.seed) ?? '');
  const line = readGrowth(home).findLast((one) => 'hash' in one && one.hash === hash && one.at >= since);
  if (line?.kind === 'trial') return `changed by ${line.by === 'program' ? 'sccode from the notes' : 'you in a conversation'}, on trial`;
  if (line?.kind === 'verdict' && line.to === 'back') return `the one before, ${line.by === 'person' ? 'put back by the person' : 'back by itself: more went badly on trial'}`;
  if ((line?.kind === 'verdict' || line?.kind === 'seed') && line.found !== undefined) return foundWords(line.found);
  return (line?.kind === 'verdict' && line.to === 'person') || (line?.kind === 'seed' && line.by === 'person') ? 'changed by the person' : undefined;
}

/** What was read of a project on a server, where it lies: its folder there, and the rest by the paths there. */
export interface Elsewhere {
  readonly folder: string;
  readonly git: Surroundings['git'];
  readonly instructions: readonly { readonly path: string; readonly text: string }[];
}
/** Every path a project goes by: its own, those it had before, the folder it is a copy of with those above it; on a server, its folder there. */
export function pathsOf(home: Home, project: string, there?: string): string[] {
  const of = copyAt(home, project)?.of;
  return [...foldersTo(project), ...formerly(home, project), ...(of === undefined ? [] : [...foldersTo(of), ...formerly(home, of)]), ...(there === undefined ? [] : [there])];
}
/** The layers for a session, read from the home and this computer; what is of the project itself from where it lies (`far`). */
export function layersFor(home: Home, surroundings: Omit<Surroundings, 'skills' | 'git' | 'instructions'>, user?: string, far?: Elsewhere): Layers {
  const { project } = surroundings;
  const instructions = far === undefined ? instructionsFor(project, user, surroundings.folders?.map((one) => one.path)) : instructionsThere(user, far.instructions);
  const files = notesOf(home, project);
  const notes: Notes = Object.fromEntries(files.map(({ key, shown }) => [key, shown]));
  const noted: Notes = Object.fromEntries(files.map(({ key, file }) => [key, file.text]));
  return {
    seed: readIfThere(home.seed) ?? '',
    notes,
    noted,
    tidied: (since) => tidiedSince(home, since),
    seeded: (since) => seededBy(home, since),
    surroundings: {
      ...surroundings,
      ...(far === undefined ? {} : { project: far.folder }),
      git: far === undefined ? gitOf(project) : far.git,
      skills: findSkills({ home, folders: far === undefined ? foldersTo(project) : [], project: pathsOf(home, project, far?.folder), user }),
      ...(instructions === undefined ? {} : { instructions }),
    },
  };
}
