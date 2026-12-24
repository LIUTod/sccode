/**
 * Words set for after the turn at work (the core's part is `session/later.ts`): on top of the input until
 * they go, one row each, to be changed, taken back, or added to the turn now. A turn that was stopped or failed sends
 * none of them: they wait, and say so. While a side question is open they are one line, which opens to the rows: both at
 * full height would leave the conversation a third of the page.
 */

import { useEffect, useState } from 'react';

import type { Attachment, Notice } from '@sccode/session/protocol';

import { useTalk } from './asides.ts';
import { failure } from './client.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import { Fold } from './steps.tsx';
import { actions, onNotice, useStore } from './store.ts';

type Waiting = Extract<Notice, { notice: 'later' }>['later'];
const NONE: Waiting = [];
const queues = live<{ readonly by: Readonly<Record<string, Waiting | undefined>> }>({ by: {} });
const put = (session: string, later: Waiting): void => queues.set(({ by }) => ({ by: { ...by, [session]: later } }));
onNotice((notice) => notice.notice === 'later' && put(notice.session, notice.later));

async function ask(session: string, what: { readonly add?: { readonly text: string; readonly attachments?: readonly Attachment[] }; readonly drop?: number; readonly say?: number }): Promise<boolean> {
  const answer = await actions.ask({ kind: 'later', session, ...what });
  if (!('later' in answer)) {
    actions.fail(t('未能更改排队的消息'), failure(answer));
    return false;
  }
  put(session, answer.later);
  // Sent just before the person reached for them.
  if (answer.gone === true) actions.say(t('这条消息已发送'));
  return answer.gone !== true;
}

/** Those kept before this window was opened. That it could not be asked changes nothing of them: no word of it, the next notice tells. */
async function look(session: string): Promise<void> {
  const answer = await actions.ask({ kind: 'later', session });
  if ('later' in answer) put(session, answer.later);
}

/** Keeps words for after the turn; false: they were not taken. */
export const sayLater = (session: string, text: string, attachments: readonly Attachment[]): Promise<boolean> => ask(session, { add: { text, ...(attachments.length === 0 ? {} : { attachments }) } });

export function Queue({ session, onEdit }: { readonly session: string; readonly onEdit: (text: string) => void }) {
  const waiting = queues.use(({ by }) => by[session] ?? NONE);
  const running = useStore((state) => state.sessions[session]?.running === true);
  // A tab is drawn before its session is open: until then nobody can be asked.
  const open = useStore((state) => state.sessions[session] !== undefined);
  useEffect(() => void (open && look(session)), [session, open]);
  const beside = useTalk(session)?.open === true;
  /** As the person left it, for as long as what stands beside it does; otherwise by the room there is. */
  const [chosen, setChosen] = useState<boolean | undefined>();
  useEffect(() => setChosen(undefined), [beside]);
  const shown = chosen ?? !beside;
  if (waiting.length === 0) return null;
  return (
    <section className="queue" aria-label={t('排队消息')}>
      <header className="queue-head">
        <button type="button" className="queue-fold" aria-expanded={shown} onClick={() => setChosen(!shown)}>
          <Icon name="right" />
          <span>{running ? t('{n} 条排队消息 · 本轮结束后发送', { n: waiting.length }) : t('{n} 条排队消息 · 上一轮未完成，未自动发送', { n: waiting.length })}</span>
        </button>
        {shown ? (
          <button type="button" className="link" onClick={() => void waiting.reduce((done, one) => done.then(() => ask(session, { drop: one.n })), Promise.resolve(true))}>
            {t('全部清除')}
          </button>
        ) : null}
      </header>
      <Fold open={shown}>
        {() => (
          <ul>
            {waiting.map((one) => (
              <li key={one.n} className="queue-row">
                <span className="q" title={one.text}>
                  {one.text === '' ? t('{n} 个附件', { n: one.files }) : one.text}
                </span>
                {one.text === '' || one.files === 0 ? null : <span className="num">{t('{n} 个附件', { n: one.files })}</span>}
                {one.files > 0 ? null : (
                  <button type="button" className="icon" aria-label={t('编辑')} title={t('移回输入框')} onClick={() => void ask(session, { drop: one.n }).then((back) => back && onEdit(one.text))}>
                    <Icon name="rename" />
                  </button>
                )}
                <button type="button" className="icon" aria-label={t('删除')} title={t('删除')} onClick={() => void ask(session, { drop: one.n })}>
                  <Icon name="x" />
                </button>
                <button type="button" className="btn quiet small" title={running ? t('在下一步之前加入本轮') : undefined} onClick={() => void ask(session, { say: one.n })}>
                  {running ? t('立即补充') : t('发送')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Fold>
    </section>
  );
}
