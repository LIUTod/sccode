/** What waits over the input (`queue.tsx`): the words for after the turn at work, as the service has them, and those the person asked to have heard at once. */

import type { Attachment, Notice } from '@sccode/session/protocol';

import { failure } from './client.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, onNotice, onRead } from './store.ts';
import type { Asked } from './waitrows.ts';

export type Later = Extract<Notice, { notice: 'later' }>['later'];
export const NO_LATER: Later = [];
export const NO_ASKED: readonly Asked[] = [];
export const queues = live<{ readonly by: Readonly<Record<string, Later | undefined>> }>({ by: {} });
const put = (session: string, later: Later): void => queues.set(({ by }) => ({ by: { ...by, [session]: later } }));
onNotice((notice) => notice.notice === 'later' && put(notice.session, notice.later));
/** Those the person asked to have heard at once, by session. */
export const pressed = live<{ readonly by: Readonly<Record<string, readonly Asked[] | undefined>> }>({ by: {} });
export const press = (session: string, change: (asked: readonly Asked[]) => readonly Asked[]): void => pressed.set(({ by }) => ({ by: { ...by, [session]: change(by[session] ?? NO_ASKED) } }));

type Answered = Extract<Awaited<ReturnType<typeof actions.ask>>, { readonly later: Later }>;
/** Of those for after the turn; undefined: it could not be done, and was told. */
export async function ask(session: string, what: { readonly add?: { readonly text: string; readonly attachments?: readonly Attachment[] }; readonly drop?: number; readonly say?: number; readonly now?: true }): Promise<Answered | undefined> {
  const answer = await actions.ask({ kind: 'later', session, ...what });
  if (!('later' in answer)) return void actions.fail(t('未能更改排队的消息'), failure(answer));
  put(session, answer.later);
  // Sent just before the person reached for it.
  if (answer.gone === true) return void actions.say(t('这条消息已发送'));
  return answer;
}

/**
 * Those kept from before the session was read: each time it is, for once the service came back, what had joined the turn
 * it cut off waits among them. That it could not be asked changes nothing of them: no word of it, the next notice tells.
 */
async function look(session: string): Promise<void> {
  const answer = await actions.ask({ kind: 'later', session });
  if ('later' in answer) put(session, answer.later);
}
onRead((session) => void look(session));

/** Keeps words for after the turn; false: they were not taken. */
export const sayLater = async (session: string, text: string, attachments: readonly Attachment[]): Promise<boolean> => (await ask(session, { add: { text, ...(attachments.length === 0 ? {} : { attachments }) } })) !== undefined;
