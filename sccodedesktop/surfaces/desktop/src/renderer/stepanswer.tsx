/**
 * What the person answered a step that waited for them, said at the step's end: a yes for this once while its row is
 * open, a yes that is kept, a no with its reason. Of steps told in one line, how many were refused. What a rule or the
 * mode answered is not said here: no one was asked.
 */

import type { CallView } from '@sccode/session/transcript';
import { step } from '@sccode/session/words';

import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { receiptsOf } from './receipts.ts';
import { openSettings } from './settings/nav.ts';
import { approvedOnce } from './stepview.ts';

/** With its reason after it, which gives way first where there is little room and is whole on pointing at it. */
const Refusal = ({ said, words, title }: { readonly said: string; readonly words: string | undefined; readonly title: string | undefined }) => (
  <span className="step-no" title={title}>
    <span data-told="">{said}</span>
    {words === undefined ? null : <span className="step-why">· {words}</span>}
  </span>
);

/** Of one step, its own answer. `open`: its row is open. */
export function StepAnswer({ call, open }: { readonly call: CallView; readonly open: boolean }) {
  const { gate } = call;
  if (gate?.by !== 'person') return null;
  if (!gate.allow) return <Refusal said={t('已拒绝')} words={gate.words} title={gate.words} />;
  if (gate.kept !== undefined) return <span className="step-yes">{`${t('已批准')} · ${gate.kept === 'session' ? t('本会话|yes') : t('始终|yes')}`}</span>;
  return open && approvedOnce(call) ? <span className="step-yes">{t('已批准')}</span> : null;
}

/** The way to the rule a yes became. */
export function KeptRule({ call: { gate } }: { readonly call: CallView }) {
  return gate?.by === 'person' && gate.allow && gate.kept === 'always' ? (
    <button type="button" className="link beyond" onClick={() => openSettings('permissions', 'rules')}>
      {t('查看规则')}
    </button>
  ) : null;
}

/** Of steps that have no row of their own now, how many were refused; what and why on pointing at it. */
export function Refused({ calls, project }: { readonly calls: readonly CallView[]; readonly project: string }) {
  const refused = receiptsOf(calls).filter((one) => one.kind === 'refused');
  if (refused.length === 0) return null;
  const each = refused.map(({ call, words }) => {
    const { verb, object } = step(call, project, getPrefs().language);
    return [`${verb} ${object}`, ...(words === undefined ? [] : [words])].join(' · ');
  });
  return <Refusal said={t('{n} 步已拒绝', { n: refused.length })} words={refused.length === 1 ? refused[0]!.words : undefined} title={each.join('\n')} />;
}
