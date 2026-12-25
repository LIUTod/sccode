/**
 * A key the lock waits for, as a card in the input: what is to be done and the thing itself — a
 * file's change, a command with the part that made it ask marked — the rule a yes for the session or always would keep,
 * and the answers with their keys. A command that cannot be taken back is a red card: what happens in one sentence, a
 * yes only for this once and only by its own button, never by Enter. Several waiting are gone through one after
 * another; those of the same kind can be answered together, each of them listed. Folded, the card is one line and the
 * input is for words again.
 */

import { Fragment, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

import { countOf, lineDiff } from '@sccode/session/linediff';
import { addressIn } from '@sccode/session/words';

import type { Card } from './answering.ts';
import { alike, askedFor, commandPieces, consequence, KEY_WHAT, type Row } from './approving.ts';
import { bridge } from './bridge.ts';
import { within } from './changed.ts';
import { Difference } from './difference.tsx';
import { startsOf } from './extendwords.ts';
import { Counts, PathName } from './filechange.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { focusInput } from './inputs.ts';
import { keyOf, ruleWords, type KeyWhat, type PageAct } from './keyed.ts';
import { live } from './live.ts';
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

/** The rules a yes would keep (one a line; several are the commands of one line), said in the window's words. */
function RuleSaid({ rule, project, file = false }: { readonly rule: string; readonly project: string; readonly file?: boolean }) {
  const [first, ...more] = rule.split('\n');
  const words = ruleWords(first);
  if (words === undefined) return null;
  // A folder of the project, or a file the rule is for alone, by its place in it; the project itself, and what lies elsewhere, whole.
  const inner = words.kind === 'folder' || words.kind === 'opened' ? within(words.subject, project) : '';
  const subject = <code title={words.subject}>{inner === '' || inner === words.subject ? words.subject : file ? inner : `${inner}/`}</code>;
  const what =
    words.kind === 'command' ? (
      <>
        {t('以')}
        {subject}
        {more.map((one) => (
          <Fragment key={one}>
            {t('、|list')}
            <code>{ruleWords(one)?.subject}</code>
          </Fragment>
        ))}
        {t('开头的命令')}
        {words.unconfined ? t('（不经沙箱）') : ''}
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
  return (
    <p className="rule">
      {t('选择「本会话批准」或「始终批准」将保存规则：允许')}
      {what}
      {t('。可在「设置 › 权限」中移除。')}
    </p>
  );
}

type Change = NonNullable<Question['change']>;
const countsOf = (change: Change): ReturnType<typeof countOf> => countOf(lineDiff(whole(change.before ?? ''), whole(change.after)));

/** The stretch of the file that is sent ends with a line, not with the file. */
const whole = (stretch: string): string => (stretch === '' ? '' : `${stretch}\n`);

/** The change to a file as it would be made. */
function FileChange({ change, path }: { readonly change: Change; readonly path: string }) {
  const { added, removed } = useMemo(() => countsOf(change), [change]);
  return (
    <>
      <div className="file-head">
        <span title={change.path}>
          <PathName path={path} />
        </span>
        {change.before === undefined ? <span className="kind">{t('新文件')}</span> : null}
        <span className="counts" aria-label={t('增加 {add} 行，删除 {del} 行', { add: added, del: removed })}>
          <Counts added={added} removed={removed} />
        </span>
      </div>
      <Difference before={change.before === undefined ? undefined : whole(change.before)} after={whole(change.after)} path={change.path} first={change.line} compact />
      {change.cut === undefined ? null : <p className="rule">{t('还有 {n} 行未显示', { n: change.cut })}</p>}
    </>
  );
}

function CommandSaid({ question, subject }: { readonly question: Question; readonly subject: string }) {
  return (
    <pre className="cmd" tabIndex={0} aria-label={t('命令')}>
      {commandPieces(subject, question.marks, question.dangers).map((piece, at) => (piece.as === undefined ? piece.text : <mark key={at} className={piece.as}>{piece.text}</mark>))}
    </pre>
  );
}

/** Asked about a file: what is shown is its path, in the project from there. */
const FILES: ReadonlySet<KeyWhat> = new Set(['write', 'seed', 'read-keys', 'write-keys']);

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

/** The others one yes would answer with this one: each named, so nothing is approved unseen. */
function Together({ others, project }: { readonly others: readonly Question[]; readonly project: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="together">
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="right" />
        {t('同类待批准 {n} 项', { n: others.length })}
      </button>
      {open ? (
        <ul>
          {others.map((one) => (
            <li key={one.question}>
              <code>{one.change === undefined ? askedFor(one.text).subject : within(one.change.path, project)}</code>
              {one.change === undefined ? null : <Counts {...countsOf(one.change)} />}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A member asks, not the session itself: which. */
export const OfMember = ({ name }: { readonly name: string | undefined }) => (name === undefined ? null : <span className="of-member">{t('成员|one')} · {name}</span>);

/** Which of those that wait is looked at; the arrows go to the others. */
export function Pager({ card, cards, row }: { readonly card: Card; readonly cards: readonly Card[]; readonly row: Row }) {
  if (row.of < 2) return null;
  const at = cards.indexOf(card);
  const go = (to: number): void => {
    const next = cards[to];
    if (next !== undefined) looking.set({ question: next.id });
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
/** The one gone to; answered, or none: the first that waits. */
const looking = live<{ readonly question?: number | undefined }>({});
/** To the card of one of those that wait, open: from where it is said that it waits. */
export const lookAt = (question: number): void => {
  looking.set({ question });
  unfoldCard();
};
export const useLookedAt = (cards: readonly Card[]): Card | undefined => {
  const picked = looking.use((now) => now.question);
  return cards.find((card) => card.questions.some((one) => one.question === picked)) ?? cards[0];
};

/** What is to be done and the thing itself, and what of it cannot be taken back: on the card, and on the workbench. */
export function KeySaid({ question, project }: { readonly question: Question; readonly project: string }) {
  const { what, subject: told, page } = askedFor(question.text);
  const subject = what === 'services' || what === 'services-changed' ? startsOf(told) : told;
  const { change } = question;
  const dangers = question.dangers ?? [];
  return (
    <div className="key-said">
      {change !== undefined ? <FileChange change={change} path={within(change.path, project)} /> : page !== undefined ? <PageSaid said={subject} act={page} project={project} /> : what === 'other' ? <p>{subject}</p> : <CommandSaid question={question} subject={FILES.has(what) ? within(subject, project) : subject} />}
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
    </div>
  );
}

/** `waiting`: all that waits in the session. */
export function KeyCard({ card, cards, waiting, row, writing }: { readonly card: Card; readonly cards: readonly Card[]; readonly waiting: readonly Question[]; readonly row: Row; readonly writing: boolean }) {
  const question = card.questions[0];
  const project = useStore((state) => state.sessions[question.session]?.project ?? '');
  const folded = useFolded(card.id);
  const { what, subject: told } = askedFor(question.text);
  const subject = what === 'services' || what === 'services-changed' ? startsOf(told) : told;
  const { change } = question;
  const danger = (question.dangers ?? []).length > 0;
  const same = alike(waiting, question);
  const place = row.of > 1 ? <span className="rest">{t('{at} / {of}', { at: row.at, of: row.of })}</span> : null;
  if (folded)
    return (
      <button type="button" className="ask-fold" aria-expanded="false" onClick={unfoldCard}>
        <span className="w">
          <Icon name="shield" />
          {t('待批准')}
        </span>
        <code>{change === undefined ? subject : within(change.path, project)}</code>
        {place}
        <Icon name="up" />
      </button>
    );
  const answer = (yes: boolean, remember?: 'session' | 'always'): void => actions.answer(question.question, yes, remember);
  return (
    <div className="ask" role="group" aria-label={t('待批准')}>
      <div className="q-head">
        <Icon name="shield" />
        <span>
          {t('待批准')} · {t(KEY_WHAT[what])}
        </span>
        <OfMember name={question.member} />
        <span className="spacer" />
        <Pager card={card} cards={cards} row={row} />
        <button type="button" className="icon q-fold" aria-expanded="true" aria-label={t('收起，稍后处理')} title={t('收起，稍后处理')} onClick={() => foldCard(card.id)}>
          <Icon name="down" />
        </button>
      </div>
      <KeySaid question={question} project={project} />
      {danger ? <p className="rule">{t('无法撤销的命令每次单独批准，不保存规则。')}</p> : question.rule === undefined ? null : <RuleSaid rule={question.rule} project={project} file={forFile(question)} />}
      {same.length > 1 ? <Together others={same.slice(1)} project={project} /> : null}
      {writing ? <p className="rule">{t('正在输入的文字将发送给 Agent，不作为拒绝理由。')}</p> : null}
      <div className="row">
        <button type="button" className={danger ? 'btn primary' : 'btn quiet'} onClick={() => answer(false)}>
          {t('拒绝')} <kbd>Esc</kbd>
        </button>
        <span className="spacer" />
        {danger ? (
          <button type="button" className="btn quiet danger" onClick={() => answer(true)}>
            {t('仅批准这一次')}
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => answer(true)}>
            {t('批准')} <kbd>Enter</kbd>
          </button>
        )}
        {same.length > 1 ? (
          <button type="button" className="btn quiet" onClick={() => same.forEach((one) => actions.answer(one.question, true))}>
            {t('全部批准（{n}）', { n: same.length })}
          </button>
        ) : null}
        {question.rule === undefined ? null : (
          <>
            <button type="button" className="btn plain" onClick={() => answer(true, 'session')}>
              {t('本会话批准')} <kbd>{COMMAND_ENTER}</kbd>
            </button>
            <button type="button" className="btn plain" onClick={() => answer(true, 'always')}>
              {t('始终批准')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
