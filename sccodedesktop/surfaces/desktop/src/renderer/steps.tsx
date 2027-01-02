/**
 * The steps the agent takes, as the person sees them: a stretch of them that is over is one line that says what was
 * done; those of a turn under way are in its line (`turnline.tsx`). Opened, each step has a row of its own; a row opens to
 * what it did: the command and its output, a change to a file, a page, what a search found, pictures, a member. Nothing
 * opens by itself. One step can be stopped, or a command or a member moved to the background, while the turn goes on.
 */

import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';
import { kindOfStep, meant, step, stretch } from '@sccode/session/words';

import { settled } from './ansi.ts';
import { hostOf } from './address.ts';
import { useReports } from './crewreports.ts';
import { answerIn, memberOf, taskStands, type Report } from './crewview.ts';
import { CopyButton } from './copying.tsx';
import { Difference } from './difference.tsx';
import { EndedRows } from './endedrows.tsx';
import { endWord } from './endwords.ts';
import { StepFile, StepName } from './filelinks.tsx';
import { holding } from './find.ts';
import { keepAtEnd } from './follow.ts';
import { NOTE_NAMES } from './grown.ts';
import { highlighted } from './highlight.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { keptAt, useKept } from './kept.ts';
import { Lit } from './lit.tsx';
import { Markdown } from './markdown.tsx';
import { showMemory, toggleSmallWindow } from './panels.tsx';
import { KeptPictures } from './pictures.tsx';
import { getPrefs } from './prefs.ts';
import { Inked, Output } from './printed.tsx';
import { followLink } from './following.ts';
import { useSettles } from './settling.ts';
import { seePage } from './shownpages.tsx';
import { useSeconds } from './still.ts';
import { KeptRule, Refused, StepAnswer } from './stepanswer.tsx';
import { useModelTitle } from './modeltitle.ts';
import { actions, useStore } from './store.ts';
import { brokeWords, refusalWords, resultWords } from './resultwords.ts';
import { ServerMark } from './servermark.tsx';
import { onServer } from './servers.ts';
import { STEP_ICONS } from './stepicons.ts';
import type { Thinking, Work } from './stretches.ts';
import { countsOf, failuresIn, foundOf, goneOn, hitsOf, notesFound, pageOf, picturesOf, printedOf, seenAs, stateOf, textOfResult, tookOf, TIMED_MS, wholeInRow, wordOf, type StepState } from './stepview.ts';
import { lastThought, thoughtSeconds } from './thought.ts';
import { leadOf, stopStep, toBackground, work } from './work.ts';

/** A step this old says how long it has run, and shows what it prints where that is wanted. */
const LONG_MS = 2000;

const since = (began: string | undefined): number => (began === undefined ? 0 : Math.max(0, Date.now() - Date.parse(began)));

/** Whether a step under way has run long enough to say more; draws once when it has. */
function useLong(began: string | undefined, going: boolean): boolean {
  const [, draw] = useState(0);
  const long = going && since(began) >= LONG_MS;
  useEffect(() => {
    if (!going || long) return;
    const timer = setTimeout(() => draw((n) => n + 1), LONG_MS - since(began) + 20);
    return () => clearTimeout(timer);
  }, [going, long, began]);
  return long;
}

/** How long it has run, each second; `said`: in words, where nothing else on the row says that it runs. */
export function Running({ began, said = false }: { readonly began: string | undefined; readonly said?: boolean }) {
  useSeconds();
  const ms = since(began);
  return <span className="step-time">{said ? t('已运行 {time}', { time: goneOn(ms) }) : goneOn(ms)}</span>;
}

const LINES = 5;
/** The last lines a command under way has printed: the newest at the bottom, nothing where it has printed nothing. They stand while they are put away. */
function Tail({ session, call }: { readonly session: string; readonly call: string }) {
  const now = work.use(({ tails }) => tails[`${session}:${call}`]);
  const last = useRef(now);
  if (now !== undefined) last.current = now;
  const text = last.current;
  if (text === undefined) return null;
  const lines = settled(text).replace(/\s+$/, '').split('\n').slice(-LINES);
  if (lines.join('').trim() === '') return null;
  return (
    <pre className="tail-box" aria-hidden="true">
      <Inked text={lines.join('\n')} />
    </pre>
  );
}

/** A press this soon after another step took the place was meant for the one before it. */
const MEANT_MS = 300;
/**
 * What can be done to the step that runs: a command, or a member that is waited for, goes on in the background, any step
 * is stopped. Seen when the row is pointed at or has the keyboard; its room is kept whether or not anything runs
 * (`call`), so nothing moves as steps come and go. A step that was over by then was not pressed. `inside`: a script made
 * it, and waits for it itself.
 */
export function Acts({ session, call, inside = false }: { readonly session: string; readonly call: CallView | undefined; readonly inside?: boolean }) {
  const member = useStore((state) => !inside && call?.tool === 'member' && memberOf(state.members[leadOf(session)]?.members, call)?.awaited === true);
  const [asked, setAsked] = useState<{ readonly of: string; readonly what: 'stop' | 'move' } | undefined>();
  const id = call?.id;
  const came = useRef({ id, at: -Infinity });
  if (came.current.id !== id) came.current = { id, at: performance.now() };
  /** The step the pointer went down on. */
  const down = useRef<string | undefined>(undefined);
  const now = asked?.of === id ? asked?.what : undefined;
  const press = (what: 'stop' | 'move') => () => {
    const meant = down.current ?? id;
    down.current = undefined;
    if (id === undefined || meant !== id || now !== undefined || performance.now() - came.current.at < MEANT_MS) return;
    setAsked({ of: id, what });
    // Nothing came of it (it was just ending): the buttons are there again.
    void (what === 'stop' ? stopStep(session, id) : toBackground(session, id)).then((done) => done || setAsked(undefined));
  };
  const act = (what: 'stop' | 'move', name: string, title: string, there: boolean) => (
    <button type="button" className="icon" data-act={what === 'stop' ? 'stop' : 'background'} aria-label={name} title={title} aria-disabled={!there || now !== undefined} hidden={!there && id !== undefined} tabIndex={there ? 0 : -1} onPointerDown={() => void (down.current = id)} onClick={press(what)}>
      <Icon name={what === 'stop' ? 'stop' : 'suspend'} />
    </button>
  );
  return (
    <span className="step-acts" data-on={id === undefined ? undefined : ''} data-asked={now}>
      {act('move', t('转到后台'), `${t('转到后台')} · ${member ? t('成员继续工作，本轮不再等待') : t('命令继续运行，本轮不再等待')}`, call?.tool === 'shell' || member)}
      {act('stop', now === 'stop' ? t('正在停止') : t('停止这一步'), now === 'stop' ? t('正在停止') : `${t('停止这一步')} · ${t('只停止这一步，本轮继续')}`, id !== undefined)}
    </span>
  );
}

/** Opens and closes at the height of what it holds; one that was open when drawn is simply there. `over`: the pointer came into it, or left. */
export function Fold({ open, over, children }: { readonly open: boolean; readonly over?: (it: boolean) => void; readonly children: () => ReactNode }) {
  const [there, setThere] = useState(open);
  const moved = useRef(false);
  moved.current ||= open !== there;
  if (open && !there) setThere(true);
  useEffect(() => {
    if (open || !there) return;
    const timer = setTimeout(() => setThere(false), 210);
    return () => clearTimeout(timer);
  }, [open, there]);
  if (!there) return null;
  return (
    <div className={`step-fold${moved.current ? (open ? ' opens' : ' closes') : ''}`} {...(over === undefined ? {} : { onPointerEnter: () => over(true), onPointerLeave: () => over(false) })}>
      <div>{children()}</div>
    </div>
  );
}

// ---------- what a step did

/** What a step changed in a file: from what was kept before and after, or, until it is fetched, from the call itself. */
function Changed({ session, call }: { readonly session: string; readonly call: CallView }) {
  const change = call.result?.changed?.[0];
  const [kept, setKept] = useState<{ readonly before: string | undefined; readonly after: string | undefined } | undefined>();
  useEffect(() => {
    let live = true;
    const read = async (ref: string | undefined): Promise<string | undefined> => {
      if (ref === undefined) return undefined;
      const answer = await actions.ask({ kind: 'kept', session, path: ref });
      return 'bytes' in answer ? answer.text : undefined;
    };
    if (change !== undefined) void Promise.all([read(change.before), read(change.after)]).then(([before, after]) => live && (before === undefined) === (change.before === undefined) && (after === undefined) === (change.after === undefined) && setKept({ before, after }));
    return () => {
      live = false;
    };
  }, [session, change?.before, change?.after]);
  const args = (call.args ?? {}) as { readonly path?: unknown; readonly old_string?: unknown; readonly new_string?: unknown; readonly content?: unknown };
  const asked = typeof args.content === 'string' ? { before: undefined, after: args.content } : typeof args.old_string === 'string' && typeof args.new_string === 'string' ? { before: args.old_string, after: args.new_string } : undefined;
  const sides = kept ?? asked;
  if (sides === undefined) return null;
  return (
    <div className="step-diff">
      <Difference before={sides.before} after={sides.after} path={change?.path ?? (typeof args.path === 'string' ? args.path : '')} compact />
    </div>
  );
}

const WHO: Readonly<Record<string, () => string>> = { person: () => t('消息'), agent: () => t('回复'), lead: () => t('任务'), tool: () => t('输出'), app: () => t('程序') };

/** What a search of the records found: each opens its session at that turn. */
function Hits({ call }: { readonly call: CallView }) {
  const hits = hitsOf(call);
  const query = (call.args as { readonly query?: unknown } | null)?.query;
  return (
    <ul className="hits">
      {notesFound(call).map((note, at) => (
        <li key={`n${String(at)}`}>
          <button type="button" title={t('在记忆中查看')} onClick={() => showMemory('notes', note.words)}>
            <small>{[t('Agent 笔记'), ...(note.kind === undefined ? [] : [NOTE_NAMES[note.kind] === undefined ? note.kind : t(NOTE_NAMES[note.kind]!)]), ...(note.date === undefined ? [] : [note.date])].join(' · ')}</small>
            <span>{note.words}</span>
          </button>
        </li>
      ))}
      {hits.map((hit, at) => (
        <li key={at}>
          <button type="button" onClick={() => void actions.openAt(hit.session, hit.turn, typeof query === 'string' ? query.split(/\s+/).filter((word) => word !== '') : [])}>
            <small>
              {hit.date} · {t('第 {n} 轮', { n: hit.turn })}
              {hit.about === '' ? '' : ` · ${hit.about}`}
            </small>
            <span>
              <i>{WHO[hit.who]?.() ?? hit.who}</i>
              {hit.words}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What a search of the web found; one opens where the person's other links do. */
function WebHits({ call }: { readonly call: CallView }) {
  return (
    <ul className="hits">
      {foundOf(call).map(({ title, url, text }) => (
        <li key={url}>
          <button type="button" title={url} onClick={() => followLink(url)}>
            <small>{hostOf(url)}</small>
            <span>
              {title}
              {text === '' ? null : <i> {text}</i>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** `told`: its report, where it was not waited for: how that task ended, whatever the member has been given since. */
const standingOf = (now: MemberView | undefined, call: CallView, told: Report | undefined): string => {
  const member = taskStands(call, now, told);
  return member?.inLine === true ? t('排队中') : member?.working === true || (member === undefined && call.result === undefined) ? t('运行中') : (member?.ended ?? 'done') === 'done' || member?.ended === 'cut' ? endWord({ state: member?.ended ?? 'done', left: member?.left }) : member?.ended === 'stopped' ? t('已停止') : member?.ended === 'budget' ? t('已达到上限') : t('未完成');
};

/** At the end of the row that gave a member its task: its model, its folder, how it stands. */
function MemberWord({ session, call }: { readonly session: string; readonly call: CallView }) {
  const member = useStore((state) => memberOf(state.members[leadOf(session)]?.members, call));
  const told = useReports(session, useMemo(() => [call], [call])).get(call.id);
  const titled = useModelTitle();
  return <span className="step-word">{[...(member?.model === undefined ? [] : [titled(member.model)]), ...(member?.folder === undefined ? [] : [member.folder]), standingOf(member, call, told)].join(' · ')}</span>;
}

function MemberCard({ session, call }: { readonly session: string; readonly call: CallView }) {
  const members = useStore((state) => state.members[leadOf(session)]?.members);
  const member = memberOf(members, call);
  const args = (call.args ?? {}) as { readonly name?: unknown; readonly to?: unknown; readonly task?: unknown };
  const name = member?.name ?? (typeof args.name === 'string' ? args.name : typeof args.to === 'string' ? args.to : '');
  const at = member?.session ?? call.result?.session;
  const told = useReports(session, useMemo(() => [call], [call])).get(call.id);
  const [stands, word] = [taskStands(call, member, told), standingOf(member, call, told)];
  const text = answerIn(textOfResult(call.result));
  return (
    <>
      <div className="member-card">
        <i className={`dot ${stands?.inLine === true ? 'unread' : stands?.working === true ? 'running' : word === t('已完成') ? 'ok' : 'unread'}`} />
        <b>{name}</b>
        <span>{[word, ...(member === undefined ? [] : [t('{n} 步', { n: member.steps })])].join(' · ')}</span>
        {at === undefined ? null : (
          <button type="button" className="link" onClick={() => void actions.open(at)}>
            {t('查看过程')}
          </button>
        )}
      </div>
      {typeof args.task === 'string' ? <p className="step-note words">{args.task}</p> : null}
      {text === '' ? null : <div className="step-words"><Markdown text={text} /></div>}
    </>
  );
}

/** A command or a piece of Python, as it was given. */
export function Given({ text, language }: { readonly text: string; readonly language: 'bash' | 'python' }) {
  const html = highlighted(text, language);
  return (
    <div className="given-box">
      <pre className={`given ${language}`}>
        {html === undefined ? <code>{text}</code> : <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />}
      </pre>
      <CopyButton text={() => text} label={t('复制')} />
    </div>
  );
}

/** Steps about one file of the project, which can be opened from them. */
const ON_FILES: ReadonlySet<string> = new Set(['read', 'edit', 'write']);
const fileIn = (call: CallView): { readonly path: unknown; readonly line: unknown } => ((args) => ({ path: args['path'], line: args['offset'] }))((call.args ?? {}) as Record<string, unknown>);

function Detail({ session, call, state }: { readonly session: string; readonly call: CallView; readonly state: StepState }) {
  const kind = kindOfStep(call);
  const args = (typeof call.args === 'object' && call.args !== null ? call.args : {}) as Record<string, unknown>;
  const { result } = call;
  const name = `${session}:${call.id}`;
  const file = result?.file;
  const text = textOfResult(result);
  const paths = picturesOf(call);
  const pictures = <KeptPictures session={session} paths={paths} />;
  const own = kind === 'run' || kind === 'python' ? printedOf(call) : undefined;
  const refused = state === 'refused' ? <p className="step-note">{call.gate?.note === undefined ? t('未获批准，没有执行。') : refusalWords(call.gate.note)}</p> : null;
  let body: ReactNode;
  if (own !== undefined) {
    const code = typeof args['command'] === 'string' ? args['command'] : typeof args['code'] === 'string' ? args['code'] : (call.argsText ?? '');
    body = (
      <>
        {typeof args['cwd'] === 'string' ? <p className="step-note">{t('在 {folder} 中运行', { folder: args['cwd'] })}</p> : null}
        {refused}
        {own.notRun === undefined ? null : <p className="step-note">{own.notRun}</p>}
        {own.broke === undefined ? null : <p className="step-note">{brokeWords(own.broke)}</p>}
        {/* What was run and what it printed are one thing, the one over the other. */}
        <div className="run-box">
          {code === '' || (kind === 'run' && wholeInRow(code)) ? null : <Given text={code} language={kind === 'python' ? 'python' : 'bash'} />}
          {state === 'refused' || result === undefined ? null : <Output name={name} text={state === 'done' ? own.output : resultWords(own.output)} source={file === undefined ? undefined : { session, file }} />}
        </div>
        {own.job === undefined ? null : (
          <p className="step-note">
            {t('结束时告知 Agent。')}
            <button type="button" className="link" onClick={() => actions.togglePanel('jobs')}>
              {t('查看后台命令')}
            </button>
          </p>
        )}
        {own.job === undefined && result !== undefined && state === 'done' && own.output.trim() === '' && paths.length === 0 ? <p className="step-note">{t('没有输出')}</p> : null}
        {pictures}
      </>
    );
  } else if (kind === 'edit' || kind === 'write') {
    body = state === 'done' ? <Changed session={session} call={call} /> : (refused ?? <Output name={name} text={resultWords(text)} />);
  } else if (kind === 'member') {
    body = <MemberCard session={session} call={call} />;
  } else if (kind === 'recall' && hitsOf(call).length + notesFound(call).length > 0) {
    body = <Hits call={call} />;
  } else if (kind === 'search' && foundOf(call).length > 0) {
    body = <WebHits call={call} />;
  } else if (kind === 'fetch') {
    body = (
      <>
        {typeof args['url'] === 'string' ? (
          <p className="step-note">
            <a href={args['url']} className="ext" onClick={(event) => (event.preventDefault(), followLink(String(args['url'])))}>
              {String(args['url'])}
            </a>
          </p>
        ) : null}
        {refused ?? <Output name={name} text={state === 'done' ? pageOf(call) : resultWords(pageOf(call))} source={file === undefined ? undefined : { session, file }} />}
        {pictures}
      </>
    );
  } else {
    // Anything else: what it was given, where that is more than its row says, and what came back.
    const given = Object.entries(args).filter(([key, value]) => !(kind === 'read' && key === 'path') && !(call.tool === 'server.add' && key === 'at') && value !== '' && value !== undefined);
    body = (
      <>
        {given.length === 0 || kind === 'remember' || kind === 'seed' ? null : (
          <dl className="given-args">
            {given.map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
              </div>
            ))}
          </dl>
        )}
        {refused ?? (paths.length > 0 ? null : <Output name={name} text={kind === 'read' && state === 'done' ? text : resultWords(text)} source={file === undefined ? undefined : { session, file }} />)}
        {pictures}
      </>
    );
  }
  return (
    <div className="step-detail">
      {body}
      {state === 'done' && ON_FILES.has(kind) ? <StepFile {...fileIn(call)} /> : null}
    </div>
  );
}

// ---------- a row, and a stretch

export interface Shared {
  readonly session: string;
  readonly project: string;
  /** Its turn is under way. */
  readonly live: boolean;
  /** The session waits for a yes of the person's. */
  readonly asking: boolean;
  /** The members that wait for the person, a name a line. */
  readonly awaited: string;
  /** What waits is only questions: an answer is wanted, not a yes. */
  readonly answers: boolean;
}

/** How a step stands: one that gave a task waits while its member does. */
export const standsAt = (call: CallView, { live, asking, awaited }: Shared): StepState => {
  const { name, to } = (call.args ?? {}) as { readonly name?: unknown; readonly to?: unknown };
  if (call.tool !== 'member') return stateOf(call, live, asking);
  const its = stateOf(call, live);
  return its === 'running' && awaited.split('\n').some((one) => one !== '' && (one === name || one === to)) ? 'waiting' : its;
};

/**
 * What a step that came back did: the verb and its object, and at the row's end what it came to and how long it took.
 * `brief`: the line of a single step, which says no time worth less than a second. `approved`: the row is open, and says a yes for this once.
 */
function Did({ call, brief = false, approved = false, children, ...shared }: Shared & { readonly call: CallView; readonly brief?: boolean; readonly approved?: boolean; /** Said last, after the result. */ readonly children?: ReactNode }) {
  const { session, project } = shared;
  const state = standsAt(call, shared);
  const going = state === 'running' || state === 'waiting';
  const { verb, object } = step(call, project, getPrefs().language, !going);
  const far = kindOfStep(call) === 'run' ? onServer(object) : undefined;
  const word = state === 'waiting' && shared.answers ? { text: t('待回答') } : wordOf(call, state);
  const counts = countsOf(call);
  const took = call.result?.ms;
  const kind = kindOfStep(call);
  const note = kind === 'remember' ? NOTE_NAMES[String((call.args as { readonly kind?: unknown } | null)?.kind)] : undefined;
  // A change to a file and a note are there at once; a change's size says more than its time. One that was refused did not run.
  const timed = !going && state !== 'refused' && kind !== 'edit' && kind !== 'write' && kind !== 'remember' && took !== undefined && took >= (brief ? TIMED_MS : 50);
  const said = (): ReactNode => (
    <>
      <span className="step-verb">{verb}</span>
      {note === undefined ? null : <span className="step-kind">{t(note)}</span>}
      {ON_FILES.has(kind) ? <StepName {...fileIn(call)}>{object}</StepName> : <span className={kind === 'remember' || kind === 'member' ? 'object said' : 'object'} title={object}>{far === undefined ? object : <><ServerMark name={far.server} />{far.command}</>}</span>}
    </>
  );
  return (
    <>
      <span className={state === 'failed' ? 'step-what bad' : state === 'running' ? 'step-what goes' : 'step-what'}>{state === 'running' ? <Lit as="step-goes">{said}</Lit> : said()}</span>
      <span className="step-meta">
        <StepAnswer call={call} open={approved} />
        {kind === 'member' && state !== 'refused' && state !== 'failed' ? <MemberWord session={session} call={call} /> : word === undefined ? null : <span className="step-word">{word.text}</span>}
        {counts === undefined ? null : (
          <span className="step-counts">
            {counts.added > 0 ? <i className="add">+{counts.added}</i> : null}
            {counts.removed > 0 ? <i className="del">−{counts.removed}</i> : null}
          </span>
        )}
        {timed ? <span className="step-time">{word === undefined && kind !== 'member' ? '' : '· '}{tookOf(took)}</span> : null}
        {children}
      </span>
    </>
  );
}

/** What stands after a step's result, for what it holds: a member's own session, a page shown, a note among the others. */
function Beyond({ session, call }: { readonly session: string; readonly call: CallView }) {
  const kind = kindOfStep(call);
  const members = useStore((state) => (kind === 'member' ? state.members[leadOf(session)]?.members : undefined));
  if (kind === 'member') {
    const at = memberOf(members, call)?.session ?? call.result?.session;
    return at === undefined ? null : (
      <button type="button" className="link beyond" onClick={() => void actions.open(at)}>
        {t('查看过程')}
      </button>
    );
  }
  const page = call.result?.shown;
  if (page !== undefined) {
    return (
      <button type="button" className="link beyond" onClick={() => seePage(session, page)}>
        {t('查看网页')}
      </button>
    );
  }
  return (kind === 'remember' || meant(call).at(-1)!.tool === 'note.drop') && call.result?.ok === true ? (
    <button type="button" className="link beyond" onClick={() => toggleSmallWindow('memory')}>
      {t('查看')}
    </button>
  ) : null;
}

/** The word at a row's end that opens what is worth opening most: a change to a file, what a command that failed printed. */
function openWord(call: CallView, state: StepState, open: boolean): string | undefined {
  const kind = kindOfStep(call);
  if ((kind === 'edit' || kind === 'write') && state === 'done') return open ? t('收起') : t('查看');
  if ((kind === 'run' || kind === 'python') && state === 'failed') return open ? t('收起输出') : t('查看输出');
  return undefined;
}

/** Steps as their rows read when they are open: what finding looks through in those that are not. What was done and to what are two pieces of a row. */
export const workWords = (calls: readonly CallView[], project: string): string =>
  calls
    .map((made) => {
      const call = seenAs(made);
      const { verb, object } = step(call, project, getPrefs().language, call.result !== undefined);
      return [verb, object, ...(call.nested.length === 0 ? [] : [workWords(call.nested, project)])].join('\n');
    })
    .join('\n');

/** So many of a script's own steps stand under it while it is closed. */
const INNER = 6;

/** A step that runs a script is told by the script's own steps too, under it (`inside`). `prints`: what a command prints stands under it while it runs, without its being opened. */
export const StepRow = memo(function StepRow({ call, prints = false, inside = false, ...shared }: Shared & { readonly call: CallView; readonly prints?: boolean; readonly inside?: boolean }) {
  const { session } = shared;
  const state = standsAt(call, shared);
  const [open, setOpen] = useKept(`step:${session}:${call.id}`, false);
  const going = state === 'running' || state === 'waiting';
  const long = useLong(call.began, state === 'running');
  const mark = useRef<HTMLSpanElement>(null);
  useSettles(mark, state, call.id);
  const word = openWord(call, state, open);
  const inner = open || going || call.nested.length <= INNER + 1 ? call.nested : call.nested.slice(0, INNER);
  return (
    <li className={`step ${state}${open ? ' open' : ''}`} data-step={call.id}>
      <div className="step-row">
        <button type="button" className="step-line" data-more={call.nested.length > inner.length ? '' : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="slot" ref={mark}>{state === 'running' ? <i className="spin" /> : state === 'waiting' ? <i className={shared.answers ? 'dot waiting answer' : 'dot waiting'} /> : state === 'failed' ? <i className="dot bad" /> : <Icon name={STEP_ICONS[kindOfStep(call)]} className="step-icon" />}{going || word !== undefined ? null : <Icon name="right" className="chev" />}</span>
          <Did call={call} {...shared} approved>
            {long ? <Running began={call.began} said /> : null}
          </Did>
          {word === undefined ? null : <span className="link">{word}</span>}
        </button>
        <Beyond session={session} call={call} />
        <KeptRule call={call} />
        {state === 'running' ? <Acts session={session} call={call} inside={inside} /> : null}
      </div>
      {prints ? <Fold open={long && !open}>{() => <Tail session={session} call={call.id} />}</Fold> : null}
      <Fold open={open}>{() => <><Detail session={session} call={call} state={state} />{going ? <Tail session={session} call={call.id} /> : null}</>}</Fold>
      {inner.length === 0 ? null : (
        <ol className="steps-in">
          {inner.map((one) => (
            <StepRow key={one.id} call={seenAs(one)} prints={prints} inside {...shared} />
          ))}
          {inner.length === call.nested.length ? null : (
            <li>
              <button type="button" className="link more" ref={holding(() => workWords(call.nested.slice(inner.length), shared.project))} onClick={() => setOpen(true)}>
                {t('还有 {n} 步', { n: call.nested.length - inner.length })}
              </button>
            </li>
          )}
        </ol>
      )}
    </li>
  );
});

/** What the model thought before a step: a row among the steps, opened to the whole of it. `now`: it still thinks. */
function ThoughtRow({ session, thinking, now = false }: { readonly session: string; readonly thinking: Thinking; readonly now?: boolean }) {
  const [open, setOpen] = useKept(`thought:${session}:${thinking.key}`, false);
  const seconds = thoughtSeconds(thinking.ms);
  return (
    <li className={`step thinks${open ? ' open' : ''}`}>
      <div className="step-row">
        <button type="button" className="step-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="slot">
            <Icon name="right" className="chev" />
          </span>
          <span className="step-what">
            <span className="step-verb" data-told="">{now ? t('思考中') : t('已思考')}</span>
            <span className="object said" data-brief="">{lastThought(thinking.text)}</span>
          </span>
          {seconds === undefined ? null : <span className="step-time">{t('{n} 秒', { n: seconds })}</span>}
        </button>
      </div>
      <Fold open={open}>{() => <ThoughtBody text={thinking.text} now={now} />}</Fold>
    </li>
  );
}

/** What was thought, whole; while it is still thought, at its newest lines. */
export function ThoughtBody({ text, now }: { readonly text: string; readonly now: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (now && box.current !== null ? keepAtEnd(box.current) : undefined), [now]);
  return (
    <div className="thought-body" ref={box}>
      <div>{text}</div>
    </div>
  );
}

/** Where the steps of a line that stays open were left: another line takes its place once the turn is over. */
const leftAt = new Map<string, number>();
/** How tall what is open in the rows of `box` is, each with what is open within it. */
const openedIn = (box: HTMLElement): number =>
  [...box.querySelectorAll<HTMLElement>('.step-fold')].reduce((sum, one) => (one.parentElement!.closest('.step-fold') === box.closest('.step-fold') ? sum + one.offsetHeight : sum), 0);
/**
 * The steps of a turn, in a part of the window of their own: opened at the newest and kept there as more come, gone back
 * through by scrolling. `name`: the line they are opened from is kept open by it.
 */
export function StepsBox({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const its = box.current!;
    const left = (at: number | undefined): void => void (at === undefined || keptAt(name) !== true ? leftAt.delete(name) : leftAt.set(name, at));
    return keepAtEnd(its, { opened: () => openedIn(its), from: leftAt.get(name), left });
  }, [name]);
  return (
    <div className="steps-box" ref={box}>
      {children}
    </div>
  );
}

const OVER = { live: false, asking: false, awaited: '', answers: false } as const;
/** Steps of a turn that is over, a row each, and what was thought before each (`stretches.ts`). */
export const StepRows = memo(function StepRows({ session, project, calls: made, thoughts, news }: { readonly session: string; readonly project: string; readonly calls: readonly CallView[]; readonly thoughts: ReadonlyMap<string, Thinking>; readonly news?: Work['news'] }) {
  const calls = useMemo(() => made.map(seenAs), [made]);
  const thought = (before: string) => {
    const thinking = thoughts.get(before);
    return thinking === undefined ? null : <ThoughtRow session={session} thinking={thinking} />;
  };
  return (
    <ol>
      {calls.map((call) => (
        <Fragment key={call.id}>
          {news?.has(call.id) === true ? <EndedRows session={session} news={news.get(call.id)!} /> : null}
          {thought(call.id)}
          <StepRow call={call} session={session} project={project} {...OVER} />
        </Fragment>
      ))}
      {news?.has('') === true ? <EndedRows session={session} news={news.get('')!} /> : null}
      {thought('')}
    </ol>
  );
});

/** What a step of a turn under way depends on besides itself. */
export function useShared(given: Pick<Shared, 'session' | 'project' | 'asking'>): Shared {
  const lead = leadOf(given.session);
  const awaited = useStore((state) => state.questions.flatMap((one) => (one.session === lead && one.member !== undefined ? [one.member] : [])).join('\n'));
  const answers = useStore((state) => !state.questions.some((one) => one.session === lead && one.kind === 'key'));
  return { ...given, live: true, awaited, answers };
}

/**
 * What a command printed, or prints: as tall whatever comes, the newest at its foot, and gone back through by scrolling.
 * While it runs nothing is said of having none: what it printed before the window was open is not known here.
 */
function Printing({ session, call }: { readonly session: string; readonly call: CallView }) {
  const now = work.use(({ tails }) => tails[`${session}:${call.id}`]);
  const held = useRef('');
  if (now !== undefined) held.current = now;
  const over = call.result === undefined ? undefined : printedOf(call);
  const text = settled(now ?? over?.output ?? held.current).replace(/\s+$/, '');
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => (box.current === null ? undefined : keepAtEnd(box.current)), []);
  return (
    <pre className="tail-box whole" ref={box} tabIndex={0} aria-label={t('输出')}>
      <span>{text !== '' ? <Inked text={text} /> : over === undefined ? null : over.job === undefined ? t('没有输出') : t('结束时告知 Agent。')}</span>
    </pre>
  );
}

/** What the model thinks now, after what it thought since the last step. */
function ThinksNow({ session, before, name }: { readonly session: string; readonly before: Thinking | undefined; readonly name: string }) {
  const now = useStore((state) => state.sessions[session]?.liveThought ?? '');
  const text = [before?.text ?? '', now].filter((one) => one !== '').join('\n\n');
  return text === '' ? null : <ThoughtRow session={session} thinking={{ key: name, text, ...(now !== '' || before?.ms === undefined ? {} : { ms: before.ms }) }} now={now !== ''} />;
}

const PRINTS: ReadonlySet<string> = new Set(['run', 'python']);
/** The steps of a turn under way, opened from its line: a row each, what was thought before it, and under them what the command at hand prints, or the last one printed. */
export function StepsNow({ name, shared, calls, thoughts, news, thinks }: { readonly news: Work['news']; readonly name: string; readonly shared: Shared; readonly calls: readonly CallView[]; readonly thoughts: ReadonlyMap<string, Thinking>; /** What is thought after the last step is opened by this name. */ readonly thinks: string }) {
  const commands = calls.filter((call) => PRINTS.has(kindOfStep(call)));
  const at = commands.findLast((call) => call.result === undefined) ?? commands.at(-1);
  return (
    <>
      <StepsBox name={name}>
        <ol>
          {calls.map((call) => (
            <Fragment key={call.id}>
              {news.has(call.id) ? <EndedRows session={shared.session} news={news.get(call.id)!} /> : null}
              {thoughts.has(call.id) ? <ThoughtRow session={shared.session} thinking={thoughts.get(call.id)!} /> : null}
              <StepRow call={call} {...shared} />
            </Fragment>
          ))}
          {news.has('') ? <EndedRows session={shared.session} news={news.get('')!} /> : null}
          <ThinksNow session={shared.session} before={thoughts.get('')} name={thinks} />
        </ol>
      </StepsBox>
      {at === undefined ? null : <Printing key={at.id} session={shared.session} call={at} />}
    </>
  );
}

interface StepsProps {
  readonly session: string;
  readonly project: string;
  /** Of the stretch, for whether it is open. */
  readonly name: string;
  readonly calls: readonly CallView[];
  readonly thoughts: ReadonlyMap<string, Thinking>;
}

/** A stretch of steps that is over: the line says what was done. One step is its own line, and opens to what it did; more of them open to a row each. */
export const Steps = memo(function Steps({ session, project, name, calls: made, thoughts }: StepsProps) {
  const calls = useMemo(() => made.map(seenAs), [made]);
  const only = calls.length === 1 ? calls[0] : undefined;
  const [open, setOpen] = useKept(only === undefined ? `steps:${session}:${name}` : `step:${session}:${only.id}`, false);
  const failures = failuresIn(calls);
  const shared: Shared = { session, project, ...OVER };
  const about = [...thoughts.values()];
  return (
    <div className={`stretch${open ? ' open' : ''}`}>
      <div className="step-row">
        <button type="button" className="stretch-line" data-more={only === undefined || only.nested.length > 0 ? '' : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="right" className="chev" />
          {only === undefined ? <span className="stretch-did">{stretch(calls, project, getPrefs().language, false)}</span> : <Did call={only} {...shared} brief approved={open} />}
          {failures === 0 || only !== undefined ? null : <span className="step-word bad">{t('{n} 步失败', { n: failures })}</span>}
          <Refused calls={only === undefined ? calls : open ? [] : only.nested} project={project} />
        </button>
        {only === undefined ? null : <Beyond session={session} call={only} />}
        {only === undefined ? null : <KeptRule call={only} />}
      </div>
      <div className="stretch-in">
        <Fold open={open}>
          {() =>
            only === undefined ? (
              <StepRows session={session} project={project} calls={calls} thoughts={thoughts} />
            ) : (
              <>
                {about.length === 0 ? null : (
                  <ol>
                    {about.map((one) => (
                      <ThoughtRow key={one.key} session={session} thinking={one} />
                    ))}
                  </ol>
                )}
                <Detail session={session} call={only} state={stateOf(only, false)} />
                {only.nested.length === 0 ? null : (
                  <ol>
                    {only.nested.map((one) => (
                      <StepRow key={one.id} call={seenAs(one)} {...shared} />
                    ))}
                  </ol>
                )}
              </>
            )
          }
        </Fold>
      </div>
    </div>
  );
});
