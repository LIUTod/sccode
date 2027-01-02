/**
 * The conversation: the record read turn by turn (`transcript`), the person's words on their side, the model's as
 * Markdown, the work between them in one line that opens to its steps, what each turn changed, the model's words
 * arriving at an even pace, and the questions waiting for the person where they came up.
 */

import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { foundOf } from '@sccode/session/found';
import { handoffFrom, transcript, type Item, type TurnView } from '@sccode/session/transcript';

import { appWords, goalBegun } from './appwords.ts';
import { EndedRows, wordsOfEnded } from './endedrows.tsx';
import type { EndedNews } from './endednews.ts';
import { Asked, askedText } from './asked.tsx';
import { Came } from './came.ts';
import { turnsThatChanged, type TurnThatChanged } from './changed.ts';
import { clock } from './clock.ts';
import { CrewTree, wordsOfCrew } from './crewtree.tsx';
import { crewsIn, goesOn, stillAt, tasksAtWork } from './crewview.ts';
import { readComments } from './comments.ts';
import { chaptersOf, folded, lastWords, tookIn, type Part as CoursePart } from './course.ts';
import { Course, courseName, openCourse, wordsOfCourse } from './course.tsx';
import { Found } from './earlier.tsx';
import { CopyWords, FailureCard, Foot, NOTHING_YET, tookWith, type Took } from './ending.tsx';
import { endedWell } from './endwords.ts';
import { UsedLimbs } from './evolving.tsx';
import { sizeOf } from './filechange.tsx';
import { crowdedWords } from './failures.ts';
import { written } from './inputheight.ts';
import { FindBar } from './findbar.tsx';
import { setByModel } from './goaldraft.ts';
import { GLIDED, Gliding } from './gliding.ts';
import { follows, PRESSED_MS, stillFollowing, turnsUp } from './follow.ts';
import { nothingSaid } from './fresh.ts';
import { Leaving } from './leaving.ts';
import { thoughtSeconds } from './thought.ts';
import { WordsOf } from './filelinks.tsx';
import { isCopy } from './handed.ts';
import { t } from './i18n.ts';
import type { Mention } from './mention.ts';
import { MentionedWords } from './mentions.tsx';
import { Icon } from './icons.tsx';
import { broughtWith } from './imported.ts';
import { importedEntries, useReading } from './imported.tsx';
import { splitQuotes } from './inputs.ts';
import { useGoingOn } from './justended.ts';
import { keep, keptAt, useKept } from './kept.ts';
import { Markdown } from './markdown.tsx';
import { MOVES, reducedMotion } from './motion.ts';
import { newsOf, Noted } from './noted.tsx';
import { CommentsSent } from './notes.tsx';
import { ahead, whileRead, type Ahead } from './opening.ts';
import { commandsIn } from './ownrun.ts';
import { OwnRun, wordsOfRun } from './ownruns.tsx';
import { Passing, RESTS_MS, usePassing } from './passing.ts';
import { cutsOf, growingCuts, pieceKey, piecesAt } from './pieces.ts';
import { KeptPictures } from './pictures.tsx';
import { usePlace } from './place.ts';
import { getPrefs, usePrefs } from './prefs.ts';
import { elementSaid, sentWith } from './pointing.ts';
import { AnswerActs, ElementSaid, PasteSaid, QuoteSaid, SelectionBar } from './quote.tsx';
import { handedName } from './requestnow.ts';
import { lookAtUndo } from './review.ts';
import { pagesShown } from './shown.ts';
import { ShownPages } from './shownpages.tsx';
import { MEASURED, Spine } from './spine.tsx';
import { ofTurn, transcriptOf, turnsNow } from './steady.ts';
import { Steps, workWords } from './steps.tsx';
import { useModelTitle } from './modeltitle.ts';
import { Wave } from './controls.tsx';
import { useSeconds } from './still.ts';
import { actions, getState, modelIn, onEnd, subscribe, stays, useStore, waitsForYes, type Line, type SessionState } from './store.ts';
import { goneOn as goneOnFor } from './stepview.ts';
import { joined, newsAt, runAt, stepsTold, wokenBy, workOf, type Piece, type Thinking, type Work } from './stretches.ts';
import { firstShown, keysOf, paced, paceFrom, visibleText } from './stream.ts';
import { standInsIn, standInWords, type StandInLine } from './standin.ts';
import { switchAhead, switchesIn, type Switch } from './switches.ts';
import { unseenIn, unseenWords } from './unseen.ts';
import { putBack, topmostIn, type Topmost } from './topmost.ts';
import { picturesIn } from './fileplace.ts';
import { shownPath } from './foldername.ts';
import { TurnCard } from './turncard.tsx';
import { RestoreNote } from './takingback.tsx';
import { backToInput, Rewrite, UndoNote } from './undoing.tsx';
import { keepOpen, LINE, lineName, lineOf, SessionLine, TurnLine, useBegun } from './turnline.tsx';
import { GAPS, roomsOf, Rows, spanAt, spanAtEnd, together, type Span } from './windowing.ts';

/** Where each row stands, by its key; what was there already does not move in again, and a session seen for the first time appears at rest. */
const seen = new Map<string, ReadonlyMap<string, number>>();

interface Entry {
  readonly key: string;
  /** Its kind of message, as a class: person, agent, work, note, question. */
  readonly kind: string;
  /** Something said: the last two of these stay in view when a small window fills the page. */
  readonly said: boolean;
  /** It goes on with the answer in the row before it (`pieces.ts`). */
  readonly on?: boolean;
  /** Words said on the way to the turn's last ones (`lastWords`): quieter than those. */
  readonly along?: true;
  /** Its height before it was ever drawn, about. */
  readonly guess: number;
  readonly body: ReactNode;
  /** The first entry of a turn of this session's own: which. */
  readonly turn?: number | undefined;
  /** The turn of this session's own it is in. */
  readonly of?: number | undefined;
  /** What finding in the session looks through (`findbar.tsx`), and in what is drawn of it; none in a row that only tells of the conversation: how a turn ended (but for what the service returned), what was changed, set aside or gone back to. */
  readonly find?: (() => string) | undefined;
  /** What it is of the way to a turn's last words, which is one line once the turn is over (`course.ts`). */
  readonly part?: CoursePart<ReactNode>;
  /** Opens what in it is closed over the words for which `says` holds; whether anything was. */
  readonly open?: (says: (text: string) => boolean) => boolean;
  /** The rows it stands for, by their keys. */
  readonly holds?: readonly string[];
}

/** What was said, without a long text brought along with it (`name`): that stands on its own below the words. */
const textOf = (item: Pick<Extract<Item, { kind: 'words' }>, 'parts'>): string => item.parts.flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n');

/** A message as its bubble says it: of comments on changes the words, not the code they carry. */
const wordsOf = (text: string): string => {
  const said = readComments(text);
  return said === undefined ? text : [said.typed, ...said.comments.map((comment) => comment.words)].join('\n');
};
type Sent = Extract<Item, { kind: 'words' }>['parts'];
const nameOf = ({ name, path }: Extract<Sent[number], { type: 'file' }>): string => name ?? path.split(/[\\/]/).at(-1)!;
/** What a message is found by: its words, and what was sent with them, by name. */
function messageOf(text: string, parts: Sent): string {
  const { elements, pasted } = sentWith(parts);
  return [wordsOf(text), ...elements.map((one) => elementSaid(one.name)), ...pasted.flatMap((one) => handedName(one.name) ?? []), ...parts.flatMap((part) => (part.type === 'file' ? [nameOf(part)] : []))].join('\n');
}

/** A long message shows its beginning: so many lines, or characters of one that has few lines. */
const FOLD_LINES = 12;
const FOLD_CHARACTERS = 800;

function PersonWords({ text, turn, tag, at, parts, session, project, still }: { readonly text: string; readonly turn: Pick<TurnView, 'n' | 'after'>; readonly tag?: string; readonly at: string | undefined; readonly still?: boolean; readonly parts: Sent; readonly session: string; readonly project: string }) {
  const files = parts.flatMap((part) => (part.type === 'file' ? [part] : []));
  // What an `@` in the words stands for went beside them, by its name (`mention.ts`): the words show it.
  const mentions = parts.flatMap((part): Mention[] => (part.type === 'text' && part.name?.startsWith('@') === true ? [{ text: part.name, kind: 'session', about: { name: part.name, text: part.text } }] : []));
  const { elements, pasted, pictures } = sentWith(parts);
  const sent = { pictures, files, elements };
  // Comments on changes among the words: a card that names their places, not a page of code.
  const comments = readComments(text);
  const { quotes, rest } = splitQuotes(comments?.typed ?? text);
  const lines = rest.split('\n').length;
  const long = lines > FOLD_LINES || rest.length > FOLD_CHARACTERS;
  const [open, setOpen] = useKept(`said:${session}:${String(turn.n)}:${at ?? ''}`, false);
  const passing = usePassing();
  return (
    <>
      <div className="bubble">
        {quotes.map((quote, n) => (
          <QuoteSaid key={n} text={quote} />
        ))}
        <div className={long && !open ? 'said-words folded' : 'said-words'}>
          {tag === undefined ? null : <span className="tag">{tag}</span>}
          <MentionedWords text={rest} names={mentions.map((one) => one.text)} />
        </div>
        {long ? (
          <button type="button" className="link unfold-words" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('收起') : lines > FOLD_LINES ? t('展开全部 {n} 行', { n: lines }) : t('展开全部')}
          </button>
        ) : null}
        {comments === undefined ? null : <CommentsSent session={{ id: session, project }} comments={comments.comments} />}
        {files.length + pasted.length + pictures.length + elements.length === 0 ? null : (
          <div className="attached">
            <KeptPictures session={session} paths={pictures.map((one) => one.path)} />
            {elements.map((one, n) => (
              <ElementSaid key={`element${String(n)}`} element={one} session={session} />
            ))}
            {pasted.map((one, n) => (
              <PasteSaid key={`text${String(n)}`} name={one.name} text={one.text} />
            ))}
            {files.map((part, n) => (
              <span key={n} className="chip sent" title={isCopy(part.path) ? part.name : shownPath(part.path)}>
                <Icon name="doc" />
                <span>{nameOf(part)}</span>
                {part.bytes === undefined ? null : <small>{sizeOf(part.bytes)}</small>}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="acts">
        {at === undefined || passing ? null : <time dateTime={at}>{clock(at)}</time>}
        {text === '' || passing ? null : <CopyWords text={() => wordsOf(text)} label={t('复制')} icon />}
        {tag === undefined && still !== true && !passing ? (
          <>
            <Rewrite session={{ id: session, project }} after={turn.after} text={text} pasted={pasted} sent={sent} mentions={mentions} />
            <button type="button" className="least" data-act="fork" title={t('带上此前的对话开始新会话；本会话和文件不变')} onClick={() => void actions.forkBefore(session, turn.after, () => backToInput(getState().active, text, pasted, mentions, turn.after, session, sent))}>
              <Icon name="branch" />
              <span>{t('新会话继续|acts')}</span>
            </button>
            <button type="button" className="least" title={t('撤销本轮及之后的对话和文件修改；先列出清单')} onClick={() => lookAtUndo(session, turn.after)}>
              <Icon name="undo" />
              <span>{t('回到这一轮之前')}</span>
            </button>
          </>
        ) : null}
      </div>
    </>
  );
}

/** What the model thought for the words under it, and how long. The whole of it opens on a click; while its turn is under way it is in the turn's line (`turnline.tsx`). */
function Thought({ session, thinking: { key, text, ms } }: { readonly session: string; readonly thinking: Thinking }) {
  const [open, setOpen] = useKept(`thought:${session}:${key}`, false);
  const seconds = thoughtSeconds(ms);
  return (
    <div className={`thought${open ? ' open' : ''}`}>
      <button type="button" className="thought-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="right" />
        <span className="word">{t('已思考')}</span>
        {seconds === undefined ? null : <span className="secs">{t('{n} 秒', { n: seconds })}</span>}
      </button>
      {open ? <div className="thought-body">{text}</div> : null}
    </div>
  );
}

/**
 * The words of an answer. One element from the first streamed character to the record: until `said` is there (its line
 * came), it follows the words of the session as they stream, and nothing else is drawn for them. In the record, what can
 * be done with it is under it: `turn` it belongs to, `aside` whether it can be asked about on the side. A very long one is
 * several of these, a piece in each (`pieces.ts`): `from` and `to` say which of the words streaming are this one's, `more`
 * that others follow, `whole` all of the words, for the last piece in the record; `ends`: its turn ends with it, and
 * what can be done with it is in the line that says so (`ending.tsx`).
 */
interface AnswerProps {
  readonly session: string;
  readonly said?: Said;
  readonly turn?: number | undefined;
  readonly aside?: boolean;
  readonly from?: number;
  readonly to?: number | undefined;
  readonly more?: boolean;
  readonly whole?: string | undefined;
  readonly ends?: boolean;
}
const Answer = memo(function Answer({ session, said, turn, aside = false, from = 0, to, more = false, whole, ends = false }: AnswerProps) {
  const liveText = useStore((state) => (said === undefined ? (state.sessions[session]?.live ?? '').slice(from, to) : ''));
  const broken = useStore((state) => said === undefined && state.sessions[session]?.broken === true);
  const text = said?.text ?? (to === undefined ? liveText : liveText.trimEnd());
  return (
    <div className={broken ? 'reply broken' : 'reply'}>
      {text === '' ? null : <AgentWords text={text} streaming={said === undefined && to === undefined} />}
      {said === undefined || text === '' || more || ends ? null : <AnswerActs text={whole ?? text} turn={turn} session={session} aside={aside} />}
    </div>
  );
});

const FRAME_MS = 1000 / 60;
/** Drawing words that took this long leaves too little of a frame for the rest. */
const HEAVY_MS = 5;

/**
 * The model's words: one row from the first streamed character to the record. What has arrived is
 * laid out as Markdown at once and revealed at an even pace; once in the record the same row goes on revealing the
 * rest, so landing changes nothing on screen. Words read back from the record are shown whole, and those of an answer
 * gone back to while it streams as far as they have come (`firstShown`).
 */
export function AgentWords({ text, streaming }: { readonly text: string; readonly streaming: boolean }) {
  const came = useContext(Came);
  const [shown, setShown] = useState(() => firstShown(text.length, streaming, came));
  const pace = useRef(paceFrom(shown));
  const last = useRef(performance.now());
  /** When the words now being drawn were let out, and how long the last ones took to be. */
  const asked = useRef(0);
  const cost = useRef(0);
  useEffect(() => {
    // The answer broke off and began again: its new words are let out from their start.
    if (shown > text.length) {
      pace.current = paceFrom(text.length);
      return setShown(text.length);
    }
    if (shown === text.length) return;
    // Every frame; every second or third where drawing them takes a good part of one, so scrolling stays smooth.
    const every = 1 + Math.min(2, Math.floor(cost.current / HEAVY_MS));
    const look = (now: number): void => {
      if (now - last.current < (every - 0.5) * FRAME_MS) {
        frame = requestAnimationFrame(look);
        return;
      }
      pace.current = paced(pace.current, { arrived: text.length, ended: !streaming }, now - last.current, reducedMotion());
      last.current = now;
      const next = Math.floor(pace.current.out);
      if (next <= shown) {
        frame = requestAnimationFrame(look);
        return;
      }
      asked.current = performance.now();
      setShown(next);
    };
    let frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [shown, text, streaming]);
  useLayoutEffect(() => {
    if (asked.current !== 0) cost.current = performance.now() - asked.current;
    asked.current = 0;
  }, [shown]);
  return <Markdown text={visibleText(text, shown)} streaming={streaming || shown < text.length} />;
}

/** To the end of a conversation shown now, wherever it has been scrolled to: what the person sends is seen where it goes. */
const ends = new Map<string, (smooth: boolean) => void>();
export const showEnd = (session: string): void => ends.get(session)?.(false);

/** Working memory set aside: one line saying so, and the handoff that now stands for what came before, on asking. */
function Handoff({ item, name }: { readonly item: Extract<Item, { kind: 'handoff' }>; readonly name: string }) {
  const [open, setOpen] = useKept(`handoff:${name}`, false);
  // Set aside without a handoff: the note is the program's own words, and there is nothing to read.
  if (item.by === 'app') return <>{t('上下文已满，已省略较早内容（完整记录保留）')}</>;
  return (
    <>
      <span data-told="">{t('已压缩上下文')}</span>
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('收起摘要') : t('查看摘要')}
      </button>
      {open ? (
        <div className="handoff-note">
          <Markdown text={item.note} />
        </div>
      ) : null}
    </>
  );
}

/** What a turn's rows depend on besides the turn. */
interface Around {
  /** Whose turn it is: its steps, pictures and outputs are asked of that session. */
  readonly session: string;
  readonly project: string;
  /** Of the keys, for turns carried from another session; empty for this one's own. */
  readonly prefix: string;
  /** Nothing in it can be taken back or asked again: a member's, or carried. */
  readonly still: boolean;
  /** It is a member's. */
  readonly member: boolean;
  /** The last turn, with nothing under way: it can be asked again. */
  readonly last: boolean;
  /** It ran while it was looked at, and what was said on the way still stands under its line (`unfolded`). */
  readonly stands: Stands | undefined;
  /** Words of the model's come out after what is in the record of it. */
  readonly speaks: boolean;
  /** Of its members given tasks together, those that keep their place, by the first call of each: they were not waited for, and work, or did until a moment ago, or nothing came after yet. */
  readonly on: string;
  /** What ended in the background began the next turn, which goes on with this one: how it ended is said under that. */
  readonly goneOn: boolean;
  /** What the turns took that it goes on with so. */
  readonly before: Took;
}
/** The line of a turn that is over: `ends`, as it was for as long as the last words come out; `stays`, with what was done, until the next begins. */
type Stands = 'ends' | 'stays';
/** Where the line of a turn stands among its rows, from the one it begins with on: right under the person's words, the last of them, and over all the agent says to them, from the moment they are sent and once it is over. */
const underWords = (rows: readonly Entry[], from = 0): number => Math.max(from, rows.findLastIndex((row) => row.kind === 'person' || row.kind === ENDED_FIRST) + 1);
/** Of the row of what ended in the background and so began the turn, or came with the words that did. */
const ENDED_FIRST = 'work ended-first';

/** What was made of a turn, kept while neither it nor what it depends on changed. `given`: `around` as one string, made once for all the turns it is around. */
const made = new WeakMap<TurnView, { readonly of: string; readonly entries: readonly Entry[] }>();
const givenBy = ({ before, ...around }: Around): string => [getPrefs().language, ...Object.values(around), ...Object.values(before)].join('\n');
function rowsOfTurn(turn: TurnView, around: Around, given: string, changed?: TurnThatChanged, asides: readonly Aside[] = []): readonly Entry[] {
  const of = changed === undefined && asides.length === 0 ? given : [given, ...(changed === undefined ? [] : [changed.over, ...changed.recorded]), ...asides.map((one) => one.of)].join('\n');
  const had = made.get(turn);
  if (had?.of === of) return had.entries;
  const entries = turnEntries(turn, around, changed, asides).map((entry) => (around.prefix === '' ? { ...entry, of: turn.n } : entry));
  made.set(turn, { of, entries });
  return entries;
}

interface Said {
  readonly text: string;
}
/** A goal the model set, in a turn before the `n`th, is told by the step that set it: its words do not stand as the person's. */
function personsOf(rows: readonly Entry[], turns: readonly TurnView[], n: number): readonly Entry[] {
  const goal = rows.find((row) => row.key.endsWith(GOAL));
  return goal?.find !== undefined && setByModel(turns.slice(0, n), goal.find()) ? rows.filter((row) => row !== goal) : rows;
}
/** An answer's words in the pieces it is drawn in, the same objects for the same line, so a row drawn for them stays as drawn. */
const saidBy = new WeakMap<Item, readonly Said[]>();
function saidIn(item: Extract<Item, { kind: 'words' }>, text: string): readonly Said[] {
  const had = saidBy.get(item);
  if (had !== undefined) return had;
  const said = piecesAt(text, cutsOf(text)).map((piece) => ({ text: piece }));
  saidBy.set(item, said);
  return said;
}

/** A guess at the height of words before they are drawn: lines of about 46 characters, room between paragraphs. */
const guessOf = (text: string): number => text.split('\n').reduce((sum, line) => sum + (line === '' ? 4 : Math.ceil(line.length / 46) * 23), 24);
/** The same for a piece of the words streaming, by how many characters it has: it is drawn soon, and measured then. */
const PIECE_HEIGHT = 0.7;
const NOTE_HEIGHT = 20;
/** How the key of what was thought for an answer ends. */
const THOUGHT = '.thought';
/** How the key of a goal's own words ends. */
const GOAL = ' goal';
const LINE_HEIGHT = 36;

/** The model changed: which two. */
function Switched({ from, to }: Switch): ReactNode {
  const titled = useModelTitle();
  return (
    <span>
      {t('已切换模型：{from} → {to}')
        .split(/\{(from|to)\}/)
        .map((part, at) => (at % 2 === 0 ? part : <code key={at}>{titled(part === 'from' ? from : to)}</code>))}
    </span>
  );
}

/** Another model answered in the place of the one asked, or could not. */
const StoodIn = ({ line }: { readonly line: StandInLine }): ReactNode => <span title={line.standIn?.error}>{standInWords(line, useModelTitle())}</span>;

/** Something of the model said between the rows of a turn, before what came after `line`; `of` changes when it does. */
interface Aside {
  readonly line: number;
  readonly of: string;
  readonly body: ReactNode;
  /** It happened while the turn ran: said before how it ended. */
  readonly during?: true;
  /** What is more than a line: its row's key, which stays as it changes, and the rest of the row. */
  readonly row?: Pick<Entry, 'key' | 'kind' | 'guess' | 'find'>;
}
const asideRow = (one: Aside): Entry => ({ key: one.of, kind: 'note', guess: NOTE_HEIGHT, ...one.row, said: one.row !== undefined, body: one.body });
/** By turn: the model changed, a picture it was not sent, another that answered in its place, a command the person ran. */
function asidesOf({ lines, id: session, project, model, running }: Shown): ReadonlyMap<number, readonly Aside[]> {
  const found = new Map<number, Aside[]>();
  const add = (turn: number, aside: Aside): void => void found.set(turn, [...(found.get(turn) ?? []), aside]);
  const switched = (turn: number, one: Switch): void => add(turn, { line: one.line, of: `switch${String(one.line)}${one.to}`, body: <Switched {...one} /> });
  for (const [turn, switches] of switchesIn(lines)) for (const one of switches) switched(turn, one);
  const ahead = running ? undefined : switchAhead(lines, model);
  if (ahead !== undefined) switched(ahead.turn, ahead);
  for (const [turn, unseen] of unseenIn(lines)) for (const one of unseen) add(turn, { line: one.line, of: `unseen${String(one.line)}${one.why}`, body: unseenWords(one), during: true });
  for (const [turn, answers] of standInsIn(lines)) for (const one of answers) add(turn, { line: one.line, of: `standin${String(one.line)}`, body: <StoodIn line={one} />, during: true });
  for (const one of commandsIn(lines)) {
    const { end } = one;
    const printed = Math.min(12, (end?.text ?? '').split('\n').length) * 18;
    add(one.turn, {
      line: one.line,
      of: `ran${String(one.line)}${end === undefined ? '' : 'over'}`,
      body: <OwnRun session={session} project={project} one={one} />,
      row: { key: `ran${String(one.line)}`, kind: 'ran', guess: 60 + printed, find: () => wordsOfRun(one) },
      ...(one.during ? { during: true } : {}),
    });
  }
  for (const asides of found.values()) asides.sort((a, b) => a.line - b.line);
  return found;
}

/** `changed`: what it changed, by the record; nothing for a turn carried from another session. `asides`: what is said of the model since it began. */
function turnEntries(turn: TurnView, { session, project, prefix, still, member, last, stands, speaks, on, goneOn, before }: Around, changed: TurnThatChanged | undefined, asides: readonly Aside[]): Entry[] {
  const entries: Entry[] = [];
  const note = (key: string, body: ReactNode, find?: Entry['find']): void => void entries.push({ key, kind: 'note', said: false, guess: NOTE_HEIGHT, body, find });
  const live = turn.state === 'running';
  const keys = keysOf(turn, prefix);
  const parted = (after: number, before: number): boolean => asides.some((one) => one.line > after && one.line < before);
  /** Those said so far: one stands before what came after it. */
  let said = 0;
  const sayUntil = (line: number): void => {
    for (let one = asides[said]; one !== undefined && one.line < line; one = asides[(said += 1)]) entries.push(asideRow(one));
  };
  const work = workOf(turn.items, keys);
  /** Its steps and what was thought are in its line, not in rows. */
  const lined = live || stands !== undefined;
  /** One step alone is a line of its own, with all that was thought. */
  const alone = work.calls.length === 1 && work.news.size === 0;
  const steps = (key: string, { calls, thoughts }: Pick<Extract<Piece, { kind: 'steps' }>, 'calls' | 'thoughts'>): Entry => ({
    key,
    kind: 'work',
    said: false,
    guess: LINE_HEIGHT,
    find: () => workWords(calls, project),
    body: <Steps session={session} project={project} name={key} calls={calls} thoughts={thoughts} />,
    part: { kind: 'steps', key, calls, thoughts },
  });
  const thoughtRow = (of: Thinking): Entry => {
    const body = <Thought session={session} thinking={of} />;
    // What is thought, or handed over, is found where it is opened.
    return { key: of.key, kind: 'agent', said: false, guess: LINE_HEIGHT, find: () => '', body, part: { kind: 'thought', key: of.key, body, thinking: of } };
  };
  /** The last row of thinking, and which it is: while nothing is shown under it, what is thought next goes into it. */
  let thinking: { readonly at: number; readonly of: Thinking } | undefined;
  const think = (more: Thinking): void => {
    if (lined || alone) return;
    const before = thinking?.at === entries.length - 1 ? thinking : undefined;
    const of = joined(before?.of, more);
    thinking = { at: before?.at ?? entries.length, of };
    entries[thinking.at] = thoughtRow(of);
  };
  const draw = (piece: Piece): void => {
    const { key } = piece;
    if (piece.kind === 'steps') {
      if (lined || alone) entries.push({ key, kind: PASSED, said: false, guess: 0, body: null, part: piece });
      // One step alone stands where the line did, whatever was said before it.
      if (!lined) entries.splice(alone ? underWords(entries) : entries.length, 0, steps(key, alone ? work : piece));
    } else if (piece.kind === 'thought') think(piece.thinking);
    else if (piece.kind === 'crew') {
      const { calls } = piece;
      const { id } = calls[0]!;
      const stays = on.split('\n').includes(id);
      entries.push({ key, kind: stays ? CREW_ON : 'work', said: false, guess: LINE_HEIGHT + calls.length * 50, find: () => wordsOfCrew(calls, session), body: <CrewTree session={session} project={project} name={id} calls={calls} live={live} />, ...(stays ? {} : { part: { kind: 'crew', key, calls } }) });
    } else {
      const { calls } = piece;
      entries.push({ key, kind: 'asked', said: true, guess: 24 + calls.length * 52, find: () => askedText(calls), body: <Asked calls={calls} live={live} session={session} /> });
    }
  };
  // The answer the turn ends with, under its line.
  const ending = prefix === '' && !live && turn.state !== 'failed' && !goneOn ? endsWith(turn.items) : undefined;
  /** All that was thought, or the one step with it, as a row. */
  const brief = ({ calls, thoughts }: Work): Entry => (calls.length === 0 ? thoughtRow(thoughts.get('')!) : steps(calls[0]!.id, { calls, thoughts }));
  /** What ended in the background and was told at one place is one row: over the turn's line where it came first, else of it. */
  const told = (news: readonly EndedNews[], first: boolean): void => {
    const [key, body] = [`${prefix}${news[0]!.key}`, <EndedRows session={session} news={news} standing />];
    const find = (): string => wordsOfEnded(news);
    if (first) entries.push({ key, kind: ENDED_FIRST, said: false, guess: LINE_HEIGHT, find, body });
    else entries.push({ key, kind: lined ? PASSED : 'work', said: false, guess: lined ? 0 : LINE_HEIGHT, find, body: lined ? null : body, part: { kind: 'news', key, news } });
  };
  let drawn = -1;
  for (const [at, item] of turn.items.entries()) {
    if (at <= drawn) continue;
    sayUntil(item.line);
    const ended = newsAt(turn.items, at);
    if (ended !== undefined) {
      const news: EndedNews[] = [];
      for (let to = at, one: ReturnType<typeof newsAt> = ended; one !== undefined; one = newsAt(turn.items, (to += 1))) {
        if (one.ended !== 'quiet') news.push(one.ended);
        drawn = to;
        if (to + 1 >= turn.items.length) break;
      }
      if (news.length > 0) told(news, ended.first);
      continue;
    }
    const run = runAt(turn.items, keys, at, parted, live);
    if (run !== undefined) {
      drawn = run.to;
      for (const piece of run.pieces) draw(piece);
      continue;
    }
    const key = keys[at]!;
    if (item.kind === 'words') {
      // The request for a handoff, and the handoff coming in after it: shown once it is set in place.
      if (handoffFrom(turn.items, at) !== undefined) continue;
      const text = textOf(item);
      if (item.who === 'person' || item.who === 'lead') {
        entries.push({ key, kind: 'person', said: true, guess: Math.min(guessOf(text), 320) + 40, find: () => messageOf(text, item.parts), body: <PersonWords text={text} turn={turn} project={project} at={item.typedAt ?? item.at} parts={item.parts} session={session} {...(still ? { still: true } : {})} {...(item.typedAt !== undefined ? { tag: t('补充|tag') } : item.who === 'lead' ? { tag: t('主会话') } : {})} /> });
      } else if (item.who === 'agent') {
        const pieces = saidIn(item, text);
        const thought = item.parts.flatMap((part) => (part.type === 'think' ? [part.text] : [])).join('\n');
        if (thought.trim() !== '') think({ key: `${key}${THOUGHT}`, text: thought, ...(item.thinkMs === undefined ? {} : { ms: item.thinkMs }) });
        if (pieces.length === 1 && text.trim() === '') continue;
        for (const [n, said] of pieces.entries()) {
          const more = n < pieces.length - 1;
          const body = <Answer session={session} said={said} turn={prefix === '' ? turn.n : undefined} aside={!member} more={more} whole={pieces.length > 1 && !more ? text : undefined} ends={at === ending?.at} />;
          entries.push({ key: pieceKey(key, n), kind: 'agent', said: !more, on: n > 0, guess: guessOf(said.text), find: () => said.text, body, part: { kind: 'words', key: pieceKey(key, n), text: said.text, body, on: n > 0, at: item.at } });
        }
      } else {
        // The program's words to the model: one line where the person would want to know, else nothing (`appwords.ts`).
        const earlier = foundOf(text);
        const line = earlier !== undefined && earlier.length > 0 ? <Found earlier={earlier} /> : appWords(text);
        const begun = goalBegun(text);
        if (begun !== undefined) entries.push({ key: `${key}${GOAL}`, kind: 'person', said: true, guess: Math.min(guessOf(begun), 320) + 40, find: () => begun, body: <PersonWords text={begun} turn={turn} project={project} at={item.at} parts={[]} session={session} tag={t('目标')} /> });
        if (line !== undefined) note(key, line, typeof line === 'string' ? () => line : undefined);
      }
    } else if (item.kind === 'handoff') {
      note(key, <Handoff item={item} name={`${session}:${key}`} />, item.by === 'app' ? undefined : () => '');
    } else if (item.kind === 'crowded') {
      note(key, crowdedWords(item));
    }
  }
  // What was said on the way is told from the last words by the steps between them, in the order they were taken.
  const until = lastWords(entries, speaks);
  entries.splice(0, entries.length, ...entries.flatMap((entry, at) => (entry.kind === PASSED ? [] : at < until && entry.part?.kind === 'words' ? [{ ...entry, along: true as const }] : [entry])));
  if (prefix !== '') return [...withCourses(turn, entries, { session, project, brief }).entries];
  if (live) {
    sayUntil(Infinity);
    return entries;
  }
  for (let one = asides[said]; one?.during === true; one = asides[(said += 1)]) entries.push(asideRow(one));
  const { entries: its, whole } = lined ? { entries: [...entries], whole: endedWell(turn) && work.calls.length > 1 && work.calls.length === stepsTold(turn) } : withCourses(turn, entries, { session, project, brief });
  entries.splice(0, entries.length, ...its);
  // The turn's line has said nothing yet of how it ended (`Conversation`): what the turn changed comes once that is put
  // in place, not before it.
  if (stands === 'ends') return entries;
  if (stands === 'stays') {
    const [key, first] = [lineName(turn.n), work.calls[0]];
    const ms = turn.ended === undefined ? undefined : Date.parse(turn.ended) - Date.parse(turn.started);
    if (alone || (first === undefined && work.news.size === 0 && work.thoughts.has(''))) entries.splice(underWords(entries), 0, { ...brief(work), key });
    else if (first !== undefined || work.news.size > 0) entries.splice(underWords(entries), 0, { key, kind: 'work course-row', said: false, guess: LINE_HEIGHT, find: () => workWords(work.calls, project), body: <Course session={session} project={project} name={key} chapters={chaptersOf([{ kind: 'steps', key, ...work }])} ms={ms} /> });
  }
  const shown = pagesShown(turn.items);
  if (changed?.over === true || shown.length > 0) {
    entries.push({
      key: `changed${String(turn.n)}`,
      kind: 'changes',
      said: false,
      guess: (changed?.over === true ? 96 : 0) + shown.length * 42,
      body: changed?.over === true ? <TurnCard id={session} project={project} turn={turn.n} after={turn.after} changed={changed} still={member} shown={shown} pictured={picturesIn(turn.items.flatMap((item) => (item.kind === 'words' && item.who === 'agent' ? item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])) : [])).join('\n'), project).join('\n')} /> : <ShownPages session={session} project={project} shown={shown} />,
    });
  }
  const end = `end${String(turn.n)}`;
  if (goneOn) {
    sayUntil(Infinity);
    return entries;
  }
  if (turn.state === 'failed') entries.push({ key: end, kind: 'ended', said: false, guess: last ? 130 : NOTE_HEIGHT, find: () => turn.error ?? '', body: <FailureCard turn={turn} last={last && !still} /> });
  // A turn of its own that only set the working memory aside says so already.
  // Nothing was asked of the model (the program only noted something, as when a side question became a session): no end to say.
  else if (turn.state !== 'done' || turn.items.some((item) => item.kind !== 'handoff' && !(item.kind === 'words' && item.who === 'app'))) entries.push({ key: end, kind: 'ended', said: false, guess: NOTE_HEIGHT, body: <Foot turn={turn} last={last && !still} said={whole} before={before} answer={ending === undefined ? undefined : { text: ending.text, turn: turn.n, session, aside: !member }} /> });
  sayUntil(Infinity);
  return entries;
}

/** The answer a turn ends with: which of its things that is, and its words. None where something was done after the last words. */
function endsWith(items: readonly Item[]): { readonly at: number; readonly text: string } | undefined {
  const at = items.findLastIndex((one) => one.kind !== 'words' || one.who !== 'app');
  const one = items[at];
  const text = one?.kind === 'words' && one.who === 'agent' && handoffFrom(items, at) === undefined ? textOf(one) : '';
  return text.trim() === '' ? undefined : { at, text };
}

/** Stands for steps that have no row where they were taken, until it is known which words they came after. */
const PASSED = 'passed';
/** Of the row of members that go on. */
const CREW_ON = 'work crew-on';
/** What is noted of a step stands under the line its step is folded into, and so do members that go on. */
const beside = ({ kind }: Entry): boolean => kind.startsWith('note') || kind === CREW_ON;
const stepsIn = (parts: readonly CoursePart<ReactNode>[]): number => parts.reduce((sum, part) => sum + ('calls' in part ? part.calls.length : 0), 0);
const tellsIn = (parts: readonly CoursePart<ReactNode>[]): boolean => parts.some(({ kind }) => kind === 'news');

/** The rows of a turn that is over, with the way to its last words as one line. `whole`: that line says all its steps and all its time. */
function withCourses(turn: TurnView, rows: readonly Entry[], { session, project, brief }: { readonly session: string; readonly project: string; readonly brief: (work: Work) => Entry }): { readonly entries: readonly Entry[]; readonly whole: boolean } {
  const all = folded<Entry, ReactNode>(rows, beside);
  const lines = all.filter((one) => 'line' in one).map(({ line }) => stepsIn(line)).filter((steps) => steps > 1);
  const whole = endedWell(turn) && lines.length === 1 && lines[0] === stepsTold(turn);
  const entries = all.map((one, n): Entry => {
    if ('row' in one) return one.row;
    const name = `course:${one.rows[0]!.key}`;
    const next = all[n + 1];
    const after = next !== undefined && 'row' in next && next.row.part?.kind === 'words' ? next.row.part.at : undefined;
    const chapters = chaptersOf(one.line, after ?? turn.ended);
    const steps = stepsIn(one.line);
    if (steps < 2 && !tellsIn(one.line)) return brief(steps === 1 ? chapters[0]! : { calls: [], news: new Map(), thoughts: new Map([['', one.line.flatMap((part) => (part.kind === 'thought' ? [part.thinking] : [])).reduce((before, more) => joined(before, more))]]) });
    const ms = whole && turn.ended !== undefined ? Date.parse(turn.ended) - Date.parse(turn.started) : tookIn(one.line, after ?? turn.ended);
    return {
      key: name,
      kind: 'work course-row',
      said: false,
      guess: LINE_HEIGHT,
      find: () => wordsOfCourse(chapters, project, session),
      open: (says) => openCourse(session, name, chapters, project, says),
      holds: one.rows.map(({ key }) => key),
      body: <Course session={session} project={project} name={name} chapters={chapters} ms={ms} />,
    };
  });
  return { entries, whole };
}

/** The turns of what a fork carries on from, read once. */
const carriedTurns = new WeakMap<object, readonly TurnView[]>();

interface Shown extends Pick<SessionState, 'id' | 'project' | 'running' | 'member' | 'carried' | 'lines' | 'spoken' | 'unsaved' | 'model'> {
  /** The next turn is on its way (`work.ts`). */
  readonly begun: boolean;
  /** What its members are at (`tasksAtWork`), or were until a moment ago (`justended.ts`). */
  readonly tasks: string;
  /** Of the members that keep their place, those that are being read (`crewsRead`). */
  readonly read: string;
}

/** The members of a turn given tasks together that were not all waited for. */
const crewsThatGoOn = ofTurn((turn) => turn.items.flatMap((item) => (item.kind === 'work' ? [...crewsIn(item.calls).values()].filter(goesOn) : [])));

const topOf = (row: HTMLElement): number => row.getBoundingClientRect().top;
/** What the keyboard is on, and where a selection begins and ends. */
function heldNow(): readonly (Node | null)[] {
  const selection = document.getSelection();
  return [document.activeElement, ...(selection === null || selection.isCollapsed ? [] : [selection.anchorNode, selection.focusNode])];
}
/** Of the members that keep their place on the page, those that are being read, by the first call of each: the branch of one is open, or the keyboard or a selection is among them. They keep it until that is over. */
function crewsRead(column: HTMLElement | null): string {
  const rows = [...(column?.querySelectorAll<HTMLElement>('.crew-on') ?? [])];
  if (rows.length === 0) return '';
  const held = heldNow();
  return rows.flatMap((row) => (row.querySelector('.branch-line[aria-expanded="true"]') !== null || held.some((one) => one !== null && row.contains(one)) ? [row.querySelector<HTMLElement>('.crew')?.dataset['crew'] ?? ''] : [])).join('\n');
}

/** Around the turns of its own, but for the last. */
const aroundOf = ({ id, project, member }: Shown): Around => ({ session: id, project, prefix: '', still: member !== undefined, member: member !== undefined, last: false, stands: undefined, speaks: false, on: '', goneOn: false, before: NOTHING_YET });

/** Nothing of a turn is there to say it at: it could not begin, or what is missing was no turn's. */
const nowhere = (unsaved: string): TurnView => ({ n: 0, after: 0, by: 'person', state: 'failed', error: unsaved, started: '', items: [], steps: 0, tokens: 0, changed: [] });

/** Of the row that is the line of the turn under way. */
const DOING = 'doing';
/** Of the rows of words on their way into the record. */
const GOING = 'going:';
/** When the person's words came into a session on their way to the record: there they are in another row, which goes on coming in. */
const wentIn = new Map<string, number>();
const COMES_IN_MS = 200;
const NONE_SPOKEN: Shown['spoken'] = [];
const NO_LINES: readonly Line[] = [];

/** `speaking`: words of the model's are streaming, and where the pieces of them after the first begin; `asking`: a key waits for the person. */
function entriesOf(session: Shown, turns: readonly TurnView[], undos: ReturnType<typeof transcript>['undos'], restores: ReturnType<typeof transcript>['restores'], speaking: readonly number[] | undefined, asking: boolean, stands: ReadonlyMap<number, Stands>): Entry[] {
  const entries: Entry[] = [];
  const note = (key: string, body: ReactNode): void => void entries.push({ key, kind: 'note', said: false, guess: NOTE_HEIGHT, body });
  const changed = turnsThatChanged(session.lines, session.running);
  /** The undos made after a turn; the very last thing that happened can be taken back from its line. */
  const latest = session.running || session.member !== undefined ? Infinity : (session.lines.findLast((line) => line.kind === 'undo' || line.kind === 'turn-start')?.line ?? 0);
  const undoNotes = (after: number): readonly Aside[] => [
    ...undos.filter((undo) => undo.afterTurn === after).map((undo) => ({ line: undo.line, of: `undo${String(undo.line)}`, body: <UndoNote session={session} undo={undo} last={undo.line >= latest} /> })),
    ...restores.filter((restore) => restore.afterTurn === after).map((restore) => ({ line: restore.line, of: `restore${String(restore.lines[0]!)}`, body: <RestoreNote session={session} restore={restore} last={restore.line >= latest} /> })),
  ];
  const asides = asidesOf(session);
  /** What was done after a turn, in the order it was done: all that is told of it from its first undo on stands with that, not with the turn. */
  const since = (after: number): { readonly its: readonly Aside[] | undefined; readonly then: readonly Entry[] } => {
    const [notes, its] = [undoNotes(after), asides.get(after)];
    const from = Math.min(...notes.map(({ line }) => line));
    const later = (one: Aside): boolean => one.during !== true && one.line > from;
    return { its: its?.some(later) === true ? its.filter((one) => !later(one)) : its, then: [...notes, ...(its?.filter(later) ?? [])].toSorted((a, b) => a.line - b.line).map(asideRow) };
  };
  entries.push(...since(0).then);
  if (session.member !== undefined) {
    const { lead } = session.member;
    note('member', (
      <>
        {t('成员 {name} 的执行过程', { name: session.member.name })}
        <button type="button" className="link" onClick={() => void actions.open(lead)}>
          {t('回到主会话')}
        </button>
      </>
    ));
  }
  // A fork: the conversation it carries on from first, then a line where it begins.
  for (const [index, carried] of (session.carried ?? []).entries()) {
    const shown = carriedTurns.get(carried) ?? transcript(carried.lines, carried.turn).turns;
    carriedTurns.set(carried, shown);
    const around: Around = { session: carried.session, project: session.project, prefix: `c${String(index)}:`, still: true, member: session.member !== undefined, last: false, stands: undefined, speaks: false, on: '', goneOn: false, before: NOTHING_YET };
    const given = givenBy(around);
    for (const [n, turn] of shown.entries()) entries.push(...personsOf(rowsOfTurn(turn, around, given), shown, n));
    note(`carried${String(index)}`, t('以上来自「{title}」第 {turn} 轮及之前；新会话从这里开始', { title: carried.title, turn: carried.turn }));
  }
  const last = turns.at(-1);
  const line = lineOf(session.lines, turns, session.begun || session.spoken.some((one) => !one.joins));
  /** Its last words are still coming out: its line stands over them as it did. */
  const ending = line.over !== undefined && stands.get(last!.n) === 'ends';
  // Before the first turn.
  entries.push(...(since(0).its ?? []).map(asideRow));
  const speaks = (line.runs || line.going || ending) && speaking !== undefined && !line.handoff;
  const around = aroundOf(session);
  const given = givenBy(around);
  const read = session.read.split('\n');
  /** Where the turn under way begins. */
  let began = entries.length;
  /** Of the turns the next goes on with. */
  let sofar = NOTHING_YET;
  for (const [n, turn] of turns.entries()) {
    const at = entries.length;
    const then = since(turn.n);
    if (turn === last) began = at;
    const on = crewsThatGoOn(turn).flatMap((crew) => (turn === last || stillAt(crew, session.tasks) || read.includes(crew[0]!.id) ? [crew[0]!.id] : [])).join('\n');
    const after = turns[n + 1];
    const goneOn = after !== undefined && endedWell(turn) && wokenBy(after) && then.then.length === 0;
    const its = turn === last || on !== '' || goneOn || sofar.tokens > 0 || stands.has(turn.n) ? { ...around, goneOn, before: sofar, on, speaks: speaks && turn === last, stands: turn.state === 'running' ? undefined : ending && turn === last ? 'ends' as const : stands.has(turn.n) ? 'stays' as const : undefined, last: turn === last && !session.running } : around;
    sofar = goneOn ? tookWith(sofar, turn) : NOTHING_YET;
    entries.push(...personsOf(rowsOfTurn(turn, its, its === around ? given : givenBy(its), changed.get(turn.n), then.its), turns, n));
    // The row where the turn begins, for going to it (`place.ts`).
    if (entries[at] !== undefined) entries[at] = beginning(entries[at], turn.n);
    entries.push(...then.then);
  }
  // Words that begin a turn stand where they will be in the record until it has them: before what the turn is at, or
  // after all there is while the one before it still ends. Those that join a turn wait over the input (`queue.tsx`).
  const spoken = session.spoken.flatMap(({ parts, who, at, joins }): Entry[] => {
    if (joins) return [];
    const text = textOf({ parts });
    const tag = who === 'lead' ? t('主会话') : undefined;
    return [{ key: `${GOING}${at}`, kind: 'person', said: true, guess: Math.min(guessOf(text), 320) + 40, find: () => messageOf(text, parts), body: <PersonWords text={text} turn={{ n: 0, after: 0 }} project={session.project} at={at} parts={parts} session={session.id} still {...(tag === undefined ? {} : { tag })} /> }];
  });
  const next = last?.state === 'running';
  if (!next && !ending) began = entries.length;
  if (!next) entries.push(...spoken);
  if (line.runs || line.going || ending) {
    if (speaks) {
      for (const [n, from] of [0, ...speaking].entries()) {
        const to = speaking[n];
        entries.push({ key: pieceKey(line.speaks, n), kind: 'agent', said: to === undefined, on: n > 0, guess: to === undefined ? 40 : (to - from) * PIECE_HEIGHT, find: () => (getState().sessions[session.id]?.live ?? '').slice(from, to), body: <Answer session={session.id} from={from} to={to} /> });
      }
    }
    if (next) entries.push(...spoken);
    const { calls } = line.work;
    // A turn with nothing before its line begins with it.
    const first = next && !entries.some((entry) => entry.of === last.n);
    entries.splice(underWords(entries, began), 0, {
      key: DOING,
      kind: 'work live',
      said: false,
      guess: LINE_HEIGHT,
      body: <TurnLine session={session.id} project={session.project} asking={asking} {...line} />,
      ...(first ? { turn: last.n } : {}),
      of: next ? last.n : undefined,
      find: () => workWords(calls, session.project),
    });
    // The room of what is said at its end (`Foot`): there from the first, so that the last words stay where they are read.
    const n = next || ending ? last!.n : (last?.n ?? 0) + 1;
    entries.push({ key: `end${String(n)}`, kind: 'ended', said: false, guess: NOTE_HEIGHT, of: n, body: <div className="foot" aria-hidden="true">{ending ? null : <AtWork since={next ? last!.started : undefined} session={session.id} />}</div> });
  } else {
    if (session.unsaved !== undefined && last?.error !== session.unsaved) entries.push({ key: 'unsaved', kind: 'ended', said: false, guess: 130, body: <FailureCard turn={nowhere(session.unsaved)} last={session.member === undefined} /> });
  }
  // Keys and the model's questions wait in the input (composer.tsx); the record keeps what was answered.
  return entries;
}

/** How long the turn has been under way, at its foot; while it waits for the person, nothing moves. */
const AtWork = memo(function AtWork({ since, session }: { readonly since: string | undefined; readonly session: string }) {
  const now = useSeconds().getTime();
  const waits = useStore((state) => waitsForYes(state, session) || state.questions.some((one) => one.session === session));
  const ms = now - Date.parse(since ?? '');
  return (
    <span className="at-work">
      {waits ? <i className="dot waiting" /> : <Wave />}
      {ms >= 1000 ? goneOnFor(ms) : null}
    </span>
  );
});

/** The same row, known as where a turn begins: one object for each, so it is not drawn again for this. */
const beginnings = new WeakMap<Entry, Entry>();
function beginning(entry: Entry, turn: number): Entry {
  const had = beginnings.get(entry);
  if (had !== undefined) return had;
  const with_ = { ...entry, turn };
  beginnings.set(entry, with_);
  return with_;
}

/** A turn is over and its last words are still coming out (`stream.ts`, `paced`): lines nearer to it, or to the one before, than this are theirs. */
const LAST_WORDS_MS = 300;
/** Less than this, in px, is a finger that rests on a touchpad; and so long the browser may take to begin what a wheel asked for. */
const LEAST_TURN = 2;
const LIFTS_MS = 200;
/** What each session's rows measured when last drawn, by key: what stands for them while they are not (`windowing.ts`). */
const measured = new Map<string, Map<string, number>>();
/** How long the rows over a turn that is folded take to come down. */
const FOLDS_MS = 200;
/** So long after its turn was over, or after something in it went into a line, what changes in the view still moves. */
const SETTLES_MS = 800;
const measuredIn = (id: string): Map<string, number> => {
  const had = measured.get(id);
  if (had !== undefined) return had;
  const fresh = new Map<string, number>();
  measured.set(id, fresh);
  return fresh;
};

/** Where a view stands: following its end, or at a row, so far under the top of the view; without `offset`, right under the tools over it. */
interface Stand {
  readonly following: boolean;
  readonly key?: string | undefined;
  readonly offset?: number;
}
/** Where each session's view was left. */
const left = new Map<string, Stand>();
/** Where the view on screen stands now. One built anew in its place, as when the language changes, begins before that one is gone. */
const inView = new Map<string, () => Stand>();

/**
 * By session, the turns that ran while they were looked at: what was said on the way stands under their line until it can
 * go into it without anything the person reads moving (`Conversation`). A turn opened from the record has it there from
 * the first.
 */
const unfolded = new Map<string, ReadonlyMap<number, Stands>>();
const NONE_STAND: ReadonlyMap<number, Stands> = new Map();

/** A session whose tab was closed: nothing of its rows is kept but where its view was. */
let tabs = getState().tabs;
subscribe(() => {
  const now = getState().tabs;
  if (now === tabs) return;
  tabs = now;
  for (const kept of [seen, measured, unfolded]) for (const id of kept.keys()) if (!now.includes(id)) kept.delete(id);
});

/** One row. It is measured as it is drawn, and moves in only when it is new. */
const Row = memo(function Row({ entry, tail, fresh, since = 0, came, watch }: { readonly entry: Entry; readonly tail: boolean; readonly fresh: boolean; /** So many ms it has been coming in, under another name. */ readonly since?: number; readonly came: boolean; readonly watch: (row: HTMLElement, key: string) => () => void }) {
  // A piece of an answer goes on with the row before it: its words come in by themselves.
  const [enter] = useState(fresh && entry.on !== true);
  const [inView] = useState(came);
  const [coming] = useState(since === 0 ? undefined : { animationDelay: `${String(-Math.round(since))}ms` });
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (row.current === null ? undefined : watch(row.current, entry.key)), [entry.key, watch]);
  return (
    <div ref={row} style={coming} data-entry={entry.key} data-finds={entry.find === undefined ? undefined : ''} data-turn={entry.turn} data-of={entry.of} className={`msg ${entry.kind}${entry.on === true ? ' goes-on' : ''}${entry.along === true ? ' along' : ''}${tail ? ' tail' : ''}${enter ? ' enter' : ''}`}>
      <Came value={inView}>{entry.body}</Came>
    </div>
  );
});

/** Where a view stands: the row at its top, and how far under it that begins. */
function standOf(box: HTMLElement, following: boolean): Stand {
  const top = box.getBoundingClientRect().top;
  const first = [...box.querySelectorAll<HTMLElement>('[data-entry]')].find((one) => one.getBoundingClientRect().bottom > top);
  return { following, key: first?.dataset['entry'], offset: first === undefined ? 0 : first.getBoundingClientRect().top - top };
}

/** A session by its record alone, with nothing under way in it. */
const resting = (id: string, project: string, lines: readonly Line[]): Shown => ({ id, project, running: false, begun: false, member: undefined, carried: undefined, lines, spoken: NONE_SPOKEN, unsaved: undefined, model: '', tasks: tasksAtWork(getState().members[id]?.members), read: '' });
// The rows of a turn are kept with it: made as its record comes, there are none left to make when all of it is there.
whileRead((id, project, lines) => {
  const session = resting(id, project, lines);
  const around = aroundOf(session);
  const [given, changed, asides] = [givenBy(around), turnsThatChanged(lines, false), asidesOf(session)];
  for (const turn of transcriptOf(lines).turns) if (!made.has(turn)) rowsOfTurn(turn, around, given, changed.get(turn.n), asides.get(turn.n));
});

const unwatched = (): (() => void) => () => undefined;
/**
 * The end of a long conversation whose record is on its way (`opening.ts`): its last turns, just where they stand in the
 * whole that takes their place. It can be scrolled, and the whole goes on from there; nothing in it can be pressed yet.
 */
function Ending({ id, project, lines }: { readonly id: string } & Ahead) {
  const chat = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const its = useMemo(() => ({ session: id, project }), [id, project]);
  const { density } = usePrefs();
  const entries = useMemo(() => {
    const { turns, undos, restores } = transcriptOf(lines);
    const all = entriesOf(resting(id, project, lines), turns, undos, restores, undefined, false, NONE_STAND);
    return all.slice(spanAtEnd(new Rows(all.length, GAPS[density], (at) => all[at]!.guess), window.innerHeight).from);
  }, [id, project, lines, density]);
  useLayoutEffect(() => {
    const [box, content] = [chat.current, column.current];
    if (box === null || content === null) return;
    const toEnd = (): void => {
      if (following.current) box.scrollTop = box.scrollHeight;
    };
    toEnd();
    const heights = measuredIn(id);
    for (const row of content.querySelectorAll<HTMLElement>('[data-entry]')) if (row.offsetHeight > 0) heights.set(row.dataset['entry']!, row.offsetHeight);
    const watching = new ResizeObserver(toEnd);
    watching.observe(content);
    watching.observe(box);
    const stand = (): Stand => standOf(box, following.current);
    inView.set(id, stand);
    return () => {
      watching.disconnect();
      inView.delete(id);
      left.set(id, stand());
    };
  }, [id, entries]);
  return (
    <WordsOf.Provider value={its}>
      <div
        className="chat"
        ref={chat}
        style={{ overflowAnchor: 'none' }}
        onScroll={({ currentTarget: box }) => void (following.current = box.scrollHeight - box.scrollTop - box.clientHeight <= 1)}
      >
        <div className="col" ref={column} inert>
          {entries.map((entry) => (
            <Row key={entry.key} entry={entry} tail={false} fresh={false} came={false} watch={unwatched} />
          ))}
        </div>
      </div>
    </WordsOf.Provider>
  );
}

onEnd((id) => getState().place?.session !== id && left.get(id)?.following !== false && !newsOf(id));

const Coming = () => <div className="chat" />;

export function Conversation({ id }: { readonly id: string }) {
  const there = useStore((state) => state.sessions[id] !== undefined);
  const coming = ahead.use(({ sessions }) => sessions[id]);
  // Gone to a place in it, or back to where it was left: that is not its end.
  const elsewhere = useStore((state) => state.place?.session === id) || left.get(id)?.following === false;
  if (there) return <Whole id={id} />;
  return coming === undefined || elsewhere || newsOf(id) ? <Coming /> : <Ending id={id} {...coming} />;
}

function Whole({ id }: { readonly id: string }) {
  // Only what the rows are made of: words streaming in are followed by the row they are in (`Answer`), nothing else.
  const lines = useStore((state) => state.sessions[id]?.lines ?? NO_LINES);
  const project = useStore((state) => state.sessions[id]?.project ?? '');
  const its = useMemo(() => ({ session: id, project }), [id, project]);
  const running = useStore((state) => state.sessions[id]?.running === true);
  const begun = useBegun(id);
  const member = useStore((state) => state.sessions[id]?.member);
  const carried = useStore((state) => state.sessions[id]?.carried);
  const spoken = useStore((state) => state.sessions[id]?.spoken ?? NONE_SPOKEN);
  const unsaved = useStore((state) => state.sessions[id]?.unsaved);
  /** The model asked next; none while the person is to choose one, and none of a member's: it is its lead's. */
  const model = useStore((state) => (state.sessions[id] === undefined || state.sessions[id].member !== undefined || modelIn(state, id).gone ? '' : state.sessions[id].model));
  /** The conversation it was brought in with, and what of it is open (`imported.ts`). */
  const brought = useStore((state) => broughtWith(state.summaries, id, state.sessions[id]?.carried));
  const reading = useReading(brought?.id);
  const [cutsSoFar] = useState(growingCuts);
  const speaking = useStore((state) => {
    const { live = '' } = state.sessions[id] ?? {};
    return live === '' ? undefined : cutsSoFar(live);
  });
  const asking = useStore((state) => waitsForYes(state, id));
  const tasks = useGoingOn(useStore((state) => tasksAtWork(state.members[id]?.members)), () => {
    // Once the last light is back they go into the line of their turn, and what stands over them comes down.
    folds(rowsDrawn());
  });
  const chat = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [was] = useState(() => inView.get(id)?.() ?? left.get(id));
  const following = useRef(was?.following ?? true);
  const lastTop = useRef(0);
  /** How tall it was when the view was last put somewhere or seen scrolled. */
  const lastTall = useRef(0);
  /** What is read, away from the end. */
  const topmost = useRef<Topmost | undefined>(undefined);
  const standing = useRef<{ readonly rows: Rows; readonly places: ReadonlyMap<string, number> } | undefined>(undefined);
  /** The line of the turn under way has gone over the top of the view: it is kept there (`.line-pin`). */
  const [pinned, setPinned] = useState(false);
  const pin = useRef<HTMLDivElement>(null);
  const pins = (): void => {
    const at = standing.current?.places.get(DOING);
    const row = at === undefined ? null : (column.current?.querySelector<HTMLElement>(`[data-entry="${DOING}"]`) ?? null);
    setPinned(at !== undefined && pin.current !== null && (row === null ? at < (drawn.current?.from ?? 0) : row.getBoundingClientRect().top < pin.current.getBoundingClientRect().top));
  };
  const seenAt = (box: HTMLElement): void => {
    pins();
    lastTop.current = box.scrollTop;
    lastTall.current = box.scrollHeight;
    if (following.current || column.current === null) topmost.current = undefined;
    else if (topmost.current?.part.isConnected !== true || Math.abs(topmost.current.at - box.scrollTop) >= 0.5) topmost.current = topmostIn(box, column.current);
  };
  const view = useRef(900);
  /** How wide the rows were when the view was last put right for it (`keep`). */
  const wide = useRef(0);
  /** When the wheel was last turned up under words that come. */
  const lifted = useRef(-Infinity);
  /** When its turn was over, or a line of its last words came since; endless while one is under way. */
  const ran = useRef(-Infinity);
  useLayoutEffect(() => {
    if (!running) return;
    ran.current = Infinity;
    return () => void (ran.current = performance.now());
  }, [running]);
  /** When something in it was last opened or closed by hand; while a turn is under way, in its line. */
  const pressed = useRef(-Infinity);
  /** How what is written pushes up what stands over it, and when something last went into a line. */
  const gliding = useRef<Gliding | undefined>(undefined);
  const folded = useRef(-Infinity);
  const toItsEnd = (): void => {
    const now = performance.now();
    gliding.current?.toEnd(now - Math.max(ran.current, folded.current) < SETTLES_MS);
  };
  const drawn = useRef<Span | undefined>(undefined);
  const [away, setAway] = useState(!following.current);
  const [unseen, setUnseen] = useState(false);
  const [, redraw] = useState(0);
  // Ended while another was in view: there was nothing to keep in its place, but for someone who had gone up in it.
  useState(() => void (was?.following !== false && unfolded.delete(id)));
  const stands = unfolded.get(id) ?? NONE_STAND;
  // As they are on the page now: what is drawn next must not take them away from under the eyes.
  const crews = crewsRead(column.current);

  const entries = useMemo(() => {
    const { turns: read, undos, restores } = transcriptOf(lines);
    const turns = turnsNow(read, running, unsaved);
    const now = turns.at(-1);
    if (now?.state === 'running' && !stands.has(now.n)) unfolded.set(id, new Map([...stands, [now.n, 'ends']]));
    const own = entriesOf({ id, project, running, begun, member, carried, lines, spoken, unsaved, model, tasks, read: crews }, turns, undos, restores, speaking, asking, stands);
    return brought === undefined ? own : [...importedEntries(brought, reading, turns.length > 0 || carried !== undefined), ...own];
  }, [id, project, running, begun, member, carried, lines, spoken, unsaved, model, tasks, crews, speaking, asking, stands, brought, reading]);

  const { density } = usePrefs();
  const rows = useMemo(() => {
    const heights = measuredIn(id);
    return new Rows(entries.length, GAPS[density], (at) => heights.get(entries[at]!.key) ?? entries[at]!.guess);
  }, [id, entries, density]);
  /** New rows since the last time, which move in; all of them are at rest the first time a session is seen. */
  const { places, fresh, since } = useMemo(() => {
    const known = seen.get(id);
    const places = new Map(entries.map((entry, at) => [entry.key, at]));
    const fresh = new Set<string>();
    // Words that reached the record take the place of the row they had on their way there.
    let landed = known === undefined ? 0 : [...known.keys()].filter((key) => key.startsWith(GOING) && !places.has(key)).length;
    const now = performance.now();
    let since = 0;
    if (known !== undefined) for (const [key, at] of places) {
      if (known.has(key) || key.startsWith('i:') || key.startsWith(LINE)) continue;
      if (key.startsWith(GOING)) wentIn.set(id, now);
      const its = entries[at]!.kind === 'person' && (landed -= 1) >= 0 ? now - (wentIn.get(id) ?? 0) : 0;
      if (its >= COMES_IN_MS) continue;
      since ||= its;
      fresh.add(key);
    }
    seen.set(id, places);
    return { places, fresh, since };
  }, [id, entries]);
  // Each is new once: scrolled out of sight and back to, it stands there.
  useEffect(() => fresh.clear(), [fresh]);
  /** Rows new since the last time are drawn with the conversation itself when they came while another was in view. */
  const drawnOnce = useRef(false);
  useEffect(() => void (drawnOnce.current = true), []);
  standing.current = { rows, places };
  // The next turn's line stands elsewhere, and nothing was scrolled.
  const lineAt = places.get(DOING);
  useLayoutEffect(pins, [lineAt]);
  /** The last two things said stay in view when a small window fills the page. */
  const tailFrom = useMemo(() => {
    let found = 0;
    for (let at = entries.length - 1; at >= 0; at -= 1) if (entries[at]!.said && (found += 1) === 2) return at;
    return 0;
  }, [entries]);

  /** The time set for the view to rest, while it is dragged past more than itself at a time. */
  const passes = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(passes.current), []);
  /** The rows to draw now, from where the view is. */
  const choose = (): Span => {
    const now = drawn.current === undefined || drawn.current.to > entries.length ? undefined : drawn.current;
    const span = following.current ? spanAtEnd(rows, view.current) : spanAt(rows, lastTop.current, view.current, now, passes.current !== undefined);
    // Rows a selection reaches into stay: it would lose its ends with them.
    const selection = document.getSelection();
    return now !== undefined && selection !== null && !selection.isCollapsed && column.current?.contains(selection.anchorNode) === true ? together(span, now) : span;
  };
  // Brought back where it was left: around that row, or the line it has been folded into since, before anything is measured.
  const back = useRef(was);
  if (drawn.current === undefined && back.current?.following === false) {
    const { key = '' } = back.current;
    const at = entries.findIndex((entry: Entry) => entry.key === key || entry.holds?.includes(key) === true);
    if (at >= 0 && entries[at]!.key !== key) back.current = { following: false, key: entries[at]!.key };
    if (at >= 0) lastTop.current = Math.max(0, roomsOf(rows, { from: at, to: rows.count }).above - (back.current.offset ?? 0));
  }
  drawn.current = choose();
  const { from, to } = drawn.current;
  const rooms = roomsOf(rows, drawn.current);

  const [watcher] = useState(() => {
    const names = new WeakMap<Element, string>();
    const sizes = new ResizeObserver((seen) => {
      for (const { target, borderBoxSize } of seen) {
        const name = names.get(target);
        const height = borderBoxSize[0]?.blockSize ?? 0;
        // Hidden (a small window fills the page, or the row has nothing to say): not its height.
        if (name === undefined || height === 0) continue;
        measuredIn(id).set(name, height);
        const at = standing.current!.places.get(name);
        if (at !== undefined) standing.current!.rows.measured(at, height);
      }
      // Where a row begins was a guess until now, and with it which turn is being read (`spine.tsx`).
      chat.current?.dispatchEvent(new Event(MEASURED));
      // In a view that is not full yet, a row that grows pushes those under it down, and the view stays as tall.
      if (following.current && performance.now() - pressed.current >= PRESSED_MS) toItsEnd();
      // Shorter than they were taken for, the rows may end within the view.
      if (!following.current && drawn.current !== undefined && spanAt(standing.current!.rows, lastTop.current, view.current, drawn.current, passes.current !== undefined) !== drawn.current) redraw((n) => n + 1);
    });
    return { names, sizes };
  });
  const watch = useCallback((row: HTMLElement, key: string) => {
    watcher.names.set(row, key);
    watcher.sizes.observe(row);
    return () => watcher.sizes.unobserve(row);
  }, []);

  /** By how much the rows drawn are shorter than when they were last measured, together; one that is hidden is not. */
  const shrunk = (): number => {
    const heights = measuredIn(id);
    let sum = 0;
    for (const row of chat.current?.querySelectorAll<HTMLElement>('[data-entry]') ?? []) {
      const now = row.offsetHeight;
      if (now > 0) sum += Math.max(0, (heights.get(row.dataset['entry']!) ?? 0) - now - 0.5);
    }
    return sum;
  };

  const toEnd = (smooth: boolean): void => {
    const box = chat.current;
    if (box === null) return;
    // From far away it goes to a screen before the end at once, and glides from there.
    if (smooth && box.scrollHeight - box.scrollTop > box.clientHeight * 3) box.scrollTop = box.scrollHeight - box.clientHeight * 2;
    following.current = true;
    setAway(false);
    setUnseen(false);
    // The rows drawn there are measured on the way: they belong to it.
    if (smooth) folded.current = performance.now();
    if (smooth) gliding.current?.fromHere();
    else gliding.current?.toEnd(false);
  };

  useLayoutEffect(() => {
    ends.set(id, toEnd);
    return () => void ends.delete(id);
  }, [id]);
  const place = useStore((state) => (state.place?.session === id ? state.place : undefined));

  // A tab brought back opens where it was left; a new one at its end.
  useLayoutEffect(() => {
    const box = chat.current;
    if (box === null) return;
    const rowOf = (key: string | undefined): HTMLElement | undefined => [...box.querySelectorAll<HTMLElement>('[data-entry]')].find((row) => row.dataset['entry'] === key);
    const { following: atEnd, key, offset } = back.current ?? { following: true };
    const row = atEnd ? undefined : rowOf(key);
    if (row === undefined) box.scrollTop = box.scrollHeight;
    else box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - (offset ?? (parseFloat(getComputedStyle(box).getPropertyValue('--tools-h')) || 0) + 14);
    seenAt(box);
    const stand = (): Stand => standOf(box, following.current);
    inView.set(id, stand);
    return () => {
      inView.delete(id);
      left.set(id, stand());
    };
  }, [id]);

  // Following, the view keeps to the end as the words grow, line by line, not only when a new entry comes; away, it
  // stays where the person is reading, also when the lines break elsewhere, and says that more has come.
  useLayoutEffect(() => {
    const box = chat.current;
    const content = column.current;
    if (box === null || content === null) return;
    let tall = content.offsetHeight;
    wide.current = content.offsetWidth;
    const glides = new Gliding({ box, content, rows: rowsDrawn, follows: () => following.current, typed: written, seen: () => (seenAt(box), box.dispatchEvent(new Event(GLIDED))) });
    gliding.current = glides;
    const keep = (): void => {
      view.current = box.clientHeight;
      if (!following.current && topmost.current !== undefined && content.offsetWidth !== wide.current) {
        topmost.current = putBack(box, content, topmost.current);
        seenAt(box);
      }
      wide.current = content.offsetWidth;
      if (performance.now() - pressed.current < PRESSED_MS) {
        // Opened by hand under a view at its end: it opens downward, and what was pressed stays under the pointer.
        following.current = box.scrollHeight - box.scrollTop - box.clientHeight - glides.late <= 1;
        glides.stay();
        setAway(!following.current);
        seenAt(box);
      } else if (following.current) {
        const now = performance.now();
        if (ran.current !== Infinity && now - ran.current < LAST_WORDS_MS) ran.current = now;
        toItsEnd();
      } else if (content.offsetHeight > tall && getState().sessions[id]?.running === true) setUnseen(true);
      tall = content.offsetHeight;
    };
    const watching = new ResizeObserver(keep);
    watching.observe(content);
    // The room left for the input is this box's padding: its content box changes when the input grows.
    watching.observe(box);
    return () => {
      watching.disconnect();
      glides.stay();
    };
  }, []);
  // What was brought in is opened in place: the view stays at its beginning, and is back there when it is folded.
  const wasOpen = useRef(reading !== undefined);
  useLayoutEffect(() => {
    const box = chat.current;
    if (box !== null && wasOpen.current !== (reading !== undefined)) {
      following.current = false;
      if (reading === undefined) {
        box.scrollTop = 0;
        seenAt(box);
      }
    }
    if (box !== null && (reading !== undefined || wasOpen.current) && !following.current) setAway(!follows(box));
    wasOpen.current = reading !== undefined;
  }, [entries]);
  useLayoutEffect(() => {
    const box = chat.current;
    if (box !== null && following.current) toItsEnd();
  }, [entries]);

  /** Nothing was said yet: what there is to begin with stands around the input (`newpage.tsx`). */
  const empty = entries.length === 0;
  useLayoutEffect(() => (empty ? nothingSaid(id) : undefined), [empty, id]);

  const rowsDrawn = (): readonly HTMLElement[] => [...(column.current?.querySelectorAll<HTMLElement>('[data-entry]') ?? [])];
  /** Where the rows stood before a turn was folded: those over it come down to where they are now. */
  const stood = useRef<ReadonlyMap<string, number> | undefined>(undefined);
  /** Something goes into a line: at the end of the view they come down by how that is kept (`gliding.ts`). */
  const folds = (all: readonly HTMLElement[]): void => {
    folded.current = performance.now();
    if (!following.current && !reducedMotion()) stood.current = new Map(all.map((row) => [row.dataset['entry']!, topOf(row)]));
  };
  const [again, lookAgain] = useState(0);
  // What was said on the way in a turn that ran in view goes into its line once that moves nothing the person reads: the view is
  // at its end and stays filled, or the next turn has begun; and neither the keyboard nor a selection is in what goes, nor
  // is the line open, or the branch of a member.
  useLayoutEffect(() => {
    const box = chat.current;
    const drawnRows = rowsDrawn();
    if (stood.current !== undefined && box !== null) {
      for (const row of drawnRows) {
        const by = (stood.current.get(row.dataset['entry']!) ?? topOf(row)) - topOf(row);
        if (by !== 0 && Math.abs(by) < box.clientHeight) row.animate([{ transform: `translateY(${String(by)}px)` }, { transform: 'none' }], { duration: FOLDS_MS, easing: MOVES });
      }
      stood.current = undefined;
    }
    const its = unfolded.get(id);
    if (box === null || its === undefined) return;
    const { turns: read, undos, restores } = transcriptOf(lines);
    const turns = turnsNow(read, running, unsaved);
    const last = turns.at(-1);
    // The last words are still coming out: once they are there. Of a turn cut off there is nothing to wait for.
    const out = !running && last?.state === 'done' && its.get(last.n) === 'ends' ? ran.current + LAST_WORDS_MS - performance.now() : 0;
    if (out > 0) {
      const later = setTimeout(() => lookAgain((n) => n + 1), out);
      return () => clearTimeout(later);
    }
    const heights = measuredIn(id);
    const gap = GAPS[getPrefs().density];
    const held = heldNow();
    /** The turn with all of that in its line: what goes for it, and how much shorter the turn is then; undefined where nothing of it is moved. */
    const put = (n: number): { readonly gone: ReadonlySet<string>; readonly less: number } | undefined => {
      const of = (all: readonly Entry[]): readonly Entry[] => all.filter((entry) => entry.of === n && entry.kind !== 'ended' && entry.key !== DOING);
      // The line of the turn under way makes room for the one that stays.
      const doing = n === last?.n ? entries.filter(({ key }) => key === DOING) : [];
      const [now, then] = [of(entries), of(entriesOf({ id, project, running, begun, member, carried, lines, spoken, unsaved, model, tasks, read: crews }, turns, undos, restores, undefined, asking, new Map([...its].filter(([one]) => one !== n))))];
      const without = (some: readonly Entry[], others: readonly Entry[]): readonly Entry[] => some.filter(({ key }) => !others.some((one) => one.key === key));
      const [gone, come] = [without(now, then), without(then, now)];
      const tall = (some: readonly Entry[]): number => some.reduce((sum, { key, guess }) => sum + (heights.get(key) ?? guess) + gap, 0);
      return gone.length + come.length === 0 ? undefined : { gone: new Set(gone.map(({ key }) => key)), less: tall([...gone, ...doing]) - tall(come) };
    };
    const next = new Map(its);
    for (const [n, how] of its) {
      const turn = turns.find((one) => one.n === n);
      if (turn === undefined) next.delete(n);
      if (turn === undefined || turn.state === 'running' || (turn === last && (running || how === 'stays'))) continue;
      const moved = put(n);
      // At the end of a view that stays filled the last words keep their place; so they do under the next turn's.
      const fits = following.current && (turn !== last || box.scrollHeight - box.clientHeight >= Math.max(1, moved?.less ?? 0)) && keptAt(courseName(id, lineName(n))) !== true;
      const reading = drawnRows.some((row) => moved?.gone.has(row.dataset['entry']!) === true && (row.querySelector('.branch-line[aria-expanded="true"]') !== null || held.some((one) => one !== null && row.contains(one))));
      if (moved === undefined || (fits && !reading)) next.delete(n);
      else if (how === 'ends') {
        next.set(n, 'stays');
        if (keptAt(courseName(id, lineName(n))) === true) keepOpen(id, turn);
      }
    }
    if (next.size === its.size && [...next].every(([n, how]) => its.get(n) === how)) return;
    folds(drawnRows);
    unfolded.set(id, next);
    redraw((n) => n + 1);
  }, [entries, running, unsaved, away, again]);

  const leaveEnd = (): void => {
    following.current = false;
    setAway(true);
  };
  /** Draws the row asked for and those around it, and brings it into view: it stood as empty room before. */
  const going = useRef<string | undefined>(undefined);
  const draw = (at: number): void => {
    following.current = false;
    going.current = entries[at]?.key;
    lastTop.current = roomsOf(rows, { from: at, to: rows.count }).above;
    drawn.current = { from: Math.max(0, at - 10), to: Math.min(entries.length, at + 40) };
    redraw((n) => n + 1);
  };
  useLayoutEffect(() => {
    const box = chat.current;
    const row = going.current === undefined || box === null ? undefined : [...box.querySelectorAll<HTMLElement>('[data-entry]')].find((one) => one.dataset['entry'] === going.current);
    if (box === null || row === undefined) return;
    going.current = undefined;
    box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
    seenAt(box);
  });
  // Kept over the view, the line says what goes on; pressed, it is gone to where it stands, and opened there.
  const toLine = (): void => {
    const at = places.get(DOING);
    if (at === undefined) return;
    keep(courseName(id, lineName(transcriptOf(lines).turns.at(-1)?.n ?? 0)), true);
    leaveEnd();
    draw(at);
  };
  usePlace({ place, chat, entries, drawn: drawn.current, draw, arrived: (atEnd) => (atEnd && gliding.current?.stay(), (following.current = atEnd), chat.current !== null && seenAt(chat.current), setAway(!atEnd), atEnd && setUnseen(false)) });

  return (
    <WordsOf.Provider value={its}>
    <div
      className="chat"
      ref={chat}
      // Kept to its end, the view is put there after every change (`keep`). Left on, the browser's own keeping of what is
      // read would move it too, when rows take the place of the room that stood for them: the same to `onScroll` as the
      // person going up, and the end would be lost with no one having touched it.
      style={{ overflowAnchor: away ? 'auto' : 'none' }}
      onClickCapture={(event) => {
        if ((event.target as Element).closest(running ? '.turn-line [aria-expanded]' : '[aria-expanded], .course-cell') !== null) pressed.current = performance.now();
      }}
      // Turned up, the view is let go of at once: what the browser then moves begins with less than a pixel, and the next
      // line, or a row only now as tall as it is, would put the view at its end again before the move is told.
      onWheel={({ deltaY, ctrlKey, target, currentTarget: box }) => {
        if (deltaY > 0) lifted.current = -Infinity;
        if (deltaY > -LEAST_TURN || ctrlKey || !following.current || !turnsUp(target as Element, box)) return;
        lifted.current = performance.now();
        leaveEnd();
      }}
      onScroll={(event) => {
        const box = event.currentTarget;
        // Laid out for another width, the rows are shorter or taller, and that has left the view elsewhere, at the end too:
        // no one went there. What is read is put back in this same frame (`keep`).
        if (!following.current && column.current?.offsetWidth !== wide.current) return;
        const now = performance.now() - lifted.current >= LIFTS_MS && stillFollowing(following.current, { before: lastTop.current, top: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight, tall: lastTall.current }, shrunk);
        // What came while it was away is where it belongs, and does not come up now.
        if (now && !following.current) gliding.current?.stay();
        following.current = now;
        if (!now && Math.abs(box.scrollTop - lastTop.current) > box.clientHeight) {
          window.clearTimeout(passes.current);
          passes.current = window.setTimeout(() => ((passes.current = undefined), redraw((n) => n + 1)), RESTS_MS);
        }
        seenAt(box);
        setAway(!now);
        if (now) setUnseen(false);
        const next = choose();
        if (next.from !== drawn.current?.from || next.to !== drawn.current.to) redraw((n) => n + 1);
      }}
    >
      <div className="col" ref={column}>
        {empty ? null : (
          <>
            {from > 0 ? <div className="undrawn" style={{ height: rooms.above }} /> : null}
            <Passing value={passes.current !== undefined}>
              {entries.slice(from, to).map((entry, at) => (
                <Row key={entry.key} entry={entry} tail={from + at >= tailFrom} fresh={fresh.has(entry.key)} since={entry.kind === 'person' ? since : 0} came={drawnOnce.current && fresh.has(entry.key)} watch={watch} />
              ))}
            </Passing>
            {to < entries.length ? <div className="undrawn" style={{ height: rooms.below }} /> : null}
            <UsedLimbs id={id} />
            <Noted id={id} />
          </>
        )}
      </div>
    </div>
    <div className="line-pin" ref={pin}>
      {pinned ? <SessionLine session={id} onPress={toLine} /> : null}
    </div>
    <Spine session={id} lines={lines} entries={entries} rows={rows} chat={chat} />
    <FindBar session={id} chat={chat} entries={entries} drawn={drawn.current} draw={draw} leaveEnd={leaveEnd} />
    <SelectionBar chat={chat} session={id} aside={member === undefined} />
    {away ? (
      <Leaving as="button" seen={stays()} type="button" className={`to-latest${unseen ? ' unseen' : ''}`} onClick={() => toEnd(true)}>
        <Icon name="down" />
        {unseen ? t('有新内容') : t('回到最新')}
      </Leaving>
    ) : null}
    </WordsOf.Provider>
  );
}
