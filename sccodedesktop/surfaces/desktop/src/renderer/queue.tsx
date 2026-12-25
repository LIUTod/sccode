/**
 * What was said while a turn works and the model has not read yet, on top of the input: one row each, those that join
 * the turn and those for after it (`waitrows.ts`; the core's part is `session/spoken.ts` and `session/later.ts`). Each
 * says what it waits for, and can be heard at once or taken back until it is read; then it goes from here, and the
 * conversation has it where the model read it. A turn that was stopped or failed sends none of those for after it:
 * they wait, and say so. While a side question is open, several are one line, which opens to the rows: both at full
 * height would leave the conversation a third of the page.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import type { Attachment, Notice } from '@sccode/session/protocol';
import type { Spoken } from '@sccode/session/spoken';

import { useTalk } from './asides.ts';
import { failure } from './client.ts';
import { focusInput } from './inputs.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import type { Mention } from './mention.ts';
import { reducedMotion } from './motion.ts';
import { useSource, Viewer } from './pictures.tsx';
import { elementSaid, sentWith } from './pointing.ts';
import { handedName } from './requestnow.ts';
import { RISES_MS, useRising } from './rising.ts';
import { actions, onNotice, useStore, type SessionState } from './store.ts';
import { backToInput } from './undoing.tsx';
import { partsShown, waitRows, type Asked, type Beside, type WaitRow, type Waits } from './waitrows.ts';

type Later = Extract<Notice, { notice: 'later' }>['later'];
const NO_LATER: Later = [];
const NO_SPOKEN: readonly Spoken[] = [];
const NO_ASKED: readonly Asked[] = [];
const NO_LINES: SessionState['lines'] = [];
const queues = live<{ readonly by: Readonly<Record<string, Later | undefined>> }>({ by: {} });
const put = (session: string, later: Later): void => queues.set(({ by }) => ({ by: { ...by, [session]: later } }));
onNotice((notice) => notice.notice === 'later' && put(notice.session, notice.later));
/** Those the person asked to have heard at once, by session. */
const pressed = live<{ readonly by: Readonly<Record<string, readonly Asked[] | undefined>> }>({ by: {} });
const press = (session: string, change: (asked: readonly Asked[]) => readonly Asked[]): void => pressed.set(({ by }) => ({ by: { ...by, [session]: change(by[session] ?? NO_ASKED) } }));

type Answered = Extract<Awaited<ReturnType<typeof actions.ask>>, { readonly later: Later }>;
/** Of those for after the turn; undefined: it could not be done, and was told. */
async function ask(session: string, what: { readonly add?: { readonly text: string; readonly attachments?: readonly Attachment[] }; readonly drop?: number; readonly say?: number; readonly now?: true }): Promise<Answered | undefined> {
  const answer = await actions.ask({ kind: 'later', session, ...what });
  if (!('later' in answer)) return void actions.fail(t('未能更改排队的消息'), failure(answer));
  put(session, answer.later);
  // Sent just before the person reached for it.
  if (answer.gone === true) return void actions.say(t('这条消息已发送'));
  return answer;
}

/** Those kept before this window was opened. That it could not be asked changes nothing of them: no word of it, the next notice tells. */
async function look(session: string): Promise<void> {
  const answer = await actions.ask({ kind: 'later', session });
  if ('later' in answer) put(session, answer.later);
}

/** Keeps words for after the turn; false: they were not taken. */
export const sayLater = async (session: string, text: string, attachments: readonly Attachment[]): Promise<boolean> => (await ask(session, { add: { text, ...(attachments.length === 0 ? {} : { attachments }) } })) !== undefined;

/** Out of what waits: true, it was there still. */
async function takeOut(session: string, row: WaitRow): Promise<boolean> {
  if (row.at === undefined) return row.n !== undefined && (await ask(session, { drop: row.n })) !== undefined;
  const answer = await actions.ask({ kind: 'unsay', session, at: row.at });
  if (!('back' in answer)) actions.fail(t('未能撤回消息'), failure(answer));
  else if (!answer.back) actions.say(t('这条消息已加入本轮'));
  else return true;
  return false;
}

/** Taken back, with all that went with it, into the input: after what is written there. */
async function takeBack(session: string, row: WaitRow): Promise<void> {
  if (!(await takeOut(session, row))) return;
  const { elements, pasted, pictures } = sentWith(row.parts);
  const files = row.parts.flatMap((part) => (part.type === 'file' ? [part] : []));
  // What an `@` stands for went beside the words, by its name (`mention.ts`).
  const mentions = row.parts.flatMap((part): Mention[] => (part.type === 'text' && part.name?.startsWith('@') === true ? [{ text: part.name, kind: 'session', about: { name: part.name, text: part.text } }] : []));
  backToInput(session, row.text, pasted, mentions, Date.now(), session, { pictures, files, elements });
}

/** The model reads it now; one left over from a turn that ended is sent. All that join the turn are read together. */
async function hearNow(session: string, row: WaitRow, joining: readonly WaitRow[]): Promise<void> {
  const since = new Date().toISOString();
  const one: Asked = { key: row.key, ...(row.n === undefined ? {} : { n: row.n }), text: row.text, parts: row.parts, since, over: false };
  const all = row.state === 'unsent' ? [one] : [one, ...joining.filter((its) => its !== row).map((its): Asked => ({ key: its.key, text: its.text, since, over: false }))];
  press(session, (asked) => [...asked.filter((had) => !had.over || all.every((its) => its.key !== had.key)), ...all]);
  const done = row.n === undefined ? await actions.ask({ kind: 'hear-now', session }) : await ask(session, { say: row.n, ...(row.state === 'unsent' ? {} : { now: true }) });
  if (done === undefined || failure(done) !== undefined) {
    if (done !== undefined) actions.fail(t('未能立即插入消息'), failure(done));
    press(session, (asked) => asked.filter((its) => !all.includes(its)));
  } else press(session, (asked) => asked.map((its) => (all.includes(its) ? { ...its, over: true } : its)));
}

const STATES: Readonly<Record<Waits, () => string>> = {
  step: () => t('当前步骤结束后加入'),
  answer: () => t('当前回答结束后加入'),
  joining: () => t('正在加入'),
  after: () => t('本轮结束后发送'),
  unsent: () => t('未自动发送'),
};

/** One of its pictures, small; undefined while it is fetched. */
function Small({ session, path, onOpen }: { readonly session: string; readonly path: string; readonly onOpen: () => void }) {
  const source = useSource(session, path);
  return (
    <button type="button" className="queue-picture" aria-label={t('查看大图')} title={t('查看大图')} disabled={typeof source !== 'string'} onMouseDown={(event) => event.preventDefault()} onClick={onOpen}>
      {typeof source === 'string' ? <img src={source} alt="" draggable={false} /> : source === null ? <Icon name="image" /> : null}
    </button>
  );
}

const nameOf = (one: Beside): string => (one.kind === 'element' ? elementSaid(one.element.name) : one.kind === 'file' ? one.name : (handedName(one.name) ?? t('粘贴的文字 · {n} 行', { n: one.text.split('\n').length })));
/** So many pictures, and so many names; the others by their number. */
const PICTURES = 3;
const NAMES = 1;

function Row({ session, row, onNow }: { readonly session: string; readonly row: WaitRow; readonly onNow: () => void }) {
  const { words, pictures, others, comments } = useMemo(() => partsShown(row.text, row.parts), [row.text, row.parts]);
  const [open, setOpen] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  const paths = pictures.map((one) => one.path);
  const names = [...others.map(nameOf), ...(comments === 0 ? [] : [t('{n} 条评论', { n: comments })])];
  const more = Math.max(0, paths.length - PICTURES) + Math.max(0, names.length - NAMES);
  const state = STATES[row.state]();
  /** The one pressed may be gone: the keys go back to where words are typed. */
  const take = (what: (session: string, row: WaitRow) => Promise<unknown>) => () => {
    setBusy(true);
    focusInput();
    void what(session, row).finally(() => setBusy(false));
  };
  return (
    <li className="queue-row" data-rises={row.key} data-state={row.state}>
      {row.state === 'joining' ? <span className="spin" aria-hidden="true" /> : <Icon name={row.n === undefined ? 'joins' : 'clock'} />}
      <span className="queue-said">
        <span className="queue-one" title={row.text === '' ? names.join(t('、')) : row.text}>
          {row.lead ? <span className="tag">{t('主会话')}</span> : null}
          {paths.slice(0, PICTURES).map((path, at) => (
            <Small key={`${String(at)}:${path}`} session={session} path={path} onOpen={() => setOpen(at)} />
          ))}
          {words === '' ? null : <span className="queue-words">{words}</span>}
          {names.slice(0, NAMES).map((name, at) => (
            <span key={name} className="queue-name">
              <Icon name={others[at]?.kind === 'element' ? 'pick' : others[at] === undefined ? 'comment' : 'doc'} />
              <span>{name}</span>
            </span>
          ))}
          {more === 0 ? null : <span className="queue-more">+{more}</span>}
        </span>
        <span className="queue-state">{state}</span>
      </span>
      {row.lead ? null : (
        <>
          <button type="button" className="btn quiet small" data-act="now" disabled={!row.now || busy} title={row.state === 'unsent' ? undefined : t('模型立即读取：正在写的回答到此为止，运行中的命令转到后台')} onMouseDown={(event) => event.preventDefault()} onClick={() => (focusInput(), onNow())}>
            {row.state === 'unsent' ? t('发送') : t('立即插入')}
          </button>
          <button type="button" className="btn plain small" data-act="back" disabled={!row.back || busy} title={t('移回输入框')} onMouseDown={(event) => event.preventDefault()} onClick={take(takeBack)}>
            {t('撤回')}
          </button>
          <button type="button" className="icon" data-act="drop" disabled={!row.back || busy} aria-label={t('删除')} title={t('删除')} onMouseDown={(event) => event.preventDefault()} onClick={take(takeOut)}>
            <Icon name="x" />
          </button>
        </>
      )}
      {open === undefined ? null : <Viewer session={session} paths={paths} first={open} onClose={() => setOpen(undefined)} />}
    </li>
  );
}

/** A turn that ended may begin another at once, which takes these: for this long nothing is said of it. */
const ENDS_MS = 300;
function useIdle(running: boolean): boolean {
  const [idle, setIdle] = useState(!running);
  useEffect(() => {
    if (running) return setIdle(false);
    const timer = setTimeout(() => setIdle(true), ENDS_MS);
    return () => clearTimeout(timer);
  }, [running]);
  return idle && !running;
}

/** What is left as the last row goes: the ground, on its way back into the input. */
function useLeaving(count: number, height: number | undefined): number | undefined {
  const [left, setLeft] = useState<number | undefined>();
  const was = useRef(count);
  if (count > 0 && left !== undefined) setLeft(undefined);
  if (count === 0 && was.current > 0 && height !== undefined && !reducedMotion()) setLeft(height);
  was.current = count;
  useEffect(() => {
    if (left === undefined) return;
    const timer = setTimeout(() => setLeft(undefined), RISES_MS);
    return () => clearTimeout(timer);
  }, [left]);
  return count > 0 ? undefined : left;
}

export function Queue({ session }: { readonly session: string }) {
  const later = queues.use(({ by }) => by[session] ?? NO_LATER);
  const asked = pressed.use(({ by }) => by[session] ?? NO_ASKED);
  const spoken = useStore((state) => state.sessions[session]?.spoken ?? NO_SPOKEN);
  // The record is looked at only while one is on its way into it.
  const between = asked.some((one) => one.n !== undefined && !one.over);
  const lines = useStore((state) => (between ? (state.sessions[session]?.lines ?? NO_LINES) : NO_LINES));
  const idle = useIdle(useStore((state) => state.sessions[session]?.running === true));
  // A tab is drawn before its session is open: until then nobody can be asked.
  const open = useStore((state) => state.sessions[session] !== undefined);
  useEffect(() => void (open && look(session)), [session, open]);
  const rows = useMemo(() => waitRows({ spoken, later, asked, lines, idle }), [spoken, later, asked, lines, idle]);
  useEffect(() => {
    if (rows.length === 0 && asked.length > 0 && asked.every((one) => one.over)) press(session, () => NO_ASKED);
  }, [rows, asked, session]);

  const beside = useTalk(session)?.open === true;
  /** As the person left it, for as long as what stands beside it does; otherwise by the room there is. */
  const [chosen, setChosen] = useState<boolean | undefined>();
  useEffect(() => setChosen(undefined), [beside]);
  const many = rows.length > 1;
  const shown = !many || (chosen ?? !beside);

  const box = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const height = useRef<number | undefined>(undefined);
  const leaving = useLeaving(rows.length, height.current);
  const last = rows.at(-1)?.key;
  // The latest is the one nearest the input, and in view.
  useEffect(() => void list.current?.scrollTo({ top: list.current.scrollHeight }), [last, shown]);
  useRising(box, rows.length === 0 ? '' : `${String(many)}${String(shown)}${rows.map((one) => one.key).join('\n')}`);
  useEffect(() => void (height.current = box.current?.offsetHeight), [rows.length, shown]);

  if (rows.length === 0) return leaving === undefined ? null : <section className="queue goes" aria-hidden="true" style={{ height: 0 }}><span className="queue-ground" style={{ height: leaving }} /></section>;
  const joining = rows.filter((one) => one.at !== undefined);
  const mine = rows.filter((one) => one.back);
  return (
    <section ref={box} className="queue" aria-label={t('排队消息')}>
      <span className="queue-ground" data-rises="ground" aria-hidden="true" />
      {many ? (
        <header className="queue-head" data-rises="head">
          <button type="button" className="queue-fold" aria-expanded={shown} onMouseDown={(event) => event.preventDefault()} onClick={() => setChosen(!shown)}>
            <Icon name="right" />
            <span>{!shown && rows.every((one) => one.state === 'unsent') ? t('{n} 条排队消息 · 未自动发送', { n: rows.length }) : t('{n} 条排队消息', { n: rows.length })}</span>
          </button>
          {shown && mine.length > 1 ? (
            <button type="button" className="link" data-act="clear" onMouseDown={(event) => event.preventDefault()} onClick={() => void mine.reduce((done, one) => done.then(() => takeOut(session, one)), Promise.resolve(true))}>
              {t('全部清除')}
            </button>
          ) : null}
        </header>
      ) : null}
      {shown ? (
        <ul ref={list} className="queue-list">
          {rows.map((row) => (
            <Row key={row.key} session={session} row={row} onNow={() => void hearNow(session, row, joining)} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
