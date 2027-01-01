/**
 * 权限: the tier new sessions start in where none was chosen in a session of their project, what was allowed for the sessions open now, and the person's rules:
 * what need not be asked again, and what is never done. One taken away can be put back; one added by hand is checked by the host before it is kept.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { Response } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { Segmented } from '../controls.tsx';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { partsOfRule } from '../keyed.ts';
import { MODES, TIERS } from '../modes.ts';
import { causeOf } from '../problems.ts';
import { badRules } from '../rulefile.ts';
import { Part } from '../sections.tsx';
import { RULE_ABOUT, SessionRules } from '../sessionrules.tsx';
import { modeNote, useShutIn } from '../shutin.ts';
import { actions, BENCH, useStore, type Mode } from '../store.ts';
import { dayAndTime } from '../when.ts';
import { shownPath } from '../foldername.ts';
import { REFUSED, ruleRefused } from './came.ts';
import type { Controls } from './controls.ts';
import { Field, Row, usePointed } from './parts.tsx';

type Rule = Extract<Response, { rules: unknown }>['rules'][number];
export const permissionControls = {
  mode: ({ query }) => {
    const mode = useStore((state) => state.defaults.mode);
    const shutIn = useShutIn();
    return (
      <Row id="mode" query={query ?? ''} note={query === undefined ? t('在会话输入框中的更改用于该项目的新会话，「完全放行」除外') : modeNote(mode, shutIn)}>
        <Segmented<Mode> label={t('权限模式')} options={TIERS.map((tier) => ({ value: tier, name: t(MODES[tier].name) }))} value={mode} onChange={(next) => void actions.choose('mode', next, BENCH)} />
      </Row>
    );
  },
} satisfies Controls;

function RuleLine({ rule, onRemove }: { readonly rule: Rule; readonly onRemove: () => void }) {
  const { kind, subject, unconfined, on } = partsOfRule(rule);
  const from = useStore((state) => (rule.session === undefined ? undefined : state.summaries.find((summary) => summary.id === rule.session)?.title));
  const said = [
    rule.at === undefined ? undefined : t('{when} 添加', { when: dayAndTime(rule.at) }),
    rule.session === undefined ? undefined : from === undefined || from === '' ? t('批准时保存') : t('来自「{title}」', { title: from }),
    unconfined ? t('在沙箱外') : undefined,
    on === undefined ? undefined : t('仅在 {name} 上生效', { name: on }),
  ].filter((one) => one !== undefined);
  return (
    <li>
      <span className="set-name">
        <span>
          {t(RULE_ABOUT[kind])} {subject === '' ? null : <code>{shownPath(subject)}</code>}
        </span>
        {said.length === 0 ? null : <small>{said.join(' · ')}</small>}
      </span>
      <button type="button" className="btn quiet small" onClick={onRemove}>
        {t('移除')}
      </button>
    </li>
  );
}

type About = 'run' | 'write' | 'fetch';
/** Adding one by hand: allow or forbid, what, and the command, folder or site. */
function AddRule({ onAdded, onClose }: { readonly onAdded: (rules: readonly Rule[]) => void; readonly onClose: () => void }) {
  const [effect, setEffect] = useState<'deny' | 'allow'>('deny');
  const [about, setAbout] = useState<About>('run');
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), [about]);
  const add = async (): Promise<void> => {
    const rule = { [effect]: about, ...(about === 'run' ? { command: text } : about === 'write' ? { path: text } : { host: text }) } as unknown as Rule;
    const answer = await actions.ask({ kind: 'add-rule', rule });
    if (!answer.ok) return setWrong(causeOf(answer.error));
    if (!('rules' in answer)) return;
    if ('whyNot' in answer && answer.whyNot !== undefined) return setWrong(t(REFUSED[answer.whyNot]));
    onAdded(answer.rules);
  };
  const labels: Readonly<Record<About, string>> = { run: t('命令'), write: t('文件夹'), fetch: t('网站') };
  const hint =
    about === 'run'
      ? effect === 'allow'
        ? t('以这些词开头的单条命令不再请求批准')
        : t('包含这些词的命令不执行，「完全放行」下同样生效')
      : about === 'write'
        ? effect === 'allow'
          ? t('写入此文件夹及其子文件夹不再请求批准')
          : t('此文件夹及其子文件夹不可写入')
        : effect === 'allow'
          ? t('读取此网站的网页不再请求批准')
          : t('不读取此网站的网页');
  return (
    <form
      className="set-form"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="set-pair">
        <Segmented<'deny' | 'allow'>
          label={t('规则的作用')}
          options={[
            { value: 'deny', name: t('禁止') },
            { value: 'allow', name: t('允许') },
          ]}
          value={effect}
          onChange={(next) => (setEffect(next), setWrong(undefined))}
        />
        <Segmented<About> label={t('规则的对象')} options={(['run', 'write', 'fetch'] as const).map((one) => ({ value: one, name: labels[one] }))} value={about} onChange={(next) => (setAbout(next), setText(''), setWrong(undefined))} />
      </div>
      <Field
        label={labels[about]}
        wrong={wrong}
        hint={hint}
        side={
          about === 'write' ? (
            <button type="button" className="btn quiet" onClick={() => void bridge.call('settings.pick-folder', t('选择文件夹')).then((path) => typeof path === 'string' && (setText(path), setWrong(undefined)))}>
              {t('选择…')}
            </button>
          ) : undefined
        }
      >
        <input ref={input} value={text} spellCheck={false} placeholder={about === 'run' ? 'git push' : about === 'write' ? (bridge.platform === 'win32' ? 'C:\\Users\\…' : '/…') : 'docs.example.com'} onChange={(event) => (setText(event.target.value), setWrong(undefined))} />
      </Field>
      <div className="set-acts">
        <button type="button" className="btn quiet" onClick={onClose}>
          {t('取消')}
        </button>
        <button type="submit" className="btn primary">
          {t('添加')}
        </button>
      </div>
    </form>
  );
}

function Rules() {
  const [rules, setRules] = useState<readonly Rule[] | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [bad, setBad] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const [gone, setGone] = useState<{ readonly rule: Rule; readonly place: number } | undefined>();
  /** Taking one out, or back, did not work. */
  const [failed, setFailed] = useState<string | undefined>();
  const box = usePointed<HTMLDivElement>('rules');
  const take = useCallback((answer: Response): void => {
    if (!answer.ok) return setProblem(answer.error);
    const given = answer as Extract<Response, { rules: unknown }>;
    setRules(given.rules);
    setProblem(given.problem);
    setBad(badRules(given));
  }, []);
  useEffect(() => void actions.ask({ kind: 'rules' }).then(take), [take]);
  const removing = useRef(false);
  const remove = async (place: number): Promise<void> => {
    const rule = rules?.[place];
    // Asked for by its place in the list: pressed again before the list is back, that place is another's.
    if (rule === undefined || removing.current) return;
    removing.current = true;
    try {
      const answer = await actions.ask({ kind: 'rules', remove: place });
      const why = ruleRefused(answer);
      setFailed(why === undefined ? undefined : t('未能移除：{why}', { why: causeOf(why) }));
      if (why !== undefined) return;
      take(answer);
      setGone({ rule, place });
    } finally {
      removing.current = false;
    }
  };
  const putBack = async ({ rule, place }: NonNullable<typeof gone>): Promise<void> => {
    const answer = await actions.ask({ kind: 'add-rule', rule, place });
    const why = ruleRefused(answer);
    setFailed(why === undefined ? undefined : t('未能撤销：{error}', { error: causeOf(why) }));
    if (why !== undefined) return;
    take(answer);
    setGone(undefined);
  };
  const list = (effect: 'allow' | 'deny') =>
    (rules ?? []).flatMap((rule, place) => (rule[effect] === undefined ? [] : [<RuleLine key={JSON.stringify(rule)} rule={rule} onRemove={() => void remove(place)} />]));
  const allowed = list('allow');
  const denied = list('deny');
  const put = gone === undefined ? undefined : partsOfRule(gone.rule);
  return (
    <div ref={box} data-row="rules" className="set-stack">
      {problem === undefined ? null : <p className="set-problem">{t('规则文件无法读取，每一步都请求批准：{why}', { why: causeOf(problem) })}</p>}
      {bad === undefined ? null : <p className="set-problem">{t('部分规则未生效：{why}', { why: bad })}</p>}
      {failed === undefined ? null : (
        <p className="set-hint bad" role="alert">
          {failed}
        </p>
      )}
      {gone === undefined || put === undefined ? null : (
        <p className="set-gone" role="status">
          <span className="ell">{t('已移除：{rule}', { rule: `${t(RULE_ABOUT[put.kind])} ${put.subject}`.trim() })}</span>
          <button type="button" className="link" onClick={() => void putBack(gone)}>
            {t('撤销')}
          </button>
        </p>
      )}
      <Part
        name={t('始终允许')}
        count={allowed.length}
        note={t('不再请求批准的操作：批准时选择「始终」即保存，也可手动添加')}
        side={
          <button type="button" className="btn quiet small" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Icon name="plus" />
            {t('添加规则')}
          </button>
        }
      >
        {adding ? <AddRule onClose={() => setAdding(false)} onAdded={(next) => (setRules(next), setAdding(false), setGone(undefined))} /> : null}
        {allowed.length > 0 ? <ul className="set-rules">{allowed}</ul> : rules === undefined || problem !== undefined || adding ? null : <p className="part-none">{t('暂无规则')}</p>}
      </Part>
      {denied.length === 0 ? null : (
        <Part name={t('始终禁止')} count={denied.length} note={t('任何权限模式下都不执行')}>
          <ul className="set-rules">{denied}</ul>
        </Part>
      )}
    </div>
  );
}

export function Permissions() {
  const { mode: ModeRow } = permissionControls;
  const mode = useStore((state) => state.defaults.mode);
  const shutIn = useShutIn();
  return (
    <>
      <Part name={t('新会话|section')} foot={t('{mode}：{what}', { mode: t(MODES[mode].name), what: modeNote(mode, shutIn) })}>
        <ModeRow />
      </Part>
      <SessionRules />
      <Rules />
    </>
  );
}
