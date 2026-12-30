/**
 * The questions the model put to the person, and what they answered: the card that was in the input, kept where they
 * were asked. The answers offered can be opened, those chosen marked; one that still waits leads to its card.
 */

import type { CallView } from '@sccode/session/transcript';
import { answersIn, ASK_NO_ONE, ASK_SKIPPED, type Answers } from '@sccode/session/words';

import { lookAt } from './approve.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useKept } from './kept.ts';
import { questionsIn, useStore } from './store.ts';

interface Put {
  readonly text: string;
  readonly options: readonly string[];
  readonly multiple: boolean;
}
function putIn(call: CallView): Put {
  const { question, options, multiple } = (call.args ?? {}) as { readonly question?: unknown; readonly options?: unknown; readonly multiple?: unknown };
  return { text: typeof question === 'string' ? question : '', options: Array.isArray(options) ? [...new Set(options.map(String))] : [], multiple: multiple === true };
}
const answered = ({ result }: CallView): boolean => result?.ok === true && result.text !== ASK_SKIPPED;
const answersTo = (call: CallView, put: Put): Answers => (answered(call) ? answersIn(call.result?.text ?? '', put.options) : { chosen: [], words: '' });

/** What can be found in it: the questions and the answers as they read. */
export const askedText = (calls: readonly CallView[]): string =>
  calls
    .flatMap((call) => {
      const put = putIn(call);
      const { chosen, words } = answersTo(call, put);
      return [put.text, ...chosen, words];
    })
    .filter((one) => one !== '')
    .join('\n');

/** A mark as the card in the input has it: a box where several may be chosen, else a ring. */
export const Mark = ({ on, multiple }: { readonly on: boolean; readonly multiple: boolean }) => <span className={multiple ? 'opt-mark' : 'opt-mark one'}>{!on ? null : multiple ? <Icon name="check" /> : <i />}</span>;

const NO_ONE = (): string => t('无人值守期间的问题没有等待回答，Agent 已继续');
/** Not answered: why. `alone`: there is no other question on the card. */
const noneWords = ({ result }: CallView, alone: boolean): string => (result?.text === ASK_SKIPPED ? t('已跳过') : result?.text !== ASK_NO_ONE ? t('未回答') : alone ? NO_ONE() : t('无人回答'));

function One({ call, open, live, alone }: { readonly call: CallView; readonly open: boolean; readonly live: boolean; readonly alone: boolean }) {
  const put = putIn(call);
  const { chosen, words } = answersTo(call, put);
  return (
    <>
      <p className="asked-q">{put.text}</p>
      {open && put.options.length > 0 ? (
        <ul className="asked-opts">
          {put.options.map((option) => (
            <li key={option} className={chosen.includes(option) ? 'on-line on' : 'on-line'} aria-current={chosen.includes(option) ? 'true' : undefined}>
              <Mark on={chosen.includes(option)} multiple={put.multiple} />
              <span>{option}</span>
            </li>
          ))}
        </ul>
      ) : chosen.length === 0 ? null : chosen.length === 1 ? (
        <p className="asked-a">{chosen[0]}</p>
      ) : (
        <ul className="asked-a">
          {chosen.map((option) => (
            <li key={option}>{option}</li>
          ))}
        </ul>
      )}
      {words === '' ? null : <p className="asked-a">{chosen.length > 0 ? <span className="asked-by">{t('补充：')}</span> : null}{words}</p>}
      {answered(call) || (live && call.result === undefined) ? null : <p className="asked-a none">{noneWords(call, alone)}</p>}
    </>
  );
}

/** Questions that wait for an answer, at the end of the turn's line: pressed, it goes to their card, in the input or folded there. */
export function Waiting({ calls, session }: { readonly calls: readonly CallView[]; readonly session: string }) {
  // Those of one asker are on one card: its own, not a member's in the same words.
  const question = useStore((state) => questionsIn(state, session).find((each) => each.kind === 'answer' && !(each.session === session && each.member !== undefined))?.question);
  if (question === undefined) return null;
  return (
    <button type="button" className="step-wait answer asked-go" title={t('转到此问题')} onClick={() => lookAt(question)}>
      <i className="dot waiting answer" />
      <span>{[t('待回答'), ...(calls.length < 2 ? [] : [t('{n} 个问题', { n: calls.length })])].join(' · ')}</span>
    </button>
  );
}

/** `calls`: asked one after another; `live`: their turn is under way. */
export function Asked({ calls, live, session }: { readonly calls: readonly CallView[]; readonly live: boolean; readonly session: string }) {
  const [open, setOpen] = useKept(`asked:${session}:${calls[0]!.id}`, false);
  const offered = calls.some((call) => call.result !== undefined && putIn(call).options.length > 0);
  const one = (call: CallView) => <One call={call} open={open} live={live} alone={calls.length === 1} />;
  // Their card in the input has those that wait, and the turn's line the way to it (`Waiting`): here are those answered already.
  const shown = live ? calls.filter((call) => call.result !== undefined) : calls;
  return (
    <div className="asked-card">
      {shown.length === 0 ? null : calls.length === 1 ? (
        one(calls[0]!)
      ) : (
        <ol className="asked-list">
          {shown.map((call) => (
            <li key={call.id}>{one(call)}</li>
          ))}
        </ol>
      )}
      {calls.length > 1 && calls.some((call) => call.result?.text === ASK_NO_ONE) ? <p className="asked-a none">{NO_ONE()}</p> : null}
      {offered ? (
        <button type="button" className="link asked-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="right" />
          {open ? t('收起选项') : t('查看选项')}
        </button>
      ) : null}
    </div>
  );
}
