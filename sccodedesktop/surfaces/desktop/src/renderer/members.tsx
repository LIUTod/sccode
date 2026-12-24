/**
 * The members of the session in front: agents its model made for a task. Those at work and those that
 * ended, each with its name, its task, the model, the folder, how far it is and what it spent; its work can be opened,
 * more can be said to it (into the turn it is at, or a new one), and it can be stopped. How they stand comes from the
 * host as it changes (`members` notices).
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import type { MemberView } from '@sccode/session/protocol';

import { askedWords, cardsOf, type Card } from './answering.ts';
import { askedFor, KEY_WHAT } from './approving.ts';
import { WAITING_DOTS, WAITING_TAGS } from './benchrows.ts';
import { within } from './changed.ts';
import { Empty, Hint } from './controls.tsx';
import { IN_LINE } from './crewview.ts';
import { t } from './i18n.ts';
import { useKept } from './kept.ts';
import { HANDOFF, percent, purseOf, tokens } from './meters.ts';
import { MODES } from './modes.ts';
import { actions, useStore, type SessionState } from './store.ts';

const NONE: readonly MemberView[] = [];

/** How a member stands, in a word, with the dot that goes with it. */
function standing(member: MemberView, asking: Card | undefined): { readonly word: string; readonly dot: string; readonly waits?: true; readonly why?: string } {
  if (asking !== undefined) return { word: t(WAITING_TAGS[asking.kind]), dot: WAITING_DOTS[asking.kind], waits: true };
  if (member.inLine === true) return { word: t('排队中'), dot: 'unread', why: t(IN_LINE) };
  if (member.working) return { word: t('运行中'), dot: 'running' };
  if (member.ended === 'done' || member.ended === 'cut') return { word: t('已完成'), dot: 'ok' };
  if (member.ended === 'stopped') return { word: t('已停止'), dot: 'unread' };
  if (member.ended === 'budget') return { word: t('预算已用完'), dot: 'unread' };
  return { word: member.ended === undefined ? t('未开始') : t('未完成'), dot: 'unread' };
}

/** What it waits for: the thing a key is asked for, or the question itself. */
function Awaited({ asking, project }: { readonly asking: Card; readonly project: string }) {
  if (asking.kind !== 'key') return <> · {askedWords(asking)}</>;
  const { text, change } = asking.questions[0];
  const { what, subject } = askedFor(text);
  const thing = change === undefined ? subject.trim().split('\n')[0] : within(change.path, project);
  return (
    <>
      {' · '}
      {t(KEY_WHAT[what])} {thing === '' ? null : <code>{thing}</code>}
    </>
  );
}

function Row({ member, lead, project, asking }: { readonly member: MemberView; readonly lead: string; readonly project: string; readonly asking: Card | undefined }) {
  // What is being said to it, as far as it is written: its row is another one once the member has ended.
  const [telling, setTelling] = useKept<string | undefined>(`tell:${member.session}`, undefined);
  const words = useRef<HTMLTextAreaElement>(null);
  const open = telling !== undefined;
  const pressed = useRef(false);
  useEffect(() => {
    const box = words.current;
    // Drawn again with its window it leaves the keys where they are; drawn in another place, it had them and they are nowhere.
    if (box === null || !(pressed.current || document.activeElement === null || document.activeElement === document.body)) return;
    pressed.current = false;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, [open]);
  const { word, dot, waits, why } = standing(member, asking);
  const facts = [
    member.model,
    member.folder === undefined ? undefined : t('文件夹 {folder}', { folder: member.folder }),
    t('{n} 步', { n: member.steps }),
    t('{n} token', { n: tokens(member.tokens) }),
    // What each step reads again is most of it: without that said, it reads as so much work done.
    member.cached === 0 ? undefined : t('缓存 {n}%', { n: percent(member.cached / member.tokens) }),
    member.edited.length === 0 ? undefined : t('修改 {n} 个文件', { n: member.edited.length }),
  ].filter((fact) => fact !== undefined);
  const send = (): void => {
    const text = words.current?.value.trim() ?? '';
    if (text === '') return;
    setTelling(undefined);
    void actions.tellMember(lead, member.session, text);
  };
  return (
    <li className="block" data-member={member.name}>
      <span className="slot">
        <i className={`dot ${dot}`} />
      </span>
      <div className="body">
        <div className="line">
          <b className="who">{member.name}</b>
          <span className="grow ell" title={member.task}>
            {member.task.trim().split('\n')[0]}
          </span>
          <span className={waits === true ? 'st wait' : 'st'} title={why}>
            {word}
          </span>
        </div>
        <span className="why" title={member.edited.join('\n')}>
          {facts.join(' · ')}
          {asking === undefined ? null : <Awaited asking={asking} project={project} />}
        </span>
        {open ? (
          <div className="tell">
            <textarea
              ref={words}
              rows={2}
              defaultValue={telling}
              onInput={(event) => setTelling(event.currentTarget.value)}
              aria-label={t('向 {name} 补充说明', { name: member.name })}
              placeholder={member.working ? t('在下一步之前加入') : t('成员据此继续，此前的过程保留')}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setTelling(undefined);
                } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            <button type="button" className="btn quiet small" onClick={() => setTelling(undefined)}>
              {t('取消')}
            </button>
            <button type="button" className="btn primary small" onClick={send}>
              {t('发送')}
            </button>
          </div>
        ) : (
          <div className="row start">
            <button type="button" className="btn quiet small" data-act="view" onClick={() => void actions.open(member.session)}>
              {t('查看过程')}
            </button>
            <button type="button" className="btn quiet small" data-act="tell" onClick={() => ((pressed.current = true), setTelling(''))}>
              {t('补充')}
            </button>
            {member.working ? (
              <button type="button" className="btn quiet small" data-act="stop" onClick={() => void actions.ask({ kind: 'stop', session: member.session })}>
                {t('停止')}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </li>
  );
}

export function Members({ session }: { readonly session: SessionState }) {
  const crew = useStore((state) => state.members[session.id]);
  const members = crew?.members ?? NONE;
  const spent = crew?.spent ?? 0;
  const questions = useStore((state) => state.questions);
  useEffect(() => void actions.refreshMembers(session.id), [session.id]);
  const purse = useMemo(() => purseOf(session.lines), [session.lines]);
  const share = purse.limit === undefined ? 0 : Math.min(1, spent / purse.limit);
  const cards = useMemo(() => cardsOf(questions), [questions]);
  const asking = (name: string): Card | undefined => cards.find(({ questions: [one] }) => one.session === session.id && one.member === name);
  if (members.length === 0) return <Empty>{t('本会话没有成员。任务可拆分给多个成员并行执行。')}</Empty>;
  const groups = [
    { title: t('进行中'), rows: members.filter((one) => one.working) },
    { title: t('已结束'), rows: members.filter((one) => !one.working) },
  ].filter((group) => group.rows.length > 0);
  return (
    <>
      <div className="facts">
        <span className="sub">{t('权限')}</span>
        <p>{t('{mode} · 与本会话相同，本会话已批准的规则同样适用', { mode: t(MODES[session.mode].name) })}</p>
        <span className="sub">{t('预算')}</span>
        <p className="spent">
          <span>
            {t('与本会话共用 · 已用')} <b>{tokens(spent)}</b> {purse.limit === undefined ? t('token，未设上限') : t('/ {limit} token', { limit: tokens(purse.limit) })}
          </span>
          {purse.limit === undefined ? null : (
            <span className={share >= HANDOFF ? 'meter warn' : 'meter'} role="img" aria-label={`${String(Math.round(share * 100))}%`}>
              <i style={{ width: `${String(Math.round(share * 100))}%` }} />
            </span>
          )}
        </p>
      </div>
      {groups.map((group) => (
        <section className="group" key={group.title}>
          <h4 className="sub">
            {group.title} <b className="count">{group.rows.length}</b>
          </h4>
          <ul className="list">
            {group.rows.map((member) => (
              <Row key={member.session} member={member} lead={session.id} project={session.project} asking={asking(member.name)} />
            ))}
          </ul>
        </section>
      ))}
      <Hint>{t('成员由 Agent 按任务创建，在独立会话中并行运行；完成后仍可补充并继续。停止本会话时一并停止。')}</Hint>
    </>
  );
}
