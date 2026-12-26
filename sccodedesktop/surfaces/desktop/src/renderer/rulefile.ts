/**
 * What of the file of the person's rules cannot be used (`rules.json`): said at the top of the page as soon as the
 * service finds it, and taken away when it is mended; on a card that is there only for it, and in the settings. An entry
 * that cannot be read holds nothing; where none of the file can, every step is asked about until it can.
 */

import type { RulesWrong } from '@sccode/session/protocol';

import { t } from './i18n.ts';
import { causeOf } from './problems.ts';
import { actions, onConnected, onNotice } from './store.ts';

/** The entries that hold nothing, which and why; undefined when there is none. */
export const badRules = ({ bad = [] }: RulesWrong): string | undefined => (bad.length === 0 ? undefined : bad.map(({ place, why }) => t('rules.json 第 {n} 条：{why}', { n: place, why: causeOf(why) })).join(t('；')));

function heard(wrong: RulesWrong): void {
  // A service of earlier code, used until its turns end, names no file, and does not ask.
  actions.fail(t('规则文件无法读取'), wrong.problem, wrong.path === undefined ? undefined : t('文件：{path}。可以读取之前，每一步都请求批准，「完全放行」下同样如此。', { path: wrong.path }));
  actions.fail(t('部分规则未生效'), badRules(wrong), t('文件：{path}。其余规则照常生效。', { path: wrong.path ?? '' }));
}

onConnected(() => void actions.ask({ kind: 'rules' }).then((answer) => 'rules' in answer && heard(answer as RulesWrong)));
onNotice((notice) => {
  if (notice.notice === 'rules') heard(notice);
});
