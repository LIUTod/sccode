/**
 * The steps the agent takes, as the person sees them: between the words, a stretch of steps is one
 * line that says what was done; while it runs, the line says what is being done, for how long, and what it prints.
 * Opened, each step has a row of its own; a row opens to what it did: the command and its output, a change to a file,
 * a page, what a search found, pictures, a member. A step opens by itself only when it has just failed and says why.
 * One step can be stopped, or a command moved to the background, while the turn goes on.
 */

import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';
import { duration, kindOfStep, meant, step, stretch } from '@sccode/session/words';

import { settled } from './ansi.ts';
import { hostOf } from './address.ts';
import { Wave } from './controls.tsx';
import { answerIn, memberOf } from './crewview.ts';
import { Difference } from './difference.tsx';
import { endWord } from './endwords.ts';
import { StepFile, StepName } from './filelinks.tsx';
import { holding } from './find.ts';
import { NOTE_NAMES } from './grown.ts';
import { highlighted } from './highlight.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { keep, keptAt, useKept } from './kept.ts';
import { Lately } from './lately.tsx';
import { Markdown } from './markdown.tsx';
import { showMemory, toggleSmallWindow } from './panels.tsx';
import { KeptPictures } from './pictures.tsx';
import { getPrefs } from './prefs.ts';
import { Inked, Output } from './printed.tsx';
import { openPage } from './saved.ts';
import { seePage } from './shownpages.tsx';
import { useSeconds } from './still.ts';
import { KeptRule, Refused, StepAnswer } from './stepanswer.tsx';
import { actions, useStore } from './store.ts';
import { refusalWords, resultWords } from './resultwords.ts';
import type { Thinking } from './stretches.ts';
import { countsOf, failuresIn, foundOf, hitsOf, notesFound, pageOf, picturesOf, printedOf, seenAs, stateOf, textOfResult, tookOf, TIMED_MS, wentOn, wordOf, worthOpening, type StepState } from './stepview.ts';
import { lastThought, thoughtSeconds } from './thought.ts';
import { leadOf, stopStep, toBackground, work } from './work.ts';

/** A step this old says how long it has run, shows what it prints, and can be stopped by itself. */
export const LONG_MS = 2000;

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
  if (said) return <span className="step-time">{t('已运行 {time}', { time: duration(ms) })}</span>;
  return <span className="step-time">{ms < 60_000 ? t('{n} 秒', { n: Math.floor(ms / 1000) }) : duration(ms)}</span>;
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

/** Stop only this step; a command, also: let it go on in the background. */
function Acts({ session, call }: { readonly session: string; readonly call: CallView }) {
  const [asked, setAsked] = useState<'stop' | 'move' | undefined>();
  // Asked and nothing came of it (it was just ending): the buttons are there again.
  const press = (what: 'stop' | 'move') => () => {
    setAsked(what);
    void (what === 'stop' ? stopStep(session, call.id) : toBackground(session, call.id)).then((done) => done || setAsked(undefined));
  };
  return (
    <div className="step-acts">
      {call.tool === 'shell' ? (
        <button type="button" className="btn quiet small" data-act="background" disabled={asked !== undefined} title={t('命令继续运行，本轮不再等待')} onClick={press('move')}>
          {t('转到后台')}
        </button>
      ) : null}
      <button type="button" className="btn quiet small" data-act="stop" disabled={asked !== undefined} title={t('只停止这一步，本轮继续')} onClick={press('stop')}>
        {asked === 'stop' ? t('正在停止') : t('停止')}
      </button>
    </div>
  );
}

/** Opens and closes at the height of what it holds; one that was open when drawn is simply there. `over`: the pointer came into it, or left. */
export function Fold({ open, over, children }: { readonly open: boolean; readonly over?: (it: boolean) => void; readonly children: () => ReactNode }) {
  const [there, setThere] = useState(open);
  const moved = useRef(false);
  if (open && !there) {
    moved.current = true;
    setThere(true);
  }
  useEffect(() => {
    if (open || !there) return;
    moved.current = true;
    const timer = setTimeout(() => setThere(false), 170);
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
          <button type="button" title={t('在记忆中查看')} onClick={() => showMemory('notes')}>
            <small>{[t('笔记'), ...(note.kind === undefined ? [] : [NOTE_NAMES[note.kind] === undefined ? note.kind : t(NOTE_NAMES[note.kind]!)]), ...(note.date === undefined ? [] : [note.date])].join(' · ')}</small>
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
          <button type="button" title={url} onClick={() => void openPage(url)}>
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

const standingOf = (member: MemberView | undefined, call: CallView): string =>
  member?.inLine === true ? t('排队中') : member?.working === true || (member === undefined && call.result === undefined) ? t('运行中') : (member?.ended ?? 'done') === 'done' || member?.ended === 'cut' ? endWord({ state: member?.ended ?? 'done', left: member?.left }) : member?.ended === 'stopped' ? t('已停止') : member?.ended === 'budget' ? t('预算已用完') : t('未完成');

/** At the end of the row that gave a member its task: its model, its folder, how it stands. */
function MemberWord({ session, call }: { readonly session: string; readonly call: CallView }) {
  const member = useStore((state) => memberOf(state.members[leadOf(session)]?.members, call));
  return <span className="step-word">{[...(member?.model === undefined ? [] : [member.model]), ...(member?.folder === undefined ? [] : [member.folder]), standingOf(member, call)].join(' · ')}</span>;
}

function MemberCard({ session, call }: { readonly session: string; readonly call: CallView }) {
  const members = useStore((state) => state.members[leadOf(session)]?.members);
  const member = memberOf(members, call);
  const args = (call.args ?? {}) as { readonly name?: unknown; readonly to?: unknown; readonly task?: unknown };
  const name = member?.name ?? (typeof args.name === 'string' ? args.name : typeof args.to === 'string' ? args.to : '');
  const at = member?.session ?? call.result?.session;
  const word = standingOf(member, call);
  const text = answerIn(textOfResult(call.result));
  return (
    <>
      <div className="member-card">
        <i className={`dot ${member?.inLine === true ? 'unread' : member?.working === true ? 'running' : word === t('已完成') ? 'ok' : 'unread'}`} />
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
function Given({ text, language }: { readonly text: string; readonly language: 'bash' | 'python' }) {
  const html = highlighted(text, language);
  return (
    <pre className={`given ${language}`}>
      {html === undefined ? <code>{text}</code> : <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />}
    </pre>
  );
}

/** Steps about one file of the project, which can be opened from them. */
const ON_FILES: ReadonlySet<string> = new Set(['read', 'edit', 'write']);
const fileIn = (call: CallView): { readonly path: unknown; readonly line: unknown } => ((args) => ({ path: args['path'], line: args['offset'] }))((call.args ?? {}) as Record<string, unknown>);

/** A command this short is whole in its row: it is not repeated under it. */
const SAID_WHOLE = 60;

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
  const refused = state === 'refused' ? <p className="step-note">{call.gate?.note === undefined ? t('该操作未获批准，没有执行。') : refusalWords(call.gate.note)}</p> : null;
  let body: ReactNode;
  if (own !== undefined) {
    const code = typeof args['command'] === 'string' ? args['command'] : typeof args['code'] === 'string' ? args['code'] : (call.argsText ?? '');
    body = (
      <>
        {code === '' || (kind === 'run' && code.length <= SAID_WHOLE && !code.includes('\n')) ? null : <Given text={code} language={kind === 'python' ? 'python' : 'bash'} />}
        {typeof args['cwd'] === 'string' ? <p className="step-note">{t('在 {folder} 中运行', { folder: args['cwd'] })}</p> : null}
        {refused}
        {own.notRun === undefined ? null : <p className="step-note">{own.notRun}</p>}
        {state === 'refused' || result === undefined ? null : <Output name={name} text={state === 'done' ? own.output : resultWords(own.output)} source={file === undefined ? undefined : { session, file }} />}
        {own.job === undefined ? null : (
          <p className="step-note">
            {t('在后台运行，结束时告知模型。')}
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
            <a href={args['url']} className="ext" onClick={(event) => (event.preventDefault(), void openPage(String(args['url'])))}>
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
    const given = Object.entries(args).filter(([key, value]) => !(kind === 'read' && key === 'path') && value !== '' && value !== undefined);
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

interface Shared {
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
  const word = state === 'waiting' && shared.answers ? { text: t('待回答') } : wordOf(call, state);
  const counts = countsOf(call);
  const took = call.result?.ms;
  const kind = kindOfStep(call);
  const note = kind === 'remember' ? NOTE_NAMES[String((call.args as { readonly kind?: unknown } | null)?.kind)] : undefined;
  // A change to a file and a note are there at once; a change's size says more than its time. One that was refused did not run.
  const timed = !going && state !== 'refused' && kind !== 'edit' && kind !== 'write' && kind !== 'remember' && took !== undefined && took >= (brief ? TIMED_MS : 50);
  return (
    <>
      <span className={state === 'failed' ? 'step-what bad' : 'step-what'}>
        <span className="step-verb">{verb}</span>
        {note === undefined ? null : <span className="step-kind">{t(note)}</span>}
        {ON_FILES.has(kind) ? <StepName {...fileIn(call)}>{object}</StepName> : <span className={kind === 'remember' || kind === 'member' ? 'object said' : 'object'} title={object}>{object}</span>}
      </span>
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

/** A step that runs a script is told by the script's own steps too, under it. */
export const StepRow = memo(function StepRow({ call, ...shared }: Shared & { readonly call: CallView }) {
  const { session } = shared;
  const state = standsAt(call, shared);
  const [open, setOpen] = useKept(`step:${session}:${call.id}`, false);
  const going = state === 'running' || state === 'waiting';
  const long = useLong(call.began, state === 'running');
  const word = openWord(call, state, open);
  const inner = open || going || call.nested.length <= INNER + 1 ? call.nested : call.nested.slice(0, INNER);
  return (
    <li className={`step ${state}${open ? ' open' : ''}`} data-step={call.id}>
      <div className="step-row">
        <button type="button" className="step-line" data-more={call.nested.length > inner.length ? '' : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="slot">{state === 'running' ? <i className="spin" /> : state === 'waiting' ? <i className={shared.answers ? 'dot waiting answer' : 'dot waiting'} /> : state === 'failed' ? <i className="dot bad" /> : word === undefined ? <Icon name="right" className="chev" /> : null}</span>
          <Did call={call} {...shared} approved>
            {long ? <Running began={call.began} said /> : null}
          </Did>
          {word === undefined ? null : <span className="link">{word}</span>}
        </button>
        <Beyond session={session} call={call} />
        <KeptRule call={call} />
      </div>
      <Fold open={long && !open}>{() => <Tail session={session} call={call.id} />}</Fold>
      <Fold open={open}>{() => <><Detail session={session} call={call} state={state} />{long ? <Tail session={session} call={call.id} /> : null}</>}</Fold>
      <Fold open={long}>{() => <Acts session={session} call={call} />}</Fold>
      {inner.length === 0 ? null : (
        <ol className="steps-in">
          {inner.map((one) => (
            <StepRow key={one.id} call={seenAs(one)} {...shared} />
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

/** What the model thought before a step: a row among the steps, opened to the whole of it. */
function ThoughtRow({ session, thinking }: { readonly session: string; readonly thinking: Thinking }) {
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
            <span className="step-verb" data-told="">{t('已思考')}</span>
            <span className="object said" data-brief="">{lastThought(thinking.text)}</span>
          </span>
          {seconds === undefined ? null : <span className="step-time">{t('{n} 秒', { n: seconds })}</span>}
        </button>
      </div>
      <Fold open={open}>{() => <div className="thought-body">{thinking.text}</div>}</Fold>
    </li>
  );
}

const OVER = { live: false, asking: false, awaited: '', answers: false } as const;
/** Steps of a turn that is over, a row each, and what was thought before each (`stretches.ts`). */
export const StepRows = memo(function StepRows({ session, project, calls: made, thoughts }: { readonly session: string; readonly project: string; readonly calls: readonly CallView[]; readonly thoughts: ReadonlyMap<string, Thinking> }) {
  const calls = useMemo(() => made.map(seenAs), [made]);
  const thought = (before: string) => {
    const thinking = thoughts.get(before);
    return thinking === undefined ? null : <ThoughtRow session={session} thinking={thinking} />;
  };
  return (
    <ol>
      {calls.map((call) => (
        <Fragment key={call.id}>
          {thought(call.id)}
          <StepRow call={call} session={session} project={project} {...OVER} />
        </Fragment>
      ))}
      {thought('')}
    </ol>
  );
});

/** The latest steps of the one member that works, under the line that gave it its task. */
function AtWork({ session, project, call, waits }: { readonly session: string; readonly project: string; readonly call: CallView; readonly waits: boolean }) {
  const member = useStore((state) => memberOf(state.members[leadOf(session)]?.members, call));
  return member?.working === true ? <Lately steps={member.lately} project={project} asking={waits} /> : null;
}

interface StretchProps extends Omit<Shared, 'awaited' | 'answers'> {
  readonly calls: readonly CallView[];
  /** Of the stretch, for whether it is open. */
  readonly name: string;
  /** A later step of the turn, in another stretch, went through. */
  readonly went?: boolean;
}

/** How a stretch of steps stands: what of it runs, whether it is open, the step that failed while the person watched. */
export function useStretch({ calls: made, name, went = false, ...given }: StretchProps) {
  const { session, live } = given;
  const lead = leadOf(session);
  const awaited = useStore((state) => (live ? state.questions.flatMap((one) => (one.session === lead && one.member !== undefined ? [one.member] : [])).join('\n') : ''));
  const answers = useStore((state) => live && !state.questions.some((one) => one.session === lead && one.kind === 'key'));
  const shared: Shared = { ...given, awaited, answers };
  const calls = useMemo(() => made.map(seenAs), [made]);
  // One step is its own line, and opens to what it did; more of them are a line that opens to a row each.
  const only = calls.length === 1 ? calls[0] : undefined;
  const first = calls[0]?.id;
  const [onlyOpen, setOnlyOpen] = useKept(`step:${session}:${first ?? ''}`, false);
  const [allOpen, setAllOpen] = useKept(`steps:${session}:${name}`, false);
  /** The step that failed while the person watched: its row stays with the line, open to what it says. */
  const [told, setTold] = useKept<string | undefined>(`told:${session}:${name}`, undefined);
  /** One that is its own line is the person's once they opened or closed it. */
  const setOnly = (value: boolean): void => (setTold(undefined), setOnlyOpen(value));
  const [open, setOpen] = only === undefined ? [first !== undefined && allOpen, setAllOpen] : [onlyOpen, setOnly];
  const under = calls.find((call) => call.id === told);
  const failed = live ? calls.findLast((call) => worthOpening(call, stateOf(call, live))) : undefined;
  useEffect(() => {
    if (failed === undefined || failed.id === told || keptAt(`step:${session}:${failed.id}`) !== undefined) return;
    if (told !== undefined) keep(`step:${session}:${told}`, false);
    keep(`step:${session}:${failed.id}`, true);
    setTold(failed.id);
  }, [failed?.id]);
  // Opened by the person while it was the only one: still open when others follow it.
  const was = useRef(only);
  useEffect(() => {
    if (was.current !== undefined && was.current.id === first && only === undefined && onlyOpen && told !== first) setAllOpen(true);
    was.current = only;
  }, [only === undefined, first]);
  const running = live ? calls.filter((call) => call.result === undefined) : [];
  return { shared, calls, only, open, setOpen, under, went, running, failures: failuresIn(calls), more: only === undefined || only.nested.length > 0 };
}

/** So many steps at once, taking long, have a row each by themselves; more of them would be a wall: the line counts them, and opens to them. */
const BESIDE = 3;

/** What is in a stretch besides its line: opened, all of it; closed, what matters now: the one that failed, and what runs and takes long. */
export function StretchBody({ of: { shared, calls, only, open, setOpen, under, went, running }, thoughts }: { readonly of: ReturnType<typeof useStretch>; /** What was thought before each (`stretches.ts`). */ readonly thoughts: ReadonlyMap<string, Thinking> }) {
  const { session, project } = shared;
  /** Put away once work went on, but not from under the pointer of someone reading it. */
  const [read, setRead] = useState(false);
  const stands = under !== undefined && (read || !(went || wentOn(calls, under)));
  /** The same of one that is its own line. */
  const over = only !== undefined && under !== undefined && open && !stands;
  useEffect(() => void (over && setOpen(false)), [over]);
  const one = running.length === 1 ? running[0] : undefined;
  const waits = running.filter((call) => standsAt(call, shared) === 'waiting').length;
  const long = useLong(one?.began ?? running[0]?.began, running.length > 0 && waits < running.length);
  /** The most that ran at once since nothing did. */
  const most = useRef(0);
  most.current = running.length === 0 ? 0 : Math.max(most.current, running.length);
  /** The few that run at once and take long: they stay with the line until the last of them is over, and go together. */
  const beside = useRef<readonly string[]>([]);
  if (long && running.length > 1) beside.current = running.map((call) => call.id);
  const together = !open && only === undefined && long && most.current > 1 && most.current <= BESIDE;
  const tail = one !== undefined && long && !together && (!open || only !== undefined);
  /** The one that ran last: what it printed is put away once it is over. */
  const last = useRef(one);
  if (one !== undefined) last.current = one;
  const thought = (before: string) => {
    const thinking = thoughts.get(before);
    return thinking === undefined ? null : <ThoughtRow key={thinking.key} session={session} thinking={thinking} />;
  };
  const rows = (some: readonly CallView[], all = false) => (
    <ol>
      {some.map((call) => (
        <Fragment key={call.id}>
          {all ? thought(call.id) : null}
          <StepRow call={call} {...shared} />
        </Fragment>
      ))}
      {all ? thought('') : null}
    </ol>
  );
  return (
    <div className="stretch-in">
      {one?.tool === 'member' && !open ? <AtWork session={session} project={project} call={one} waits={waits > 0} /> : null}
      <Fold key={last.current?.id} open={tail && !open}>
        {() => (
          <>
            {last.current!.tool === 'member' ? null : <Tail session={session} call={last.current!.id} />}
            <Acts session={session} call={last.current!} />
          </>
        )}
      </Fold>
      {open || only !== undefined || under === undefined ? null : (
        <Fold open={stands} over={setRead}>
          {() => rows([under])}
        </Fold>
      )}
      <Fold open={together}>{() => rows(calls.filter((call) => beside.current.includes(call.id)))}</Fold>
      <Fold open={open} {...(only === undefined ? {} : { over: setRead })}>
        {() =>
          only === undefined ? (
            rows(calls, true)
          ) : (
            <>
              {thoughts.size === 0 ? null : (
                <ol>
                  {thought(only.id)}
                  {thought('')}
                </ol>
              )}
              <Detail session={session} call={only} state={standsAt(only, shared)} />
              {tail ? <Tail session={session} call={only.id} /> : null}
              {tail ? <Acts session={session} call={only} /> : null}
              {only.nested.length === 0 ? null : rows(only.nested.map(seenAs))}
            </>
          )
        }
      </Fold>
    </div>
  );
}

/** A stretch of steps that is over: the line says what was done. Steps the person did something else beside may still run in it. */
export const Steps = memo(function Steps({ thoughts, ...its }: StretchProps & { readonly thoughts: ReadonlyMap<string, Thinking> }) {
  const of = useStretch(its);
  const { shared, calls, only, open, setOpen, running, failures } = of;
  return (
    <div className={`stretch${open ? ' open' : ''}`}>
      <div className="step-row">
        <button type="button" className="stretch-line" data-more={of.more ? '' : undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="right" className="chev" />
          {only === undefined ? <span className="stretch-did">{stretch(calls, its.project, getPrefs().language, running.length > 0)}</span> : <Did call={only} {...shared} brief approved={open} />}
          {failures === 0 || only !== undefined ? null : <span className="step-word bad">{t('{n} 步失败', { n: failures })}</span>}
          <Refused calls={only === undefined ? calls : open ? [] : only.nested} project={its.project} />
          {running.some((call) => standsAt(call, shared) !== 'waiting') ? <Wave /> : null}
        </button>
        {only === undefined ? null : <Beyond session={its.session} call={only} />}
        {only === undefined ? null : <KeptRule call={only} />}
      </div>
      <StretchBody of={of} thoughts={thoughts} />
    </div>
  );
});
