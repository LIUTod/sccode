/**
 * Reading scream-code's sessions, to bring them in (`import/desk.ts`). Only what the person and the agent said and
 * did: the reminders the program put in front of its model, its notifications and its bookkeeping are left out, and a
 * skill's whole text shows as the command that called it. The command line and the earlier desktop app keep their
 * sessions in this one home, and nothing in it says which of the two made one.
 *
 * The old home: `session_index.jsonl` ({sessionId, sessionDir, workDir}), each session's `state.json` (title, times)
 * and its main agent's `wire.jsonl` (one record a line, `time` in milliseconds).
 */

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import type { Reader } from './import/formats.ts';
import { outputOf, type Piece, type Said } from './import/said.ts';

export interface OldSession {
  readonly id: string;
  readonly dir: string;
  readonly project: string;
  readonly title: string;
  readonly created?: string;
  readonly updated?: string;
}

/** `~/.scream-code`, or `SCREAM_CODE_HOME`. */
export const oldHome = (): string => process.env['SCREAM_CODE_HOME'] ?? join(homedir(), '.scream-code');

const json = <T>(text: string): T | undefined => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
};

/** The old sessions, newest first; without the program's own runs of its scheduled work, which its own list leaves out too. */
export function listOldSessions(home: string = oldHome()): OldSession[] {
  const index = join(home, 'session_index.jsonl');
  if (!existsSync(index)) return [];
  const found = new Map<string, OldSession>();
  for (const line of readFileSync(index, 'utf8').split('\n')) {
    const entry = json<{ sessionId?: string; sessionDir?: string; workDir?: string }>(line);
    if (entry?.sessionId === undefined || entry.sessionDir === undefined || !existsSync(entry.sessionDir)) continue;
    const state = existsSync(join(entry.sessionDir, 'state.json')) ? json<{ title?: string; customTitle?: string; createdAt?: string; updatedAt?: string; custom?: { source?: unknown } }>(readFileSync(join(entry.sessionDir, 'state.json'), 'utf8')) : undefined;
    if (state?.custom?.source === 'job') continue;
    found.set(entry.sessionId, {
      id: entry.sessionId,
      dir: entry.sessionDir,
      project: entry.workDir ?? '',
      title: state?.title ?? state?.customTitle ?? UNNAMED,
      ...(state?.createdAt === undefined ? {} : { created: state.createdAt }),
      ...(state?.updatedAt === undefined ? {} : { updated: state.updatedAt }),
    });
  }
  return [...found.values()].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
}
/** What the old program called one it had no name for yet. */
export const UNNAMED = 'New Session';

/** Its main agent's journal; undefined when it has none. */
export const journalOf = (session: OldSession): string | undefined => [join(session.dir, 'agents', 'main', 'wire.jsonl'), join(session.dir, 'wire.jsonl')].find((path) => existsSync(path));

type Part = { type: string; text?: string; think?: string };
type Origin = { kind?: string; trigger?: string; skillName?: string; skillArgs?: string } | undefined;

const textOf = (parts: unknown): string => (Array.isArray(parts) ? (parts as Part[]).flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])).join('\n') : typeof parts === 'string' ? parts : '');

/** The person's own words, or how they called a skill; undefined for what the old program said to its model. */
function personsWords(input: unknown, origin: Origin): string | undefined {
  if (origin === undefined || origin.kind === 'user') return textOf(input);
  if (origin.kind === 'skill_activation' && origin.trigger === 'user-slash') return `/${origin.skillName ?? 'skill'}${origin.skillArgs === undefined || origin.skillArgs === '' ? '' : ` ${origin.skillArgs}`}`;
  return undefined;
}

/** Reads one old session's journal, record by record (`import/formats.ts`). */
export function oldJournal(): Reader {
  let pieces: Piece[] = [];
  /** What the person asked before anything was done, for a journal that was folded there. */
  const asked: Piece[] = [];
  let begun = false;
  let call: string | undefined;
  const say = (who: Said['who'], text: string, at?: number): void => {
    if (text.trim() !== '') pieces.push({ who, text: text.trim(), at });
  };
  /**
   * An old resume could fold away everything before its last snapshot except the person's prompts: that snapshot's
   * history then stands for what was folded. Every other snapshot repeats what is already shown, so it is not read.
   */
  const folded = (history: readonly { id?: string; role?: string; content?: unknown; origin?: Origin }[]): void => {
    const seen = new Set<string>();
    const kept = history.filter((message) => message.id === undefined || (!seen.has(message.id) && seen.add(message.id) !== undefined));
    const inHistory = new Set(kept.flatMap((message) => (message.role === 'user' ? [personsWords(message.content, message.origin)?.trim() ?? ''] : [])));
    // Prompts whose replies went into the summary come first, as they were said.
    pieces = asked.filter((piece) => 'who' in piece && !inHistory.has(piece.text));
    for (const message of kept) {
      if (message.origin?.kind === 'compaction_summary') say('summary', textOf(message.content));
      else if (message.role === 'user') say('person', personsWords(message.content, message.origin) ?? '');
      else if (message.role === 'assistant') say('agent', textOf(message.content));
    }
  };
  return {
    take(record) {
      const at = typeof record['time'] === 'number' ? record['time'] : undefined;
      switch (record['type']) {
        case 'turn.prompt':
        case 'turn.steer': {
          const text = personsWords(record['input'], record['origin'] as Origin)?.trim() ?? '';
          if (text === '') break;
          const piece: Piece = { who: record['type'] === 'turn.steer' ? 'meanwhile' : 'person', text, at };
          pieces.push(piece);
          if (!begun) asked.push(piece);
          break;
        }
        case 'context.snapshot':
          if (!begun) folded((record['snapshot'] as { history?: Parameters<typeof folded>[0] } | undefined)?.history ?? []);
          break;
        case 'context.append_loop_event': {
          begun = true;
          const event = record['event'] as { type?: string; part?: Part; name?: string; args?: unknown; toolCallId?: string; result?: { output?: unknown; isError?: boolean } } | undefined;
          if (event?.type === 'content.part' && event.part?.type === 'text') say('agent', event.part.text ?? '', at);
          else if (event?.type === 'tool.call') {
            call = event.toolCallId ?? `call ${String(pieces.length)}`;
            pieces.push({ who: 'tool', text: `${event.name ?? 'tool'} \`${JSON.stringify(event.args ?? {}).slice(0, 200)}\``, at, call });
          } else if (event?.type === 'tool.result' && call !== undefined) pieces.push({ result: event.toolCallId ?? call, output: outputOf(textOf(event.result?.output)), failed: event.result?.isError === true });
          break;
        }
        case 'context.apply_compaction':
          say('summary', typeof record['summary'] === 'string' ? record['summary'] : '', at);
          break;
        case 'context.clear':
          say('note', '---\n\n(the conversation was cleared here)');
          break;
        case 'context.undo':
          say('note', `(the last ${String(record['count'] ?? 1)} request(s) were undone here)`);
          break;
        case 'turn.end':
          if (record['reason'] === 'cancelled') say('note', '(stopped)');
          else if (record['reason'] === 'failed') say('note', '(failed)');
          break;
        default:
          break;
      }
    },
    aside: () => false,
    facts() {
      const first = pieces.find((piece) => 'who' in piece && piece.who === 'person');
      return first !== undefined && 'who' in first ? { first: first.text } : {};
    },
    pieces: () => pieces,
  };
}

/** What grew in the old home, in the formats used here too: notes, one line each, and skills, a folder with a SKILL.md. */
export interface OldGrown {
  /** By their path under `notes/`: `person.md`, `self.md`, `projects/<folder>-<hash>.md` (the same name for the same project). */
  readonly notes: readonly { readonly file: string; readonly text: string }[];
  /** A skill folder, or a single file at the top of the old skills folder (it becomes the SKILL.md of a folder here). */
  readonly skills: readonly { readonly name: string; readonly from: string; readonly single: boolean }[];
}

const isFile = (path: string): boolean => {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};
const describedSkill = (path: string): boolean => {
  const front = readFileSync(path, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  return front !== undefined && /^description:\s*\S/m.test(front);
};

/** The old home's notes and skills; links are never followed. */
export function oldGrown(home: string = oldHome()): OldGrown {
  const memory = join(home, 'memory');
  const notes: { file: string; text: string }[] = [];
  for (const file of ['person.md', 'self.md']) if (isFile(join(memory, file))) notes.push({ file, text: readFileSync(join(memory, file), 'utf8') });
  if (existsSync(join(memory, 'projects')))
    for (const entry of readdirSync(join(memory, 'projects'), { withFileTypes: true }))
      if (entry.isFile() && /^.+-[0-9a-f]{8}\.md$/.test(entry.name)) notes.push({ file: `projects/${entry.name}`, text: readFileSync(join(memory, 'projects', entry.name), 'utf8') });
  const skills: { name: string; from: string; single: boolean }[] = [];
  const folder = join(home, 'skills');
  if (existsSync(folder))
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && isFile(join(folder, entry.name, 'SKILL.md')) && describedSkill(join(folder, entry.name, 'SKILL.md'))) skills.push({ name: entry.name, from: join(folder, entry.name), single: false });
      else if (entry.isFile() && entry.name.endsWith('.md') && entry.name.length > 3 && describedSkill(join(folder, entry.name))) skills.push({ name: entry.name.slice(0, -3), from: join(folder, entry.name), single: true });
    }
  return { notes, skills };
}
