/** Parts the views of how it grows share: the person's words with their turn, a trial's lines and numbers. */

import type { AgainstView, TrialView, Words } from '@sccode/session/protocol';

import { openWords } from './growth.ts';
import { percentOf, plain, together } from './growthwords.ts';
import { phrase, sentences, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Told } from './told.tsx';

/** What the person said, as they said it; pressed, the conversation opens where they said it. */
export function Said({ words }: { readonly words: Words }) {
  if (words.text === '') return null;
  const quote = <Told text={t('「{said}」', { said: words.text })} />;
  return words.session === undefined ? (
    <span className="g-said">{quote}</span>
  ) : (
    <button type="button" className="g-said" title={t('打开会话')} onClick={() => openWords(words.session, words.turn, words.text)}>
      {quote}
    </button>
  );
}

/** The lines a trial put in and took out, each new one with the words it rests on. */
export function SeedChanges({ trial }: { readonly trial: TrialView }) {
  return (
    <ul className="g-lines">
      {trial.lines.map((line, at) => {
        const words = (line.notes ?? []).flatMap((note) => (trial.words[note] === undefined ? [] : [trial.words[note]]));
        return (
          <li key={at} className={line.put === undefined ? 'del' : 'add'}>
            <span className="g-mark" aria-label={line.put === undefined ? t('删除|mark') : t('新增')}>
              {line.put === undefined ? '−' : '+'}
            </span>
            <span>
              <Told text={plain(line.put ?? line.take ?? '')} />
              {words.length === 0 ? null : (
                <span className="g-from">
                  {words.map((one, k) => (
                    <Said key={k} words={one} />
                  ))}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const WHY: Readonly<Record<AgainstView['why'][number], string>> = { undone: phrase('撤销|count'), stopped: phrase('停止|count'), corrected: phrase('更正|count'), broke: phrase('脚本出错') };

/** The turns that counted against it: which, why, and which of them are one thing; each opens. `folds`: listed when opened. */
export function Against({ against, folds }: { readonly against: readonly AgainstView[]; readonly folds?: true }) {
  if (against.length === 0) return null;
  const Holds = folds === true ? 'details' : 'div';
  return (
    <Holds className={folds === true ? 'g-against g-how' : 'g-against'}>
      {folds === true ? <summary><Icon name="right" />{t('计入的 {n} 轮', { n: against.length })}</summary> : <span className="muted small">{t('计入的轮次')}</span>}
      <ul>
        {together(against).map((one) => (
          <li key={`${one.session} ${String(one.turn)}`}>
            <button type="button" className="g-turn" title={t('打开会话')} onClick={() => openWords(one.session, one.turn)}>
              <Told text={one.words ?? t('第 {n} 轮', { n: one.turn })} />
            </button>
            <span className="muted">
              {one.why.map((why) => t(WHY[why])).join(t('、'))}
              {one.with ? t('（与上一轮计为 1 次）') : ''}
            </span>
            {one.said === undefined ? null : <code>{one.said}</code>}
          </li>
        ))}
      </ul>
    </Holds>
  );
}

/** What a trial comes to so far, in a sentence: its own turns, and those before it. */
export function SoFar({ before, after }: { readonly before: NonNullable<TrialView['before']>; readonly after: NonNullable<TrialView['after']> }) {
  const its =
    after.turns === 0
      ? t('试用开始后暂无完成的轮次。')
      : after.bad === 0
        ? t('试用开始后的 {n} 轮中没有撤销、停止或更正。', { n: after.turns })
        : t('试用开始后的 {n} 轮中有 {bad} 轮被撤销、停止或更正（{share}）。', { n: after.turns, bad: after.bad, share: percentOf(after) });
  const was = before.turns === 0 ? '' : t('试用前 {n} 轮中有 {bad} 轮（{share}）。', { n: before.turns, bad: before.bad, share: percentOf(before) });
  return <p className="g-sofar">{sentences(its, was)}</p>;
}

/** The two sides of a trial, counted the same way. */
export function Numbers({ before, after, names }: { readonly before: NonNullable<TrialView['before']>; readonly after: NonNullable<TrialView['after']>; readonly names: readonly [string, string] }) {
  return (
    <table className="g-numbers">
      <thead>
        <tr>
          <td />
          <th scope="col">{t('轮次')}</th>
          <th scope="col">{t('撤销|count')}</th>
          <th scope="col">{t('停止|count')}</th>
          <th scope="col">{t('更正|count')}</th>
          <th scope="col">{t('次数|count')}</th>
          <th scope="col">{t('占比')}</th>
        </tr>
      </thead>
      <tbody>
        {[before, after].map((count, at) => (
          <tr key={names[at]}>
            <th scope="row">{names[at]}</th>
            <td>{count.turns}</td>
            <td>{count.undone}</td>
            <td>{count.stopped}</td>
            <td>{count.corrected}</td>
            <td>{count.bad}</td>
            <td>
              <b>{count.turns === 0 ? '—' : percentOf(count)}</b>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
