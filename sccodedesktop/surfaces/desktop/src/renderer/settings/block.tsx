/**
 * One model service in the settings: its name, its key and how it stands, once for all of it; under them its models,
 * each a line that opens to what is set for that model.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cleanKey } from '@sccode/session/keys';
import type { Thinking } from '@sccode/session/protocol';

import { Switch } from '../controls.tsx';
import { Depth } from '../depth.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { FIXED, LEVEL_NAMES, levelsFor } from '../levels.ts';
import { seconds } from '../meters.ts';
import { causeOf } from '../problems.ts';
import { getState, useStore } from '../store.ts';
import { rowsOf, saidOf, sizeIn, standOf, toTry, type Block, type Connection, type Stand } from './blocks.ts';
import { change, changeConnections, KeyPage, lacksKey, makeDefault, removeConnection, settingsOf, tries, Trouble, tryConnection } from './models.tsx';
import { Field, Stands } from './parts.tsx';
import { Manage, PlanAgain, PlanSaid, SignOut, plan } from './plan.tsx';
import { addressOf, keyFault } from './services.ts';
import { faultOf, fieldOf, troubleOf } from './trouble.ts';
import { factsIn, isLocal, protocolName, titleIn, whereOf } from './whose.ts';

/** What the models are used for besides being chosen by hand. */
export interface Uses {
  readonly usual: string;
  readonly background?: string | undefined;
  readonly fallback?: string | undefined;
}
const usesOf = (name: string, uses: Uses): string[] => [...(uses.usual === name ? [t('新会话|model')] : []), ...(uses.background === name ? [t('辅助|model')] : []), ...(uses.fallback === name ? [t('备用|model')] : [])];

/** Asks through some of these how their service stands. What the others answered before no longer counts: `anew`. */
function askAgain(names: readonly string[], uses: Uses, anew = false): void {
  const { of } = tries.get();
  const asked = toTry(names, of, [uses.usual, uses.background ?? '', uses.fallback ?? '']);
  if (anew) tries.set({ of: Object.fromEntries(Object.entries(of).filter(([name]) => !names.includes(name))) });
  const models = getState().settings?.models ?? {};
  for (const name of asked) if (models[name] !== undefined) void tryConnection(name, models[name]);
}

const onEnter = (what: () => void) => (event: KeyboardEvent): void => {
  if (event.key === 'Enter' && !event.nativeEvent.isComposing) what();
};

/** A new key for all of a service's models, or its first; `also`: models of other services that go by the same one. */
function NewKey({ names, connection, uses, onDone }: { readonly names: readonly string[]; readonly connection: Connection; readonly uses: Uses; readonly onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState('');
  const [wrong, setWrong] = useState<string | undefined>();
  useEffect(() => input.current?.focus(), []);
  const also = (connection.keyWith ?? []).filter((name) => !names.includes(name));
  const save = async (): Promise<void> => {
    if (cleanKey(key) === '') return;
    const fault = keyFault(key);
    if (fault !== undefined) return setWrong(fault === 'spaces' ? t('密钥中间有空格或换行，需重新复制') : t('内容中有不属于密钥的字符，应只复制密钥本身'));
    const [first, ...others] = names;
    const models = getState().settings?.models ?? {};
    let why = await changeConnections({ put: first!, settings: settingsOf(models[first!] ?? connection), key });
    // Replaced, it is replaced for all that went by the old one; where there was none, each is given it.
    if (!connection.hasKey) for (const name of others) if (why === undefined && models[name] !== undefined) why = await changeConnections({ put: name, settings: settingsOf(models[name]), keyFrom: first! });
    if (why !== undefined) return setWrong(causeOf(why));
    onDone();
    askAgain([...names, ...also], uses, true);
  };
  return (
    <Field
      label={connection.hasKey ? t('新的密钥') : t('密钥')}
      aside={isLocal(connection.baseUrl) ? undefined : <KeyPage to={connection} />}
      wrong={wrong}
      hint={also.length === 0 ? t('只保存在本机，保存后只显示最后 4 位') : t('与 {names} 共用，更换后一起生效', { names: also.join(t('、')) })}
      side={
        <button type="button" className="btn primary" disabled={cleanKey(key) === ''} onClick={() => void save()}>
          {connection.hasKey ? t('更换') : t('保存')}
        </button>
      }
    >
      <input ref={input} type="password" autoComplete="off" value={key} placeholder={isLocal(connection.baseUrl) ? t('本机服务通常不需要密钥') : t('粘贴密钥')} onChange={(event) => (setKey(event.target.value), setWrong(undefined))} onKeyDown={onEnter(() => void save())} />
    </Field>
  );
}

/** Another address for all of a service's models that are at this one. */
function NewAddress({ names, connection, uses, onDone }: { readonly names: readonly string[]; readonly connection: Connection; readonly uses: Uses; readonly onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState(connection.baseUrl ?? '');
  const [wrong, setWrong] = useState<string | undefined>();
  useEffect(() => input.current?.select(), []);
  const save = async (): Promise<void> => {
    const next = addressOf(address);
    if (next === undefined) return setWrong(t('网址无效，例如 https://api.example.com/v1'));
    const models = getState().settings?.models ?? {};
    for (const name of names) {
      const its = models[name];
      if (its === undefined || its.baseUrl !== connection.baseUrl) continue;
      const why = await changeConnections({ put: name, settings: { ...settingsOf(its), baseUrl: next } });
      if (why !== undefined) return setWrong(causeOf(why));
    }
    onDone();
    askAgain(names, uses, true);
  };
  return (
    <Field
      label={t('服务地址')}
      wrong={wrong}
      side={
        <button type="button" className="btn primary" disabled={address.trim() === '' || address.trim() === (connection.baseUrl ?? '')} onClick={() => void save()}>
          {t('保存')}
        </button>
      }
    >
      <input ref={input} value={address} spellCheck={false} autoFocus placeholder={t('接口的官方地址')} onChange={(event) => (setAddress(event.target.value), setWrong(undefined))} onKeyDown={onEnter(() => void save())} />
    </Field>
  );
}

/** One line for a service: which key, and how it answered. Why it did not is said here, for all of its models. */
function HowItStands({ stand, keySaid, connection }: { readonly stand: Stand | undefined; readonly keySaid: string | undefined; /** The one that was asked, else its first. */ readonly connection: Connection }) {
  const [told, setTold] = useState(false);
  const detail = stand?.how === 'bad' ? stand.failed.detail : '';
  return (
    <div className="service-stands">
      {keySaid === undefined ? null : <span>{keySaid}</span>}
      {stand === undefined ? null : stand.how === 'busy' ? (
        <Stands how="busy">{t('正在测试')}</Stands>
      ) : stand.how === 'ok' ? (
        <span role="status" className="is-ok">
          <i className="dot ok" />
          {t('连接正常 · {seconds}', { seconds: seconds(stand.tried.firstMs ?? stand.tried.ms) })}
        </span>
      ) : (
        <span role="alert" className="is-bad">
          <i className="dot bad" />
          {troubleOf(stand.failed, connection.baseUrl, connection.model, undefined, connection.plan !== undefined)}
        </span>
      )}
      {detail === '' ? null : (
        <button type="button" className="link" aria-expanded={told} onClick={() => setTold(!told)}>
          {t('服务返回的内容')}
          <Icon name="down" />
        </button>
      )}
      {detail === '' || !told ? null : <code>{detail}</code>}
    </div>
  );
}

/** A model opened: what is set for it; each holds as soon as it is entered. */
function Details({ name, connection, uses, said, onKey, only }: { readonly name: string; readonly connection: Connection; readonly uses: Uses; /** Why it failed, unless its service says so. */ readonly said: ReturnType<typeof saidOf>; /** To the field for its service's key, where nothing else leads to it. */ readonly onKey: (() => void) | undefined; /** The only one of its service: its test is the service's. */ readonly only: boolean }) {
  const [address, setAddress] = useState(connection.baseUrl ?? '');
  const [size, setSize] = useState(connection.window === undefined ? '' : String(connection.window));
  // Kept, or changed from elsewhere: as it is now. What is typed in the other fields stays.
  useEffect(() => setAddress(connection.baseUrl ?? ''), [connection.baseUrl]);
  useEffect(() => setSize(connection.window === undefined ? '' : String(connection.window)), [connection.window]);
  const [wrong, setWrong] = useState<{ readonly field: 'address' | 'window' | 'all'; readonly why: string } | undefined>();
  const names = Object.keys(useStore((state) => state.settings?.models) ?? {});
  const place = names.indexOf(name);
  const tried = tries.use((now) => now.of[name]);
  const saveAddress = async (): Promise<void> => {
    if (address.trim() === (connection.baseUrl ?? '')) return;
    const next = addressOf(address);
    if (next === undefined) return setWrong({ field: 'address', why: t('网址无效，例如 https://api.example.com/v1') });
    setAddress(next);
    const changed = { ...connection, baseUrl: next };
    const why = await changeConnections({ put: name, settings: settingsOf(changed) });
    setWrong(why === undefined ? undefined : { field: 'all', why });
    if (why === undefined) await tryConnection(name, changed);
  };
  const saveSize = (): void => {
    const typed = sizeIn(size, connection.window);
    if (typed === undefined) return;
    if (typed === 'wrong') return setWrong({ field: 'window', why: t('填写 token 数，例如 200000 或 200k') });
    const next = typed.size;
    setSize(next === undefined ? '' : String(next));
    const { window: _window, ...rest } = connection;
    void changeConnections({ put: name, settings: { ...settingsOf(rest as Connection), ...(next === undefined ? {} : { window: next }) } }).then((why) => setWrong(why === undefined ? undefined : { field: 'all', why }));
  };
  /** The keys stay on the button pressed, though its row is put elsewhere; at either end they go to the other one. */
  const move = (step: number, pressed: HTMLButtonElement): void => {
    const order = names.filter((one) => one !== name);
    order.splice(place + step, 0, name);
    void change({ order }).then(() =>
      requestAnimationFrame(() => {
        if (document.activeElement !== pressed && document.activeElement !== document.body) return;
        (pressed.disabled ? pressed.parentElement?.querySelector<HTMLElement>('button:enabled') : pressed)?.focus();
      }),
    );
  };
  const levels = levelsFor(connection, undefined);
  /** Undefined: none of its own, the service decides. */
  const think = (level: Thinking | undefined): void => {
    const { thinking: _thinking, ...rest } = connection;
    void change({ put: name, settings: { ...settingsOf(rest as Connection), ...(level === undefined ? {} : { thinking: level }) } });
  };
  return (
    <div className="conn-more">
      {said === undefined ? null : <Trouble failed={said} baseUrl={connection.baseUrl} model={connection.model} ofPlan={connection.plan !== undefined} />}
      <p className="conn-is">
        <span>
          {t('服务中的名称')}
          <b>{connection.model}</b>
        </span>
        <span>
          {t('接口格式')}
          <b>{protocolName(connection.protocol)}</b>
        </span>
      </p>
      <div className="conn-two">
        {connection.plan !== undefined ? null : <Field label={t('服务地址')} wrong={wrong?.field === 'address' ? wrong.why : undefined}>
          <input value={address} spellCheck={false} placeholder={t('接口的官方地址')} onChange={(event) => (setAddress(event.target.value), setWrong(undefined))} onBlur={() => void saveAddress()} onKeyDown={onEnter(() => void saveAddress())} />
        </Field>}
        <Field label={t('上下文大小')} wrong={wrong?.field === 'window' ? wrong.why : undefined}>
          <input inputMode="numeric" value={size} placeholder={t('未知，按 128000 计')} onChange={(event) => (setSize(event.target.value), setWrong(undefined))} onBlur={saveSize} onKeyDown={onEnter(saveSize)} />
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
                  {t('由模型服务决定')}
                </button>
              </span>
            )}
            <Depth label={t('默认思考强度')} stops={levels.offered.map((level) => t(LEVEL_NAMES[level]))} value={levels.now === undefined ? undefined : levels.offered.indexOf(levels.now)} none={levels.offered[0] === 'off'} onChange={(at) => think(levels.offered[at])} />
          </>
        )}
        {levels.fixed !== undefined ? null : connection.levels === undefined ? (
          <small>{t('没有此模型的资料：按所选强度发送，模型服务可能不接受')}</small>
        ) : connection.like === undefined ? null : (
          <small>{t('没有此模型的资料，可选强度与「{like}」相同', { like: connection.like })}</small>
        )}
      </div>
      <div className="set-field turned">
        <span className="set-label">{t('发送图片')}</span>
        <Switch label={t('发送图片')} on={connection.sees !== false} onChange={(on) => void change({ put: name, settings: { ...settingsOf(connection), pictures: on } })} />
        <small>{connection.sees === false ? t('图片不发送，以文件名和路径代替') : t('对话中的图片随请求发送给模型')}</small>
      </div>
      {names.length < 2 ? null : (
        <div className="set-field turned">
          <span className="set-label">{t('菜单中的位置')}</span>
          <span className="conn-order">
            <button type="button" className="icon" aria-label={t('上移')} title={t('上移')} disabled={place === 0} onClick={(event) => move(-1, event.currentTarget)}>
              <Icon name="up" />
            </button>
            <button type="button" className="icon" aria-label={t('下移')} title={t('下移')} disabled={place === names.length - 1} onClick={(event) => move(1, event.currentTarget)}>
              <Icon name="down" />
            </button>
          </span>
          <small>{t('第 {n} 个，共 {all} 个', { n: place + 1, all: names.length })}</small>
        </div>
      )}
      {wrong?.field === 'all' ? <p className="set-problem">{causeOf(wrong.why)}</p> : null}
      <div className="conn-acts">
        {only ? null : (
          <button type="button" className="btn quiet small" disabled={tried === 'busy'} onClick={() => void tryConnection(name, connection)}>
            {t('测试')}
          </button>
        )}
        {uses.usual === name ? null : (
          <button type="button" className="btn quiet small" onClick={() => makeDefault(name)}>
            {t('用于新会话|act')}
          </button>
        )}
        {onKey === undefined ? null : (
          <button type="button" className="btn quiet small" onClick={onKey}>
            {t('设置密钥')}
          </button>
        )}
        {only ? null : tried === 'busy' ? (
          <Stands how="busy">{t('正在测试')}</Stands>
        ) : tried?.answered === true ? (
          <span className="conn-state" role="status">
            <i className="dot ok" />
            {t('连接正常 · {seconds}', { seconds: seconds(tried.firstMs ?? tried.ms) })}
          </span>
        ) : null}
        <span className="spacer" />
        <button type="button" className="btn quiet small danger" onClick={() => void removeConnection(name)}>
          {t('移除')}
        </button>
      </div>
    </div>
  );
}

/** One of a service's models: its name whole, what it is known to do, what it is used for. */
function Line({ name, connection, uses, stand, open, onOpen, onKey, only }: { readonly name: string; readonly connection: Connection; readonly uses: Uses; readonly stand: Stand | undefined; readonly open: boolean; readonly onOpen: (name: string | undefined) => void; readonly onKey: (() => void) | undefined; readonly only: boolean }) {
  const said = saidOf(tries.use((now) => now.of[name]), stand);
  const added = tries.use((now) => now.added?.includes(name) === true);
  const its = usesOf(name, uses).join(' · ');
  const facts = factsIn(connection).join(' · ');
  const title = titleIn(name, connection, useStore((state) => state.settings?.models));
  return (
    <li className={`conn${open ? ' open' : ''}${added ? ' pointed' : ''}`} data-connection={name}>
      <button type="button" className="conn-line" aria-expanded={open} title={t('{name} 的设置', { name })} onClick={() => onOpen(open ? undefined : name)}>
        <span className="conn-name">{title}</span>
        {said !== undefined ? (
          <span className="conn-facts is-bad" role="alert">
            <i className="dot bad" />
            {faultOf(said, connection.plan !== undefined)}
          </span>
        ) : (
          <span className="conn-facts ell">{facts}</span>
        )}
        <span className="conn-uses">{its}</span>
        <Icon name="right" />
      </button>
      {open ? <Details name={name} connection={connection} uses={uses} said={said} onKey={onKey} only={only} /> : null}
    </li>
  );
}

/** `blocks`: how many services there are; `open`: the model that is, in this one or another. */
export function ServiceBlock({ block, blocks, models, uses, open, onOpen }: { readonly block: Block; readonly blocks: number; readonly models: Readonly<Record<string, Connection>>; readonly uses: Uses; readonly open: string | undefined; readonly onOpen: (name: string | undefined) => void }) {
  const id = useId();
  const { of, added } = tries.use((now) => now);
  const [editing, setEditing] = useState<'key' | 'address' | undefined>();
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const { names } = block;
  const stand = standOf(names, of);
  const asked = (stand?.how === 'bad' ? stand.name : undefined) ?? names[0]!;
  const connection = models[asked]!;
  const local = isLocal(connection.baseUrl);
  // One that answered without a key needs none.
  const missing = lacksKey(connection) && stand?.how !== 'ok';
  const remedy = stand?.how === 'bad' ? fieldOf(stand.failed.why) : undefined;
  const matter = new Set([uses.usual, uses.background, uses.fallback, open, ...(added ?? []), ...names.filter((name) => saidOf(of[name], stand) !== undefined)].filter((name) => name !== undefined));
  const shown = all ? names : rowsOf(names, matter, blocks);
  const signed = connection.plan !== undefined;
  // Signed in anew: what failed before that says nothing any more.
  const state = plan.use((now) => now.view?.state);
  const was = useRef(state);
  useEffect(() => {
    if (signed && state === 'in' && was.current !== undefined && was.current !== 'in') tries.set(({ of: all, ...rest }) => ({ ...rest, of: Object.fromEntries(Object.entries(all).filter(([name]) => !names.includes(name))) }));
    was.current = state;
  }, [state]);
  const edit = (what: 'key' | 'address'): void => setEditing(editing === what ? undefined : what);
  const more = (): void => {
    const first = names.find((name) => !shown.includes(name));
    setAll(true);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-connection="${CSS.escape(first ?? '')}"] > button`)?.focus());
  };
  const editor = (what: 'key' | 'address', name: string): ReactNode => (
    <button type="button" className="btn quiet small" data-act={`edit-${what}`} aria-expanded={editing === what} onClick={() => edit(what)}>
      {name}
    </button>
  );
  const done = (): void => setEditing(undefined);
  return (
    <section
      className="part service-of"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || editing === undefined || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        event.preventDefault();
        event.currentTarget.querySelector<HTMLElement>(`[data-act="edit-${editing}"]`)?.focus();
        done();
      }}
    >
      <header className="part-head">
        <h4 id={id}>
          {whereOf(models[names[0]!]!)}
          {names.length === 1 ? null : <span className="num">{names.length}</span>}
        </h4>
        <div className="service-acts">
          {signed ? (
            <>
              <Manage />
              <SignOut />
            </>
          ) : null}
          {signed ? null : remedy === 'address' ? editor('address', t('修改地址')) : null}
          {signed ? null : connection.hasKey ? editor('key', t('更换密钥')) : missing || remedy === 'key' ? editor('key', t('设置密钥')) : null}
          <button type="button" className="btn quiet small" data-act="try" disabled={stand?.how === 'busy'} onClick={() => askAgain(names, uses)}>
            {t('测试')}
          </button>
        </div>
        {signed && stand?.how !== 'busy' && stand?.how !== 'bad' ? <PlanSaid /> : <HowItStands stand={stand} connection={connection} keySaid={connection.hasKey ? t('密钥 {mask}', { mask: block.mask ?? '····' }) : missing && !local ? t('未设置密钥') : t('不需要密钥|line')} />}
      </header>
      {signed ? <PlanAgain /> : null}
      {editing === 'key' ? <NewKey names={names} connection={connection} uses={uses} onDone={done} /> : editing === 'address' ? <NewAddress names={names} connection={connection} uses={uses} onDone={done} /> : null}
      <ul className="part-body conns" ref={list}>
        {shown.map((name) => (
          <Line key={name} name={name} connection={models[name]!} uses={uses} stand={stand} open={open === name} onOpen={onOpen} onKey={signed || connection.hasKey || missing || remedy === 'key' ? undefined : () => setEditing('key')} only={names.length === 1} />
        ))}
        {shown.length === names.length ? null : (
          <li>
            <button type="button" className="conn-rest" onClick={more}>
              {t('显示全部 {n} 个', { n: names.length })}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
