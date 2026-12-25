/**
 * The conversation: the record read turn by turn (`transcript`), the person's words on their side, the model's as
 * Markdown, the work between them in one line that opens to its steps, what each turn changed, the model's words
 * arriving at an even pace, and the questions waiting for the person where they came up.
 */

import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { foundOf } from '@sccode/session/found';
import { handoffFrom, transcript, type CallView, type Item, type TurnView } from '@sccode/session/transcript';
import { step } from '@sccode/session/words';

import { appWords } from './appwords.ts';
import { Asked, askedText } from './asked.tsx';
import { turnsThatChanged, type TurnThatChanged } from './changed.ts';
import { clock } from './clock.ts';
import { CrewTree } from './crewtree.tsx';
import { readComments } from './comments.ts';
import { Found } from './earlier.tsx';
import { CopyWords, FailureCard, Foot } from './ending.tsx';
import { sizeOf } from './filechange.tsx';
import { FindBar } from './findbar.tsx';
import { follows, stillFollowing } from './follow.ts';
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
import { useKept } from './kept.ts';
import { Markdown } from './markdown.tsx';
import { reducedMotion } from './motion.ts';
import { NewPage } from './newpage.tsx';
import { Noted } from './noted.tsx';
import { CommentsSent } from './notes.tsx';
import { commandsIn } from './ownrun.ts';
import { OwnRun } from './ownruns.tsx';
import { cutsOf, growingCuts, pieceKey, piecesAt } from './pieces.ts';
import { KeptPictures } from './pictures.tsx';
import { usePlace } from './place.ts';
import { getPrefs, usePrefs } from './prefs.ts';
import { sentWith } from './pointing.ts';
import { AnswerActs, ElementSaid, PasteSaid, QuoteSaid, SelectionBar } from './quote.tsx';
import { receiptsOf, type Receipt } from './receipts.ts';
import { lookAtUndo } from './review.ts';
import { openSettings } from './settings/nav.ts';
import { pagesShown } from './shown.ts';
import { ShownPages } from './shownpages.tsx';
import { transcriptOf } from './steady.ts';
import { Steps } from './steps.tsx';
import { actions, getState, modelIn, subscribe, useStore, type Line, type SessionState } from './store.ts';
import { seenAs } from './stepview.ts';
import { joined, runAt, type Piece, type Thinking } from './stretches.ts';
import { answerKeys, firstShown, liveKey, nextShown, visibleText } from './stream.ts';
import { standInsIn, standInWords } from './standin.ts';
import { switchAhead, switchesIn, type Switch } from './switches.ts';
import { unseenIn, unseenWords } from './unseen.ts';
import { TurnCard } from './turncard.tsx';
import { RestoreNote } from './takingback.tsx';
import { backToInput, Rewrite, UndoNote } from './undoing.tsx';
import { MeanwhileLine, useMeanwhile, Waiting } from './waiting.tsx';
import { work } from './work.ts';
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
  /** Its height before it was ever drawn, about. */
  readonly guess: number;
  readonly body: ReactNode;
  /** The first entry of a turn of this session's own: which. */
  readonly turn?: number | undefined;
  /** The turn of this session's own it is in. */
  readonly of?: number | undefined;
  /** The last steps of a turn under way: their line says what the model is at meanwhile. */
  readonly goes?: boolean;
  /** What finding in the session looks through (`findbar.tsx`). */
  readonly find?: (() => string) | undefined;
}

/** What was said, without a long text brought along with it (`name`): that stands on its own below the words. */
const textOf = (item: Pick<Extract<Item, { kind: 'words' }>, 'parts'>): string => item.parts.flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n');

/** A message as its bubble says it: of comments on changes the words, not the code they carry. */
const wordsOf = (text: string): string => {
  const said = readComments(text);
  return said === undefined ? text : [said.typed, ...said.comments.map((comment) => comment.words)].join('\n');
};

/** A long message shows its beginning: so many lines, or characters of one that has few lines. */
const FOLD_LINES = 12;
const FOLD_CHARACTERS = 800;

/** `going`: they are not in the record yet, and what is said of that. */
function PersonWords({ text, turn, tag, at, parts, session, project, still, going }: { readonly text: string; readonly turn: Pick<TurnView, 'n' | 'after'>; readonly tag?: string; readonly at: string | undefined; readonly still?: boolean; readonly going?: string; readonly parts: Extract<Item, { kind: 'words' }>['parts']; readonly session: string; readonly project: string }) {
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
              <span key={n} className="chip sent" title={isCopy(part.path) ? part.name : part.path}>
                <Icon name="doc" />
                <span>{part.name ?? part.path.split(/[\\/]/).at(-1)}</span>
                {part.bytes === undefined ? null : <small>{sizeOf(part.bytes)}</small>}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="acts">
        {at === undefined ? null : <time dateTime={at}>{clock(at)}</time>}
        {text === '' ? null : <CopyWords text={() => wordsOf(text)} label={t('复制')} icon />}
        {tag === undefined && still !== true ? (
          <>
            <Rewrite session={{ id: session, project }} after={turn.after} text={text} pasted={pasted} sent={sent} mentions={mentions} />
            <button type="button" className="least" data-act="fork" title={t('在新会话中继续：包含此前的对话，这条消息放入输入框；本会话和文件不变')} onClick={() => void actions.forkBefore(session, turn.after, () => backToInput(getState().active, text, pasted, mentions, turn.after, session, sent))}>
              <Icon name="branch" />
              <span>{t('从这里另开')}</span>
            </button>
            <button type="button" className="least" title={t('还原本轮及之后修改的文件；先列出将还原的文件')} onClick={() => lookAtUndo(session, turn.after)}>
              <Icon name="undo" />
              <span>{t('回到这一轮之前')}</span>
            </button>
          </>
        ) : null}
        {going === undefined ? null : <span className="on-its-way">{going}</span>}
      </div>
    </>
  );
}

/** From the end of an answer in the stream to its lines in the record, and the step they say. */
const LANDING_MS = 120;

/**
 * The model's thinking above its words: while it thinks, a moving word, the last thing thought and the seconds so far,
 * and then the step it writes, if it says nothing first; once it answers, how long it thought (`ms`, from the record;
 * until then as it was heard; `also`: that is on top of it). The whole of it opens on a click.
 */
function Thought({ session, project, name, text, active, ms, also }: { readonly session: string; readonly project: string; readonly name: string; readonly text: string; readonly active: boolean; readonly ms: number | undefined; readonly also: boolean }) {
  const heard = work.use((now) => (active || (ms !== undefined && !also) ? undefined : now.thought[session]));
  const at = useMeanwhile(session, project, active, 0);
  const [open, setOpen] = useKept(`thought:${name}`, false);
  // Over: said a moment later, or not at all when its step takes this row's place meanwhile (`stretches.ts`).
  const [over, setOver] = useState(!active);
  useEffect(() => {
    if (active) return setOver(false);
    const timer = setTimeout(() => setOver(true), LANDING_MS);
    return () => clearTimeout(timer);
  }, [active]);
  const last = useRef(at);
  if (at !== undefined) last.current = at;
  const now = active ? at : over ? undefined : last.current;
  const seconds = thoughtSeconds(ms === undefined && heard === undefined ? undefined : (ms ?? 0) + (heard ?? 0));
  return (
    <div className={`thought${active ? ' active' : ''}${open ? ' open' : ''}`}>
      <button type="button" className="thought-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="right" />
        {now === undefined ? <span className="word">{active || !over ? t('思考中') : t('已思考')}</span> : <MeanwhileLine now={now} />}
        {active ? now?.time === undefined ? null : <span className="step-time">{now.time}</span> : seconds === undefined ? null : <span className="secs">{t('{n} 秒', { n: seconds })}</span>}
        {active ? <i className="spin" aria-hidden="true" /> : null}
      </button>
      {open ? <div className="thought-body">{text}</div> : null}
    </div>
  );
}

/**
 * An answer: its thinking, if any, above its words. One element from the first streamed character to the record: until
 * `said` is there (its line came), it follows the words of the session as they stream, and nothing else is drawn for
 * them. In the record, what can be done with it is under it: `turn` it belongs to, `aside` whether it can be asked about
 * on the side. A very long one is several of these, a piece in each (`pieces.ts`): `from` and `to` say which of the words
 * streaming are this one's, `more` that others follow, `whole` all of the words, for the last piece in the record.
 */
interface AnswerProps {
  readonly session: string;
  readonly project: string;
  /** For whether its thinking is open. */
  readonly name: string;
  readonly said?: Said;
  readonly turn?: number | undefined;
  readonly aside?: boolean;
  readonly from?: number;
  readonly to?: number | undefined;
  readonly more?: boolean;
  readonly whole?: string | undefined;
  /** Its thinking is in the row over it. */
  readonly bare?: boolean;
  /** Only thinking, and the last row of a turn under way: what the model thinks next goes into it. */
  readonly goes?: boolean;
}
const Answer = memo(function Answer({ session, project, name, said, turn, aside = false, from = 0, to, more = false, whole, bare = false, goes = false }: AnswerProps) {
  const liveText = useStore((state) => (said === undefined ? (state.sessions[session]?.live ?? '').slice(from, to) : ''));
  const liveThought = useStore((state) => (goes || (said === undefined && from === 0 && !bare) ? (state.sessions[session]?.liveThought ?? '') : ''));
  const broken = useStore((state) => said === undefined && state.sessions[session]?.broken === true);
  // Its words stream under it, or the service is asked again (a row at the end says that).
  const elsewhere = useStore((state) => goes && (state.sessions[session]?.live ?? '') !== '');
  const retrying = work.use((now) => goes && now.retrying[session] !== undefined);
  const { text, ms } = said ?? { text: to === undefined ? liveText : liveText.trimEnd(), ms: undefined };
  const thought = bare ? '' : [said?.thought ?? '', liveThought].filter((one) => one !== '').join('\n\n');
  const streaming = said === undefined && to === undefined;
  return (
    <div className={broken ? 'broken' : undefined}>
      {thought === '' ? null : <Thought session={session} project={project} name={`${session}:${name}`} text={thought} active={goes ? !elsewhere && !retrying : streaming && !broken && text === ''} ms={ms} also={goes && liveThought !== ''} />}
      {text === '' ? null : <AgentWords text={text} streaming={streaming} />}
      {said === undefined || text === '' || more ? null : <AnswerActs text={whole ?? text} turn={turn} session={session} aside={aside} />}
    </div>
  );
});

const FRAME_MS = 1000 / 60;
/** Drawing words that took this long leaves too little of a frame for the rest. */
const HEAVY_MS = 5;

/** Whether the row the words are in came while its conversation was in view; elsewhere (`aside.tsx`) it did. */
const Came = createContext(true);

/**
 * The model's words: one row from the first streamed character to the record. What has arrived is
 * laid out as Markdown at once and revealed at an even pace; once in the record the same row goes on revealing the
 * rest, so landing changes nothing on screen. Words read back from the record are shown whole, and those of an answer
 * gone back to while it streams as far as they have come (`firstShown`).
 */
export function AgentWords({ text, streaming }: { readonly text: string; readonly streaming: boolean }) {
  const came = useContext(Came);
  const [shown, setShown] = useState(() => firstShown(text.length, streaming, came));
  const last = useRef(performance.now());
  /** When the words now being drawn were let out, and how long the last ones took to be. */
  const asked = useRef(0);
  const cost = useRef(0);
  useEffect(() => {
    // The answer broke off and began again: its new words are let out from their start.
    if (shown > text.length) return setShown(text.length);
    if (shown === text.length) return;
    // Every frame; every second or third where drawing them takes a good part of one, so scrolling stays smooth.
    const every = 1 + Math.min(2, Math.floor(cost.current / HEAVY_MS));
    const look = (now: number): void => {
      if (now - last.current < (every - 0.5) * FRAME_MS) {
        frame = requestAnimationFrame(look);
        return;
      }
      const next = nextShown(shown, text.length, now - last.current, reducedMotion());
      last.current = now;
      asked.current = performance.now();
      setShown(next);
    };
    let frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [shown, text]);
  useLayoutEffect(() => {
    if (asked.current !== 0) cost.current = performance.now() - asked.current;
    asked.current = 0;
  }, [shown]);
  return <Markdown text={visibleText(text, shown)} streaming={streaming || shown < text.length} />;
}

/** To the end of a conversation shown now, wherever it has been scrolled to: what the person sends is seen where it goes. */
const ends = new Map<string, (smooth: boolean) => void>();
export const showEnd = (session: string): void => ends.get(session)?.(false);

/** What the person said yes or no to, where it happened: quiet, one line each (`receipts.ts`). */
function Answered({ receipt, project }: { readonly receipt: Receipt; readonly project: string }) {
  const { verb, object } = step(receipt.call, project, getPrefs().language);
  const what = (
    <>
      {verb} <code title={object}>{object}</code>
    </>
  );
  switch (receipt.kind) {
    case 'refused':
      return (
        <>
          <Icon name="x" />
          <span>
            {t('已拒绝：')}
            {what}
            {receipt.words === undefined ? null : (
              <>
                {' · '}
                {t('说明|reason')}
                <q>{receipt.words}</q>
              </>
            )}
          </span>
        </>
      );
    case 'session':
    case 'always':
      return (
        <>
          <Icon name="check" />
          <span>
            {receipt.kind === 'session' ? t('已批准：') : t('已批准并保存规则：')}
            {what}
            {receipt.kind === 'session' ? t('（本会话）') : null}
          </span>
          {receipt.kind === 'session' ? null : (
            <button type="button" className="link" onClick={() => openSettings('permissions', 'rules')}>
              {t('查看规则')}
            </button>
          )}
        </>
      );
  }
}

/** The steps of a stretch of work as its rows read when it is open. */
const workWords = (calls: readonly CallView[], project: string): string =>
  calls
    .map((made) => {
      const call = seenAs(made);
      const { verb, object } = step(call, project, getPrefs().language, call.result !== undefined);
      return [`${verb} ${object}`, ...(call.nested.length === 0 ? [] : [workWords(call.nested, project)])].join('\n');
    })
    .join('\n');

/** Working memory set aside: one line saying so, and the handoff that now stands for what came before, on asking. */
function Handoff({ item, name }: { readonly item: Extract<Item, { kind: 'handoff' }>; readonly name: string }) {
  const [open, setOpen] = useKept(`handoff:${name}`, false);
  // Set aside without a handoff: the note is the program's own words, and there is nothing to read.
  if (item.by === 'app') return <>{t('上下文已满，已省略较早内容（完整记录保留）')}</>;
  return (
    <>
      <span>{item.why === 'asked' ? t('已压缩上下文') : item.why === 'full' ? t('上下文接近上限，已压缩，继续执行') : t('已压缩上下文，继续执行')}</span>
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('收起交接摘要') : t('查看交接摘要')}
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
  /** The session waits for a yes of the person's. */
  readonly asking: boolean;
}

/** What was made of a turn, kept while neither it nor what it depends on changed. `given`: `around` as one string, made once for all the turns it is around. */
const made = new WeakMap<TurnView, { readonly of: string; readonly entries: readonly Entry[] }>();
const givenBy = (around: Around): string => [getPrefs().language, ...Object.values(around)].join('\n');
function rowsOfTurn(turn: TurnView, around: Around, given: string, changed?: TurnThatChanged, asides: readonly Aside[] = []): readonly Entry[] {
  const of = changed === undefined && asides.length === 0 ? given : [given, ...(changed === undefined ? [] : [changed.over, ...changed.recorded]), ...asides.map((one) => one.of)].join('\n');
  const had = made.get(turn);
  if (had?.of === of) return had.entries;
  const entries = turnEntries(turn, around, changed, asides).map((entry) => (around.prefix === '' ? { ...entry, of: turn.n } : entry));
  made.set(turn, { of, entries });
  return entries;
}

interface Said {
  readonly thought: string;
  readonly text: string;
  /** How long it thought. */
  readonly ms: number | undefined;
}
/** An answer's words in the pieces it is drawn in, the same objects for the same line, so a row drawn for them stays as drawn. */
const saidBy = new WeakMap<Item, readonly Said[]>();
function saidIn(item: Extract<Item, { kind: 'words' }>, text: string): readonly Said[] {
  const had = saidBy.get(item);
  if (had !== undefined) return had;
  const thought = item.parts.flatMap((part) => (part.type === 'think' ? [part.text] : [])).join('\n');
  const said = piecesAt(text, cutsOf(text)).map((piece, n) => ({ thought: n === 0 ? thought : '', text: piece, ms: item.thinkMs }));
  saidBy.set(item, said);
  return said;
}

/** A guess at the height of words before they are drawn: lines of about 46 characters, room between paragraphs. */
const guessOf = (text: string): number => text.split('\n').reduce((sum, line) => sum + (line === '' ? 4 : Math.ceil(line.length / 46) * 23), 24);
/** The same for a piece of the words streaming, by how many characters it has: it is drawn soon, and measured then. */
const PIECE_HEIGHT = 0.7;
const NOTE_HEIGHT = 20;
const LINE_HEIGHT = 32;

/** The model changed: which two. */
const Switched = ({ from, to }: Switch): ReactNode => (
  <span>
    {t('已切换模型：{from} → {to}，下一次请求起生效')
      .split(/\{(from|to)\}/)
      .map((part, at) => (at % 2 === 0 ? part : <code key={at}>{part === 'from' ? from : to}</code>))}
  </span>
);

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
  for (const [turn, answers] of standInsIn(lines)) for (const one of answers) add(turn, { line: one.line, of: `standin${String(one.line)}`, body: <span title={one.standIn?.error}>{standInWords(one)}</span>, during: true });
  for (const one of commandsIn(lines)) {
    const { command, end } = one;
    const printed = Math.min(12, (end?.text ?? '').split('\n').length) * 18;
    add(one.turn, {
      line: one.line,
      of: `ran${String(one.line)}${end === undefined ? '' : 'over'}`,
      body: <OwnRun session={session} project={project} one={one} />,
      row: { key: `ran${String(one.line)}`, kind: 'ran', guess: 60 + printed, find: () => `${command}\n${end?.text ?? ''}` },
      ...(one.during ? { during: true } : {}),
    });
  }
  for (const asides of found.values()) asides.sort((a, b) => a.line - b.line);
  return found;
}

/** `changed`: what it changed, by the record; nothing for a turn carried from another session. `asides`: what is said of the model since it began. */
function turnEntries(turn: TurnView, { session, project, prefix, still, member, last, asking }: Around, changed: TurnThatChanged | undefined, asides: readonly Aside[]): Entry[] {
  const entries: Entry[] = [];
  const note = (key: string, body: ReactNode): void => void entries.push({ key, kind: 'note', said: false, guess: NOTE_HEIGHT, body });
  const live = turn.state === 'running';
  const answers = answerKeys(turn.n, turn.items);
  const keys = turn.items.map((item, at) => `${prefix}${answers[at] ?? `${String(turn.n)}:${String(item.line)}`}`);
  const parted = (after: number, before: number): boolean => asides.some((one) => one.line > after && one.line < before);
  /** Those said so far: one stands before what came after it. */
  let said = 0;
  const sayUntil = (line: number): void => {
    for (let one = asides[said]; one !== undefined && one.line < line; one = asides[(said += 1)]) entries.push(asideRow(one));
  };
  const steps = (key: string, { calls, thoughts }: Extract<Piece, { kind: 'steps' }>, goes?: true): Entry => ({
    key,
    kind: 'work',
    said: false,
    guess: LINE_HEIGHT,
    find: () => workWords(calls, project),
    body: <Steps session={session} project={project} name={key} calls={calls} thoughts={thoughts} live={live} asking={live && asking} {...(goes === undefined ? {} : { goes })} />,
    ...(goes === undefined ? {} : { goes }),
  });
  /** The last steps, and which row they are. */
  let latest: { readonly at: number; readonly piece: Extract<Piece, { kind: 'steps' }> } | undefined;
  const thoughtRow = ({ key, text, ms }: Thinking, goes?: true): Entry => ({ key, kind: 'agent', said: false, guess: LINE_HEIGHT, body: <Answer session={session} project={project} name={key} said={{ thought: text, text: '', ms }} {...(goes === undefined ? {} : { goes })} />, ...(goes === undefined ? {} : { goes }) });
  /** The last row of thinking, and which it is: while nothing is shown under it, what is thought next goes into it. */
  let thinking: { readonly at: number; readonly of: Thinking } | undefined;
  const thinks = (): typeof thinking => (thinking?.at === entries.length - 1 ? thinking : undefined);
  const think = (more: Thinking): void => {
    const before = thinks();
    const of = joined(before?.of, more);
    thinking = { at: before?.at ?? entries.length, of };
    entries[thinking.at] = thoughtRow(of);
  };
  const draw = (piece: Piece): void => {
    const { key } = piece;
    if (piece.kind === 'steps') {
      entries.push(steps(key, piece));
      latest = { at: entries.length - 1, piece };
      for (const [n, receipt] of receiptsOf(piece.calls).entries()) entries.push({ key: `${key}.r${String(n)}`, kind: 'note receipt', said: false, guess: NOTE_HEIGHT, body: <Answered receipt={receipt} project={project} /> });
      return;
    }
    if (piece.kind === 'thought') think(piece.thinking);
    else if (piece.kind === 'crew') entries.push({ key, kind: 'work', said: false, guess: LINE_HEIGHT + piece.calls.length * 50, find: () => workWords(piece.calls, project), body: <CrewTree session={session} project={project} name={piece.calls[0]!.id} calls={piece.calls} live={live} /> });
    else {
      const { calls } = piece;
      entries.push({ key, kind: 'asked', said: true, guess: 24 + calls.length * 52, find: () => askedText(calls), body: <Asked calls={calls} live={live} session={session} /> });
    }
  };
  let drawn = -1;
  for (const [at, item] of turn.items.entries()) {
    if (at <= drawn) continue;
    sayUntil(item.line);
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
        entries.push({ key, kind: 'person', said: true, guess: Math.min(guessOf(text), 320) + 40, find: () => wordsOf(text), body: <PersonWords text={text} turn={turn} project={project} at={item.typedAt ?? item.at} parts={item.parts} session={session} {...(still ? { still: true } : {})} {...(item.typedAt !== undefined ? { tag: t('补充|tag') } : item.who === 'lead' ? { tag: t('主会话') } : {})} /> });
      } else if (item.who === 'agent') {
        const pieces = saidIn(item, text);
        const { thought, ms } = pieces[0]!;
        const thoughtOf: Thinking = { key, text: thought, ...(ms === undefined ? {} : { ms }) };
        if (pieces.length === 1 && text.trim() === '') {
          if (thought.trim() !== '') think(thoughtOf);
          continue;
        }
        const bare = thought.trim() !== '' && thinks() !== undefined;
        if (bare) think(thoughtOf);
        for (const [n, said] of pieces.entries()) {
          const more = n < pieces.length - 1;
          const body = <Answer session={session} project={project} name={key} said={said} turn={prefix === '' ? turn.n : undefined} aside={!member} more={more} whole={pieces.length > 1 && !more ? text : undefined} {...(bare && n === 0 ? { bare } : {})} />;
          entries.push({ key: pieceKey(key, n), kind: 'agent', said: !more, on: n > 0, guess: guessOf(said.text), find: () => said.text, body });
        }
      } else {
        // The program's words to the model: one line where the person would want to know, else nothing (`appwords.ts`).
        const earlier = foundOf(text);
        const line = earlier !== undefined && earlier.length > 0 ? <Found earlier={earlier} /> : appWords(text);
        if (line !== undefined) note(key, line);
      }
    } else if (item.kind === 'handoff') {
      note(key, <Handoff item={item} name={`${session}:${key}`} />);
    }
  }
  if (prefix !== '') return entries;
  if (live) {
    sayUntil(Infinity);
    // Nothing came after the last steps but what the person answered to them: their line goes on.
    if (latest !== undefined && latest.at === entries.findLastIndex((entry) => entry.kind !== 'note receipt') && handoffFrom(turn.items, turn.items.length - 1) === undefined) entries[latest.at] = steps(latest.piece.key, latest.piece, true);
    const still = thinks();
    if (still !== undefined && handoffFrom(turn.items, turn.items.length - 1) === undefined) entries[still.at] = thoughtRow(still.of, true);
    return entries;
  }
  for (let one = asides[said]; one?.during === true; one = asides[(said += 1)]) entries.push(asideRow(one));
  const shown = pagesShown(turn.items);
  if (changed?.over === true || shown.length > 0) {
    entries.push({
      key: `changed${String(turn.n)}`,
      kind: 'changes',
      said: false,
      guess: (changed?.over === true ? 96 : 0) + shown.length * 42,
      body: changed?.over === true ? <TurnCard id={session} project={project} turn={turn.n} after={turn.after} changed={changed} still={member} shown={shown} /> : <ShownPages session={session} project={project} shown={shown} />,
    });
  }
  const end = `end${String(turn.n)}`;
  if (turn.state === 'failed') entries.push({ key: end, kind: 'ended', said: false, guess: last ? 130 : NOTE_HEIGHT, body: <FailureCard turn={turn} last={last && !still} /> });
  // A turn of its own that only set the working memory aside says so already.
  // Nothing was asked of the model (the program only noted something, as when a side question became a session): no end to say.
  else if (turn.state !== 'done' || turn.items.some((item) => item.kind !== 'handoff' && !(item.kind === 'words' && item.who === 'app'))) entries.push({ key: end, kind: 'ended', said: false, guess: NOTE_HEIGHT, body: <Foot turn={turn} last={last && !still} /> });
  sayUntil(Infinity);
  return entries;
}

/** The turns of what a fork carries on from, read once. */
const carriedTurns = new WeakMap<object, readonly TurnView[]>();

type Shown = Pick<SessionState, 'id' | 'project' | 'running' | 'member' | 'carried' | 'lines' | 'spoken' | 'model'>;

/** Of the rows of words on their way into the record. */
const GOING = 'going:';
const NONE_SPOKEN: Shown['spoken'] = [];

/** `speaking`: words of the model's are streaming, or what it thinks, and where the pieces of the words after the first begin; `worded`: there are words; `asking`: a key waits for the person. */
function entriesOf(session: Shown, turns: readonly TurnView[], undos: ReturnType<typeof transcript>['undos'], restores: ReturnType<typeof transcript>['restores'], speaking: readonly number[] | undefined, worded: boolean, asking: boolean): Entry[] {
  const entries: Entry[] = [];
  const note = (key: string, body: ReactNode): void => void entries.push({ key, kind: 'note', said: false, guess: NOTE_HEIGHT, body });
  const changed = turnsThatChanged(session.lines, session.running);
  /** The undos made after a turn; the very last thing that happened can be taken back from its line. */
  const latest = session.running || session.member !== undefined ? Infinity : (session.lines.findLast((line) => line.kind === 'undo' || line.kind === 'turn-start')?.line ?? 0);
  const undoNotes = (after: number): void => {
    for (const undo of undos) if (undo.afterTurn === after) note(`undo${String(undo.line)}`, <UndoNote session={session} undo={undo} last={undo.line >= latest} />);
    for (const restore of restores) if (restore.afterTurn === after) note(`restore${String(restore.lines[0]!)}`, <RestoreNote session={session} restore={restore} last={restore.line >= latest} />);
  };
  undoNotes(0);
  if (session.member !== undefined) {
    const { lead } = session.member;
    note('member', (
      <>
        {t('成员 {name} 的执行过程。任务来自主会话，结果交回主会话。', { name: session.member.name })}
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
    const around: Around = { session: carried.session, project: session.project, prefix: `c${String(index)}:`, still: true, member: session.member !== undefined, last: false, asking: false };
    const given = givenBy(around);
    for (const turn of shown) entries.push(...rowsOfTurn(turn, around, given));
    note(`carried${String(index)}`, t('以上来自「{title}」第 {turn} 轮及之前；新会话从这里开始', { title: carried.title, turn: carried.turn }));
  }
  const last = turns.at(-1);
  const asides = asidesOf(session);
  // Before the first turn.
  entries.push(...(asides.get(0) ?? []).map(asideRow));
  const around: Around = { session: session.id, project: session.project, prefix: '', still: session.member !== undefined, member: session.member !== undefined, last: false, asking: false };
  const given = givenBy(around);
  for (const turn of turns) {
    const at = entries.length;
    const its = turn === last ? { ...around, last: !session.running, asking } : around;
    entries.push(...rowsOfTurn(turn, its, turn === last ? givenBy(its) : given, changed.get(turn.n), asides.get(turn.n)));
    // The row where the turn begins, for going to it (`place.ts`).
    if (entries[at] !== undefined) entries[at] = beginning(entries[at], turn.n);
    undoNotes(turn.n);
  }
  // Words on their way into the record stand where they will be in it: those that begin a turn before what it is at,
  // unless the one before it still ends; those that join one after all there is.
  const spoken = session.spoken.map((one): Entry => {
    const { parts, who, at, joins } = one;
    const text = textOf({ parts });
    const tag = joins ? t('补充|tag') : who === 'lead' ? t('主会话') : undefined;
    return { key: `${GOING}${at}`, kind: 'person', said: true, guess: Math.min(guessOf(text), 320) + 40, body: <PersonWords text={text} turn={{ n: 0, after: 0 }} project={session.project} at={at} parts={parts} session={session.id} still {...(tag === undefined ? {} : { tag })} {...(joins ? { going: t('下一步前加入') } : {})} /> };
  });
  const begins = last?.state === 'running' ? undefined : session.spoken.findIndex((one) => one.joins);
  const first = begins === undefined ? 0 : begins < 0 ? spoken.length : begins;
  entries.push(...spoken.slice(0, first));
  if (session.running) {
    const item = last?.items.at(-1);
    const handoff = last !== undefined && handoffFrom(last.items, last.items.length - 1) !== undefined;
    const goes = entries.findLast((entry) => entry.goes === true);
    const inLine = !worded && !handoff && goes !== undefined;
    if (speaking !== undefined && !handoff && !inLine) {
      const key = last === undefined ? 'live' : liveKey(last.n, last.items);
      for (const [n, from] of [0, ...speaking].entries()) {
        const to = speaking[n];
        entries.push({ key: pieceKey(key, n), kind: 'agent', said: to === undefined, on: n > 0, guess: to === undefined ? 40 : (to - from) * PIECE_HEIGHT, body: <Answer session={session.id} project={session.project} name={key} from={from} to={to} {...(n === 0 && goes?.kind === 'agent' ? { bare: true } : {})} /> });
      }
    }
    // A step under way (any of several at the same time) says so in its own row; otherwise the model is on its next answer.
    if (!(item?.kind === 'work' && item.calls.some((call) => call.result === undefined))) entries.push({ key: 'doing', kind: 'note live', said: false, guess: NOTE_HEIGHT, body: <Waiting session={session.id} project={session.project} handoff={handoff} inLine={inLine} readying={first > 0} /> });
  }
  entries.push(...spoken.slice(first));
  // Keys and the model's questions wait in the input (composer.tsx); the record keeps what was answered.
  return entries;
}

/** The same row, known as where a turn begins: one object for each, so it is not drawn again for this. */
const beginnings = new WeakMap<Entry, Entry>();
function beginning(entry: Entry, turn: number): Entry {
  const had = beginnings.get(entry);
  if (had !== undefined) return had;
  const with_ = { ...entry, turn };
  beginnings.set(entry, with_);
  return with_;
}

/** What each session's rows measured when last drawn, by key: what stands for them while they are not (`windowing.ts`). */
const measured = new Map<string, Map<string, number>>();
const measuredIn = (id: string): Map<string, number> => {
  const had = measured.get(id);
  if (had !== undefined) return had;
  const fresh = new Map<string, number>();
  measured.set(id, fresh);
  return fresh;
};

/** Where each session's view was left: following its end, or at a row, so far under the top of the view. */
const left = new Map<string, { readonly following: boolean; readonly key?: string | undefined; readonly offset: number }>();

/** A session whose tab was closed: nothing of its rows is kept but where its view was. */
let tabs = getState().tabs;
subscribe(() => {
  const now = getState().tabs;
  if (now === tabs) return;
  tabs = now;
  for (const kept of [seen, measured]) for (const id of kept.keys()) if (!now.includes(id)) kept.delete(id);
});

/** One row. It is measured as it is drawn, and moves in only when it is new. */
const Row = memo(function Row({ entry, tail, fresh, came, watch }: { readonly entry: Entry; readonly tail: boolean; readonly fresh: boolean; readonly came: boolean; readonly watch: (row: HTMLElement, key: string) => () => void }) {
  // A piece of an answer goes on with the row before it: its words come in by themselves.
  const [enter] = useState(fresh && entry.on !== true);
  const [inView] = useState(came);
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (row.current === null ? undefined : watch(row.current, entry.key)), [entry.key, watch]);
  return (
    <div ref={row} data-entry={entry.key} data-turn={entry.turn} data-of={entry.of} className={`msg ${entry.kind}${entry.on === true ? ' goes-on' : ''}${tail ? ' tail' : ''}${enter ? ' enter' : ''}`}>
      <Came value={inView}>{entry.body}</Came>
    </div>
  );
});

export function Conversation({ id }: { readonly id: string }) {
  // Only what the rows are made of: words streaming in are followed by the row they are in (`Answer`), nothing else.
  const lines = useStore((state) => state.sessions[id]?.lines);
  const project = useStore((state) => state.sessions[id]?.project ?? '');
  const its = useMemo(() => ({ session: id, project }), [id, project]);
  const running = useStore((state) => state.sessions[id]?.running === true);
  const member = useStore((state) => state.sessions[id]?.member);
  const carried = useStore((state) => state.sessions[id]?.carried);
  const spoken = useStore((state) => state.sessions[id]?.spoken ?? NONE_SPOKEN);
  /** The model asked next; none while the person is to choose one, and none of a member's: it is its lead's. */
  const model = useStore((state) => (state.sessions[id] === undefined || state.sessions[id].member !== undefined || modelIn(state, id).gone ? '' : state.sessions[id].model));
  /** The conversation it was brought in with, and what of it is open (`imported.ts`). */
  const brought = useStore((state) => broughtWith(state.summaries, id, state.sessions[id]?.carried));
  const reading = useReading(brought?.id);
  const [cutsSoFar] = useState(growingCuts);
  const speaking = useStore((state) => {
    const { live = '', liveThought = '' } = state.sessions[id] ?? {};
    return live === '' && liveThought === '' ? undefined : cutsSoFar(live);
  });
  const worded = useStore((state) => (state.sessions[id]?.live ?? '') !== '');
  const asking = useStore((state) => state.questions.some((one) => one.kind === 'key' && one.session === id && one.member === undefined));
  const chat = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const following = useRef(left.get(id)?.following ?? true);
  const lastTop = useRef(0);
  /** How tall it was when the view was last put somewhere or seen scrolled. */
  const lastTall = useRef(0);
  const seenAt = (box: HTMLElement): void => {
    lastTop.current = box.scrollTop;
    lastTall.current = box.scrollHeight;
  };
  const view = useRef(900);
  const drawn = useRef<Span | undefined>(undefined);
  const [away, setAway] = useState(!following.current);
  const [unseen, setUnseen] = useState(false);
  const [, redraw] = useState(0);

  const entries = useMemo(() => {
    if (lines === undefined) return [];
    const { turns, undos, restores } = transcriptOf(lines);
    const own = entriesOf({ id, project, running, member, carried, lines, spoken, model }, turns, undos, restores, speaking, worded, asking);
    return brought === undefined ? own : [...importedEntries(brought, reading, turns.length > 0 || carried !== undefined), ...own];
  }, [id, project, running, member, carried, lines, spoken, model, speaking, worded, asking, brought, reading]);

  const { density } = usePrefs();
  const rows = useMemo(() => {
    const heights = measuredIn(id);
    return new Rows(entries.length, GAPS[density], (at) => heights.get(entries[at]!.key) ?? entries[at]!.guess);
  }, [id, entries, density]);
  /** New rows since the last time, which move in; all of them are at rest the first time a session is seen. */
  const { places, fresh } = useMemo(() => {
    const known = seen.get(id);
    const places = new Map(entries.map((entry, at) => [entry.key, at]));
    const fresh = new Set<string>();
    // Words that reached the record take the place of the row they had on their way there.
    let landed = known === undefined ? 0 : [...known.keys()].filter((key) => key.startsWith(GOING) && !places.has(key)).length;
    if (known !== undefined) for (const [key, at] of places) if (!known.has(key) && !key.startsWith('i:') && !(entries[at]!.kind === 'person' && (landed -= 1) >= 0)) fresh.add(key);
    seen.set(id, places);
    return { places, fresh };
  }, [id, entries]);
  /** Rows new since the last time are drawn with the conversation itself when they came while another was in view. */
  const drawnOnce = useRef(false);
  useEffect(() => void (drawnOnce.current = true), []);
  const standing = useRef({ rows, places });
  standing.current = { rows, places };
  /** The last two things said stay in view when a small window fills the page. */
  const tailFrom = useMemo(() => {
    let found = 0;
    for (let at = entries.length - 1; at >= 0; at -= 1) if (entries[at]!.said && (found += 1) === 2) return at;
    return 0;
  }, [entries]);

  /** The rows to draw now, from where the view is. */
  const choose = (): Span => {
    const now = drawn.current === undefined || drawn.current.to > entries.length ? undefined : drawn.current;
    const span = following.current ? spanAtEnd(rows, view.current) : spanAt(rows, lastTop.current, view.current, now);
    // Rows a selection reaches into stay: it would lose its ends with them.
    const selection = document.getSelection();
    return now !== undefined && selection !== null && !selection.isCollapsed && column.current?.contains(selection.anchorNode) === true ? together(span, now) : span;
  };
  // Brought back where it was left: around that row, before anything is measured.
  const back = useRef(left.get(id));
  if (drawn.current === undefined && back.current?.following === false) {
    const at = entries.findIndex((entry) => entry.key === back.current?.key);
    if (at >= 0) lastTop.current = Math.max(0, roomsOf(rows, { from: at, to: rows.count }).above - back.current.offset);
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
        const at = standing.current.places.get(name);
        if (at !== undefined) standing.current.rows.measured(at, height);
      }
      // Shorter than they were taken for, the rows may end within the view.
      if (!following.current && drawn.current !== undefined && spanAt(standing.current.rows, lastTop.current, view.current, drawn.current) !== drawn.current) redraw((n) => n + 1);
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
    box.scrollTo({ top: box.scrollHeight, behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' });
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
    const was = back.current;
    const row = was === undefined || was.following ? undefined : rowOf(was.key);
    if (row === undefined) box.scrollTop = box.scrollHeight;
    else box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - (was?.offset ?? 0);
    seenAt(box);
    return () => {
      const top = box.getBoundingClientRect().top;
      const first = [...box.querySelectorAll<HTMLElement>('[data-entry]')].find((one) => one.getBoundingClientRect().bottom > top);
      left.set(id, { following: following.current, key: first?.dataset['entry'], offset: first === undefined ? 0 : first.getBoundingClientRect().top - top });
    };
  }, [id]);

  // Following, the view keeps to the end as the words grow, line by line, not only when a new entry comes; away, it
  // stays where the person is reading and says that more has come.
  useLayoutEffect(() => {
    const box = chat.current;
    const content = column.current;
    if (box === null || content === null) return;
    let tall = content.offsetHeight;
    const keep = (): void => {
      view.current = box.clientHeight;
      if (following.current) {
        box.scrollTop = box.scrollHeight;
        seenAt(box);
      } else if (content.offsetHeight > tall && getState().sessions[id]?.running === true) setUnseen(true);
      tall = content.offsetHeight;
    };
    const watching = new ResizeObserver(keep);
    watching.observe(content);
    // The room left for the input is this box's padding: its content box changes when the input grows.
    watching.observe(box);
    return () => watching.disconnect();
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
    if (box !== null && following.current) {
      box.scrollTop = box.scrollHeight;
      seenAt(box);
    }
  }, [entries]);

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
  usePlace({ place, chat, entries, drawn: drawn.current, draw, arrived: (atEnd) => ((following.current = atEnd), chat.current !== null && seenAt(chat.current), setAway(!atEnd), atEnd && setUnseen(false)) });

  if (lines === undefined) return <div className="chat" />;

  return (
    <WordsOf.Provider value={its}>
    <div
      className="chat"
      ref={chat}
      // Kept to its end, the view is put there after every change (`keep`). Left on, the browser's own keeping of what is
      // read would move it too, when rows take the place of the room that stood for them: the same to `onScroll` as the
      // person going up, and the end would be lost with no one having touched it.
      style={{ overflowAnchor: away ? 'auto' : 'none' }}
      onScroll={(event) => {
        const box = event.currentTarget;
        const now = stillFollowing(following.current, { before: lastTop.current, top: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight, tall: lastTall.current }, shrunk);
        seenAt(box);
        following.current = now;
        setAway(!now);
        if (now) setUnseen(false);
        const next = choose();
        if (next.from !== drawn.current?.from || next.to !== drawn.current.to) redraw((n) => n + 1);
      }}
    >
      <div className="col" ref={column}>
        {entries.length === 0 ? (
          <NewPage id={id} project={project} />
        ) : (
          <>
            {from > 0 ? <div className="undrawn" style={{ height: rooms.above }} /> : null}
            {entries.slice(from, to).map((entry, at) => (
              <Row key={entry.key} entry={entry} tail={from + at >= tailFrom} fresh={fresh.has(entry.key)} came={drawnOnce.current && fresh.has(entry.key)} watch={watch} />
            ))}
            {to < entries.length ? <div className="undrawn" style={{ height: rooms.below }} /> : null}
            <Noted id={id} />
          </>
        )}
      </div>
    </div>
    <FindBar session={id} chat={chat} entries={entries} drawn={drawn.current} draw={draw} leaveEnd={leaveEnd} />
    <SelectionBar chat={chat} session={id} aside={member === undefined} />
    {away ? (
      <button type="button" className={`to-latest${unseen ? ' unseen' : ''}`} onClick={() => toEnd(true)}>
        <Icon name="down" />
        {unseen ? t('有新内容') : t('回到最新')}
      </button>
    ) : null}
    </WordsOf.Provider>
  );
}
