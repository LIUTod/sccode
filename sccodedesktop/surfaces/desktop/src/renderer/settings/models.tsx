/**
 * 模型: the connections as they stand, tried in place, in the order the menus show them; which is the
 * default, which does the small work in the background, and which stands in for one that fails; then, on the same page, adding one more. With none yet,
 * adding the first is what is shown.
 */

import { useEffect, useRef, useState } from 'react';

import { cleanKey, type Reached } from '@sccode/session/keys';
import type { Response, SettingsView, Thinking } from '@sccode/session/protocol';

import { Choose } from '../choose.tsx';
import { bridge } from '../bridge.ts';
import { Switch } from '../controls.tsx';
import { Depth } from '../depth.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { FIXED, LEVEL_NAMES, levelsFor } from '../levels.ts';
import { live } from '../live.ts';
import { seconds, tokens } from '../meters.ts';
import { focusInput } from '../inputs.ts';
import { Part } from '../sections.tsx';
import { actions, BENCH, getState, setSettings, useStore } from '../store.ts';
import { Connect } from './connect.tsx';
import type { Controls } from './controls.ts';
import { nav } from './nav.ts';
import { keyPageFor } from './keypages.ts';
import { Field, Row, Stands, usePointed } from './parts.tsx';
import { sentBy } from './sent.ts';
import { titleOf } from './known.ts';
import { addressOf, keyFault } from './services.ts';
import { faultOf, fieldOf, troubleOf, type Tried } from './trouble.ts';
import { aboutModel, isLocal, protocolName } from './whose.ts';

export type Connection = SettingsView['models'][string];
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
async function change(what: Change): Promise<boolean> {
  const why = await changeConnections(what);
  refused.set({ why });
  return why === undefined;
}

const settingsOf = ({ hasKey: _hasKey, keyMask: _keyMask, keyWith: _keyWith, levels: _levels, usual: _usual, like: _like, refused: _refused, sees: _sees, ...rest }: Connection): Omit<Connection, 'hasKey' | 'keyMask' | 'keyWith' | 'levels' | 'like' | 'refused' | 'usual' | 'sees'> => rest;

/** Asks one short question through a saved connection. */
export async function tryConnection(name: string, connection: Connection): Promise<void> {
  tries.set(({ of }) => ({ of: { ...of, [name]: 'busy' } }));
  const answer = (await actions.ask({ kind: 'try-connection', name, settings: settingsOf(connection) })) as Response & { readonly tried?: Tried };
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
/** Its key as it may be shown, or that it needs none. */
const keyOf = (connection: Connection): string | undefined => (connection.hasKey ? t('密钥 {mask}', { mask: connection.keyMask ?? '····' }) : isLocal(connection.baseUrl) ? t('不需要密钥') : undefined);

/** To where the service gives out its keys, in the person's browser; nothing where that is not known for sure. */
export function KeyPage({ to }: { readonly to: Reached }) {
  const page = keyPageFor(to);
  if (page === undefined) return null;
  return (
    <button type="button" className="link" title={page} data-page={page} onClick={() => void bridge.openExternal(page)}>
      {t('获取密钥')}
      <Icon name="external" />
    </button>
  );
}

/** A connection opened: its key replaced, its address, window and thinking set; each holds as soon as it is entered. */
function Details({ name, connection, only, toKey }: { readonly name: string; readonly connection: Connection; readonly only: boolean; /** Opened to replace the key: that is where the typing goes. */ readonly toKey: boolean }) {
  const keyField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (toKey) keyField.current?.focus();
  }, [toKey]);
  const [key, setKey] = useState('');
  const [address, setAddress] = useState(connection.baseUrl ?? '');
  const [size, setSize] = useState(connection.window === undefined ? '' : String(connection.window));
  // Kept, or changed from elsewhere: as it is now. What is typed in the other fields stays.
  useEffect(() => setAddress(connection.baseUrl ?? ''), [connection.baseUrl]);
  useEffect(() => setSize(connection.window === undefined ? '' : String(connection.window)), [connection.window]);
  const [wrong, setWrong] = useState<{ readonly field: 'key' | 'address' | 'window' | 'all'; readonly why: string } | undefined>();
  const names = Object.keys(useStore((state) => state.settings?.models) ?? {});
  const place = names.indexOf(name);
  const save = async (change: Partial<Connection>, newKey?: string): Promise<void> => {
    const problem = await changeConnections({ put: name, settings: { ...settingsOf(connection), ...change }, ...(newKey === undefined ? {} : { key: newKey }) });
    setWrong(problem === undefined ? undefined : { field: 'all', why: problem });
    if (problem !== undefined) return;
    // A new key is the new one of all that went by the old one: each is seen to work with it.
    const others = newKey === undefined ? [] : (connection.keyWith ?? []);
    const { models } = getState().settings ?? {};
    await Promise.all([tryConnection(name, { ...connection, ...change }), ...others.flatMap((other) => (models?.[other] === undefined ? [] : [tryConnection(other, models[other])]))]);
  };
  const saveKey = async (): Promise<void> => {
    const fault = keyFault(key);
    if (cleanKey(key) === '') return;
    if (fault !== undefined) return setWrong({ field: 'key', why: fault === 'spaces' ? t('密钥中间有空格或换行，需重新复制') : t('密钥中有不属于密钥的字符，需只复制密钥本身') });
    setKey('');
    await save({}, key);
  };
  const saveAddress = (): void => {
    if (address.trim() === (connection.baseUrl ?? '')) return;
    const next = addressOf(address);
    if (next === undefined) return setWrong({ field: 'address', why: t('网址无效，例如 https://api.example.com/v1') });
    setAddress(next);
    void save({ baseUrl: next });
  };
  const saveSize = (): void => {
    const text = size.replace(/[,\uff0c\s]/g, '').toLowerCase();
    const found = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(text);
    const next = found === null ? undefined : Math.round(Number(found[1]) * (found[2] === 'm' ? 1_000_000 : found[2] === 'k' ? 1000 : 1));
    if (next === connection.window || (text === '' && connection.window === undefined)) return;
    if (text !== '' && (next === undefined || next < 1000)) return setWrong({ field: 'window', why: t('填写 token 数，例如 200000 或 200k') });
    setSize(next === undefined ? '' : String(next));
    const { window: _window, ...rest } = connection;
    void changeConnections({ put: name, settings: { ...settingsOf(rest as Connection), ...(next === undefined ? {} : { window: next }) } }).then((why) => setWrong(why === undefined ? undefined : { field: 'all', why }));
  };
  const move = (step: number): void => {
    const order = names.filter((one) => one !== name);
    order.splice(place + step, 0, name);
    void change({ order });
  };
  const levels = levelsFor(connection, undefined);
  // For a model nothing is known of, the service's own way comes first.
  /** Undefined: none of its own, the service decides. */
  const think = (level: Thinking | undefined): void => {
    const { thinking: _thinking, ...rest } = connection;
    void change({ put: name, settings: { ...settingsOf(rest as Connection), ...(level === undefined ? {} : { thinking: level }) } });
  };
  const onEnter = (what: () => void) => (event: React.KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) what();
  };
  const tried = tries.use((now) => now.of[name]);
  return (
    <div className="conn-more">
      {tried === undefined || tried === 'busy' || tried.answered ? null : <Trouble failed={tried} baseUrl={connection.baseUrl} model={connection.model} />}
      <Field
        label={t('密钥')}
        aside={isLocal(connection.baseUrl) ? undefined : <KeyPage to={connection} />}
        wrong={wrong?.field === 'key' ? wrong.why : undefined}
        hint={connection.keyWith === undefined ? undefined : t('与 {names} 共用，更换后一起生效', { names: connection.keyWith.join(t('、')) })}
        side={
          <button type="button" className="btn quiet" disabled={cleanKey(key) === ''} onClick={() => void saveKey()}>
            {connection.hasKey ? t('更换') : t('保存')}
          </button>
        }
      >
        <input ref={keyField} type="password" autoComplete="off" value={key} placeholder={connection.hasKey ? t('已保存 {mask}；粘贴新的密钥以更换', { mask: connection.keyMask ?? '' }) : isLocal(connection.baseUrl) ? t('本机服务通常不需要密钥') : t('粘贴密钥')} onChange={(event) => (setKey(event.target.value), setWrong(undefined))} onKeyDown={onEnter(() => void saveKey())} />
      </Field>
      <Field label={t('服务地址')} wrong={wrong?.field === 'address' ? wrong.why : undefined}>
        <input value={address} spellCheck={false} placeholder={t('接口的官方地址')} onChange={(event) => (setAddress(event.target.value), setWrong(undefined))} onBlur={saveAddress} onKeyDown={onEnter(saveAddress)} />
      </Field>
      <div className="conn-two">
        <Field label={t('上下文大小')} wrong={wrong?.field === 'window' ? wrong.why : undefined}>
          <input inputMode="numeric" value={size} placeholder={t('未知，按 128000 计')} onChange={(event) => (setSize(event.target.value), setWrong(undefined))} onBlur={saveSize} onKeyDown={onEnter(saveSize)} />
        </Field>
        <Field label={t('接口格式')}>
          <output>{protocolName(connection.protocol)}</output>
        </Field>
      </div>
      <div className="set-field">
        <span className="set-label">{t('默认思考强度')}</span>
        {levels.fixed !== undefined ? (
          <output>{t(FIXED[levels.fixed].note)}</output>
        ) : (
          <>
            {/* What the catalogue does not know has no usual level: the service's own is one of the choices. */}
            {connection.levels !== undefined ? null : (
              <span className="set-aside">
                <button type="button" className="depth-follow" aria-pressed={levels.now === undefined} onClick={() => think(levels.now === undefined ? 'medium' : undefined)}>
                  {levels.now === undefined ? <Icon name="check" /> : null}
                  {t('由服务决定')}
                </button>
              </span>
            )}
            <Depth label={t('默认思考强度')} stops={levels.offered.map((level) => t(LEVEL_NAMES[level]))} value={levels.now === undefined ? undefined : levels.offered.indexOf(levels.now)} none={levels.offered[0] === 'off'} onChange={(at) => think(levels.offered[at])} />
          </>
        )}
        {levels.fixed !== undefined ? null : connection.levels === undefined ? (
          <small>{t('模型目录中没有此模型：所选强度原样发送，由服务决定是否接受')}</small>
        ) : connection.like === undefined ? null : (
          <small>{t('模型目录中没有此名称，按「{like}」的强度提供', { like: connection.like })}</small>
        )}
      </div>
      <div className="set-field turned">
        <span className="set-label">{t('发送图片')}</span>
        <Switch label={t('发送图片')} on={connection.sees !== false} onChange={(on) => void change({ put: name, settings: { ...settingsOf(connection), pictures: on } })} />
        <small>{connection.sees === false ? t('图片不发送，以文件名和路径代替') : t('对话中的图片随请求发送给模型')}</small>
      </div>
      {wrong?.field === 'all' ? <p className="set-problem">{wrong.why}</p> : null}
      <div className="conn-acts">
        {only ? null : (
          <>
            <button type="button" className="btn quiet small" disabled={place === 0} onClick={() => move(-1)}>
              <Icon name="up" />
              {t('上移')}
            </button>
            <button type="button" className="btn quiet small" disabled={place === names.length - 1} onClick={() => move(1)}>
              <Icon name="down" />
              {t('下移')}
            </button>
          </>
        )}
        <span className="spacer" />
        <button type="button" className="btn quiet small danger" onClick={() => void removeConnection(name)}>
          {t('移除')}
        </button>
      </div>
    </div>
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
async function removeConnection(name: string): Promise<void> {
  const { models, default: usual } = getState().settings ?? {};
  const was = models?.[name];
  if (!(await change({ remove: name }))) return;
  const now = getState().settings;
  taken.set({ name, key: was?.hasKey === true && was.keyWith === undefined, usual: usual === name && now !== undefined && now.problem === undefined ? now.default : undefined });
}

/** What starts new sessions. */
const makeDefault = (name: string): void => void change({ default: name });

function Line({ name, connection, isDefault, inBackground, standsIn, open, onOpen, only }: { readonly name: string; readonly connection: Connection; readonly isDefault: boolean; readonly inBackground: boolean; readonly standsIn: boolean; readonly open: 'key' | 'all' | undefined; readonly onOpen: (at: 'key' | 'all' | undefined) => void; readonly only: boolean }) {
  const tried = tries.use((now) => now.of[name]);
  const added = tries.use((now) => now.added?.includes(name) === true);
  // One that answered without a key needs none.
  const missing = lacksKey(connection) && !(typeof tried === 'object' && tried.answered);
  const failed = tried !== undefined && tried !== 'busy' && !tried.answered ? tried : undefined;
  const toggle = (): void => onOpen(open === undefined ? 'all' : undefined);
  return (
    <li className={`conn${open === undefined ? '' : ' open'}${added ? ' pointed' : ''}`} data-connection={name}>
      <div className="conn-head">
        <button type="button" className="conn-name" aria-expanded={open !== undefined} title={t('{name} 的设置', { name })} onClick={toggle}>
          <span className="conn-title">
            <b className="ell">{name}</b>
            {isDefault ? <span className="kind">{t('默认|model')}</span> : null}
            {inBackground ? <span className="kind">{t('后台|model')}</span> : null}
            {standsIn ? <span className="kind">{t('备用|model')}</span> : null}
          </span>
          {failed !== undefined ? (
            <small className="bad ell" role="alert">
              <i className="dot bad" />
              {faultOf(failed)}
            </small>
          ) : (
            <small className="conn-facts">
              <span className="ell">{aboutModel(name, connection).join(' · ')}</span>
              {missing || keyOf(connection) !== undefined ? <span> · {missing ? t('未设置密钥') : keyOf(connection)}</span> : null}
            </small>
          )}
        </button>
        {tried === 'busy' ? <Stands how="busy">{t('正在测试')}</Stands> : tried?.answered === true ? (
          <span className="conn-state">
            <i className="dot ok" />
            {t('连接正常 · {seconds}', { seconds: seconds(tried.firstMs ?? tried.ms) })}
          </span>
        ) : null}
        {(missing || (failed !== undefined && fieldOf(failed.why) !== undefined)) && open === undefined ? (
          <button type="button" className="btn quiet small" onClick={() => onOpen(missing || fieldOf(failed!.why) === 'key' ? 'key' : 'all')}>
            {missing ? t('设置密钥') : fieldOf(failed!.why) === 'key' ? t('更换密钥') : t('修改')}
          </button>
        ) : isDefault || missing || failed !== undefined ? null : (
          <button type="button" className="btn quiet small" onClick={() => makeDefault(name)}>
            {t('设为默认')}
          </button>
        )}
        <button type="button" className="btn quiet small" disabled={tried === 'busy'} onClick={() => void tryConnection(name, connection)}>
          {t('测试')}
        </button>
      </div>
      {open === undefined ? null : <Details name={name} connection={connection} only={only} toKey={open === 'key'} />}
    </li>
  );
}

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

export function Models() {
  const settings = useStore((state) => state.settings);
  const { added, first } = tries.use((now) => now);
  const { name: gone, key: goneKey, usual: goneUsual } = taken.use((now) => now);
  const [open, setOpen] = useState<{ readonly name: string; readonly at: 'key' | 'all' } | undefined>();
  // Within a service, or looking on this computer: that form alone, the connections out of the way until it is left.
  const [alone, setAlone] = useState(false);
  const box = usePointed<HTMLDivElement>('connections');
  const asked = nav.use((now) => now.row === 'connect');
  /** One more is being added: the services to choose from are there. */
  const [adding, setAdding] = useState(asked);
  useEffect(() => {
    if (asked) setAdding(true);
  }, [asked]);
  const page = useRef<HTMLDivElement>(null);
  const from = useRef(0);
  // The one just added is pointed out once, then a connection like the others.
  useEffect(() => {
    if (added === undefined) return;
    setAdding(false);
    const timer = window.setTimeout(() => tries.set({ added: undefined }), 1600);
    return () => window.clearTimeout(timer);
  }, [added]);
  if (settings === undefined) return <p className="set-hint late">{t('加载中…')}</p>;
  const models = Object.entries(settings.models);
  const none = models.length === 0;
  const { defaultModel: Usual, usualThinking: Depth, backgroundModel: Small, fallbackModel: Spare } = modelControls;
  /** Going into a form begins at its top; coming back, the list is where it was left. */
  const enter = (into: boolean, kept = false): void => {
    const scroller = page.current?.closest('.sectioned-page');
    if (scroller == null) return;
    if (into && !alone) from.current = scroller.scrollTop;
    setAlone(into);
    requestAnimationFrame(() => (scroller.scrollTop = into || kept ? 0 : from.current));
  };
  return (
    <div className="set-stack" ref={page}>
      <Refused />
      {gone === undefined || alone ? null : <Gone name={gone} withKey={goneKey === true} usual={goneUsual} />}
      {none || alone ? null : (
        <div ref={box} data-row="connections">
          <Part
            name={t('已接入的模型')}
            count={models.length}
            side={
              <button type="button" className={adding ? 'btn quiet small' : 'btn primary small'} data-act="add-model" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                {adding ? null : <Icon name="plus" />}
                {adding ? t('取消添加') : t('添加模型')}
              </button>
            }
          >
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
            <ul className="conns">
              {models.map(([name, connection]) => (
                <Line key={name} name={name} connection={connection} isDefault={settings.default === name} inBackground={settings.background === name} standsIn={settings.fallback === name} open={open?.name === name ? open.at : undefined} onOpen={(at) => setOpen(at === undefined ? undefined : { name, at })} only={models.length === 1} />
              ))}
            </ul>
          </Part>
        </div>
      )}
      {none || alone || adding ? null : (
        <Part name={t('用途')}>
          {models.length < 2 ? null : <Usual />}
          <Depth />
          {models.length < 2 ? null : <Small />}
          {models.length < 2 ? null : <Spare />}
        </Part>
      )}
      {none || adding ? <Connect first={none} asked={asked} onAlone={enter} /> : null}
    </div>
  );
}

function Refused() {
  const why = refused.use((now) => now.why);
  if (why === undefined) return null;
  return (
    <p className="set-problem" role="alert">
      <Icon name="warn" />
      <span>{t('未能更改：{why}', { why })}</span>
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
