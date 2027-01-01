/**
 * Keys the lock waits for, in the input: all that wait in the session, a line each, and the one in hand opened where it
 * stands — a file's change, a command with the part that made it ask marked — with the answers and their keys on it: no
 * at its left end, yes at its right, and between them what a yes for the session or always would allow from then on.
 * The others are answered at the end of their own line, or gone to with a press or the arrows. A command that cannot be
 * taken back is a red card: what happens in one sentence, a yes only for this once and only by its own button, never by
 * Enter, and never together with others. Folded, the card is one line and the input is for words again.
 */

import { Fragment, useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';

import { countOf, lineDiff } from '@sccode/session/linediff';
import { addressIn } from '@sccode/session/words';

import { askedWords, type Card } from './answering.ts';
import { alike, askedFor, commandPieces, consequence, follows, keptIn, keptParts, KEY_WHAT, saidWith, type Row } from './approving.ts';
import { WAITING_TAGS } from './benchrows.ts';
import { bridge } from './bridge.ts';
import { within } from './changed.ts';
import { Difference } from './difference.tsx';
import { startsOf } from './extendwords.ts';
import { Counts, PathName } from './filechange.tsx';
import { shownPath } from './foldername.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { focusInput } from './inputs.ts';
import { keyOf, ruleWords, type KeyWhat, type PageAct } from './keyed.ts';
import { live } from './live.ts';
import { causeOf } from './problems.ts';
import { ServerIp } from './servermark.tsx';
import { askedThere } from './servers.ts';
import { thereWords } from './serverwords.ts';
import { actions, useStore, type Question } from './store.ts';

/** The keys' words on this system: the command key is ⌘ where it is, Ctrl elsewhere. */
export const COMMAND_ENTER = bridge.platform === 'darwin' ? '⌘ Enter' : 'Ctrl+Enter';
export const COMMAND_SHIFT_ENTER = bridge.platform === 'darwin' ? '⌘ Shift Enter' : 'Ctrl+Shift+Enter';

/** The card folded to a line, if any: another one coming up is open. */
const folds = live<{ readonly card?: number | undefined }>({});
export const useFolded = (card: number | undefined): boolean => folds.use((now) => card !== undefined && now.card === card);
/** Folded, the input is back in its place, with the keys in it. */
export const foldCard = (card: number): void => {
  flushSync(() => folds.set({ card }));
  focusInput();
};
/** Open again, with the keys in it. */
export const unfoldCard = (): void => {
  flushSync(() => folds.set({ card: undefined }));
  focusInput();
};

/** Whether the rule a yes would keep is for the very file that is written, not for its folder. */
const forFile = ({ text, rule }: Question): boolean => {
  const { what, subject } = keyOf(text);
  return (what === 'write' || what === 'write-outside' || what === 'write-keys') && ruleWords(rule)?.subject === subject;
};

/** What the rules a yes would keep allow (one a line; several are the commands of one line), said in the window's words. */
function Allowed({ rule, project, file = false }: { readonly rule: string; readonly project: string; readonly file?: boolean }) {
  const [first, ...more] = rule.split('\n');
  const words = ruleWords(first);
  if (words === undefined) return null;
  // A folder of the project, or a file the rule is for alone, by its place in it; the project itself, and what lies elsewhere, whole.
  const inner = words.kind === 'folder' || words.kind === 'opened' ? within(words.subject, project) : '';
  const subject = <code title={words.subject}>{inner === '' || inner === words.subject ? words.subject : file ? inner : `${inner}/`}</code>;
  return words.kind === 'command' ? (
    <>
      {words.on === undefined ? t('以') : t('在 {name} 上以', { name: words.on })}
      {subject}
      {more.map((one) => (
        <Fragment key={one}>
          {t('、|list')}
          <code>{ruleWords(one)?.subject}</code>
        </Fragment>
      ))}
      {t('开头的命令')}
      {words.unconfined ? t('（在沙箱外）') : ''}
    </>
  ) : file ? (
    <>
      {t('写入文件')}
      {subject}
    </>
  ) : words.kind === 'folder' || words.kind === 'opened' ? (
    <>
      {words.kind === 'opened' ? t('命令在') : t('在')}
      {subject}
      {t('中写入')}
    </>
  ) : words.kind === 'reading' ? (
    <>
      {t('读取|rule')}
      <code title={words.subject}>{within(words.subject, project)}</code>
      {more.map((one) => (
        <Fragment key={one}>
          {t('、|list')}
          <code title={ruleWords(one)?.subject}>{within(ruleWords(one)?.subject ?? '', project)}</code>
        </Fragment>
      ))}
    </>
  ) : words.kind === 'site' ? (
    <>
      {t('访问')}
      {subject}
      {t('上的网页')}
    </>
  ) : words.kind === 'service' ? (
    <>
      {t('MCP 服务|one')}
      {subject}
    </>
  ) : words.kind === 'typing' ? (
    <>
      {t('在终端中向')}
      {subject}
      {t('输入|rule')}
    </>
  ) : words.kind === 'pages' ? (
    t('操作网页')
  ) : words.kind === 'unattended' ? (
    t('设置无人值守的任务')
  ) : (
    subject
  );
}

type Change = NonNullable<Question['change']>;
const countsOf = (change: Change): ReturnType<typeof countOf> => countOf(lineDiff(whole(change.before ?? ''), whole(change.after)));

/** The stretch of the file that is sent ends with a line, not with the file. */
const whole = (stretch: string): string => (stretch === '' ? '' : `${stretch}\n`);

/** A file's change in a word and two numbers. */
function ChangeSaid({ change }: { readonly change: Change }) {
  const { added, removed } = useMemo(() => countsOf(change), [change]);
  return (
    <>
      {change.before === undefined ? <span className="kind">{t('新文件')}</span> : null}
      <span className="counts" aria-label={t('增加 {add} 行，删除 {del} 行', { add: added, del: removed })}>
        <Counts added={added} removed={removed} />
      </span>
    </>
  );
}

/** The change to a file as it would be made. */
function FileChange({ change, path }: { readonly change: Change; readonly path: string }) {
  return (
    <>
      <div className="file-head">
        <span title={shownPath(change.path)}>
          <PathName path={path} />
        </span>
        <ChangeSaid change={change} />
      </div>
      <Difference before={change.before === undefined ? undefined : whole(change.before)} after={whole(change.after)} path={change.path} first={change.line} compact />
      {change.cut === undefined ? null : <p className="rule">{t('还有 {n} 行未显示', { n: change.cut })}</p>}
    </>
  );
}

/** The command, whole. `rules`: what of it a yes for longer would keep is told apart, to be shown when that yes is pointed at. */
function CommandSaid({ question, subject, rules }: { readonly question: Question; readonly subject: string; readonly rules?: string | undefined }) {
  const kept = keptIn(subject, rules);
  let from = 0;
  return (
    <pre className="cmd" tabIndex={0} aria-label={t('命令')}>
      {commandPieces(subject, question.marks, question.dangers).map((piece, at) => {
        const words = keptParts(piece.text, from, kept).map((part, n) => (part.kept ? <span key={n} className="kept">{part.text}</span> : part.text));
        from += piece.text.length;
        return piece.as === undefined ? <Fragment key={at}>{words}</Fragment> : <mark key={at} className={piece.as}>{words}</mark>;
      })}
    </pre>
  );
}

/** Asked about a file: what is shown is its path, in the project from there. */
const FILES: ReadonlySet<KeyWhat> = new Set(['read', 'write', 'seed', 'read-keys', 'write-keys']);
/** Only read: nothing is changed. */
const READS: ReadonlySet<KeyWhat> = new Set(['read', 'read-keys', 'print-keys']);
/** Asked about services: what is shown is how each is started. */
const STARTS: ReadonlySet<KeyWhat> = new Set(['services', 'services-changed', 'service-adds', 'service-changes', 'service-removes']);
/** What a key is for and the thing itself: a file by its place in the project, a service by how it is started. */
function wanted({ text, change }: Question, project: string): ReturnType<typeof askedFor> {
  const asked = askedFor(text);
  if (change !== undefined) return { ...asked, subject: within(change.path, project) };
  if (STARTS.has(asked.what)) return { ...asked, subject: startsOf(asked.subject) };
  const far = askedThere(text);
  if (far !== undefined) return { ...asked, subject: far.command };
  return FILES.has(asked.what) ? { ...asked, subject: within(asked.subject, project) } : asked;
}

/** An act on a page: what is done to what, where, and whole what it brings there (what is typed, the script, the files). */
function PageSaid({ said, act, project }: { readonly said: string; readonly act: PageAct; readonly project: string }) {
  return (
    <>
      <p className="page-act">
        <span>{said}</span>
        <code title={act.address}>{act.address.startsWith('file:') ? addressIn(act.address, project) : act.address}</code>
      </p>
      {act.shown === undefined ? null : (
        <pre className="cmd" tabIndex={0} aria-label={t('要输入或运行的内容')}>
          {act.shown}
        </pre>
      )}
    </>
  );
}

/** A member asks, not the session itself: which. */
export const OfMember = ({ name }: { readonly name: string | undefined }) => (name === undefined ? null : <span className="of-member">{t('成员|one')} · {name}</span>);

/** Stops the turn, on a card that stands in place of the input with its keys. */
export function StopTurn() {
  const running = useStore((state) => state.sessions[state.active]?.running === true);
  return !running ? null : (
    <button type="button" className="icon q-stop" aria-label={t('停止')} title={t('停止当前一轮')} onClick={() => actions.stop()}>
      <Icon name="stop" />
    </button>
  );
}

/** Which of those that wait is looked at; the arrows go to the others. */
export function Pager({ card, cards, row }: { readonly card: Card; readonly cards: readonly Card[]; readonly row: Row }) {
  if (row.of < 2) return null;
  const at = cards.indexOf(card);
  const go = (to: number): void => {
    const next = cards[to];
    if (next !== undefined) pick(next);
  };
  const step = (by: 1 | -1, name: string) => (
    <button type="button" className="icon" aria-label={name} title={name} disabled={cards[at + by] === undefined} onClick={() => go(at + by)}>
      <Icon name={by === 1 ? 'right' : 'left'} />
    </button>
  );
  return (
    <span className="pager">
      {step(-1, t('上一项'))}
      <span className="rest">{t('{at} / {of}', { at: row.at, of: row.of })}</span>
      {step(1, t('下一项'))}
    </span>
  );
}
/** The one gone to; none: the first that waits. */
const looking = live<{ readonly question?: number | undefined }>({});
/** The one the person has gone to from the line it had in the list: they have read of it, and the next press is for it. */
let picked: number | undefined;
/** Whether the card that comes up now is that one; asked once. */
export const isPicked = ({ id }: Card): boolean => {
  const its = picked === id;
  picked = undefined;
  return its;
};
const pick = ({ id }: Card): void => {
  picked = id;
  looking.set({ question: id });
};
/** To the card of one of those that wait, open: from where it is said that it waits. */
export const lookAt = (question: number): void => {
  looking.set({ question });
  unfoldCard();
};
/** To the key above or under the one in hand; there is none past either end. */
export function lookAlong(cards: readonly Card[], from: Card, by: 1 | -1): void {
  const keys = cards.filter((one) => one.kind === 'key');
  const next = keys[keys.indexOf(from) + by];
  if (next !== undefined) pick(next);
}
/** Those that waited when they were last drawn, in their order. */
let listed: readonly number[] = [];
/** The one in hand. Answered, the one under it comes up, so the list is gone through as it is read. */
export const useLookedAt = (cards: readonly Card[]): Card | undefined => {
  const picked = looking.use((now) => now.question);
  const there = cards.find((card) => card.questions.some((one) => one.question === picked));
  const next = there !== undefined || picked === undefined ? undefined : follows(listed, picked, cards.map((one) => one.id));
  useLayoutEffect(() => {
    listed = cards.map((one) => one.id);
    if (next !== undefined) looking.set({ question: next });
  }, [cards, next]);
  return there ?? cards.find((one) => one.id === next) ?? cards[0];
};

/** What is to be done and the thing itself, and what of it cannot be taken back: on the card, and on the workbench. */
export function KeySaid({ question, project, rules }: { readonly question: Question; readonly project: string; /** What a yes for longer would keep, where one is offered. */ readonly rules?: string | undefined }) {
  const { what, subject, page } = wanted(question, project);
  const { change } = question;
  const dangers = question.dangers ?? [];
  // A member's words are in a record of its own.
  const lines = useStore((state) => (question.member === undefined ? state.sessions[question.session]?.lines : undefined));
  const why = useMemo(() => saidWith(lines), [lines]);
  return (
    <div className="key-said">
      {why === undefined ? null : (
        <p className="key-why" title={why}>
          {t('Agent 说明：{words}', { words: why })}
        </p>
      )}
      {change !== undefined ? <FileChange change={change} path={subject} /> : page !== undefined ? <PageSaid said={subject} act={page} project={project} /> : what === 'other' ? <p>{subject}</p> : <CommandSaid question={question} subject={subject} rules={rules} />}
      {dangers.slice(0, 3).map((one, at) => {
        const { said, why } = consequence(one);
        return (
          <div key={at} className="warn" role="note">
            <Icon name="warn" />
            <span>
              <b>{said}</b>
              {why === undefined ? null : <span className="why">{why}</span>}
            </span>
          </div>
        );
      })}
      {dangers.length > 3 ? <p className="rule">{t('另有 {n} 处无法撤销', { n: dangers.length - 3 })}</p> : null}
      {question.unread === undefined ? null : (
        <p className="rule" title={question.unread}>
          {t('规则文件无法读取，每一步都请求批准：{why}', { why: causeOf(question.unread) })}
        </p>
      )}
    </div>
  );
}

/** A second press of a double one answers nothing: another has come under the pointer meanwhile. */
const once = (press: () => void) => (event: MouseEvent): void => void (event.detail > 1 || press());

/** So much of a command's end stays where the line has no room for all of it: commands of one step often begin alike. */
const END = 18;
const InLine = ({ command }: { readonly command: string }) => {
  const said = command.replace(/\s+/g, ' ');
  return (
    <code>
      <span>{said.length > END * 2 ? said.slice(0, -END) : said}</span>
      {said.length > END * 2 ? <span>{said.slice(-END)}</span> : null}
    </code>
  );
};

/** One that waits and is not in hand, in a line: gone to with a press; a key is answered at its end, for this once. */
function Waiting({ card, project, mixed, askers, together }: { readonly card: Card; readonly project: string; /** They ask for different things: each says for what. */ readonly mixed: boolean; /** Different ones ask: each says who. */ readonly askers: boolean; /** Answered with the one in hand by a yes for all. */ readonly together: boolean }) {
  const question = card.questions[0];
  const { change, dangers: [danger] = [] } = question;
  const key = card.kind === 'key' ? wanted(question, project) : undefined;
  const said = key !== undefined ? key.subject : card.kind === 'page' ? t('{site} 要求确认由真人操作', { site: question.text }) : askedWords(card);
  const whole = [said, key?.page?.address, key?.page?.shown, danger === undefined ? undefined : consequence(danger).said].filter((one) => one !== undefined).join('\n');
  return (
    <li className="wait-one" data-with={together ? '' : undefined}>
      <button type="button" className="wait-line" title={whole} onClick={() => (pick(card), unfoldCard())}>
        {key !== undefined && key.what !== 'other' ? <InLine command={said} /> : <span className="ell">{said}</span>}
        {change === undefined ? null : <ChangeSaid change={change} />}
        <span className="wait-end">
          {askers && question.member !== undefined ? <span>{question.member}</span> : null}
          {danger !== undefined ? <span className="bad">{t('无法撤销')}</span> : key !== undefined && !mixed ? null : <span>{t(key === undefined ? WAITING_TAGS[card.kind] : KEY_WHAT[key.what])}</span>}
        </span>
      </button>
      {key === undefined ? null : (
        <span className="wait-quick">
          <button type="button" className="btn plain small" aria-label={`${t('拒绝')} ${said}`} onClick={once(() => actions.answer(question.question, false))}>
            {t('拒绝')}
          </button>
          {danger !== undefined ? null : (
            <button type="button" className="btn plain small" aria-label={`${t('批准')} ${said}`} onClick={once(() => actions.answer(question.question, true))}>
              {t('批准')}
            </button>
          )}
        </span>
      )}
    </li>
  );
}

/** `enter`: Enter is the yes, as the input stands; `something`: there is something in the input to send; `withWhy`: what is written goes along with a no. */
interface Keys {
  readonly enter: boolean;
  readonly something: boolean;
  readonly withWhy: boolean;
  readonly refuse: () => void;
}

/** The answers to the key in hand: no and yes at the two ends, and what a yes for longer would allow before the presses for it. */
function Answers({ question, project, danger, enter, something, withWhy, refuse }: Keys & { readonly question: Question; readonly project: string; readonly danger: boolean }) {
  const { rule } = question;
  const answer = (yes: boolean, remember?: 'session' | 'always') => once(() => actions.answer(question.question, yes, remember));
  return (
    <div className="row wait-keys">
      <button type="button" className={danger && !something ? 'btn primary' : 'btn quiet'} title={withWhy ? t('拒绝，并附上输入的文字') : undefined} onClick={once(refuse)}>
        {t('拒绝')} <kbd>Esc</kbd>
      </button>
      {danger || rule === undefined ? (
        <span className="spacer" />
      ) : (
        <div className="wait-keep">
          <p className="rule">
            {t('批准，并允许')}
            <Allowed rule={rule} project={project} file={forFile(question)} />
          </p>
          <button type="button" className="btn plain keep" aria-label={t('本会话批准')} onClick={answer(true, 'session')}>
            {t('本会话|keep')} {enter ? <kbd>{COMMAND_ENTER}</kbd> : null}
          </button>
          <button type="button" className="btn plain keep" aria-label={t('始终批准')} title={t('保存为规则，可在「设置 › 权限」中移除')} onClick={answer(true, 'always')}>
            {t('始终|keep')}
          </button>
        </div>
      )}
      {danger ? (
        <button type="button" className="btn quiet danger" onClick={answer(true)}>
          {t('仅批准这一次')}
        </button>
      ) : (
        <button type="button" className={something ? 'btn quiet' : 'btn primary'} onClick={answer(true)}>
          {t('批准')} {enter ? <kbd>Enter</kbd> : null}
        </button>
      )}
    </div>
  );
}

/** `waiting`: all that waits in the session. */
export function KeyCard({ card, cards, waiting, row, ...presses }: Keys & { readonly card: Card; readonly cards: readonly Card[]; readonly waiting: readonly Question[]; readonly row: Row }) {
  const question = card.questions[0];
  const project = useStore((state) => state.sessions[question.session]?.project ?? '');
  const folded = useFolded(card.id);
  const list = useRef<HTMLOListElement>(null);
  // The one in hand is in view, its answers before all else: when another is gone to, and when the list has less room.
  useLayoutEffect(() => {
    const box = list.current;
    if (box === null) return;
    const show = (): void => {
      const open = box.querySelector('.wait-one.on');
      open?.scrollIntoView({ block: 'nearest' });
      open?.lastElementChild?.scrollIntoView({ block: 'nearest' });
    };
    show();
    const watcher = new ResizeObserver(show);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [card.id, folded]);
  const { what, subject } = wanted(question, project);
  const far = askedThere(question.text);
  // The project itself lies on a server: what is asked about is there.
  const { on } = question;
  const there = far ?? (on === undefined ? undefined : { server: on, joins: false });
  if (folded)
    return (
      <button type="button" className="ask-fold on-line" aria-expanded="false" onClick={unfoldCard}>
        <span className="w on-line">
          <Icon name="shield" />
          {t('待批准')}
        </span>
        <code>{subject}</code>
        {row.of > 1 ? <span className="rest">{t('{at} / {of}', { at: row.at, of: row.of })}</span> : null}
        <Icon name="up" />
      </button>
    );
  const danger = (question.dangers ?? []).length > 0;
  const same = alike(waiting, question);
  const keys = cards.filter((one) => one.kind === 'key');
  const mixed = new Set(keys.map((one) => askedFor(one.questions[0].text).what)).size > 1;
  const askers = new Set(cards.map((one) => one.questions[0].member)).size > 1;
  return (
    <div className="ask" role="group" aria-label={t('待批准')}>
      <div className="q-head">
        <Icon name="shield" />
        <span>
          {keys.length > 1 ? t('待批准 {n} 项', { n: keys.length }) : t('待批准')} · {there === undefined ? t(KEY_WHAT[what]) : far === undefined && what !== 'run' ? t('{what}（{name}）', { what: t(KEY_WHAT[what]), name: there.server }) : there.joins ? t('接入 {name} 并运行命令', { name: there.server }) : t('在 {name} 上运行命令', { name: there.server })}
        </span>
        {there === undefined ? null : <ServerIp of={there.server} />}
        <OfMember name={question.member} />
        <span className="spacer" />
        {same.length > 1 ? (
          <button type="button" className="btn plain small wait-all" title={same.map((one) => wanted(one, project).subject).join('\n')} onClick={once(() => same.forEach((one) => actions.answer(one.question, true)))}>
            {same.length === keys.length ? t('全部批准') : t('全部批准（{n}）', { n: same.length })}
          </button>
        ) : null}
        <button type="button" className="icon q-fold" aria-expanded="true" aria-label={t('收起，稍后处理')} title={t('收起，稍后处理')} onClick={() => foldCard(card.id)}>
          <Icon name="down" />
        </button>
      </div>
      <ol className="waits" ref={list}>
        {cards.map((one) =>
          one !== card ? (
            <Waiting key={one.id} card={one} project={project} mixed={mixed} askers={askers} together={same.includes(one.questions[0])} />
          ) : (
            <li key={one.id} className="wait-one on" aria-current={cards.length > 1 ? true : undefined}>
              <KeySaid question={question} project={project} rules={danger ? undefined : question.rule} />
              {there === undefined || (far === undefined && question.change !== undefined) || READS.has(what) ? null : <p className="rule">{thereWords(there.joins)}</p>}
              {what === 'server-adds' ? <p className="rule">{t('添加后持续监测，本项目会保存与它的关联。登录所需的密码在此窗口中填写，不发送给模型。')}</p> : what === 'server-joins' ? <p className="rule">{thereWords(true)}</p> : null}
              {danger ? <p className="rule">{t('无法撤销的命令每次单独批准，不保存规则。')}</p> : null}
              <Answers question={question} project={project} danger={danger} {...presses} />
            </li>
          ),
        )}
      </ol>
    </div>
  );
}
