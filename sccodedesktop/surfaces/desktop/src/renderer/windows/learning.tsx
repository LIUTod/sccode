/**
 * What sccode learns by itself: whether it does, whether it may look on the web, the tokens a day it may use; what it is
 * looking at now, and what came of it lately, each with its session. It is begun and stopped here, and it says why it
 * does not begin. Under it how the notes are kept and tidied (`memory.tsx` gives that part).
 */

import { useState, type ReactNode } from 'react';

import type { LearningView } from '@sccode/session/protocol';

import { amountOf, budgetWords, grouped, isRound } from '../amounts.ts';
import { Switch } from '../controls.tsx';
import { dropWatch, evolve, fetchPart, learnNow, setDayCap, setLearning, stopLearning, type Part as Held } from '../evolve.ts';
import { capRefused, learntWords, waitsWords, watchWords } from '../evolvewords.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { NEARLY, tokens } from '../meters.ts';
import { causeOf } from '../problems.ts';
import { Part } from '../sections.tsx';
import { Sentence, useChanges } from '../sentence.tsx';
import { openSettings } from '../settings/nav.ts';
import { actions } from '../store.ts';
import { Told } from '../told.tsx';
import { dayAndTime } from '../when.ts';

/** Something done by itself, with its switch. `under`: it belongs to the one before it. */
export function Switched({ act, name, note, under = false, off = false, children }: { readonly act: string; readonly name: string; readonly note?: string | undefined; readonly under?: boolean; readonly off?: boolean; readonly children: ReactNode }) {
  return (
    <div className={`mem-rate${under ? ' ev-under' : ''}${off ? ' ev-idle' : ''}`} data-act={act}>
      <span className="set-name">
        <span>{name}</span>
        {note === undefined ? null : <small>{note}</small>}
      </span>
      {children}
    </div>
  );
}

/** What it used today, and what it may in a day: that word is changed where it stands. */
function DayCap({ learning }: { readonly learning: LearningView }) {
  const { cap, spent, least } = learning;
  const changes = useChanges();
  const over = spent >= cap;
  const set = (to: number): void => void changes.change({ word: 'cap', label: t('每日上限'), was: budgetWords(cap), now: budgetWords(to), back: () => setDayCap(cap) }, () => setDayCap(to));
  return (
    <div className={over ? 'day-cap over' : 'day-cap'} data-act="cap">
      <Sentence
        label={t('每日上限')}
        text={t('今天已用 {spent}，每日上限{cap}。')}
        words={{
          spent: t('{n} token', { n: isRound(cap) ? tokens(spent) : grouped(spent) }),
          cap: {
            label: t('自行学习每天最多使用的 token'),
            shown: budgetWords(cap),
            typed: grouped(cap),
            refuse: (typed) => capRefused(typed, least),
            onChange: (typed) => {
              const to = amountOf(typed);
              if (to !== undefined && to !== cap) set(to);
            },
          },
        }}
        changes={changes}
      />
      <div className={`meter thin${spent >= cap * NEARLY ? ' warn' : ''}`}>
        <i style={{ width: `${String(cap === 0 ? 100 : Math.min(100, (spent / cap) * 100))}%` }} />
      </div>
    </div>
  );
}

/** Learns now, or stops: at the end of the page's name. */
export function LearnKey() {
  const learning = evolve.use((now) => now.learning);
  const busy = evolve.use((now) => now.busy);
  if (learning === undefined || learning === null) return null;
  if (learning.running !== undefined)
    return (
      <button type="button" className="btn quiet small" data-act="learn-stop" disabled={busy !== undefined} onClick={() => void stopLearning()}>
        {busy === 'learn' ? t('正在停止…') : t('停止|learn')}
      </button>
    );
  return learning.on ? (
    <button type="button" className="btn quiet small" data-act="learn-now" disabled={busy !== undefined} onClick={() => void learnNow()}>
      {busy === 'learn' ? t('正在开始…') : t('立即学习')}
    </button>
  ) : null;
}

/** What the host could not say, with why; and the way to ask again, but where only another version of it could. */
export function Unread({ part }: { readonly part: Held }) {
  const error = evolve.use((now) => now.unread[part]) ?? '';
  const [asking, setAsking] = useState(false);
  const why = causeOf(error);
  const words = why === '' ? t('无法读取。') : part === 'tree' ? t('无法读取：{why}', { why }) : t('自行学习无法读取：{why}', { why });
  const again = /^there is no request /.test(error) ? null : (
    <button type="button" className="btn quiet small" disabled={asking} onClick={() => (setAsking(true), void fetchPart(part).then(() => setAsking(false)))}>
      {t('重试')}
    </button>
  );
  return part === 'tree' ? (
    <div className="page-none ev-unread" role="status">
      <p>{words}</p>
      {again}
    </div>
  ) : (
    <div className="ev-now" role="status">
      <i className="dot hold" aria-hidden="true" />
      <span>{words}</span>
      {again}
    </div>
  );
}

/** How it stands: at work, with its session; or why it does not begin, with the way to what that is about. */
function Standing({ learning }: { readonly learning: LearningView }) {
  const { running, waits, runs } = learning;
  if (running !== undefined)
    return (
      <div className="ev-now" role="status">
        <i className="dot running" aria-hidden="true" />
        <span>{t('正在学习')}</span>
        <button type="button" className="btn quiet small" onClick={() => void actions.open(running)}>
          {t('打开会话')}
        </button>
      </div>
    );
  const why = waitsWords(waits, learning.least);
  if (why === undefined) return null;
  const broke = waits === 'failed' ? runs.find((one) => one.ended === 'failed') : undefined;
  return (
    <div className="ev-now" role="status">
      <i className={waits === 'model' ? 'dot hold' : 'dot unread'} aria-hidden="true" />
      <span>{why}</span>
      {waits === 'model' ? (
        // Its sessions go by the default, as every new one does.
        <button type="button" className="btn quiet small" onClick={() => openSettings('models', 'defaultModel')}>
          {t('更换模型')}
        </button>
      ) : broke === undefined ? null : (
        <button type="button" className="btn quiet small" onClick={() => void actions.open(broke.session)}>
          {t('打开会话')}
        </button>
      )}
    </div>
  );
}

const Row = ({ name, note, children }: { readonly name: ReactNode; readonly note: string; readonly children?: ReactNode }) => (
  <li>
    <span>
      <b>{name}</b>
      <small>{note}</small>
    </span>
    {children}
  </li>
);

function Learns({ learning }: { readonly learning: LearningView }) {
  const busy = evolve.use((now) => now.busy);
  const { watch, runs } = learning;
  return (
    <>
      <Part name={t('待学习的内容')} count={watch.length}>
        {watch.length === 0 ? (
          <p className="part-none">{t('暂无待学习的内容。反复出错的步骤和重复提出的要求会列在此处。')}</p>
        ) : (
          <ul className="ev-list" data-list="watch">
            {watch.map((one) => (
              <Row key={one.id} name={<Told text={one.words} />} note={watchWords(one)}>
                <button type="button" className="btn quiet small" aria-label={t('移除「{name}」', { name: one.words })} disabled={busy !== undefined} onClick={() => void dropWatch(one.id)}>
                  {t('移除')}
                </button>
              </Row>
            ))}
          </ul>
        )}
      </Part>
      {runs.length === 0 ? null : (
        <Part name={t('最近的学习')}>
          <ul className="ev-list" data-list="runs">
            {runs.map((one) => (
              <Row key={`${one.session} ${one.at}`} name={dayAndTime(one.at)} note={learntWords(one)}>
                <button type="button" className="btn quiet small" onClick={() => void actions.open(one.session)}>
                  {t('打开会话')}
                </button>
              </Row>
            ))}
          </ul>
        </Part>
      )}
    </>
  );
}

/** With it off: what goes on all the same, and what does not. `keeps`: notes are kept by themselves. */
function Off({ keeps }: { readonly keeps: boolean }) {
  const goes = <Icon name="check" />;
  return (
    <Part name={t('已关闭自行学习')}>
      <ul className="ev-list ev-off">
        {keeps ? (
          <li>
            {goes}
            <span>
              <b>{t('笔记照常记录')}</b>
              <small>{t('会话中提到的偏好、决定和事实')}</small>
            </span>
          </li>
        ) : null}
        <li>
          {goes}
          <span>
            <b>{t('行为准则照常遵守')}</b>
            <small>{t('在对话中提出的新准则仍会写入')}</small>
          </span>
        </li>
        <li>
          {goes}
          <span>
            <b>{t('学会的技能照常使用')}</b>
            <small>{t('进化清单中在用的条目不受影响')}</small>
          </span>
        </li>
        <li>
          <Icon name="x" />
          <span>
            <b>{t('空闲时不再编写技能')}</b>
            <small>{t('不回看会话，不上网查找，不使用额外的 token')}</small>
          </span>
        </li>
      </ul>
    </Part>
  );
}

/** `keep`: the switch of the notes kept by themselves, which stands first; `keeps`: whether it is on; `children`: how the notes are looked after. */
export function Learning({ failing, keep, keeps, children }: { readonly failing: ReactNode; readonly keep: ReactNode; readonly keeps: boolean; readonly children: ReactNode }) {
  const learning = evolve.use((now) => now.learning);
  const busy = evolve.use((now) => now.busy);
  const there = learning === undefined || learning === null ? undefined : learning;
  return (
    <div className="page-parts ev-learn">
      {failing}
      <div className="mem-upkeep">
        {keep}
        {there === undefined ? null : (
          <>
            <Switched act="learn" name={t('自行学习')} note={t('空闲时回看会话和笔记，把反复出错的步骤和重复的做法写成技能或笔记；重做以前的任务来验证，结果变差的自动裁剪')}>
              <Switch label={t('自行学习')} on={there.on} disabled={busy !== undefined} onChange={(on) => void setLearning({ on })} />
            </Switched>
            <Switched act="web" under off={!there.on} name={t('允许上网查找')} note={t('使用没有登录信息的浏览器；搜索词或网址中有项目或用户文件夹的路径、邮箱地址、可识别的密钥或登录链接时，不会发出。已要求模型优先查阅官方文档、GitHub、开发者社区、博客和论文，搜索时不带项目名和代码。找到的列在工作台的「建议」，采用后才使用')}>
              <Switch label={t('允许上网查找')} on={there.on && there.web} disabled={!there.on || busy !== undefined} onChange={(web) => void setLearning({ web })} />
            </Switched>
          </>
        )}
      </div>
      {learning === null ? <Unread part="learning" /> : there === undefined ? null : there.on ? (
        <>
          <div className="ev-stands">
            <DayCap learning={there} />
            <Standing learning={there} />
          </div>
          <Learns learning={there} />
        </>
      ) : (
        <Off keeps={keeps} />
      )}
      {children}
    </div>
  );
}
