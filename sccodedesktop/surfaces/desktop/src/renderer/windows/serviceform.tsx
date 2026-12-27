/**
 * One outside service as the person writes it: a command or an address, with what it is given; tried before it is
 * kept, if they like. Or a text copied from a page, read into the services it holds. A key already kept is never shown:
 * its field is empty, and left empty it stays as it is.
 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import type { ServiceEdit, ServicesRead, ServiceTested, ServiceView } from '@sccode/session/protocol';

import { failure } from '../client.ts';
import { Segmented, Switch } from '../controls.tsx';
import { extending, pasteServices, saveService, tryService } from '../extending.ts';
import { refusedWords, settingsWords, whyWords } from '../extendwords.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { seconds } from '../meters.ts';
import { causeOf } from '../problems.ts';
import { keyNote, useShutIn } from '../shutin.ts';
import { actions } from '../store.ts';
import { Tick } from '../tick.tsx';
import { Head, Tile, Want } from './extendparts.tsx';
import { Tools } from './services.tsx';

type How = 'form' | 'paste';

/** One more server: connected by the agent, or written down here. What was written stays while the other way is looked at. */
export function AddService({ shown, onDone }: { readonly shown: boolean; readonly onDone: () => void }) {
  const confined = extending.use((now) => now.services?.confined === true);
  const [how, setHow] = useState<How>('form');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown) box.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [shown]);
  return (
    <>
      <Head tile={<Tile icon="plus" />} name={t('添加 MCP 服务')} words={t('MCP 服务为 Agent 接入其他工具和数据')} />
      <div className="ext-page ext-add" ref={box}>
        <section>
          <h4>{t('由 sccode 接入')}</h4>
          <Want part="services" label={t('工具名称或文档链接')} />
          <p className="quiet">{t('在新会话中查找、安装并测试，操作按权限设置请求批准。')}</p>
        </section>
        <section>
          <div className="ext-bar">
            <h4>{t('手动添加|mcp')}</h4>
            <Segmented
              label={t('添加方式')}
              options={[
                { value: 'form', name: t('填写') },
                { value: 'paste', name: t('粘贴 JSON') },
              ]}
              value={how}
              onChange={setHow}
            />
          </div>
          <div hidden={how !== 'form'}>
            <ServiceForm confined={confined} onSave={(name, edit) => saveService(name, edit, true)} onDone={onDone} />
          </div>
          <div hidden={how !== 'paste'}>
            <Paste onDone={onDone} />
          </div>
        </section>
      </div>
    </>
  );
}

interface KeyField {
  readonly id: number;
  readonly name: string;
  readonly value: string;
  /** One already kept: its name stays, its value is not shown. */
  readonly kept?: true;
  readonly reads?: string;
}

interface FormProps {
  /** The one being changed; none: a new one. */
  readonly service?: ServiceView;
  readonly confined: boolean;
  /** Why it was not kept, in words. */
  readonly onSave: (name: string, edit: ServiceEdit) => Promise<string | undefined>;
  readonly onDone: () => void;
}

export function ServiceForm({ service, confined, onSave, onDone }: FormProps) {
  const [name, setName] = useState(service?.name ?? '');
  // A new one's command stands in one line with its arguments, as pages give it; the host takes it apart.
  const [first, setFirst] = useState(service?.address?.url ?? service?.command?.command ?? '');
  const remote = service === undefined ? /^\s*https?:\/\//i.test(first) : service.address !== undefined;
  const [args, setArgs] = useState(service?.command?.args ?? '');
  const [cwd, setCwd] = useState(service?.command?.cwd ?? '');
  const [unconfined, setUnconfined] = useState(service?.command?.unconfined === true);
  const [keys, setKeys] = useState<readonly KeyField[]>(() => (service?.keys ?? []).map((key, id) => ({ id, name: key.name, value: '', kept: true, ...(key.reads === undefined ? {} : { reads: key.reads }) })));
  const [gone, setGone] = useState<readonly string[]>([]);
  const [client, setClient] = useState({ id: service?.address?.client ?? '', secret: '', scope: service?.address?.scope ?? '' });
  const [events, setEvents] = useState(service?.address?.events === true);
  const [more, setMore] = useState(service !== undefined && (cwd !== '' || unconfined || client.id !== '' || client.scope !== '' || events));
  const [busy, setBusy] = useState<'test' | 'save' | undefined>();
  const [said, setSaid] = useState<ServiceTested | string | undefined>();
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // What was tried is no longer what is written.
  const changing = <T,>(set: (value: T) => void): ((value: T) => void) => (value) => {
    set(value);
    setSaid(undefined);
  };

  const edit = (): ServiceEdit => {
    const given: Record<string, string | null> = Object.fromEntries(gone.map((key) => [key, null]));
    for (const key of keys) if (key.name.trim() !== '' && !(key.kept === true && key.value === '')) given[key.name.trim()] = key.value;
    if (!remote) return { command: first, args, cwd, unconfined, env: given };
    const { id, secret, scope } = client;
    return { url: first, events, headers: given, ...(id.trim() === '' && scope.trim() === '' ? {} : { client: { id, scope, ...(secret === '' ? {} : { secret }) } }) };
  };
  const what = service?.name ?? name.trim();
  const test = async (): Promise<void> => {
    if (busy === 'test') return void actions.ask({ kind: 'service-stop', name: what });
    setBusy('test');
    setSaid(undefined);
    const came = await tryService(what, edit());
    if (!live.current) return;
    setBusy(undefined);
    setSaid(came);
  };
  const save = async (): Promise<void> => {
    setBusy('save');
    const why = await onSave(what, edit());
    if (why === undefined) return onDone();
    if (!live.current) return;
    setBusy(undefined);
    setSaid(why);
  };
  const empty = first.trim() === '' || (service === undefined && name.trim() === '');
  const set = (id: number, change: Partial<KeyField>): void => changing(setKeys)(keys.map((key) => (key.id === id ? { ...key, ...change } : key)));

  return (
    <form
      className="ext-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty && busy === undefined) void save();
      }}
    >
      <div className={`form-grid${service !== undefined && remote ? '' : ' two'}`}>
        {service === undefined ? (
          <label className="field">
            {t('名称')}
            <input name="name" value={name} spellCheck={false} placeholder={t('例如：tracker')} onChange={(event) => changing(setName)(event.target.value)} />
          </label>
        ) : null}
        <label className="field">
          {service === undefined ? t('命令或地址') : remote ? t('地址') : t('命令')}
          <input name="first" className="mono" value={first} spellCheck={false} placeholder={service === undefined ? t('npx -y example-server 或 https://') : remote ? 'https://' : 'npx'} onChange={(event) => changing(setFirst)(event.target.value)} />
        </label>
        {remote || service === undefined ? null : (
          <label className="field">
            {t('参数')}
            <input name="args" className="mono" value={args} spellCheck={false} placeholder="-y example-server" onChange={(event) => changing(setArgs)(event.target.value)} />
          </label>
        )}
      </div>
      {keys.length === 0 ? null : (
        <div className="keys-in">
          <span className="field-name">{remote ? t('请求头') : t('环境变量')}</span>
          {keys.map((key) => (
            <div className="key-in" key={key.id}>
              <input className="mono" aria-label={t('名称')} value={key.name} readOnly={key.kept === true} spellCheck={false} placeholder={remote ? 'Authorization' : 'API_TOKEN'} onChange={(event) => set(key.id, { name: event.target.value })} />
              <input
                className="mono"
                type="password"
                autoComplete="off"
                aria-label={t('{name} 的值', { name: key.name })}
                value={key.value}
                placeholder={key.reads ?? (key.kept === true ? t('已保存，留空则不变') : remote ? 'Bearer …' : '')}
                onChange={(event) => set(key.id, { value: event.target.value })}
              />
              <button
                type="button"
                className="icon"
                aria-label={t('移除 {name}', { name: key.name })}
                title={t('移除')}
                onClick={() => {
                  if (key.kept === true) setGone([...gone, key.name]);
                  changing(setKeys)(keys.filter((one) => one.id !== key.id));
                }}
              >
                <Icon name="x" />
              </button>
            </div>
          ))}
          <KeyNote />
        </div>
      )}
      {remote ? null : more ? (
        <Toggle name={t('不在沙箱中运行')} note={confined ? t('开启后，服务的进程可写入项目以外的位置。') : t('本机没有沙箱，所有服务都不受限制。')} on={unconfined} onChange={changing(setUnconfined)} />
      ) : confined ? null : (
        <p className="quiet">{t('本机没有沙箱，所有服务都不受限制。')}</p>
      )}
      {!more ? null : remote ? (
        <>
          <div className="form-grid three">
            <label className="field">
              {t('客户端 ID')}
              <input className="mono" value={client.id} spellCheck={false} onChange={(event) => changing(setClient)({ ...client, id: event.target.value })} />
            </label>
            <label className="field">
              {t('客户端密钥')}
              <input className="mono" type="password" autoComplete="off" value={client.secret} placeholder={service?.address?.client === undefined ? '' : t('已保存，留空则不变')} onChange={(event) => changing(setClient)({ ...client, secret: event.target.value })} />
            </label>
            <label className="field">
              {t('权限范围')}
              <input className="mono" value={client.scope} spellCheck={false} onChange={(event) => changing(setClient)({ ...client, scope: event.target.value })} />
            </label>
          </div>
          <Toggle name={t('使用旧的 SSE 接口')} note={t('旧接口的地址以 /sse 结尾。')} on={events} onChange={changing(setEvents)} />
        </>
      ) : (
        <label className="field">
          {t('工作目录（可选）')}
          <input className="mono" value={cwd} spellCheck={false} onChange={(event) => changing(setCwd)(event.target.value)} />
        </label>
      )}
      <Said said={said} testing={busy === 'test'} />
      <div className="row">
        <button type="button" className="btn plain small" onClick={() => changing(setKeys)([...keys, { id: Math.max(-1, ...keys.map((key) => key.id)) + 1, name: '', value: '' }])}>
          <Icon name="plus" />
          {remote ? t('请求头') : t('环境变量')}
        </button>
        {more ? null : (
          <button type="button" className="btn plain small" onClick={() => setMore(true)}>
            {t('更多选项')}
          </button>
        )}
        <span className="spacer" />
        {service === undefined ? null : (
          <button type="button" className="btn quiet small" disabled={busy === 'save'} onClick={onDone}>
            {t('取消')}
          </button>
        )}
        <button type="button" className="btn quiet small" data-act="try" disabled={empty || busy === 'save'} onClick={() => void test()}>
          {busy === 'test' ? t('停止') : t('测试连接')}
        </button>
        <button type="submit" className="btn primary small" data-act="save" disabled={empty || busy !== undefined}>
          {busy === 'save' ? t('正在保存…') : service === undefined ? t('添加并测试') : t('保存')}
        </button>
      </div>
    </form>
  );
}

const KeyNote = () => <p className="quiet">{keyNote(useShutIn())}</p>;

function Toggle({ name, note, on, onChange }: { readonly name: string; readonly note: string; readonly on: boolean; readonly onChange: (on: boolean) => void }) {
  return (
    <div className="setting toggle">
      <div className="setting-name">
        <span>{name}</span>
        <small>{note}</small>
      </div>
      <Switch label={name} on={on} onChange={onChange} />
    </div>
  );
}

/** What a try came to: its tools, or why not and what to do. */
function Said({ said, testing }: { readonly said: ServiceTested | string | undefined; readonly testing: boolean }) {
  const line = (children: ReactNode, bad: boolean): ReactNode => (
    <p className={`why${bad ? ' bad' : ''}`} role={bad ? 'alert' : 'status'}>
      {children}
    </p>
  );
  if (testing) {
    return line(
      <>
        <span className="spin" /> {t('正在连接…')}
      </>,
      false,
    );
  }
  if (said === undefined) return null;
  if (typeof said === 'string') return line(causeOf(said), true);
  if (said.why?.kind === 'sign-in') return line(t('已连接到服务，使用前需要登录。添加后在列表中登录。'), false);
  if (said.why !== undefined) return line(whyWords(said.why, 'failed'), true);
  return (
    <>
      {line(
        <>
          <i className="dot ok" />
          {t('连接成功 · {n} 个工具 · {seconds}', { n: said.tools.length, seconds: seconds(said.ms) })}
        </>,
        false,
      )}
      <Tools tools={said.tools} />
    </>
  );
}

/** A text copied from a page: what it holds is listed as it is typed, and the person chooses. */
function Paste({ onDone }: { readonly onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [read, setRead] = useState<ServicesRead | string | undefined>();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const latest = useRef('');
  const take = (next: string): void => {
    setText(next);
    latest.current = next;
    if (next.trim() === '') return setRead(undefined);
    void actions.ask({ kind: 'service-read', text: next }).then((answer) => {
      if (latest.current !== next) return;
      if (!('servicesRead' in answer)) return setRead('refused' in answer ? refusedWords(answer.refused) : failure(answer));
      setRead(answer.servicesRead);
      setChosen(answer.servicesRead.services.filter((one) => one.there === undefined).map((one) => one.name));
    });
  };
  const found = typeof read === 'object' ? read : undefined;
  const replacing = found?.services.some((one) => one.there === true && chosen.includes(one.name)) === true;
  const add = async (): Promise<void> => {
    setBusy(true);
    const why = await pasteServices(text, chosen, replacing);
    if (why === undefined) return onDone();
    setBusy(false);
    setRead(why);
  };
  const example = '{\n  "mcpServers": {\n    "tracker": { "command": "npx", "args": ["-y", "example-server"] }\n  }\n}';
  return (
    <div className="ext-form">
      <label className="field" htmlFor={id}>
        {t('服务说明中的 JSON 配置')}
        <textarea id={id} className="mono" rows={6} spellCheck={false} value={text} placeholder={example} onChange={(event) => take(event.target.value)} />
      </label>
      <KeyNote />
      {typeof read === 'string' ? (
        <p className="why bad" role="status">
          {causeOf(read)}
        </p>
      ) : null}
      {found === undefined ? null : (
        <ul className="picks">
          {found.services.map((one) => (
            <li key={one.name}>
              <Tick on={chosen.includes(one.name)} disabled={busy} onChange={(on) => setChosen(on ? [...chosen, one.name] : chosen.filter((name) => name !== one.name))}>
                <span>
                  {one.name}
                  {one.there === true ? <span className="kind">{t('替换现有')}</span> : null}
                </span>
                <span className="why">
                  {one.line}
                  {one.keys.length === 0 ? '' : ` · ${one.keys.map((key) => key.name).join(', ')}`}
                </span>
              </Tick>
            </li>
          ))}
          {Object.entries(found.problems).map(([name, problem]) => (
            <li key={name} className="why bad">
              {name}: {settingsWords(problem)}
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button type="button" className="btn primary small" data-act="save" disabled={busy || chosen.length === 0 || found === undefined} onClick={() => void add()}>
          {busy ? t('正在保存…') : chosen.length > 1 ? t('添加 {n} 个', { n: chosen.length }) : t('添加')}
        </button>
      </div>
    </div>
  );
}
