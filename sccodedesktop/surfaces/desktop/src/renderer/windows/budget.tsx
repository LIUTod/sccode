/** One session: its budget and what is used of it, how full its context is and what that is made of, how fast the model answers. */

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { Composition, Told } from '@sccode/session/requests/work';
import { toldFiles } from '@sccode/session/toldfiles';
import { transcript } from '@sccode/session/transcript';

import { bridge } from '../bridge.ts';
import { Segmented } from '../controls.tsx';
import { CopyButton } from '../copying.tsx';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { HANDOFF, metersOf, nearly, percent, seconds, sharesOf, tokens } from '../meters.ts';
import { setPrefs, usePrefs } from '../prefs.ts';
import { openFile } from '../projectfiles.ts';
import { usePurse } from '../purse.ts';
import { nameIn } from '../review.ts';
import { shortPath, showWords } from '../saved.ts';
import { More, Part } from '../sections.tsx';
import { own } from '../settings/instructions.ts';
import { openSettings } from '../settings/nav.ts';
import { Field } from '../settings/parts.tsx';
import { useOwn } from '../settings/personal.tsx';
import { actions, type SessionState } from '../store.ts';
import { grouped } from '../taskdrafts.ts';
import { amountOf } from '../taskrows.ts';

/** The last line that changed what the model has before it; undefined: it was not asked yet. */
const lastAsked = (lines: SessionState['lines']): number | undefined => lines.findLast((line) => line.kind === 'model' || line.kind === 'forgot' || line.kind === 'undo')?.line;

/** What the context is made of, asked again after each answer of the model's; undefined where it is not known (a session not open). */
function useComposition(session: SessionState): Composition | undefined {
  const [made, setMade] = useState<Composition | undefined>();
  const last = useMemo(() => lastAsked(session.lines), [session.lines]);
  useEffect(() => {
    let live = true;
    if (last !== undefined) void actions.ask({ kind: 'composition', session: session.id }).then((answer) => live && setMade('composition' in answer ? answer.composition : undefined));
    return () => {
      live = false;
    };
  }, [session.id, last]);
  return last === undefined ? undefined : made;
}

type PartId = 'system' | 'tools' | 'talk' | 'known' | 'files';
const KINDS: Readonly<Record<PartId, string>> = { system: phrase('系统说明'), tools: phrase('工具'), talk: phrase('对话'), known: phrase('笔记和技能'), files: phrase('附件') };
const ORDER: readonly PartId[] = ['system', 'tools', 'talk', 'known', 'files'];
/** A part for each kind, always the same five. */
const partsOf = (made: Composition, used: number): readonly { readonly id: PartId; readonly tokens: number; readonly share: number }[] => sharesOf(ORDER.map((id) => made[id]), used).map((part, at) => ({ ...part, id: ORDER[at]! }));

/** What the model is told beside what was said, asked again after each answer of the model's. */
function useTold(session: SessionState): Told | undefined {
  const [told, setTold] = useState<Told | undefined>();
  const last = useMemo(() => lastAsked(session.lines), [session.lines]);
  useEffect(() => {
    let live = true;
    void actions.ask({ kind: 'told', session: session.id }).then((answer) => live && setTold('told' in answer ? answer.told : undefined));
    return () => {
      live = false;
    };
  }, [session.id, last]);
  return told;
}

/** What the model is given of one kind, as it is given: nothing goes to it that the person cannot read. */
function Given({ told, part, id }: { readonly told: Told | undefined; readonly part: PartId; readonly id: string }) {
  const text = told === undefined ? undefined : part === 'system' ? [told.system, told.here].filter((one) => one !== '').join('\n\n') : part === 'tools' ? told.tools.map(({ name, description, parameters }) => `${name}\n${description}\n${JSON.stringify(parameters)}`).join('\n\n') : part === 'known' ? told.known : told.words.join('\n\n');
  return (
    <div className="ctx-given" id={id}>
      <p>
        <span>{part === 'talk' ? t('对话内容见会话；以下是 sccode 附加给模型的提示') : t('发送给模型的原文')}</span>
        {text === undefined || text === '' ? null : <CopyButton text={() => text} label={t('复制')} />}
      </p>
      {text === undefined ? null : (
        <pre tabIndex={0} aria-label={t('发送给模型的原文')}>
          {text === '' ? t('无') : text}
        </pre>
      )}
    </div>
  );
}

/** The turns the model still has word for word: since the last handoff, with the steps kept beside it. */
function useTurnsHeld({ lines }: SessionState): string {
  return useMemo(() => {
    const forgot = lines.findLast((line) => line.kind === 'forgot');
    const kept = forgot?.kind === 'forgot' ? forgot.keep_from : -1;
    const from = lines.findLast((line) => line.kind === 'turn-start' && line.line <= kept);
    const held = transcript(lines).turns.map((turn) => turn.n).filter((n) => from?.kind !== 'turn-start' || n >= from.n);
    const [first, last] = [held[0], held.at(-1)];
    return first === undefined || last === undefined ? '' : first === last ? t('第 {n} 轮，含命令输出', { n: first }) : t('第 {first}–{last} 轮，含命令输出', { first, last });
  }, [lines]);
}

/** The most this session may use from now on: typed as a person types a number, set with Enter or the key, or taken away. */
function Purse({ session }: { readonly session: SessionState }) {
  const { limit, spent } = usePurse(session.id, session.lines, true);
  const [typed, setTyped] = useState(limit === undefined ? '' : grouped(Math.max(0, limit - spent)));
  const more = amountOf(typed);
  const wrong = typed.trim() !== '' && more === undefined;
  const setTo = async (value: number | null): Promise<void> => {
    const answer = await actions.ask({ kind: 'budget', session: session.id, tokens: value });
    actions.fail(t('未能更改预算'), 'error' in answer ? answer.error : undefined);
    if (value === null && !('error' in answer)) setTyped('');
  };
  return (
    <Part name={t('本会话预算')} foot={t('达到上限时，在下一次请求前停止。成员的用量计入。')}>
      <p className="purse-now">
        <b>{limit === undefined ? t('未设上限') : t('已用 {n}%', { n: percent(spent / limit) })}</b>
        <span>{limit === undefined ? t('已用 {used} token', { used: tokens(spent) }) : t('{used} / {limit} token', { used: tokens(spent), limit: tokens(limit) })}</span>
        {limit === undefined ? null : (
          <span className={`meter thin${spent >= limit * HANDOFF ? ' warn' : ''}`}>
            <i style={{ width: `${String(Math.min(100, (spent / limit) * 100))}%` }} />
          </span>
        )}
      </p>
      <form
        className="purse-set"
        onSubmit={(event) => {
          event.preventDefault();
          if (more !== undefined) void setTo(more);
        }}
      >
        <Field
          label={t('从现在起最多使用（token）')}
          wrong={wrong ? t('填写 token 数，例如 200,000') : undefined}
          side={
            <>
              {limit === undefined ? null : (
                <button type="button" className="btn quiet" data-act="no-limit" onClick={() => void setTo(null)}>
                  {t('取消上限')}
                </button>
              )}
              <button type="submit" className="btn primary" data-act="set-budget" disabled={more === undefined}>
                {t('设定')}
              </button>
            </>
          }
        >
          <input id="budget-more" type="text" inputMode="numeric" autoComplete="off" spellCheck={false} placeholder="200,000" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </Field>
      </form>
    </Part>
  );
}

interface MadeProps {
  readonly session: SessionState;
  readonly made: Composition;
  readonly used: number;
}
/** What the context is made of: the same five kinds, each to be read as it is sent. */
function Made({ session, made, used, told }: MadeProps & { readonly told: Told | undefined }) {
  const held = useTurnsHeld(session);
  const [reads, setReads] = useState<PartId | undefined>();
  const parts = partsOf(made, used);
  const notes: Readonly<Record<PartId, string>> = {
    system: t('基础规则、工作方式、所在环境'),
    tools: t('{n} 个工具的说明', { n: made.count.tools }),
    talk: held,
    known: t('{notes} 条笔记，{skills} 个技能', { notes: made.count.notes, skills: made.count.skills }),
    files: made.count.files === 0 ? t('无') : t('{n} 个图片和文件', { n: made.count.files }),
  };
  return (
    <ul className="ctx-parts" aria-label={t('上下文的构成')}>
      <li className="head">
        <span />
        <span>{t('类别')}</span>
        <span className="tk" title={t('服务商只提供总量，各类按长度估算')}>
          {t('token（约）')}
        </span>
        <span className="pc">{t('占已用量')}</span>
      </li>
      {parts.map((part) => (
        <li key={part.id}>
          <i className={`sw c-${part.id}`} aria-hidden="true" />
          {part.id === 'files' ? (
            <span className="nm">
              {t(KINDS[part.id])}
              <small>{notes[part.id]}</small>
            </span>
          ) : (
            <button type="button" className="nm" data-part={part.id} aria-expanded={reads === part.id} aria-controls={`ctx-${part.id}`} title={t('查看发送给模型的原文')} onClick={() => setReads(reads === part.id ? undefined : part.id)}>
              <span className="ell">
                {t(KINDS[part.id])}
                <small>{notes[part.id]}</small>
              </span>
              <Icon name="right" />
            </button>
          )}
          <span className="tk">{tokens(part.tokens)}</span>
          <span className="pc">{part.share > 0 && part.share < 0.005 ? '<1%' : `${String(Math.round(part.share * 100))}%`}</span>
          {reads === part.id ? <Given told={told} part={part.id} id={`ctx-${part.id}`} /> : null}
        </li>
      ))}
    </ul>
  );
}

/** The files of instructions the session was told, in their order, and those left out; each opens where it is read and changed. */
function Instructed({ session, told }: { readonly session: SessionState; readonly told: Told }) {
  useOwn();
  const mine = own.use((now) => now.personal?.path);
  const { read, left } = useMemo(() => toldFiles(`${told.system}\n\n${told.here}`), [told]);
  if (read.length === 0 && left === undefined) return null;
  const inside = nameIn(session);
  const wayTo = (path: string): readonly [name: string, goes: string, go: () => void] =>
    path === mine
      ? [shortPath(path), t('在设置中打开'), () => openSettings('memory', 'personal')]
      : inside(path) === path
        ? [shortPath(path), showWords(), () => void bridge.showFile(path)]
        : [inside(path), t('在「文件」中打开'), () => openFile(session, inside(path))];
  const links = (paths: readonly string[]): ReactNode =>
    paths.map((path, at) => {
      const [name, goes, go] = wayTo(path);
      return (
        <Fragment key={path}>
          {at === 0 ? null : ' · '}
          <button type="button" className="link quiet" title={`${path}\n${goes}`} onClick={go}>
            {name}
          </button>
        </Fragment>
      );
    });
  const [before, after] = left === undefined ? [] : t('合计超过 {most} 个字符，未读取：{paths}', { most: left.most.toLocaleString('en-US') }).split('{paths}');
  return (
    <div className="set-row" data-row="instructed">
      <div className="set-name">
        <span>{t('已读取的说明文件')}</span>
        {read.length === 0 ? null : <small>{links(read)}</small>}
        {left === undefined ? null : (
          <small>
            {before}
            {links(left.files)}
            {after}
          </small>
        )}
      </div>
    </div>
  );
}

/** What is folded under the whole: the kinds, and the files of instructions among them. */
function Inside(props: MadeProps) {
  const told = useTold(props.session);
  return (
    <>
      <Made {...props} told={told} />
      {told === undefined ? null : <Instructed session={props.session} told={told} />}
    </>
  );
}

function Context({ session }: { readonly session: SessionState }) {
  const { used, window: size, setAside, estimated } = useMemo(() => metersOf(session.lines, session.window), [session.lines, session.window]).context;
  const share = used / size;
  const made = useComposition(session);
  const parts = made === undefined ? undefined : partsOf(made, used);
  const most = parts === undefined ? [] : [...parts].sort((a, b) => b.share - a.share).slice(0, 2);
  return (
    <Part
      name={t('上下文')}
      side={
        <button type="button" className="btn quiet small" data-act="compact" disabled={used === 0} onClick={() => void actions.compact()}>
          {t('压缩上下文')}
        </button>
      }
      foot={t('压缩：用模型生成的交接摘要代替此前的对话和附件，完整记录保留。')}
    >
      <div className="ctx-whole">
        <p className="purse-now">
          <b>{setAside === true ? '—' : t('已用 {n}%', { n: percent(share) })}</b>
          <span>{setAside === true ? t('已压缩，下一次请求后更新') : t('{used} / {window} token', { used: nearly(used, estimated), window: tokens(size) })}</span>
        </p>
        <div className={`split-gauge${share >= HANDOFF ? ' warn' : ''}`} role="img" aria-label={t('上下文已用 {n}%', { n: percent(share) })}>
          <div className="gauge">
            {used === 0 ? null : parts === undefined ? <i className="c-system" style={{ width: `${String(Math.min(100, share * 100))}%` }} /> : parts.map((part) => (part.share === 0 ? null : <i key={part.id} className={`c-${part.id}`} style={{ width: `${String(Math.min(1, share) * part.share * 100)}%` }} />))}
            <i className="rest" />
          </div>
          <i className="tick" style={{ left: `${String(HANDOFF * 100)}%` }} />
          <span className="tick-label" style={{ left: `${String(HANDOFF * 100)}%` }}>
            {t('达到 {n}% 时自动压缩', { n: HANDOFF * 100 })}
          </span>
        </div>
      </div>
      {made === undefined ? null : (
        <More name={t('构成')} now={most.map((part) => `${t(KINDS[part.id])} ${String(Math.round(part.share * 100))}%`).join(' · ')}>
          <Inside session={session} made={made} used={used} />
        </More>
      )}
    </Part>
  );
}

/** A name and what it is of at the left, how it stands at the right. */
const Line = ({ name, note, children }: { readonly name: string; readonly note: string; readonly children: ReactNode }) => (
  <div className="set-row">
    <div className="set-name">
      <span>{name}</span>
      <small>{note}</small>
    </div>
    <div className="set-control num">{children}</div>
  </div>
);

function Speed({ session }: { readonly session: SessionState }) {
  const { firstMs, speed, hit } = useMemo(() => metersOf(session.lines, session.window), [session.lines, session.window]);
  const { readings } = usePrefs();
  return (
    <Part name={t('响应')} foot={t('服务商未提供的数据显示为「—」。')}>
      <Line name={t('首字延迟')} note={t('最近一次请求')}>
        {firstMs === undefined ? '—' : seconds(firstMs)}
      </Line>
      <Line name={t('输出速度')} note={t('最近 5 次请求，不含首字等待')}>
        {speed === undefined ? '—' : `${String(Math.round(speed))} tok/s`}
      </Line>
      <Line name={t('缓存命中')} note={t('占本会话读取量的比例')}>
        {hit === undefined ? '—' : `${String(percent(hit))}%`}
      </Line>
      <div className="set-row readings-which">
        <div className="set-name">
          <span>{t('工具栏数据')}</span>
          <small>{readings === 'few' ? t('显示上下文和已设定的预算') : t('另外显示首字延迟、速度、缓存，以及 DeepSeek 和 todapi 的余额')}</small>
        </div>
        <div className="set-control">
          <Segmented
            label={t('工具栏数据')}
            options={[
              { value: 'few', name: t('简洁') },
              { value: 'all', name: t('详细') },
            ]}
            value={readings}
            onChange={(value) => setPrefs({ readings: value })}
          />
        </div>
      </div>
    </Part>
  );
}

export const Budget = ({ session }: { readonly session: SessionState }) => (
  <div className="budget">
    <Purse session={session} />
    <Context session={session} />
    <Speed session={session} />
  </div>
);
