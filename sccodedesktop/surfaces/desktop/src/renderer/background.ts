/**
 * What the person set for the work that goes on without them (`session/requests/platform.ts`), as the service has it:
 * asked for once connected, then changed as it tells. Undefined while there is no answer: an older service still at
 * work may have no such request, and then none of it is shown.
 */

import type { Response } from '@sccode/session/protocol';

import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, onConnected, onNotice } from './store.ts';

export type Background = Extract<Response, { background: unknown }>['background'];
type Change = Omit<Extract<Parameters<typeof actions.ask>[0], { kind: 'background-settings' }>, 'kind'>;

export const background = live<{ readonly now?: Background }>({});
export const useBackground = (): Background | undefined => background.use((state) => state.now);

const ask = async (change: Change = {}): Promise<Response> => {
  const answer = await actions.ask({ kind: 'background-settings', ...change });
  if ('background' in answer) background.set({ now: answer.background });
  return answer;
};
export async function setBackground(change: Change): Promise<void> {
  const answer = await ask(change);
  actions.fail(t('未能更改设置'), 'error' in answer ? answer.error : undefined);
}

onConnected(() => void ask());
onNotice((notice) => {
  if (notice.notice === 'background') background.set({ now: notice.background });
});
