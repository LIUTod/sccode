/**
 * Reading a conversation from an agent's own file, one reader a format, named for how the file is made and not for the
 * agent (which agent writes which is in `session/agents/`, `catalog.ts`). A reader takes the file's records one by one
 * and keeps only what is said (`said.ts`), so a file of any size can be read. A line that is no record is passed over,
 * never guessed at; a file in which the person said nothing is no conversation.
 */

import { fileURLToPath } from 'node:url';

import { isJson, outputOf, together, toolLine, wordsIn, type Conversation, type Facts, type Json, type Piece } from './said.ts';

export type Format = 'projects' | 'rollout' | 'event-log' | 'tree' | 'chats' | 'steps' | 'wire' | 'items';

export interface Reader {
  /** One record, in the file's order; `line`: which line of the file it is, from 1. */
  take(record: Json, line: number): void;
  /** Known not to be the person's (a helper's, another kind of file): nothing more need be read. */
  aside(): boolean;
  /** What is known of it so far, and what the person said first. */
  facts(): Facts & { readonly first?: string | undefined };
  /** The conversation as it stands after everything given. */
  pieces(): readonly Piece[];
}

/** What a reader is told beforehand: what stands beside the file, for the agents that keep a conversation's name or folder there. */
export interface Beside extends Facts {
  /** Words of the format that are the agent's own name, so they are in the catalogue: what its turns are called, and the tag of a summary it wrote. */
  readonly answers?: string | undefined;
  readonly summary?: string | undefined;
  /** Names given to conversations, by their ids. */
  readonly names?: ReadonlyMap<string, string> | undefined;
}

const readers: Readonly<Record<Format, (beside: Beside) => Reader>> = { projects, rollout, 'event-log': eventLog, tree, chats, steps, wire, items };
export const readerOf = (format: Format, beside: Beside = {}): Reader => readers[format](beside);

/** What a reader made of a whole file; undefined when it is no conversation of the person's. */
export function conversationOf(reader: Reader): Conversation | undefined {
  if (reader.aside()) return undefined;
  const said = together(reader.pieces());
  if (!said.some((one) => one.who === 'person')) return undefined;
  const { id, project, title } = reader.facts();
  return { id, project, title, said };
}

/** A line's record; undefined for anything that is not one. */
export function recordOf(line: string): Json | undefined {
  const text = line.trim();
  if (!text.startsWith('{')) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return isJson(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** When a record was written, whichever way its format says it. */
export const whenOf = (record: Json): number | undefined => timeOf(record['timestamp'] ?? record['time'] ?? record['created_at']);
/** A time written as a date or in milliseconds. */
function timeOf(value: unknown): number | undefined {
  const at = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) && at > 0 ? at : undefined;
}

const PICTURES = new Set(['image', 'input_image', 'image_url']);
/** The words of a message: plain, or its parts that are words; `pictures`: with a word for each picture among them. */
export function textOf(content: unknown, pictures = false): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .flatMap((part) => (!isJson(part) ? [] : typeof part['text'] === 'string' && ['text', 'input_text', 'output_text'].includes(String(part['type'])) ? [part['text'].trim()] : pictures && PICTURES.has(String(part['type'])) ? ['(a picture)'] : []))
    .filter((text) => text !== '')
    .join('\n');
}

const listOf = (value: unknown): readonly Json[] => (Array.isArray(value) ? value.filter(isJson) : []);
const tool = (name: unknown, given: unknown, at: number | undefined, call: unknown): Piece[] => {
  const text = toolLine(name, given);
  return text === undefined ? [] : [{ who: 'tool', text, at, call: wordsIn(call) }];
};
const result = (call: unknown, output: string, failed = false): Piece[] => (typeof call === 'string' ? [{ result: call, output: outputOf(output), failed }] : []);
const words = (who: 'person' | 'agent' | 'summary', text: string, at: number | undefined): Piece[] => (text === '' ? [] : [{ who, text, at }]);
const firstOf = (pieces: readonly Piece[]): string | undefined => {
  const first = pieces.find((piece) => 'who' in piece && piece.who === 'person');
  return first !== undefined && 'who' in first ? first.text : undefined;
};

// ---------- a record a line, a folder a project ('projects')

/** The agent's own window written into the person's turn: what a command printed, notices. */
const OWN_WINDOW = /^<(local-command-stdout|local-command-stderr|local-command-caveat|bash-stdout|bash-stderr|task-notification|system-reminder)>/;

/** What the person typed in a turn of theirs: a command as typed, a shell command as `!…`, or their words; empty for the rest. */
function typedIn(text: string): string {
  if (OWN_WINDOW.test(text) || text.startsWith('[Request interrupted by user')) return '';
  const shell = /^<bash-input>([\s\S]*)<\/bash-input>$/.exec(text)?.[1];
  if (shell !== undefined) return `!${shell.trim()}`;
  if (!/^<command-(name|message)>/.test(text)) return text;
  const part = (name: string): string => new RegExp(`<command-${name}>([\\s\\S]*?)</command-${name}>`).exec(text)?.[1]?.trim() ?? '';
  return `${part('name') || `/${part('message')}`} ${part('args')}`.trim();
}

function projects(beside: Beside): Reader {
  const pieces: Piece[] = [];
  let { project } = beside;
  let id: string | undefined;
  let title: string | undefined;
  let named: string | undefined;
  let helper = false;
  return {
    take(record) {
      const { type } = record;
      const turn = type === 'user' || type === 'assistant';
      if (record['isSidechain'] === true) {
        // A helper's file is one from its first turn on; in the person's own, a helper's turns are among theirs.
        if (turn && pieces.length === 0) helper = true;
        return;
      }
      if (record['isMeta'] === true || record['isCompactSummary'] === true) return;
      id ??= wordsIn(record['sessionId']);
      project ??= wordsIn(record['cwd']);
      if (type === 'summary') title = wordsIn(record['summary']) ?? title;
      title = wordsIn(record['aiTitle']) ?? title;
      if (typeof record['customTitle'] === 'string') named = wordsIn(record['customTitle']);
      if (!turn) return;
      const content = isJson(record['message']) ? record['message']['content'] : undefined;
      const at = timeOf(record['timestamp']);
      if (type === 'assistant') {
        pieces.push(...words('agent', textOf(content), at));
        for (const part of listOf(content)) if (part['type'] === 'tool_use') pieces.push(...tool(part['name'], part['input'], at, part['id']));
        return;
      }
      for (const part of listOf(content)) if (part['type'] === 'tool_result') pieces.push(...result(part['tool_use_id'], textOf(part['content'], true), part['is_error'] === true));
      pieces.push(...words('person', typedIn(textOf(content, true)), at));
    },
    aside: () => helper,
    facts: () => ({ id: beside.id ?? id, project, title: named ?? title, first: firstOf(pieces) }),
    pieces: () => pieces,
  };
}

// ---------- a rollout of typed records ('rollout')

/** What the agent puts before the request in the person's name: not what they typed. */
const SET_UP = /^\s*<(environment_context|user_instructions|INSTRUCTIONS|recommended_plugins)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*/;
const withoutSetUp = (text: string): string => {
  let rest = text;
  while (SET_UP.test(rest)) rest = rest.replace(SET_UP, '');
  return /^# AGENTS\.md instructions\b/.test(rest) ? '' : rest.trim();
};

/** What a tool gave back: words, a list of parts, or (older files) both of these inside JSON with how it ended. */
function rolloutOutput(output: unknown): { readonly text: string; readonly failed: boolean } {
  const inside = typeof output === 'string' && output.startsWith('{') ? recordOf(output) : undefined;
  if (typeof inside?.['output'] === 'string' && isJson(inside['metadata'])) return { text: inside['output'], failed: typeof inside['metadata']['exit_code'] === 'number' && inside['metadata']['exit_code'] !== 0 };
  return isJson(output) ? { text: textOf(output['content'], true), failed: output['success'] === false } : { text: textOf(output, true), failed: false };
}

function rollout(beside: Beside): Reader {
  const pieces: Piece[] = [];
  /** The person's words as the model was given them: wanted only where the file has none as they typed them. */
  const given = new Set<Piece>();
  let id: string | undefined;
  let project: string | undefined;
  let typed = false;
  let helper = false;
  const standing = (): readonly Piece[] => (typed ? pieces.filter((piece) => !given.has(piece)) : pieces);
  return {
    take(record) {
      const payload = record['payload'];
      if (!isJson(payload)) return;
      const at = timeOf(record['timestamp']);
      const { type } = payload;
      if (record['type'] === 'session_meta') {
        id ??= wordsIn(payload['id']) ?? wordsIn(payload['session_id']);
        project ??= wordsIn(payload['cwd']);
        const from = payload['source'];
        if (isJson(from) && (from['subagent'] !== undefined || from['subAgent'] !== undefined)) helper = true;
      } else if (record['type'] === 'turn_context') project ??= wordsIn(payload['cwd']);
      else if (record['type'] === 'event_msg' && type === 'user_message') {
        const said = words('person', wordsIn(payload['message']) ?? '', at);
        if (said.length > 0) typed = true;
        pieces.push(...said);
      } else if (record['type'] === 'response_item') {
        if (type === 'message' && payload['role'] === 'assistant') pieces.push(...words('agent', textOf(payload['content']), at));
        else if (type === 'message' && payload['role'] === 'user') {
          for (const piece of words('person', withoutSetUp(textOf(payload['content'], true)), at)) {
            pieces.push(piece);
            given.add(piece);
          }
        } else if (type === 'function_call' || type === 'custom_tool_call') pieces.push(...tool(payload['name'], payload['arguments'] ?? payload['input'], at, payload['call_id']));
        else if (type === 'local_shell_call') pieces.push(...tool('shell', payload['action'], at, payload['call_id']));
        else if (type === 'web_search_call') pieces.push(...tool('web_search', payload['action'], at, undefined));
        else if (type === 'function_call_output' || type === 'custom_tool_call_output') {
          const { text, failed } = rolloutOutput(payload['output']);
          pieces.push(...result(payload['call_id'], text, failed));
        }
      }
    },
    aside: () => helper,
    facts: () => ({ id, project, title: beside.names?.get(id ?? ''), first: firstOf(standing()) }),
    pieces: standing,
  };
}

// ---------- a header and a log of typed events ('event-log')

function eventLog(): Reader {
  const pieces: Piece[] = [];
  let header: Json | undefined;
  let title: string | undefined;
  let other = false;
  return {
    take(record) {
      const { type } = record;
      if (header === undefined) {
        header = record;
        // A file that does not begin with the session is not one; one that came from another is a helper's or a side question's.
        other = type !== 'session' || record['origin'] !== undefined;
        return;
      }
      const data = record['data'];
      if (!isJson(data)) return;
      const at = timeOf(record['time']);
      const message = isJson(data['message']) ? data['message'] : {};
      if (type === 'user/message') {
        if (isJson(data['source']) && data['source']['kind'] === 'user') pieces.push(...words('person', textOf(data['content'], true), at));
      } else if (type === 'assistant/message') pieces.push(...words('agent', textOf(message['content']), at));
      else if (type === 'tool/call') pieces.push(...tool(data['name'], data['arguments'], at, data['callId']));
      else if (type === 'tool/result') pieces.push(...result(message['toolCallId'], textOf(message['content'], true), message['isError'] === true));
      else if (type === 'session/title') title = wordsIn(data['title']) ?? title;
    },
    aside: () => other,
    facts: () => ({ id: wordsIn(header?.['id']), project: wordsIn(header?.['cwd']), title, first: firstOf(pieces) }),
    pieces: () => pieces,
  };
}

// ---------- a tree of entries; the conversation is the branch its last entry is on ('tree')

function tree(): Reader {
  interface Entry {
    readonly id: string | undefined;
    readonly parent: string | undefined;
    readonly pieces: readonly Piece[];
  }
  const entries: Entry[] = [];
  let header: Json | undefined;
  let title: string | undefined;
  let first: string | undefined;
  const piecesOf = (record: Json): readonly Piece[] => {
    const { message } = record;
    if (record['type'] !== 'message' || !isJson(message)) return [];
    const at = timeOf(record['timestamp']);
    const { role, content } = message;
    if (role === 'user') return words('person', textOf(content, true), at);
    if (role === 'assistant') return [...words('agent', textOf(content), at), ...listOf(content).flatMap((part) => (part['type'] === 'toolCall' ? tool(part['name'], part['arguments'], at, part['id']) : []))];
    if (role === 'toolResult') return result(message['toolCallId'], textOf(content, true), message['isError'] === true);
    // A command the person ran themselves.
    if (role === 'bashExecution' && typeof message['command'] === 'string') return words('person', `!${message['command']}`, at);
    return [];
  };
  return {
    take(record) {
      if (record['type'] === 'session') {
        header ??= record;
        return;
      }
      // The latest name, on any branch; an empty one takes it away.
      if (record['type'] === 'session_info' && typeof record['name'] === 'string') title = wordsIn(record['name']);
      const pieces = piecesOf(record);
      first ??= firstOf(pieces);
      entries.push({ id: wordsIn(record['id']), parent: wordsIn(record['parentId']), pieces });
    },
    aside: () => false,
    facts: () => ({ id: wordsIn(header?.['id']), project: wordsIn(header?.['cwd']), title, first }),
    pieces() {
      if (header === undefined) return [];
      const last = entries.at(-1);
      // An early file has no ids: it is one line.
      if (last?.id === undefined) return entries.flatMap((entry) => entry.pieces);
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      const branch: Entry[] = [];
      for (let entry: Entry | undefined = last; entry !== undefined && branch.length < entries.length; entry = entry.parent === undefined ? undefined : byId.get(entry.parent)) branch.push(entry);
      return branch.reverse().flatMap((entry) => entry.pieces);
    },
  };
}

// ---------- messages written again under their ids, taken back and changed by lines of their own ('chats')

const listed = (content: unknown): readonly unknown[] => (Array.isArray(content) ? content : [content]);
/** Words in this agent's parts: without its thinking, its calls and what they gave back. */
const partsText = (content: unknown): string =>
  listed(content)
    .flatMap((part) => (typeof part === 'string' ? [part] : isJson(part) && part['thought'] !== true && typeof part['text'] === 'string' ? [part['text']] : isJson(part) && part['inlineData'] !== undefined ? ['(a picture)'] : []))
    .map((text) => text.trim())
    .filter((text) => text !== '')
    .join('\n');
/** The agent's own account of where it is, written as the person's first turn; its first folder is the session's. */
const OPENING = '<session_context>';
const OPENING_FOLDER = /\*\*Workspace Directories:\*\*[ \t]*\r?\n[ \t]*- ([^\r\n]+)/;

function chats(beside: Beside): Reader {
  interface Turn {
    readonly by: 'person' | 'agent' | undefined;
    readonly text: string;
    readonly at: number | undefined;
    readonly tools: readonly Piece[];
  }
  let id: string | undefined;
  let title: string | undefined;
  let opened: string | undefined;
  let folder: string | undefined;
  let helper = false;
  /** In the order first written: a later copy of a message takes the earlier one's place. */
  let turns = new Map<string, Turn>();
  const take = (message: Json): void => {
    if (typeof message['id'] !== 'string') return;
    const { type } = message;
    const by = type === 'user' ? 'person' : type !== undefined && type === beside.answers ? 'agent' : undefined;
    // As typed, where the agent kept it apart from what the model was given.
    const text = partsText(by === 'person' ? (message['displayContent'] ?? message['content']) : message['content']);
    if (by === 'person' && text.startsWith(OPENING)) opened ??= OPENING_FOLDER.exec(text)?.[1]?.trim();
    const at = timeOf(message['timestamp']);
    const tools = by !== 'agent' ? [] : listOf(message['toolCalls']).flatMap((call) => [...tool(call['name'], call['args'], at, call['id']), ...gave(call)]);
    turns.set(message['id'], { by, text, at, tools });
  };
  /** What a call gave back is kept with it. */
  const gave = (call: Json): Piece[] => {
    const responses = listOf(call['result']).flatMap((part) => (isJson(part['functionResponse']) && isJson(part['functionResponse']['response']) ? [part['functionResponse']['response']] : []));
    const text = responses.map((response) => wordsIn(response['output']) ?? wordsIn(response['error']) ?? '').join('\n');
    return responses.length === 0 && call['status'] !== 'error' ? [] : result(call['id'], text, call['status'] === 'error');
  };
  const about = (record: Json, instead: boolean): void => {
    id = wordsIn(record['sessionId']) ?? id;
    title = wordsIn(record['summary']) ?? title;
    if (record['kind'] !== undefined) helper = record['kind'] === 'subagent';
    if (Array.isArray(record['directories'])) folder = wordsIn(record['directories'][0]) ?? folder;
    if (!Array.isArray(record['messages'])) return;
    if (instead) turns = new Map();
    for (const message of listOf(record['messages'])) take(message);
  };
  const change = (patch: Json): void => {
    for (const one of [patch, ...listOf(patch['updates'])]) {
      const had = typeof one['id'] === 'string' ? turns.get(one['id']) : undefined;
      if (had !== undefined && one['content'] !== undefined) turns.set(one['id'] as string, { ...had, text: partsText(one['content']) });
    }
    for (const gone of listed(patch['removeIds'])) if (typeof gone === 'string') turns.delete(gone);
    // Those named go last, in the order named.
    for (const last of listed(patch['orderIds'])) {
      const turn = typeof last === 'string' ? turns.get(last) : undefined;
      if (turn === undefined) continue;
      turns.delete(last as string);
      turns.set(last as string, turn);
    }
  };
  const standing = (): readonly Piece[] =>
    [...turns.values()].flatMap(({ by, text, at, tools }) => (by === undefined || (by === 'person' && (text.startsWith(OPENING) || text.startsWith('<hook_context>'))) ? [] : [...words(by, text, at), ...tools]));
  return {
    take(record) {
      if (typeof record['$rewindTo'] === 'string') {
        // That message and those after it are taken back; all of them when it is not there.
        const ids = [...turns.keys()];
        for (const gone of ids.slice(Math.max(0, ids.indexOf(record['$rewindTo'])))) turns.delete(gone);
      } else if (isJson(record['$patch'])) change(record['$patch']);
      else if (isJson(record['$set'])) about(record['$set'], true);
      else if (typeof record['id'] === 'string') take(record);
      else if (typeof record['sessionId'] === 'string') about(record, false);
    },
    aside: () => helper,
    facts: () => ({ id, project: opened ?? beside.project ?? folder, title, first: firstOf(standing()) }),
    pieces: standing,
  };
}

// ---------- a transcript of steps, each from someone ('steps')

/** The person's words in a step of theirs: inside the request's own tag where there is one (context stands around it). */
function requestIn(content: string): string {
  const [open, close] = ['<USER_REQUEST>', '</USER_REQUEST>'];
  const start = content.indexOf(open);
  if (start < 0) return content.trim();
  const end = content.lastIndexOf(close);
  return content.slice(start + open.length, end > start ? end : undefined).trim();
}
/** What a step's tool was pointed at, by these names in any case. Each argument is written as JSON, a path with its quotes. */
const STEP_TARGETS = ['commandline', 'command', 'targetfile', 'absolutepath', 'filepath', 'path', 'directorypath', 'searchpath', 'query', 'pattern', 'url'];
const plain = (value: unknown): unknown => {
  try {
    return typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
  } catch {
    return value;
  }
};

function steps(beside: Beside): Reader {
  const pieces: Piece[] = [];
  return {
    take(record) {
      const { source, type } = record;
      const at = timeOf(record['created_at']);
      const content = typeof record['content'] === 'string' ? record['content'] : '';
      if ((source === 'USER_EXPLICIT' || source === 'USER') && (type === 'USER_INPUT' || type === 'REQUEST')) pieces.push(...words('person', requestIn(content), at));
      if (source !== 'MODEL' || type !== 'PLANNER_RESPONSE') return;
      pieces.push(...words('agent', content.trim(), at));
      // What a tool gave back is a step of its own, which does not say of which call: left out.
      for (const call of listOf(record['tool_calls'])) {
        const args = new Map(Object.entries(isJson(call['args']) ? call['args'] : {}).map(([key, value]) => [key.toLowerCase(), plain(value)]));
        pieces.push(...tool(call['name'], { path: STEP_TARGETS.map((key) => wordsIn(args.get(key))).find((one) => one !== undefined) }, at, undefined));
      }
    },
    aside: () => false,
    facts: () => ({ id: beside.id, project: beside.project, title: beside.title, first: firstOf(pieces) }),
    pieces: () => pieces,
  };
}

/** What the index files of a place say of its conversations, by id ('steps'). */
export function stepsIndex(history: Iterable<Json>, metadata: Json | undefined, folders: Json | undefined): ReadonlyMap<string, Facts> {
  const project = new Map<string, string | undefined>();
  // One that was in two folders is said to be in neither.
  for (const record of history) {
    const [id, folder] = [wordsIn(record['conversationId']), wordsIn(record['workspace'])];
    if (id !== undefined && folder !== undefined) project.set(id, project.has(id) && project.get(id) !== folder ? undefined : folder);
  }
  const absolute = (path: string): boolean => /^(?:[/\\]|[A-Za-z]:[/\\])/.test(path);
  // Written either way round: a project's folder by its id, or its id by its folder.
  const folderOf = new Map(Object.entries(folders ?? {}).flatMap(([key, value]) => (typeof value !== 'string' ? [] : absolute(value) ? [[key, value] as const] : absolute(key) ? [[value, key] as const] : [])));
  const found = new Map<string, Facts>([...project].map(([id, folder]) => [id, { id, project: folder }]));
  for (const [id, about] of Object.entries(isJson(metadata?.['conversations']) ? metadata['conversations'] : {})) {
    const summary = isJson(about) && isJson(about['summary']) ? about['summary'] : {};
    const elsewhere = folderOf.get(wordsIn(summary['ProjectID']) ?? '') ?? listed(summary['WorkspaceURIs']).map(pathIn).find((path) => path !== undefined);
    found.set(id, { id, project: project.has(id) ? project.get(id) : elsewhere, title: wordsIn(summary['Title']) });
  }
  return found;
}
/** The path of a `file:` address. */
function pathIn(address: unknown): string | undefined {
  try {
    return typeof address === 'string' && address.startsWith('file:') ? fileURLToPath(address) : undefined;
  } catch {
    return undefined;
  }
}

// ---------- a journal, what was undone kept as a branch from an earlier line ('wire')

function wire(beside: Beside): Reader {
  type Entry = { readonly line: number } & (
    | { readonly did: 'said'; readonly pieces: readonly Piece[] }
    /** The model's words of one step, which come in parts. */
    | { readonly did: 'part'; readonly step: unknown; readonly text: string; readonly at: number | undefined }
    | { readonly did: 'step' }
    | { readonly did: 'cleared' }
    | { readonly did: 'undid'; readonly turns: number }
  );
  const entries: Entry[] = [];
  /** Where the journal went on from an earlier line: the record on `line` opened `branch`, from line `base` of `from`. */
  const branches: { readonly line: number; readonly branch: string; readonly from: string; readonly base: number }[] = [];
  /** Undos written a second time for older versions, by their line: the branch says them. */
  const twice = new Set<number>();
  let project: string | undefined;
  let first: string | undefined;

  /** The entries that stand: back along the branches from the last one. */
  const standing = (): readonly Entry[] => {
    const chain: Entry[] = [];
    let [name, until] = [branches.at(-1)?.branch ?? 'main', Infinity];
    const walked = new Set<string>();
    while (!walked.has(name)) {
      walked.add(name);
      const opened = branches.findLastIndex((one) => one.branch === name);
      const open = branches[opened];
      const from = open?.line ?? 0;
      // A branch goes on to the record that opened the next one.
      const to = Math.min(until, (open === undefined ? branches[0] : branches[opened + 1])?.line ?? Infinity);
      chain.unshift(...entries.filter((entry) => entry.line > from && entry.line <= to));
      if (open === undefined) break;
      [name, until] = [open.from, open.base];
    }
    return chain;
  };
  return {
    take(record, line) {
      const at = timeOf(record['time']);
      switch (record['type']) {
        case 'config.update':
          if (isJson(record['environmentDisclosure'])) project ??= wordsIn(record['environmentDisclosure']['cwd']);
          return;
        case 'agent.switched':
          if (typeof record['branch'] === 'string' && isJson(record['base']) && typeof record['base']['branch'] === 'string' && typeof record['base']['line'] === 'number') {
            branches.push({ line, branch: record['branch'], from: record['base']['branch'], base: record['base']['line'] });
            if (typeof record['legacyUndoLine'] === 'number') twice.add(record['legacyUndoLine']);
          }
          return;
        case 'context.clear':
          entries.push({ line, did: 'cleared' });
          return;
        case 'context.undo':
          if (typeof record['count'] === 'number') entries.push({ line, did: 'undid', turns: record['count'] });
          return;
        case 'context.append_message': {
          const { message } = record;
          if (!isJson(message)) return;
          const { role, origin, content } = message;
          const by = isJson(origin) ? origin['kind'] : origin;
          const pieces =
            role === 'user'
              ? // Reminders and other context are turns of the person's here too; only their own words are said to be.
                by === 'user' ? words('person', textOf(content, true), at) : []
              : role === 'tool'
                ? result(message['toolCallId'], textOf(content, true))
                : role === 'assistant'
                  ? [...words('agent', textOf(content), at), ...listOf(message['toolCalls']).flatMap((call) => { const inner = isJson(call['function']) ? call['function'] : call; return tool(inner['name'], inner['arguments'], at, call['id']); })]
                  : [];
          first ??= firstOf(pieces);
          entries.push({ line, did: 'said', pieces });
          return;
        }
        case 'context.append_loop_event': {
          const { event } = record;
          if (!isJson(event)) return;
          if (event['type'] === 'content.part') {
            const { part } = event;
            if (isJson(part) && part['type'] === 'text' && typeof part['text'] === 'string') entries.push({ line, did: 'part', step: event['stepUuid'], text: part['text'], at });
          } else if (event['type'] === 'tool.call') entries.push({ line, did: 'said', pieces: tool(event['name'], event['args'] ?? event['argsRaw'], at, event['toolCallId']) });
          else if (event['type'] === 'tool.result' && isJson(event['result'])) entries.push({ line, did: 'said', pieces: result(event['toolCallId'], textOf(event['result']['output'], true), event['result']['isError'] === true) });
          else if (event['type'] === 'step.begin' || event['type'] === 'step.end') entries.push({ line, did: 'step' });
          return;
        }
        default:
      }
    },
    aside: () => false,
    facts: () => ({ id: beside.id, project: beside.project ?? project, title: beside.title, first }),
    pieces() {
      let pieces: Piece[] = [];
      let step: { readonly of: unknown; readonly at: number | undefined; text: string } | undefined;
      const settle = (): void => {
        if (step !== undefined) pieces.push(...words('agent', step.text.trim(), step.at));
        step = undefined;
      };
      for (const entry of standing()) {
        if (entry.did === 'part') {
          if (step?.of !== entry.step) settle();
          if (step === undefined) step = { of: entry.step, at: entry.at, text: entry.text };
          else step.text += `\n${entry.text}`;
          continue;
        }
        settle();
        if (entry.did === 'said') pieces.push(...entry.pieces);
        else if (entry.did === 'cleared') pieces = [];
        else if (entry.did === 'undid' && !twice.has(entry.line)) {
          // The last so many turns, each from something the person said.
          const starts = pieces.flatMap((piece, at) => ('who' in piece && piece.who === 'person' ? [at] : []));
          pieces = pieces.slice(0, entry.turns >= starts.length ? 0 : starts[starts.length - entry.turns]);
        }
      }
      settle();
      return pieces;
    },
  };
}

// ---------- an item a line, a tree by the item before it ('items')

/** Items about the conversation, not of it: names, sums, notices. Any other kind is one of the conversation's. */
const ABOUT = new Set(['custom-title', 'ai-title', 'topic', 'file-history-snapshot', 'summary', 'goal-result', 'goal-progress', 'goal-state', 'turn-metrics', 'resend-fork-notice', 'acp-terminal-state', 'request-recovery', 'model-usage', 'credit-usage', 'context-usage', 'checkpoint-restore', 'turn-stats', 'session-meta', 'ptc-execution']);
/** A summary the agent wrote of what came before, in a turn of the person's. */
const SUMMED_UP = /<conversation_history_summary\b|data-role=["']compact-summary["']/i;
/** What marks a turn of the person's that they did not write. */
const NOT_THEIRS = ['skipRun', 'isMeta', 'isAdditionalData', 'isCompactInternal', 'isCompacted', 'isSummary', 'turnAborted'];

function items({ summary }: Beside): Reader {
  interface Item {
    readonly id: string | undefined;
    readonly parent: string | undefined;
    readonly pieces: readonly Piece[];
    readonly about: boolean;
  }
  const all: Item[] = [];
  const names: { person?: string | undefined; agent?: string | undefined; topic?: string | undefined } = {};
  let id: string | undefined;
  let project: string | undefined;
  let first: string | undefined;
  /** Something was sent again or held back: the file keeps what was left behind too. Where the last such notice is, and what it follows. */
  let branched = false;
  let notice: { readonly at: number; readonly parent: string | undefined } | undefined;
  const piecesOf = (item: Json, data: Json): readonly Piece[] => {
    const at = timeOf(item['timestamp']);
    if (item['type'] === 'function_call') return tool(item['name'], item['arguments'], at, item['callId']);
    if (item['type'] === 'function_call_result') return result(item['callId'], isJson(item['output']) ? textOf([item['output']], true) : textOf(item['output'], true), item['status'] === 'failed');
    if (item['type'] !== 'message') return [];
    const text = textOf(item['content'], item['role'] === 'user');
    // What a hook printed is written as the agent's, and was never sent.
    if (item['role'] === 'assistant') return data['skipRun'] === true ? [] : words('agent', text, at);
    if (item['role'] !== 'user' || SUMMED_UP.test(text) || (summary !== undefined && text.includes(`<${summary}`))) return [];
    return NOT_THEIRS.some((mark) => data[mark] === true) || typeof data['compactType'] === 'string' || data['agent'] === 'compact' || isJson(data['teammateMessage']) ? [] : words('person', text, at);
  };
  return {
    take(record) {
      const { type } = record;
      id ??= wordsIn(record['sessionId']);
      project ??= wordsIn(record['cwd']);
      if (type === 'custom-title') names.person = wordsIn(record['customTitle']) ?? names.person;
      if (type === 'ai-title') names.agent = wordsIn(record['aiTitle']) ?? names.agent;
      if (type === 'topic') names.topic = wordsIn(record['topic']) ?? names.topic;
      // A helper's, whose own account is elsewhere.
      if (record['_fromSubAgent'] !== undefined && record['_fromSubAgent'] !== false) return;
      const data = isJson(record['providerData']) ? record['providerData'] : {};
      const parent = wordsIn(record['parentId']) ?? wordsIn(record['logicalParentId']);
      if (type === 'resend-fork-notice') notice = { at: all.length, parent };
      if (type === 'resend-fork-notice' || data['contentFilterNotice'] !== undefined) branched = true;
      const pieces = piecesOf(record, data);
      first ??= firstOf(pieces);
      all.push({ id: wordsIn(record['id']), parent, pieces, about: ABOUT.has(String(type)) });
    },
    aside: () => false,
    facts: () => ({ id, project, title: names.person ?? names.agent ?? names.topic, first }),
    pieces() {
      if (!branched) return all.flatMap((item) => (item.about ? [] : item.pieces));
      // Back from the last item: one answer can be several items under one id.
      let next = all.findLast((item, at) => at > (notice?.at ?? -1) && item.id !== undefined && !item.about)?.id ?? notice?.parent;
      const chain: Item[] = [];
      for (let at = all.length - 1; at >= 0 && next !== undefined; at -= 1) {
        if (all[at]!.id !== next) continue;
        chain.push(all[at]!);
        while (at > 0 && all[at - 1]!.id === next) chain.push(all[(at -= 1)]!);
        next = all[at]!.parent;
      }
      return chain.reverse().flatMap((item) => (item.about ? [] : item.pieces));
    },
  };
}
