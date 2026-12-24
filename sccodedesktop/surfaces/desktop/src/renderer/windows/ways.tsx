/**
 * The way of working: what the agent is told of it now, in every session; the change on trial, with what began it, its
 * numbers on both sides and the person's way out; and how changes come about by themselves.
 */

import { useState } from 'react';

import type { GrowthView, TrialView } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { Empty, Waiting } from '../controls.tsx';
import { endTrial, growth, setGoing, useGrowth } from '../growth.ts';
import { Against, Numbers, Said, SeedChanges, SoFar } from '../growthparts.tsx';
import { beganWords, costWords, percentOf, refusedWords } from '../growthwords.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { tokens } from '../meters.ts';
import { showWords } from '../saved.ts';
import { Part, Way } from '../sections.tsx';
import { openSettings } from '../settings/nav.ts';
import { useStore } from '../store.ts';
import { Told } from '../told.tsx';
import { amid, dayAndTime } from '../when.ts';

/** So many lines of it are read at a glance; the rest on asking. */
const FEW = 12;

/** The seed as it is read: its headings stand out; what stands in comment marks is a note about the file, not part of it. */
function Whole({ text }: { readonly text: string }) {
  const [all, setAll] = useState(false);
  const body = text.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (body === '') return <p className="part-none">{t('暂无内容。根据更正自动生成。')}</p>;
  const lines = body.split(/\r?\n/);
  const shown = all || lines.length <= FEW + 3 ? lines : lines.slice(0, FEW);
  return (
    <>
      <pre className="g-text">
        {shown.map((line, at) => (
          <span key={at} className={/^#+\s/.test(line) ? 'h' : undefined}>
            <Told text={line} />
            {'\n'}
          </span>
        ))}
      </pre>
      {shown.length === lines.length ? null : (
        <button type="button" className="part-way show-all" onClick={() => setAll(true)}>
          <span>{t('显示全部 {n} 行', { n: lines.length })}</span>
          <Icon name="down" />
        </button>
      )}
    </>
  );
}

/** The change on trial: how far it is, what it changes and why, what came of it so far. */
function Trial({ trial }: { readonly trial: TrialView }) {
  const busy = growth.use((state) => state.busy);
  const turns = trial.after?.turns ?? 0;
  return (
    <Part
      name={t('试用中的修改')}
      note={t('从 {when} 起 · 第 {n} / {of} 轮', { when: amid(dayAndTime(trial.at)), n: turns, of: trial.of })}
      side={
        <button type="button" className="btn quiet small" data-act="end-trial" disabled={busy !== undefined} onClick={() => void endTrial()}>
          {busy === 'trial' ? t('正在恢复…') : t('立即恢复原样')}
        </button>
      }
      foot={t('试用满 {of} 轮后自动决定保留或恢复原样。', { of: trial.of })}
    >
      <div className="g-well" data-trial={trial.id}>
        <span className="meter thin" role="progressbar" aria-label={t('试用进度')} aria-valuemin={0} aria-valuemax={trial.of} aria-valuenow={turns}>
          <i style={{ width: `${String((turns / trial.of) * 100)}%` }} />
        </span>
        <dl className="g-facts">
          {trial.lines.length === 0 ? null : (
            <>
              <dt>{t('改动')}</dt>
              <dd>
                <SeedChanges trial={trial} />
              </dd>
            </>
          )}
          <dt>{t('原因')}</dt>
          <dd>
            <Told text={trial.why} />
            <span className="muted small g-began">{beganWords(trial)}</span>
            {trial.lines.some((line) => (line.notes?.length ?? 0) > 0)
              ? null
              : trial.words.map((words, at) => (
                  <span key={at} className="g-from">
                    <Said words={words} />
                  </span>
                ))}
          </dd>
        </dl>
        {trial.before === undefined || trial.after === undefined ? null : <SoFar before={trial.before} after={trial.after} />}
        <details className="g-how">
          <summary>
            <Icon name="right" />
            {t('比较方法和数据')}
          </summary>
          {trial.before === undefined || trial.after === undefined ? null : <Numbers before={trial.before} after={trial.after} names={[t('试用前'), t('试用中')]} />}
          <Against against={trial.against} />
          <p className="muted small">
            {t('满 {of} 轮后，与试用前的 {of} 轮比较。撤销、停止、更正的占比高出 10 个百分点以上时恢复原样，否则保留。连续撤销多轮，或撤销、停止后随即更正，计为 1 次。', { of: trial.of })}
            {t('此比较无法发现较小的增加；少数没有影响的改动也可能恢复原样。')}
            {trial.tokens === undefined ? '' : costWords(trial.tokens)}
          </p>
        </details>
      </div>
    </Part>
  );
}

/** What drafting waits for, in a line. */
function waiting({ drafting }: GrowthView): string {
  if (drafting.now === true) return t('正在起草…');
  switch (drafting.waits) {
    case undefined:
    case 'today':
      return t('每天最多起草一次');
    case 'trial':
      return t('试用结束后继续');
    case 'turns':
      return t('已有 {turns} / {of} 轮可供比较，足够后开始', { turns: drafting.turns, of: drafting.turnsOf });
    case 'tried':
      return t('有新的更正后继续');
    default:
      return t('关于协作的更正和决定：{n} / {of} 条', { n: drafting.notes, of: drafting.of });
  }
}

/** How changes come about by themselves; stopped, why, and the way on. Its switch is in the settings. */
function Improving({ view }: { readonly view: GrowthView }) {
  const busy = growth.use((state) => state.busy === 'going');
  const { drafting } = view;
  const { last } = drafting;
  const stopped = drafting.state === 'stopped';
  return (
    <Part name={t('自动改进')} note={t('依据更正和决定起草修改，试用 {n} 轮后保留或恢复原样', { n: drafting.turnsOf })}>
      {stopped ? (
        <div className="g-drafting" data-state="stopped">
          <div className="g-row">
            <span className="g-name">
              <i className="state-dot wait" aria-hidden="true" />
              {t('已自动停止')}
            </span>
            <span className="spacer" />
            <button type="button" className="btn primary small" disabled={busy} onClick={() => void setGoing(true)}>
              {t('重新开启')}
            </button>
          </div>
          <p className="muted small">{t('连续 {n} 次试用后恢复原样，当前使用试用前的版本。', { n: view.back.length })}</p>
          {view.back.length === 0 ? null : (
            <ul className="g-backs">
              {view.back.map((trial) => (
                <li key={trial.id}>
                  <span>
                    <Told text={trial.why} />
                  </span>
                  <span className="muted">{trial.ended?.by === 'person' ? t('手动恢复') : trial.before === undefined || trial.after === undefined ? '' : `${percentOf(trial.before)} → ${percentOf(trial.after)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <Way act="grow" name={t('自动改进工作方式')} note={drafting.state === 'paused' ? undefined : waiting(view)} value={drafting.state === 'paused' ? t('已关闭') : t('已开启')} onPress={() => openSettings('memory', 'grow')} />
      )}
      {last === undefined ? null : (
        <div className="g-last">
          <span>{t('上次起草')}</span>
          <small>
            <Told text={last.refused === undefined ? t('{when} · 已试用 · {n} token', { when: dayAndTime(last.at), n: tokens(last.tokens) }) : t('{when} · 未采用：{why} · {n} token', { when: dayAndTime(last.at), why: refusedWords(last.refused), n: tokens(last.tokens) })} />
          </small>
        </div>
      )}
    </Part>
  );
}

export function Ways() {
  const connected = useStore((state) => state.connected);
  useGrowth('view', connected);
  const view = growth.use((state) => state.view);
  if (view === undefined)
    return (
      <div className="late">
        <Waiting />
      </div>
    );
  if (view === null) return <Empty>{t('无法读取。')}</Empty>;
  const { trial } = view;
  return (
    <div className="page-parts g-ways">
      <Part
        name={t('当前说明')}
        note={t('每个会话开始时提供给 Agent')}
        side={
          <button type="button" className="btn quiet small" data-act="seed-file" onClick={() => void bridge.showFile(view.seed.path)}>
            {showWords()}
          </button>
        }
        foot={t('可直接编辑该文件，保存后立即生效。')}
      >
        <Whole text={view.seed.text} />
      </Part>
      {trial === undefined ? null : <Trial trial={trial} />}
      <Improving view={view} />
    </div>
  );
}
