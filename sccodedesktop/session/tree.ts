/**
 * What grew here, as one tree: the notes, the lines of the standing instructions, the skills written here, and the
 * schedules that came of an offer. Each stands where it always stood (`notes/`, `seed.md`, `skills/`,
 * `schedules.json`); the tree is read from there, from the history and from `growth.jsonl`, and nothing of it is kept.
 *
 * How a branch stands is read from facts and never from what a model says of it: earlier tasks done again with exactly
 * this version, or the person's turns it was used in. Without either it is in use all the same, and not proved yet.
 * Each can be cut and put back, by the ways there were: a note goes among those let go, a line out of the seed, a skill
 * is turned off, a schedule pauses.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';

import { readNote, type Note } from '@sccode/home/format';
import { addSchedule, changeSchedule, growthNow, keepGrowth, readGrowth, readRuns, readSchedules, setSkill, type AsideLine, type CutLine, type FoundLine, type GrowthLine, type History, type Home, type OfferLine, type Schedule, type TrialLine, type VerdictLine } from '@sccode/home/store';

import { agentsOwn, putBack, putBackVersion, turnIn } from './aside.ts';
import { dayIn } from './clock.ts';
import { known, nowAt } from './foldersknown.ts';
import { turnWords } from './grown.ts';
import { openNotebook, type NoteAbout } from './notebook.ts';
import { aboutOf, asItStood, lineMark, RETIRED } from './notes.ts';
import { proofBy, proofOf, type ProofOf } from './proof.ts';
import { projectNotesFile } from './prompt.ts';
import type { FoundView, LimbCut, LimbDetail, LimbKind, LimbProof, LimbSource, LimbState, LimbView, RunCount } from './requests/learning.ts';
import type { SkillBook } from './skillbook.ts';
import { letGoByTidying } from './tidy.ts';
import { taskName } from './titles.ts';
import { changeLine, rowsIn, seedNow, takeBackTrial, trialNow } from './trial.ts';
import { lastTurnIn, personTurns, readTurns, skillsWritten, turnOf } from './turns.ts';

export interface TreeSetup {
  readonly home: Home;
  readonly history: History;
  readonly book: SkillBook;
  readonly now: () => Date;
  readonly zone: string;
  /** A session's name, while it is there. */
  readonly titleOf: (session: string) => string | undefined;
  readonly proof?: ProofOf;
}

/** One branch: how it is shown, and what can be done with it. */
export interface Branch {
  readonly view: LimbView;
  readonly more: () => Omit<LimbDetail, 'id'>;
  /** The turn it was made in, or began with. */
  readonly made?: { readonly session: string; readonly turn: number };
  readonly cut?: () => Promise<void>;
  readonly back?: () => Promise<void>;
}

const LONGEST = 400;
const plain = (text: string): string => ((words) => (words.length > LONGEST ? `${words.slice(0, LONGEST - 1)}…` : words))(text.replace(/\s+/g, ' ').replace(/^ ?[-*] /, '').trim());

/** What each line was called by first, whatever its words became: by the digest of what it says now. */
function firstMarks(lines: readonly GrowthLine[], of: CutLine['of']): (line: string) => string {
  const first = new Map<string, string>();
  for (const line of lines) if (line.kind === 'reworded' && line.of === of) first.set(line.now, first.get(line.was) ?? line.was);
  return (line) => ((mark) => first.get(mark) ?? mark)(lineMark(line));
}
/** When each line was last given other words. */
const rewordedAt = (lines: readonly GrowthLine[], of: CutLine['of']): ReadonlyMap<string, string> => new Map(lines.flatMap((line) => (line.kind === 'reworded' && line.of === of ? [[line.now, line.at] as const] : [])));
/** What was taken out and is not back, the last time it was. */
function cutLines(lines: readonly GrowthLine[], of: CutLine['of']): Map<string, CutLine> {
  const out = new Map<string, CutLine>();
  for (const line of lines) {
    if (line.kind === 'cut' && line.of === of) out.set(line.line.trim(), line);
    else if (line.kind === 'cut-back' && line.of === of) out.delete(line.line.trim());
  }
  return out;
}

/** A turn's words, with where they were said. */
function said(setup: TreeSetup, session: string, turn: number): LimbSource {
  const [its] = turnWords(setup.home, session, turn);
  const [at, title] = [turnOf(setup.home, session, turn)?.at, setup.titleOf(session)];
  return { words: its?.text ?? title ?? '', session, turn, ...(at === undefined || at === '' ? {} : { at }), ...(title === undefined ? {} : { title }) };
}

/** The middle one of several runs of a task, by its steps. */
const middle = (runs: readonly RunCount[]): number => runs.map((run) => run.steps).sort((a, b) => a - b)[Math.floor(runs.length / 2)] ?? 0;
/** How a branch did, in the few numbers a row has room for. */
function wentOf(proof: LimbProof | undefined): Pick<LimbView, 'went'> {
  if (proof === undefined) return {};
  if (proof.how === 'work') return { went: { how: 'work', turns: proof.turns, bad: proof.bad } };
  const about = proof.tasks.filter((task) => task.other !== true);
  const steps = (side: 'without' | 'with'): number => about.reduce((all, task) => all + middle(task[side]), 0);
  return { went: { how: 'redone', came: proof.came, before: steps('without'), after: steps('with') } };
}
/** The harm a skill was set aside for. */
function harmed({ used, against, why }: Pick<AsideLine, 'used' | 'against' | 'why'>): Pick<LimbCut, 'code' | 'turns' | 'bad' | 'why'> {
  if (why === 'redone') return { code: 'redone' };
  const said = against?.findLast((turn) => turn.said !== undefined)?.said;
  return why === 'broke' ? { code: 'broke', turns: against?.length ?? 0, ...(said === undefined ? {} : { why: said }) } : { code: 'worse', turns: used.turns, bad: used.bad };
}

/** The projects the home knows, by the file of notes each has. */
function projectsByNotes(home: Home): Map<string, string> {
  const all = new Set([...personTurns(home).map((turn) => turn.project), ...readSchedules(home).map((one) => one.project), ...Object.keys(known(home))]);
  return new Map([...all].filter((one) => one !== '').map((project) => [projectNotesFile(home, project), project]));
}

const rowsOf = (file: string): string[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((row) => row.trim() !== '' && !row.startsWith('#')) : []);

/** More changes of the notes than a home comes to have. */
const EVERY = 100_000;
/** Where a note let go stood, its file by its path in the notes folder; when it went, and why. */
interface Stood {
  readonly file: string;
  readonly at: string;
  readonly why?: string;
}
/**
 * The same for those no line of `growth.jsonl` tells of, each as it stood: what tidying did is in its own log, and what
 * was let go before such a line was kept is in the change of the history that took it out.
 */
async function stoodIn({ home, history }: TreeSetup, lines: readonly GrowthLine[]): Promise<ReadonlyMap<string, Stood>> {
  const told = new Set([...cutLines(lines, 'note').keys()].map(asItStood));
  const left = new Set(rowsOf(join(home.notes, RETIRED)).map(asItStood).filter((line) => !told.has(line)));
  const found = new Map<string, Stood>();
  if (left.size === 0) return found;
  for (const [line, its] of letGoByTidying(home)) if (left.delete(line)) found.set(line, its);
  if (left.size === 0) return found;
  for (const { at, files } of await history.changes(EVERY, 'notes')) {
    for (const { path, lines: changed } of files) {
      if (path === `notes/${RETIRED}`) continue;
      for (const { kind, text } of changed) {
        const line = kind === 'del' ? asItStood(text) : '';
        if (left.delete(line)) found.set(line, { file: path.slice('notes/'.length), at: new Date(at).toISOString() });
      }
    }
  }
  return found;
}

function notes(setup: TreeSetup, lines: readonly GrowthLine[], stood: ReadonlyMap<string, Stood>): Branch[] {
  const { home, history, now, zone } = setup;
  const folder = join(home.notes, 'projects');
  const files = [join(home.notes, 'person.md'), join(home.notes, 'self.md'), ...(existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.md')).sort().map((name) => join(folder, name)) : [])];
  const projects = projectsByNotes(home);
  const projectOf = new Map(personTurns(home).map((turn) => [turn.session, turn.project]));
  const [first, changedAt, cut] = [firstMarks(lines, 'note'), rewordedAt(lines, 'note'), cutLines(lines, 'note')];
  const notebook = openNotebook(home, history, now);
  const today = (): string => dayIn(now(), zone);
  const whose = ({ by }: Pick<Note, 'by'>): LimbView['by'] => (by === 'person' ? 'person' : by === 'review' ? 'app' : 'agent');
  const branch = (line: string, state: LimbState, project: string | undefined): Pick<Branch, 'view' | 'more' | 'made'> & { readonly from: () => readonly LimbSource[] } => {
    const note = readNote(line);
    const from = (): readonly LimbSource[] =>
      note === undefined
        ? []
        : [
            ...(note.session === undefined || note.quote === undefined ? [] : [{ ...said(setup, note.session, note.turn ?? 0), words: note.quote }]),
            ...(note.again === undefined ? [] : [said(setup, note.again.session, note.again.turn)]),
            ...(note.files ?? []).map((file) => ({ words: file.path, ...(note.session === undefined ? {} : { session: note.session }) })),
          ];
    const at = (note?.session === undefined ? undefined : turnOf(home, note.session, note.turn ?? 0)?.at) ?? note?.date ?? '';
    return {
      view: { id: `note:${first(line)}`, kind: 'note', name: plain(note?.text ?? line), state, at, changed: changedAt.get(lineMark(line)) ?? at, by: note === undefined ? 'person' : whose(note), ...(project === undefined ? {} : { project }) },
      more: () => ({ from: from() }),
      from,
      ...(note?.session === undefined || note.turn === undefined ? {} : { made: { session: note.session, turn: note.turn } }),
    };
  };

  // A file whose project no session is of any more still says its name.
  const nameIn = (file: string): string => basename(file, '.md').replace(/-[0-9a-f]{8}$/, '');
  const standing = files.flatMap((file) =>
    rowsOf(file).map((row): Branch => {
      const { about } = aboutOf(home, file, undefined);
      const project = about === 'project' ? (projects.get(file) ?? nameIn(file)) : undefined;
      const its = branch(row, 'on', project);
      const more = (): Omit<LimbDetail, 'id'> => ({ from: its.from(), path: file });
      return about === 'project' && !projects.has(file) ? { ...its, more } : { ...its, more, cut: () => notebook.takeOut(about, project, row.trimEnd(), today()) };
    }),
  );
  const there = new Set(standing.map((one) => one.view.id));
  /** Those let go: what the file says of each, and what is kept of how it went. */
  const gone = new Map<string, { readonly cut?: CutLine; readonly note?: Note }>();
  for (const row of rowsOf(join(home.notes, RETIRED))) gone.set(asItStood(row), { note: readNote(row)! });
  for (const [line, one] of cut) gone.set(asItStood(line), { ...gone.get(asItStood(line)), cut: one });
  const out = [...gone].flatMap(([line, { cut: how, note }]): Branch[] => {
    if (there.has(`note:${first(line)}`)) return [];
    const was = stood.get(line);
    const file = was === undefined ? undefined : join(home.notes, ...was.file.split('/'));
    // What rests on files is of the project it was said in. Of any other whose place is not known none is guessed: told
    // in every project, a note of one of them would mislead all the others.
    const about: NoteAbout | undefined = how?.about ?? (file !== undefined ? aboutOf(home, file, undefined).about : readNote(line)?.kind === 'environment' ? 'project' : undefined);
    const session = readNote(line)?.session;
    const of = how?.project ?? (about !== 'project' ? undefined : file !== undefined ? projects.get(file) : session === undefined ? undefined : projectOf.get(session));
    const project = of === undefined ? undefined : nowAt(home, of);
    const its = branch(line, 'cut', project ?? (about === 'project' && file !== undefined ? nameIn(file) : undefined));
    const words = how?.why ?? (note?.replaced === undefined ? was?.why : undefined);
    const why = words !== undefined ? { code: 'said' as const, why: words } : note?.replaced !== undefined ? { code: 'replaced' as const, why: note.replaced.by } : {};
    const when = how?.at ?? was?.at ?? note?.deleted ?? note?.replaced?.date ?? its.view.at;
    return [{
      ...its,
      view: { ...its.view, changed: when },
      more: () => ({ from: its.from(), cut: { by: how?.by ?? (note?.deleted === undefined ? 'agent' : 'person'), at: when, ...why } }),
      ...(about === undefined || (about === 'project' && project === undefined) ? {} : { back: () => notebook.putBack(about, project, line, how?.before) }),
    }];
  });
  return [...standing, ...out];
}

/** When each line of the instructions first came, by the digest of what it says; the history has it. */
async function camePut({ history }: TreeSetup): Promise<ReadonlyMap<string, string>> {
  // The latest change first: what an earlier one says stands.
  return new Map(
    (await history.changes(EVERY, 'seed.md')).flatMap(({ at, files }) =>
      files.flatMap((file) => file.lines.flatMap(({ kind, text }) => (kind === 'add' && text.trim() !== '' ? [[lineMark(text), new Date(at).toISOString()] as const] : []))),
    ),
  );
}

function rules(setup: TreeSetup, lines: readonly GrowthLine[], came: ReadonlyMap<string, string>): Branch[] {
  const { home, history, now } = setup;
  const [first, changedAt, cut] = [firstMarks(lines, 'rule'), rewordedAt(lines, 'rule'), cutLines(lines, 'rule')];
  const isRule = (row: string): boolean => row.trim() !== '' && !row.startsWith('#');
  const rows = rowsIn(seedNow(home));
  const running = trialNow(home)?.id;
  const verdicts = new Map(lines.flatMap((line) => (line.kind === 'verdict' && line.trial !== undefined ? [[line.trial, line] as const] : [])));
  /** The last trial that put each line in, or took it out. */
  const put = new Map<string, { readonly trial: TrialLine; readonly verdict?: VerdictLine; readonly notes?: readonly number[] }>();
  const taken = new Map<string, { readonly trial: TrialLine; readonly verdict?: VerdictLine }>();
  for (const trial of lines) {
    if (trial.kind !== 'trial') continue;
    const verdict = verdicts.get(trial.id);
    const its = { trial, ...(verdict === undefined ? {} : { verdict }) };
    for (const line of trial.lines ?? []) {
      if (!isRule(line.put ?? line.take ?? '')) continue;
      if (line.put !== undefined) put.set(line.put.trim(), { ...its, ...(line.notes === undefined ? {} : { notes: line.notes }) });
      if (line.take !== undefined && verdict?.to !== 'back') taken.set(line.take.trim(), its);
    }
  }
  // Written just now, and no change of the history yet; without a history, since when is not known.
  const written = came.size > 0 && existsSync(home.seed) ? statSync(home.seed).mtime.toISOString() : '';
  const branch = (row: string, state: LimbState): Branch => {
    const its = put.get(row.trim());
    const at = its?.trial.at ?? came.get(first(row)) ?? written;
    const trial = its?.trial;
    const from = (): readonly LimbSource[] =>
      trial === undefined
        ? []
        : trial.from !== undefined
          ? [said(setup, trial.from.session, trial.from.turn)]
          : (its?.notes ?? []).flatMap((n) => {
              const note = readNote(trial.given?.[n] ?? '');
              return note?.quote === undefined ? [] : [{ ...(note.session === undefined ? {} : said(setup, note.session, note.turn ?? 0)), words: note.quote }];
            });
    const after = its?.verdict?.after;
    const proof: LimbProof | undefined = after === undefined ? undefined : { how: 'work', turns: after.turns, bad: after.bad };
    return {
      view: { id: `rule:${first(row)}`, kind: 'rule', name: plain(row), state, at, changed: changedAt.get(lineMark(row)) ?? at, by: trial === undefined ? 'person' : trial.by === 'agent' ? 'agent' : 'app', ...wentOf(proof) },
      more: () => ({ from: from(), path: home.seed, ...(proof === undefined ? {} : { proof }) }),
      ...(trial?.from === undefined ? {} : { made: trial.from }),
    };
  };
  const change = async (what: Parameters<typeof changeLine>[1]): Promise<void> => {
    const not = await changeLine({ home, history, now }, what);
    if (not !== undefined) throw new Error(not);
  };
  const standing = rows.flatMap((row, at): Branch[] => {
    if (!isRule(row)) return [];
    const its = put.get(row.trim());
    const onTrial = its !== undefined && its.verdict === undefined && its.trial.id === running;
    return [{
      ...branch(row, onTrial ? 'trying' : 'on'),
      // The one line of a change on trial goes with that change: what it had taken out is back.
      cut: async () => void (onTrial && (its.trial.lines ?? []).filter((line) => line.put !== undefined).length === 1 ? await takeBackTrial(home, history, now) : await change({ at, was: row })),
    }];
  });
  const there = new Set(standing.map((one) => one.view.id));
  const gone = new Map<string, LimbCut>();
  for (const [line, { verdict }] of put) if (verdict?.to === 'back') gone.set(line, { by: verdict.by === 'person' ? 'person' : 'ruler', at: verdict.at, ...(verdict.by === 'person' || verdict.after === undefined ? {} : { code: 'trial', turns: verdict.after.turns, bad: verdict.after.bad }) });
  for (const [line, { trial }] of taken) gone.set(line, { by: 'agent', at: trial.at, code: 'said', why: trial.why });
  for (const [line, one] of cut) gone.set(line, { by: one.by, at: one.at, ...(one.why === undefined ? {} : { code: 'said', why: one.why }) });
  const out = [...gone].flatMap(([line, how]): Branch[] => {
    if (there.has(`rule:${first(line)}`)) return [];
    const its = branch(line, 'cut');
    return [{
      ...its,
      view: { ...its.view, changed: how.at },
      more: () => ({ ...its.more(), cut: how }),
      back: async () => {
        const now = rowsIn(seedNow(home));
        const before = cut.get(line)?.before;
        const at = before === undefined ? -1 : now.indexOf(before);
        await change({ at: at < 0 ? now.length : at, now: line });
      },
    }];
  });
  return [...standing, ...out];
}

async function skills(setup: TreeSetup, lines: readonly GrowthLine[]): Promise<Branch[]> {
  const { home, history, book, now, proof = proofOf } = setup;
  const { skillList } = await book.list(undefined);
  const versions = await history.versions();
  const own = await agentsOwn(home, history);
  const { aside, held } = growthNow(home);
  const wrote = skillsWritten(home);
  const uses = new Map<string, { count: number; last: string }>();
  for (const turn of personTurns(home)) for (const skill of turn.used) uses.set(skill, { count: (uses.get(skill)?.count ?? 0) + 1, last: turn.at > (uses.get(skill)?.last ?? '') ? turn.at : uses.get(skill)!.last });
  const projects = [...new Set([...personTurns(home).map((turn) => turn.project), ...Object.keys(known(home))])];
  const folderOf = (project: string): string => (isAbsolute(project) ? nowAt(home, project) : (projects.find((one) => basename(one).toLowerCase() === project.toLowerCase()) ?? project));
  const usesOf = (key: string): Pick<LimbView, 'uses'> => ((its) => ({ uses: its === undefined ? { count: 0 } : its }))(uses.get(key.split('/')[0]!));
  /** The turns that wrote it, the first and the latest, and the pages it came from. */
  const from = (key: string): readonly LimbSource[] => {
    const turns = [...(versions.get(`skills/${key}`) ?? [])].reverse().flatMap((version) => ((turn) => (turn?.by === 'made' ? [turn] : []))(turnIn(version.message)));
    const all = [...new Map((turns.length > 0 ? turns : (wrote.get(key) ?? [])).map((one) => [`${one.session}#${String(one.turn)}`, one])).values()];
    const some = all.length <= 6 ? all : [all[0]!, ...all.slice(-5)];
    const pages = lines.flatMap((line) => (line.kind === 'found' && line.skill === key ? line.pages : []));
    return [...some.map((one) => said(setup, one.session, one.turn)), ...[...new Map(pages.map((page) => [page.url, page])).values()].map((page) => ({ words: page.title, url: page.url }))];
  };
  const madeIn = (key: string): Pick<Branch, 'made'> => {
    const [last, ...before] = versions.get(`skills/${key}`) ?? [];
    // Put back, it is of whoever made the version it is again, and not of the one that wrote it last.
    const its = last?.brings === undefined ? (turnIn(last?.message ?? '') ?? wrote.get(key)?.at(-1)) : turnIn(before.find((one) => one.id === last.brings)?.message ?? '');
    return its === undefined ? {} : { made: { session: its.session, turn: its.turn } };
  };
  const set = (folder: string, name: string, off: string | undefined): Promise<unknown> =>
    history.own('changes found before the person changed a skill', () => setSkill(home, folder, { off }), `the person turned ${off === undefined ? 'on' : 'off'} the skill ${name}`);

  const here = skillList.flatMap((skill): Branch[] => {
    // Installed from elsewhere, or brought in from another program: it did not grow here.
    if (skill.place !== 'home' || skill.from !== undefined || skill.by === 'installed' || skill.by === 'import') return [];
    const key = book.keyOf(skill);
    if (held.has(key)) return [];
    const all = versions.get(`skills/${key}`) ?? [];
    const harm = aside.get(key);
    const its = own.has(key) ? proof(home, skill.folder) : undefined;
    const work = skill.trial?.used;
    const proved: LimbProof | undefined = its !== undefined ? { how: 'redone', ...its } : work === undefined || work.turns === 0 ? undefined : { how: 'work', turns: work.turns, bad: work.bad };
    const cut: LimbCut | undefined =
      skill.off !== undefined
        ? { by: 'person', at: skill.off }
        : skill.aside !== undefined && harm !== undefined
          ? { by: 'ruler', at: harm.at, ...harmed(harm) }
          : skill.problem !== undefined
            ? { by: 'ruler', at: all[0]?.at ?? skill.added ?? '', code: 'unreadable', why: skill.problem }
            : undefined;
    const enough = its?.came === 'better' || (skill.trial !== undefined && skill.trial.used.turns >= skill.trial.of && its?.came !== 'worse');
    const state: LimbState = cut !== undefined ? 'cut' : !own.has(key) || enough ? 'on' : 'trying';
    const at = skill.added ?? wrote.get(key)?.[0]?.at ?? statSync(skill.path).mtime.toISOString();
    return [{
      view: { id: `skill:${key}`, kind: 'skill', name: skill.name, state, at, changed: cut?.at ?? all[0]?.at ?? wrote.get(key)?.at(-1)?.at ?? at, by: skill.by === 'agent' || (skill.by === undefined && wrote.has(key)) ? 'agent' : 'person', ...(skill.project === undefined ? {} : { project: folderOf(skill.project) }), ...usesOf(key), ...wentOf(proved) },
      more: () => ({ from: from(key), ...(proved === undefined ? {} : { proof: proved }), ...(cut === undefined ? {} : { cut }), path: skill.path }),
      ...madeIn(key),
      ...(cut === undefined
        ? { cut: async () => void (await set(skill.folder, skill.name, now().toISOString())) }
        : skill.off === undefined && skill.aside === undefined
          ? {}
          : {
              back: async () => {
                if (skill.off !== undefined) await set(skill.folder, skill.name, undefined);
                if (skill.aside !== undefined) await putBack(home, history, key, now);
              },
            }),
    }];
  });
  const removed = [...versions].flatMap(([folder, all]): Branch[] => {
    const key = folder.slice('skills/'.length);
    const [gone, before] = all;
    // One written from pages that waits for a yes, or was refused, was never in use.
    if (gone?.gone !== true || before === undefined || before.gone === true || gone.message.startsWith('the skill ')) return [];
    const first = all.at(-1)!;
    if (/^(?:the person installed|brought in from) /.test(first.message)) return [];
    return [{
      view: { id: `skill:${key}`, kind: 'skill', name: key, state: 'cut', at: first.at, changed: gone.at, by: turnIn(first.message) === undefined ? 'person' : 'agent', ...usesOf(key) },
      more: () => ({ from: from(key), cut: { by: gone.message.startsWith('the person ') ? 'person' : 'agent', at: gone.at, code: 'removed' } }),
      ...madeIn(key),
      back: () => putBackVersion(home, history, key, before.id, now),
    }];
  });
  return [...here, ...removed];
}

function schedules(setup: TreeSetup, lines: readonly GrowthLine[]): Branch[] {
  const { home, now } = setup;
  const answers = lines.flatMap((line) => (line.kind === 'answer' && line.yes && line.schedule !== undefined ? [line] : []));
  if (answers.length === 0) return [];
  const all = readSchedules(home);
  const runs = readRuns(home);
  return lines.flatMap((offer): Branch[] => {
    if (offer.kind !== 'offer') return [];
    // Set up again after it was removed: the last one is it.
    const its = answers.filter((one) => one.offer === offer.id);
    const answer = its.at(-1);
    if (answer === undefined) return [];
    const schedule = all.find((one) => one.id === answer.schedule);
    const ran = runs.filter((run) => run.session !== undefined && its.some((one) => one.schedule === run.schedule));
    const cut: LimbCut | undefined = schedule === undefined ? { by: 'person', at: answer.at, code: 'removed' } : schedule.paused === undefined ? undefined : { by: 'person', at: schedule.paused };
    const last = ran.map((run) => run.at).sort().at(-1);
    return [{
      view: { id: `schedule:${offer.id}`, kind: 'schedule', name: plain(schedule === undefined ? taskName(offer) : taskName(schedule)), state: cut === undefined ? 'on' : 'cut', at: its[0]!.at, changed: cut?.at ?? schedule?.changed ?? answer.at, by: 'app', project: nowAt(home, schedule?.project ?? offer.project), uses: { count: ran.length, ...(last === undefined ? {} : { last }) } },
      more: () => ({ from: offer.seen.map((one) => ({ ...said(setup, one.session, one.turn), at: one.at })), ...(cut === undefined ? {} : { cut }) }),
      ...(cut === undefined ? { cut: async () => void changeSchedule(home, schedule!.id, { paused: true }, now()) } : { back: async () => bringSchedule(home, offer, schedule, now()) }),
    }];
  });
}
/** Goes on with a schedule set aside; one that was removed is set up again as it was offered. */
function bringSchedule(home: Home, offer: OfferLine, schedule: Schedule | undefined, now: Date): void {
  if (schedule !== undefined) return void changeSchedule(home, schedule.id, { paused: false }, now);
  const { task, every, budget, timeZone } = offer;
  const made = addSchedule(home, { project: nowAt(home, offer.project), task, every, budget, timeZone }, now);
  keepGrowth(home, { kind: 'answer', at: now.toISOString(), offer: offer.id, yes: true, schedule: made.id });
}

/** Every branch, those that stand and those that were cut. Two that would go by one name keep their own: the first is it. */
export async function branchesOf(setup: TreeSetup): Promise<Branch[]> {
  await readTurns(setup.home);
  const lines = readGrowth(setup.home);
  const [came, stood, made] = await Promise.all([camePut(setup), stoodIn(setup, lines), skills(setup, lines)]);
  const all = [...rules(setup, lines, came), ...notes(setup, lines, stood), ...made, ...schedules(setup, lines)];
  return [...new Map([...all].reverse().map((one) => [one.view.id, one])).values()].reverse();
}

/** The skills found outside that the person has not answered, the latest first. */
export function openFound(home: Home): FoundLine[] {
  const lines = readGrowth(home);
  const answered = new Set(lines.flatMap((line) => (line.kind === 'found-answer' ? [line.found] : [])));
  return lines.filter((line): line is FoundLine => line.kind === 'found' && !answered.has(line.id)).reverse();
}
export const foundView = (home: Home, line: FoundLine): FoundView => {
  const proof = line.mark === undefined ? undefined : proofBy(home, line.mark);
  return { id: line.id, name: line.name, why: line.why, at: line.at, ...(line.project === undefined ? {} : { project: nowAt(home, line.project) }), from: line.pages, ...(proof === undefined ? {} : { proof: { how: 'redone' as const, ...proof } }), session: line.session };
};

/** The tree as a face draws it: light, whatever its size. */
export function treeView(home: Home, branches: readonly Branch[]): { readonly limbs: readonly LimbView[]; readonly found: readonly FoundView[]; readonly began?: string } {
  const began = branches.map((one) => one.view.at).filter((at) => at !== '').sort()[0];
  return { limbs: branches.map((one) => one.view), found: openFound(home).map((line) => foundView(home, line)), ...(began === undefined ? {} : { began }) };
}

/** What the last turn of a session used of what grew here, and what it made. */
export function limbsIn(home: Home, branches: readonly Branch[], session: string): { readonly turn: number; readonly used: readonly LimbView[]; readonly made: readonly LimbView[] } {
  const last = lastTurnIn(home, session);
  if (last === undefined) return { turn: 0, used: [], made: [] };
  const standing = branches.filter((one) => one.view.state !== 'cut');
  const ofKind = (one: Branch, kind: LimbKind): boolean => one.view.kind === kind;
  return {
    turn: last.turn,
    used: standing.filter((one) => ofKind(one, 'skill') && last.used.includes(one.view.id.slice('skill:'.length).split('/')[0]!)).map((one) => one.view),
    made: standing.filter((one) => one.made?.session === session && one.made.turn === last.turn).map((one) => one.view),
  };
}
