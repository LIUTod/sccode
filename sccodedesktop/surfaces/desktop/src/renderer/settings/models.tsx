/**
 * 模型: the connections as the services they are of (`block.tsx`); which is the default, which does the small work in the
 * background, and which stands in for one that fails. With none yet, adding the first is what is shown; one more is
 * added on a page of its own (`connect.tsx`).
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Reached } from '@sccode/session/keys';
import type { Response, SettingsView, Thinking } from '@sccode/session/protocol';

import { Choose } from '../choose.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { FIXED, LEVEL_NAMES, levelsFor } from '../levels.ts';
import { live } from '../live.ts';
import { tokens } from '../meters.ts';
import { focusInput } from '../inputs.ts';
import { causeOf } from '../problems.ts';
import { openPage } from '../saved.ts';
import { Sentence, useChanges, type Word } from '../sentence.tsx';
import { actions, BENCH, getState, setSettings, useStore } from '../store.ts';
import { ServiceBlock, type Uses } from './block.tsx';
import { blocksOf, type Connection } from './blocks.ts';
import { Connect } from './connect.tsx';
import type { Controls } from './controls.ts';
import { goTo, nav } from './nav.ts';
import { keyPageFor } from './keypages.ts';
import { Row, Stands, usePointed } from './parts.tsx';
import { sentBy } from './sent.ts';
import { titleOf } from './known.ts';
import { troubleOf, type Tried } from './trouble.ts';
import { isLocal, whereOf } from './whose.ts';

type Change = Extract<Parameters<typeof actions.ask>[0], { kind: 'connections' }>['change'];

/** How each connection answered when it was last tried, while the window is open; `added`: those just added. */
export const tries = live<{ readonly of: Readonly<Record<string, Tried | 'busy' | undefined>>; readonly added?: readonly string[] | undefined; readonly first?: boolean | undefined }>({ of: {} });

/** One change to the connections; the window's settings follow. What was wrong with it, when it was refused. */
export async function changeConnections(change: Change): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'connections', change });
  if (!('settings' in answer)) return answer.ok ? undefined : answer.error;
  setSettings(answer.settings);
  return undefined;
}

/** A change that did not hold, said above the connections until one does. */
const refused = live<{ readonly why?: string | undefined }>({});
/** A change made where nothing is typed: what was wrong with it is said above. */
export async function change(what: Change): Promise<boolean> {
  const why = await changeConnections(what);
  refused.set({ why });
  return why === undefined;
}

export const settingsOf = ({ hasKey: _hasKey, keyMask: _keyMask, keyWith: _keyWith, levels: _levels, usual: _usual, like: _like, refused: _refused, sees: _sees, ...rest }: Connection): Omit<Connection, 'hasKey' | 'keyMask' | 'keyWith' | 'levels' | 'like' | 'refused' | 'usual' | 'sees'> => rest;

/** The question each was asked last. */
const asking = new Map<string, symbol>();
/** Asks one short question through a saved connection; asked again before it answered, the last question counts. */
export async function tryConnection(name: string, connection: Connection): Promise<void> {
  const mine = Symbol(name);
  asking.set(name, mine);
  tries.set(({ of }) => ({ of: { ...of, [name]: 'busy' } }));
  const answer = (await actions.ask({ kind: 'try-connection', name, settings: settingsOf(connection) })) as Response & { readonly tried?: Tried };
  // Not waited for any more: another question was asked, or its key or address is another by now.
  if (asking.get(name) !== mine || tries.get().of[name] !== 'busy') return;
  tries.set(({ of }) => ({ of: { ...of, [name]: answer.tried ?? { answered: false, why: 'other', detail: answer.ok ? '' : answer.error } } }));
}

/** What a model is known to do: its window, its longest answer, pictures, thinking. */
export function factsOf(facts: { readonly window?: number | undefined; readonly output?: number | undefined; readonly pictures?: boolean | undefined; readonly thinks?: boolean | undefined }): string[] {
  return [
    facts.window === undefined ? undefined : t('上下文 {n}', { n: tokens(facts.window) }),
    facts.output === undefined ? undefined : t('输出 {n}', { n: tokens(facts.output) }),
    facts.pictures === true ? t('读取图片') : undefined,
    facts.thinks === true ? t('思考') : undefined,
  ].filter((fact) => fact !== undefined);
}

/** It wants a key and has none. */
export const lacksKey = (connection: Connection): boolean => !connection.hasKey && !isLocal(connection.baseUrl);

/** To where the service gives out its keys, in the person's browser; nothing where that is not known for sure. */
export function KeyPage({ to }: { readonly to: Reached }) {
  const page = keyPageFor(to);
  if (page === undefined) return null;
  return (
    <button type="button" className="link" title={page} data-page={page} onClick={() => void openPage(page)}>
      {t('获取密钥')}
      <Icon name="external" />
    </button>
  );
}

/** Why a try failed and what to do about it, with what the service said folded under it. */
export function Trouble({ failed, baseUrl, model }: { readonly failed: Exclude<Tried, { answered: true }>; readonly baseUrl: string | undefined; readonly model: string }) {
  return (
    <div className="set-problem" role="alert">
      <Icon name="warn" />
      <span>
        {troubleOf(failed, baseUrl, model)}
        {failed.detail === '' ? null : (
          <details>
            <summary>
              <Icon name="right" />
              {t('服务返回的内容')}
            </summary>
            <code>{failed.detail}</code>
          </details>
        )}
      </span>
    </div>
  );
}

/** The one taken away last, to be put back; kept while the window is open. */
export const taken = live<{ readonly name?: string | undefined; /** Its key went with it: nothing else goes by it. */ readonly key?: boolean | undefined; /** It was the default: what is now, empty while the person has not chosen. */ readonly usual?: string | undefined }>({});
export async function removeConnection(name: string): Promise<void> {
  const { models, default: usual } = getState().settings ?? {};
  const was = models?.[name];
  if (!(await change({ remove: name }))) return;
  const now = getState().settings;
  taken.set({ name, key: was?.hasKey === true && was.keyWith === undefined, usual: usual === name && now !== undefined && now.problem === undefined ? now.default : undefined });
}

/** What starts new sessions. */
export const makeDefault = (name: string): void => void change({ default: name });

/** The connections as choices, each with the model it is when its name does not say. */
const choicesOf = (models: Readonly<Record<string, Connection>>) => Object.entries(models).map(([name, connection]) => {
    // Without a key it may still answer (a company's own gateway): offered, and said.
    const note = [...(connection.service === undefined ? [] : [titleOf(connection.service)]), ...(lacksKey(connection) ? [t('未设置密钥')] : [])].join(' · ');
    return { value: name, name, ...(note === '' ? {} : { note }) };
  });

export const modelControls = {
  defaultModel: ({ query }) => {
    const settings = useStore((state) => state.settings);
    if (settings === undefined || settings.problem !== undefined) return <Row id="defaultModel" query={query ?? ''} note={t('接入模型后可以选择')} off />;
    return (
      <Row id="defaultModel" query={query ?? ''}>
        <Choose label={t('默认模型')} options={choicesOf(settings.models)} value={settings.default} {...(settings.default === '' ? { shown: t('未选择') } : {})} onChange={makeDefault} />
      </Row>
    );
  },
  usualThinking: ({ query }) => {
    const settings = useStore((state) => state.settings);
    const chosen = useStore((state) => state.defaults.thinking);
    if (settings === undefined || settings.problem !== undefined) return <Row id="usualThinking" query={query ?? ''} note={t('接入模型后可以选择')} off />;
    const { offered, fixed, instead } = levelsFor(settings.models[settings.default], chosen);
    if (fixed !== undefined) return <Row id="usualThinking" query={query ?? ''} note={t(FIXED[fixed].note)} off />;
    // One chosen for another model stays, though this one does not have it.
    const levels = instead === undefined ? offered : [...offered, instead];
    return (
      <Row id="usualThinking" query={query ?? ''}>
        <Choose label={t('思考强度')} options={[{ value: '', name: t('跟随模型设置') }, ...levels.map((level) => ({ value: level, name: t(LEVEL_NAMES[level]) }))]} value={chosen ?? ''} onChange={(level) => void actions.choose('thinking', level === '' ? null : level, BENCH)} />
      </Row>
    );
  },
  backgroundModel: ({ query }) => {
    const settings = useStore((state) => state.settings);
    if (settings === undefined || settings.problem !== undefined) return <Row id="backgroundModel" query={query ?? ''} note={t('接入模型后可以选择')} off />;
    return (
      <Row id="backgroundModel" query={query ?? ''} sent={sentBy('backgroundModel', settings, true)}>
        <Choose label={t('后台模型')} options={[{ value: '', name: t('与默认模型相同') }, ...choicesOf(settings.models)]} value={settings.background ?? ''} onChange={(name) => void change({ background: name === '' ? null : name })} />
      </Row>
    );
  },
  fallbackModel: ({ query }) => {
    const settings = useStore((state) => state.settings);
    if (settings === undefined || settings.problem !== undefined) return <Row id="fallbackModel" query={query ?? ''} note={t('接入模型后可以选择')} off />;
    return (
      <Row id="fallbackModel" query={query ?? ''}>
        <Choose label={t('备用模型')} options={[{ value: '', name: t('无|fallback') }, ...choicesOf(settings.models)]} value={settings.fallback ?? ''} onChange={(name) => void change({ fallback: name === '' ? null : name })} />
      </Row>
    );
  },
} satisfies Controls;

/** The word each of these settings is in the sentence. */
const WORDS: Readonly<Record<string, string>> = { defaultModel: 'usual', usualThinking: 'thinking', backgroundModel: 'background', fallbackModel: 'fallback' };

/** Which model is used for what, in one sentence whose words are changed where they stand. */
function UsedFor({ settings }: { readonly settings: SettingsView }) {
  const changes = useChanges();
  const box = useRef<HTMLDivElement>(null);
  const chosen = useStore((state) => state.defaults.thinking);
  const led = nav.use((now) => WORDS[now.row ?? '']);
  // Led to from elsewhere: the word is where the keys go on.
  useEffect(() => {
    if (led === undefined) return;
    box.current?.querySelector<HTMLElement>(`[data-word="${led}"]`)?.focus();
    nav.set({ row: undefined });
  }, [led]);
  const { models, default: usual, background = '', fallback = '' } = settings;
  const levels = levelsFor(models[usual], chosen);
  const levelsThere = levels.instead === undefined ? levels.offered : [...levels.offered, levels.instead];
  /** One of these settings made another; `to` and `from` empty: none of its own. */
  const put = (of: 'default' | 'background' | 'fallback', label: string, from: string, to: string, name: (value: string) => string): void => {
    const as = (value: string): Change => (of === 'default' ? { default: value } : of === 'background' ? { background: value === '' ? null : value } : { fallback: value === '' ? null : value });
    void changes.change({ word: of === 'default' ? 'usual' : of, label, was: name(from), now: name(to), back: () => changeConnections(as(from)) }, () => changeConnections(as(to)));
  };
  const level = (value: string): string => (value === '' ? t('跟随模型设置|said') : t(LEVEL_NAMES[value as Thinking]));
  const think = (value: string): Promise<undefined> => actions.choose('thinking', value === '' ? null : value, BENCH).then(() => undefined);
  const same = (value: string): string => (value === '' ? t('同一个模型') : value);
  const stands = (value: string): string => (value === '' ? t('不更换') : t('换用 {name}', { name: value }));
  const several = Object.keys(models).length > 1;
  const words: Readonly<Record<string, Word>> = {
    // From none chosen there is no way back: the service has one from then on.
    usual: { label: t('默认模型'), value: usual, options: choicesOf(models), shown: usual === '' ? t('未选择') : usual, wrong: usual === '' ? t('未选择默认模型') : undefined, onChange: (next) => (usual === '' ? makeDefault(next) : put('default', t('默认模型'), usual, next, (value) => value)) },
    thinking: {
      label: t('思考强度'),
      value: chosen ?? '',
      options: [{ value: '', name: t('跟随模型设置') }, ...levelsThere.map((value) => ({ value, name: level(value) }))],
      shown: level(chosen ?? ''),
      onChange: (next) => void changes.change({ word: 'thinking', label: t('思考强度'), was: level(chosen ?? ''), now: level(next), back: () => think(chosen ?? '') }, () => think(next)),
    },
    background: { label: t('后台模型'), value: background, options: [{ value: '', name: t('与默认模型相同') }, ...choicesOf(models)], shown: same(background), onChange: (next) => put('background', t('后台模型'), background, next, same) },
    fallback: { label: t('备用模型'), value: fallback, options: [{ value: '', name: t('无|fallback') }, ...choicesOf(models)], shown: stands(fallback), onChange: (next) => put('fallback', t('备用模型'), fallback, next, stands) },
  };
  const thinks = levels.fixed === undefined;
  const text = several
    ? thinks
      ? t('新会话用 {usual}，思考强度{thinking}；后台工作用 {background}；模型无法使用时{fallback}。')
      : t('新会话用 {usual}；后台工作用 {background}；模型无法使用时{fallback}。')
    : thinks
      ? t('新会话用 {usual}，思考强度{thinking}。')
      : t('新会话用 {usual}。');
  // The background gives a service of its own what the sessions say: which, and what.
  const elsewhere = background !== '' && models[background] !== undefined && models[usual] !== undefined && whereOf(models[background]) !== whereOf(models[usual]);
  return (
    <div ref={box}>
      <Sentence label={t('用途')} text={text} words={words} changes={changes}>
        {elsewhere ? <span className="sent">{sentBy('backgroundModel', settings, true)}</span> : null}
      </Sentence>
    </div>
  );
}

/** With none yet: adding the first is the page. */
function First({ undo, onForm }: { readonly undo: ReactNode; readonly onForm: (inside: boolean) => void }) {
  /** Within a service, or looking through them. */
  const alone = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const from = useRef(0);
  /** Going into a form begins at its top; coming back, the list is where it was left. */
  const enter = (into: boolean): void => {
    onForm(into);
    const scroller = page.current?.closest('.sectioned-page');
    if (scroller == null) return;
    if (into && !alone.current) from.current = scroller.scrollTop;
    alone.current = into;
    requestAnimationFrame(() => (scroller.scrollTop = into ? 0 : from.current));
  };
  return (
    <div className="set-stack" ref={page}>
      <Refused />
      {undo}
      <Connect first onAlone={enter} />
    </div>
  );
}

/** Beside the page's name: one more, once there is one. */
export function ModelsHead() {
  const some = useStore((state) => Object.keys(state.settings?.models ?? {}).length > 0);
  if (!some) return null;
  return (
    <button type="button" className="btn primary small" data-act="add-model" onClick={() => goTo('connect')}>
      <Icon name="plus" />
      {t('添加模型')}
    </button>
  );
}

export function Models() {
  const settings = useStore((state) => state.settings);
  const { added, first } = tries.use((now) => now);
  const { name: gone, key: goneKey, usual: goneUsual } = taken.use((now) => now);
  const [open, setOpen] = useState<string | undefined>();
  const box = usePointed<HTMLDivElement>('connections');
  /** The first is being added in a form, which stays in front though one whose form was left is there meanwhile; until the list is asked for. */
  const [forming, setForming] = useState(false);
  const led = nav.use((now) => now.row === 'connections');
  if (led && forming) setForming(false);
  // The one just added is pointed out once, then a connection like the others.
  useEffect(() => {
    if (added === undefined) return;
    const timer = window.setTimeout(() => tries.set({ added: undefined }), 1600);
    return () => window.clearTimeout(timer);
  }, [added]);
  const models = settings?.models;
  const blocks = useMemo(() => blocksOf(models ?? {}), [models]);
  if (settings === undefined || models === undefined) return <p className="set-hint late">{t('加载中…')}</p>;
  const undo = gone === undefined ? null : <Gone name={gone} withKey={goneKey === true} usual={goneUsual} />;
  if (blocks.length === 0 || forming) return <First undo={undo} onForm={setForming} />;
  const uses: Uses = { usual: settings.default, background: settings.background, fallback: settings.fallback };
  return (
    <div className="set-stack">
      <Refused />
      {undo}
      {first === true ? (
        <p className="set-ready" role="status">
          <Stands how="ok">{t('已接入，可以开始第一个会话')}</Stands>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              tries.set({ first: undefined });
              actions.closePanel();
              focusInput();
            }}
          >
            {t('开始使用')}
          </button>
        </p>
      ) : null}
      <UsedFor settings={settings} />
      <div className="set-stack" ref={box} data-row="connections">
        {blocks.map((block) => (
          <ServiceBlock key={block.id} block={block} blocks={blocks.length} models={models} uses={uses} open={open} onOpen={setOpen} />
        ))}
      </div>
    </div>
  );
}

function Refused() {
  const why = refused.use((now) => now.why);
  if (why === undefined) return null;
  return (
    <p className="set-problem" role="alert">
      <Icon name="warn" />
      <span>{t('未能更改：{why}', { why: causeOf(why) })}</span>
    </p>
  );
}

function Gone({ name, withKey, usual }: { readonly name: string; readonly withKey: boolean; readonly usual: string | undefined }) {
  const settings = useStore((state) => state.settings);
  return (
    <p className="set-gone" role="status">
      <span className="ell">{withKey ? t('已移除：{name} 及其密钥', { name }) : t('已移除：{rule}', { rule: name })}</span>
      {/* While it is as the removal left it: chosen anew, the row under it says which. */}
      {usual === undefined || settings?.default !== usual ? null : <span className="set-gone-usual">{usual === '' ? t('未选择默认模型') : t('默认模型：{name}', { name: usual })}</span>}
      <button type="button" className="link" onClick={() => void change({ restore: name }).then((held) => held && taken.set({ name: undefined }))}>
        {t('撤销')}
      </button>
    </p>
  );
}
