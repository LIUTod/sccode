/**
 * 添加模型: from the public catalogue, from what runs on this computer, or any compatible address. A service is chosen,
 * the key pasted (the newest model is chosen already, and the key is tried at once), and one button keeps it: a click, a
 * paste, a click. As many models at once as are wanted; a service already connected goes on with
 * the key it has, which is never seen here: the host is told which connection's it is.
 */

import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { cleanKey, type Reached } from '@sccode/session/keys';
import type { Response } from '@sccode/session/protocol';

import { Choose } from '../choose.tsx';
import { Segmented } from '../controls.tsx';
import { sentences, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { live } from '../live.ts';
import { seconds } from '../meters.ts';
import { causeOf } from '../problems.ts';
import { openPage } from '../saved.ts';
import { useShutIn } from '../shutin.ts';
import { actions, getState, useStore } from '../store.ts';
import { keyPageFor } from './keypages.ts';
import { clock } from '../when.ts';
import { familyOf, planIds, planTitle, titleOf } from './known.ts';
import { changeConnections, KeyPage, taken, tries, Trouble, tryConnection } from './models.tsx';
import { goTo, nav, openSettings } from './nav.ts';
import { Field, Stands, Tick, usePointed } from './parts.tsx';
import { plan, PLAN_AT, PLAN_SERVICE, PlanSignIn, SignOut, usePlanModels } from './plan.tsx';
import { Sponsor } from './sponsor.tsx';
import type { Preset } from './sponsored.ts';
import { addressIn, addressOf, arranged, atItsOwn, blanksIn, filled, keyFault, listed as listedBy, nameFor, savedKeys, searched, servedAt, windowsOf, wordsOf, type SavedKey, type CatalogModel, type Listed, type Provider } from './services.ts';
import { fieldOf, troubleOf, type Failed, type Tried } from './trouble.ts';
import { factsOf, protocolName, protocolSaid } from './whose.ts';

/** The catalogue, kept while the window is open: it is large. `at`: when it was pulled; `behind`: a newer one was asked for and did not come. */
const catalog = live<{ readonly list?: readonly Provider[] | undefined; readonly at?: string | undefined; readonly behind?: boolean; readonly problem?: string | undefined; readonly busy: boolean }>({ busy: false });
async function pull(refresh: boolean): Promise<void> {
  if (catalog.get().busy) return;
  catalog.set({ busy: true, problem: undefined });
  const answer = await actions.ask({ kind: 'catalog', ...(refresh ? { refresh: true } : {}) });
  if ('catalog' in answer) catalog.set({ busy: false, list: answer.catalog, at: answer.at, behind: refresh && answer.problem !== undefined, problem: answer.catalog.length === 0 ? (answer.problem ?? '') : undefined });
  else catalog.set({ busy: false, problem: catalog.get().list !== undefined || answer.ok ? undefined : answer.error });
}
/** What there is, at once; the newest behind it, each time the services are opened. */
async function fetchCatalog(): Promise<void> {
  if (catalog.get().list === undefined) await pull(false);
  const { list, at } = catalog.get();
  if (list !== undefined && at !== undefined) await pull(true);
}

type Way = { readonly at: 'few' } | { readonly at: 'services' } | { readonly at: 'chatgpt' } | { readonly at: 'service'; readonly provider: Provider; readonly query: string } | { readonly at: 'address'; readonly preset?: Preset; /** Typed or pasted already. */ readonly address?: string };
type Kept = () => void;

/** What a connection is made of, as it stands in the form. */
interface Draft {
  readonly protocol: string;
  readonly model: string;
  readonly baseUrl?: string | undefined;
  readonly window?: number | undefined;
  readonly service?: string | undefined;
  readonly plan?: 'chatgpt';
  readonly output?: number | undefined;
  readonly ways?: unknown;
  readonly pictures?: boolean | undefined;
  readonly thinks?: boolean | undefined;
}
const compact = <T extends object>(from: T): { [K in keyof T]: Exclude<T[K], undefined> } => Object.fromEntries(Object.entries(from).filter(([, value]) => value !== undefined)) as { [K in keyof T]: Exclude<T[K], undefined> };

/** One model to be added, and what it is called where it was chosen. */
interface Wanted {
  readonly draft: Draft;
  readonly title: string;
}
/** The key to go by: one just pasted, or the one a connection has (the window knows only which). */
type KeyUse = { readonly key: string } | { readonly keyFrom: string };

/** What came of a try: how the service answered, else why it was not asked. */
interface Answer {
  readonly tried?: Tried | undefined;
  readonly error?: string | undefined;
}

/** Where a try went, and with which key; `askedOf`: through which model as well: the same again is not asked again. */
const wentTo = ({ draft }: Wanted, use: KeyUse): string => JSON.stringify([draft.protocol, draft.baseUrl, use]);
const askedOf = (wanted: Wanted, use: KeyUse): string => `${wentTo(wanted, use)} ${wanted.draft.model}`;

/**
 * Tries the first of the models asked for, then keeps them all: the button every way of adding ends with. `anyway`:
 * kept though it did not answer. `check`: tried before the button is pressed, which then only keeps them.
 */
function useAdding(first: boolean, onKept: Kept) {
  /** The form is in front. Left, it is not come back to by itself: what came of it is said at the top of the window. */
  const here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ readonly failed: Failed; readonly baseUrl: string | undefined; readonly model: string; readonly ofPlan: boolean } | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [passed, setPassed] = useState<{ readonly of: string; readonly to: string; readonly tried: Extract<Tried, { answered: true }> } | undefined>();
  /** What is asked now; another one asked, or something changed, and its answer is not waited for. */
  const asked = useRef<{ readonly of: string; readonly answer: Promise<Answer | undefined> } | undefined>(undefined);
  /** The last one asked since something was changed: it is not asked again by itself. */
  const last = useRef<string | undefined>(undefined);
  /** The button was pressed, and they are not all kept yet. */
  const [going, setGoing] = useState(false);
  /** Why one was not kept. */
  const lost = (title: string, why: string): void => (here.current ? setProblem(why) : actions.fail(t('未能接入 {name}', { name: title }), why));
  const keep = async (wanted: readonly Wanted[], use: KeyUse, tried: Tried | undefined): Promise<void> => {
    const made: string[] = [];
    // As they are now: another may have been added since this form was opened.
    const names = Object.keys(getState().settings?.models ?? {});
    for (const { draft, title } of wanted) {
      const name = nameFor(title, draft.service, [...names, ...made]);
      // A key just pasted is given once: the others go by that of the first.
      const given = 'keyFrom' in use ? use : use.key === '' ? {} : made.length === 0 ? use : { keyFrom: made[0]! };
      const refused = await changeConnections({ put: name, settings: compact(draft) as never, ...given, add: true });
      if (refused !== undefined) {
        lost(title, refused);
        if (made.length === 0) return;
        break;
      }
      made.push(name);
    }
    tries.set(({ of }) => ({ of: { ...of, [made[0]!]: tried }, added: made, first: first && tried?.answered === true ? true : undefined }));
    taken.set({ name: undefined });
    if (here.current) onKept();
    else actions.done(t('已接入 {name}', { name: listOf(made) }), { act: { label: t('查看模型'), run: () => openSettings('models', 'connections') } });
    // Each of the others is asked its own short question, in its line of the list.
    const { models } = getState().settings ?? {};
    for (const name of made.slice(1)) if (models?.[name] !== undefined) void tryConnection(name, models[name]);
  };
  const ask = (wanted: Wanted, use: KeyUse): Promise<Answer | undefined> => {
    const of = askedOf(wanted, use);
    if (passed?.of === of) return Promise.resolve(passed);
    if (asked.current?.of === of) return asked.current.answer;
    const { draft } = wanted;
    const answer = (async () => {
      const said = (await actions.ask({ kind: 'try-connection', settings: compact(draft) as never, ...('keyFrom' in use ? { name: use.keyFrom } : use) })) as Answer & Response;
      if (asked.current?.of !== of) return undefined;
      asked.current = undefined;
      setBusy(false);
      if (said.tried === undefined) setProblem(said.ok ? undefined : said.error);
      else if (said.tried.answered) setPassed({ of, to: wentTo(wanted, use), tried: said.tried });
      else setFailed({ failed: said.tried, baseUrl: draft.baseUrl, model: draft.model, ofPlan: draft.plan !== undefined });
      return said;
    })();
    asked.current = { of, answer };
    last.current = of;
    setBusy(true);
    setFailed(undefined);
    setProblem(undefined);
    return answer;
  };
  return {
    busy,
    going,
    failed,
    problem,
    /** How it answered with this key at this address, whichever model was asked. */
    passed: (wanted: readonly Wanted[], use: KeyUse) => (wanted[0] !== undefined && passed?.to === wentTo(wanted[0], use) ? passed.tried : undefined),
    clear: () => (setFailed(undefined), setProblem(undefined), setBusy(false), void (asked.current = last.current = undefined)),
    check: (wanted: readonly Wanted[], use: KeyUse): void => void (wanted[0] === undefined || last.current === askedOf(wanted[0], use) ? undefined : ask(wanted[0], use)),
    async add(wanted: readonly Wanted[], use: KeyUse, anyway = false): Promise<void> {
      if (wanted[0] === undefined || going) return;
      setGoing(true);
      const said = anyway ? { tried: failed?.failed } : await ask(wanted[0], use);
      if (anyway || said?.tried?.answered === true) await keep(wanted, use, said?.tried);
      else if (!here.current && said !== undefined) lost(wanted[0].title, said.tried === undefined ? (said.error ?? '') : troubleOf(said.tried, wanted[0].draft.baseUrl, wanted[0].draft.model, undefined, wanted[0].draft.plan !== undefined));
      setGoing(false);
    },
  };
}

/** The end of both forms: what went wrong, if anything, and the button that tries and keeps. */
function Finish({ adding, ready, count = 1, passed = false, onAdd }: { readonly adding: ReturnType<typeof useAdding>; readonly ready: boolean; /** How many models it is for. */ readonly count?: number; /** The first of them answered already. */ readonly passed?: boolean; readonly onAdd: (anyway: boolean) => void }) {
  return (
    <div className="set-finish">
      {adding.problem === undefined ? null : <p className="set-problem">{causeOf(adding.problem)}</p>}
      {adding.failed === undefined ? null : <Trouble failed={adding.failed.failed} baseUrl={adding.failed.baseUrl} model={adding.failed.model} ofPlan={adding.failed.ofPlan} />}
      <div className="set-acts">
        {adding.busy ? <Stands how="busy">{t('正在测试连接…')}</Stands> : null}
        <span className="spacer" />
        {adding.failed === undefined ? null : (
          <button type="button" className="btn quiet" disabled={adding.busy || adding.going || !ready} onClick={() => onAdd(true)}>
            {t('仍然保存')}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={adding.going || !ready}>
          {adding.failed !== undefined ? t('重新测试') : passed ? (count > 1 ? t('接入 {n} 个模型', { n: count }) : t('接入')) : count > 1 ? t('测试并接入（{n}）', { n: count }) : t('测试并接入')}
        </button>
      </div>
    </div>
  );
}

/** How many models are shown before the rest is asked for; of the first one there is, the one chosen already. */
const SHORT = 5;
const SHORTEST = 1;
/**
 * Models to choose from, as many as are wanted, under `label`; the rest shown when asked for, or found: by a search of
 * its own, or by `typed`, the words in the field above it. `there`: those connected already.
 */
function ModelList({ label, models, chosen, there = [], query: start = '', typed, autoFocus = false, short = SHORT, usual, onToggle }: { readonly label: string; readonly models: readonly CatalogModel[]; readonly chosen: readonly string[]; readonly there?: readonly string[]; readonly query?: string; readonly typed?: string; readonly autoFocus?: boolean; readonly short?: number; /** The one chosen before the person chose. */ readonly usual?: string | undefined; readonly onToggle: (model: CatalogModel) => void }) {
  const [own, setQuery] = useState(start);
  const query = typed ?? own;
  const [all, setAll] = useState(false);
  const [front, setFront] = useState<string | undefined>();
  const box = useRef<HTMLDivElement>(null);
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== '');
  const list = models.filter((model) => words.every((word) => `${model.id} ${model.name ?? ''}`.toLowerCase().includes(word)));
  const shown = all || words.length > 0 ? list.slice(0, 200) : list.slice(0, short);
  // One of them is reached with Tab, the others from there with the arrow keys.
  const free = shown.filter((model) => !there.includes(model.id));
  const reached = (free.find((model) => model.id === front) ?? free.find((model) => chosen.includes(model.id)) ?? free[0])?.id;
  useEffect(() => {
    if (autoFocus) box.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [autoFocus]);
  return (
    <div className="set-field">
      {typed !== undefined ? null : (
        <span className="set-label">
          {label}
          {models.length <= SHORT || shown.length < SHORT ? null : (
            <span className="set-search small">
              <Icon name="search" />
              <input
                type="search"
                value={query}
                placeholder={t('在 {n} 个模型中查找', { n: models.length })}
                aria-label={t('查找模型')}
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.preventDefault();
                  if (event.key === 'Escape' && query !== '') (event.stopPropagation(), setQuery(''));
                }}
              />
            </span>
          )}
        </span>
      )}
      <div
        ref={box}
        className="model-list"
        role="group"
        aria-label={label}
        onKeyDown={(event) => {
          const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
          if (step === 0) return;
          event.preventDefault();
          const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')];
          rows[rows.indexOf(document.activeElement as HTMLElement) + step]?.focus();
        }}
      >
        {shown.map((model) => {
          const already = there.includes(model.id);
          const on = already || chosen.includes(model.id);
          return (
            <button key={model.id} type="button" role="checkbox" aria-checked={on} disabled={already} tabIndex={model.id === reached ? 0 : -1} onFocus={() => setFront(model.id)} onClick={() => onToggle(model)}>
              <Tick on={on} />
              <span className="set-name">
                <span className="ell">{model.name ?? model.id}</span>
                <small className="ell">{model.deprecated === true ? t('即将下线') : model.tools === false ? t('只能对话，不能操作文件和运行命令') : factsOf({ ...model, thinks: model.thinking }).join(' · ')}</small>
              </span>
              {already ? <span className="kind">{t('已接入')}</span> : model.id === usual ? <span className="kind">{t('默认')}</span> : null}
            </button>
          );
        })}
        {shown.length === 0 ? <p className="set-hint">{typed === undefined ? t('没有匹配的模型') : t('列表中没有匹配的模型，将按填写的名称接入')}</p> : null}
      </div>
      {!all && words.length === 0 && list.length > shown.length ? (
        <button type="button" className="link" onClick={() => (setAll(true), box.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())}>
          {t('显示全部 {n} 个', { n: list.length })}
        </button>
      ) : null}
    </div>
  );
}

const keyWords = (fault: ReturnType<typeof keyFault>): string | undefined => (fault === undefined ? undefined : fault === 'spaces' ? t('密钥中间有空格或换行，需重新复制') : t('内容中有不属于密钥的字符，应只复制密钥本身'));
const listOf = (names: readonly string[]): string => (names.length > 3 ? t('{names} 等 {n} 个模型', { names: names.slice(0, 2).join(t('、')), n: names.length }) : names.join(t('、')));

/** The key a form goes by: the one the service has here already, unless another is asked for. */
function useKey(to: Reached | undefined) {
  const models = useStore((state) => state.settings?.models);
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState<string | undefined>();
  const host = to === undefined ? undefined : `${to.protocol} ${to.baseUrl ?? ''} ${to.service ?? ''}`;
  const saved = useMemo(() => (to === undefined ? [] : savedKeys(models ?? {}, to)), [models, host]);
  const from: SavedKey | undefined = asked === '' ? undefined : (saved.find((one) => one.from === asked) ?? saved[0]);
  const key = cleanKey(typed);
  return { typed, saved, from, fault: from === undefined ? keyWords(keyFault(typed)) : undefined, given: from !== undefined || key !== '', use: (from === undefined ? { key } : { keyFrom: from.from }) as KeyUse, type: setTyped, ask: setAsked };
}

function KeyField({ its, to, onChange, wrong, names, autoFocus, stands, page = to === undefined ? null : <KeyPage to={to} /> }: { readonly page?: ReactNode; /** In place of the hint: that it was taken. */ readonly stands?: string | undefined; readonly its: ReturnType<typeof useKey>; readonly to: Reached | undefined; readonly onChange: () => void; readonly wrong: string | undefined; readonly names?: readonly string[] | undefined; readonly autoFocus: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const fresh = its.from === undefined;
  useEffect(() => {
    if (fresh && (autoFocus || its.saved.length > 0)) input.current?.focus();
  }, [autoFocus, fresh]);
  // Back to it when it is what was wrong, the old one selected, to be pasted over.
  useEffect(() => {
    if (wrong !== undefined) input.current?.select();
  }, [wrong]);
  const name = names?.[0];
  return (
    <>
      {its.saved.length === 0 ? null : (
        <div className={`set-field${wrong !== undefined && !fresh ? ' wrong' : ''}`} data-key="saved">
          <span className="set-label">{t('密钥')}</span>
          <Choose
            label={t('密钥')}
            options={[...its.saved.map((one) => ({ value: one.from, name: t('已保存的密钥 {mask}', { mask: one.mask }), note: listOf(one.names) })), { value: '', name: t('使用另一个密钥') }]}
            value={its.from?.from ?? ''}
            onChange={(next) => (its.ask(next), onChange())}
          />
          {fresh ? null : <small className="quiet">{t('与 {names} 共用同一密钥；更换时一起生效', { names: listOf(its.from!.names) })}</small>}
        </div>
      )}
      {!fresh ? null : (
        <Field label={its.saved.length === 0 ? t('密钥') : t('新的密钥')} aside={page} wrong={wrong} hint={stands !== undefined ? <><i className="dot ok" />{stands}</> : name === undefined ? t('只保存在本机，保存后只显示最后 4 位') : t('只保存在本机，保存后只显示最后 4 位。在服务商处通常叫 {name}', { name })}>
          <input ref={input} type="password" name="key" autoComplete="off" value={its.typed} placeholder={t('粘贴密钥')} onChange={(event) => (its.type(event.target.value), onChange())} />
        </Field>
      )}
    </>
  );
}

/** How long after the last change to a key it is tried, or the models are read with it. */
const READ_MS = 500;
/** One more chosen, or one less. */
const toggled = (chosen: readonly string[], id: string): readonly string[] => (chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id]);

/** A service of the catalogue: its key, and which of its models. */
function Service({ provider, query, first, onKept }: { readonly provider: Provider; readonly query: string; readonly first: boolean; readonly onKept: Kept }) {
  const models = useMemo(() => arranged(provider.models), [provider]);
  const connected = useStore((state) => state.settings?.models);
  const there = useMemo(() => Object.values(connected ?? {}).flatMap((one) => (one.service === provider.name ? [one.model] : [])), [connected, provider]);
  const left = models.filter((model) => !there.includes(model.id));
  const found = query === '' ? undefined : left.find((model) => query.toLowerCase().split(/\s+/).every((word) => `${model.id} ${model.name ?? ''} ${provider.name}`.toLowerCase().includes(word)));
  const [chosen, setChosen] = useState<readonly string[]>(() => [found ?? left[0]].flatMap((model) => (model === undefined ? [] : [model.id])));
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const adding = useAdding(first, onKept);
  const picked = left.filter((model) => chosen.includes(model.id));
  const addressFor = (model: CatalogModel | undefined): string | undefined => model?.baseUrl ?? provider.baseUrl;
  const blanks = [...new Set((picked.length === 0 ? [undefined] : picked).flatMap((model) => blanksIn(addressFor(model))))];
  const to: Reached = { protocol: picked[0]?.protocol ?? provider.protocol, baseUrl: filled(addressFor(picked[0]), values), service: provider.name };
  const key = useKey(to);
  const ready = picked.length > 0 && key.given && key.fault === undefined && blanks.every((name) => (values[name] ?? '').trim() !== '');
  const wanted: readonly Wanted[] = picked.map((model) => ({ title: model.name ?? model.id, draft: { protocol: model.protocol ?? provider.protocol, model: model.id, baseUrl: filled(addressFor(model), values), window: model.window, service: provider.name, output: model.output, pictures: model.pictures, thinks: model.thinking, ways: model.ways } }));
  const add = (anyway: boolean): void => void (ready ? adding.add(wanted, key.use, anyway) : undefined);
  // A key just given is tried by itself: what is wrong with it is said while it can still be pasted anew. Not where part of
  // the address is typed here: half typed, it may be someone else's.
  const fresh = ready && blanks.length === 0 && 'key' in key.use ? key.use.key : undefined;
  useEffect(() => {
    if (fresh === undefined) return;
    const timer = setTimeout(() => adding.check(wanted, key.use), READ_MS);
    return () => clearTimeout(timer);
  }, [fresh, to.baseUrl]);
  const passed = adding.passed(wanted, key.use);
  const wrong = key.fault ?? (adding.failed !== undefined && fieldOf(adding.failed.failed.why) === 'key' ? '' : undefined);
  const usual = left[0];
  // Without a page of its own for keys, its documents are at the head of the form.
  const page = keyPageFor(to);
  return (
    <form className="set-form plain" onSubmit={(event) => (event.preventDefault(), add(false))}>
      {!first ? null : (
        <div className="key-about">
          <p>{t('密钥由服务商提供，用于识别账号。模型的使用费用由服务商收取。')}</p>
          {page === undefined ? null : (
            <button type="button" className="btn quiet" data-page={page} title={page} onClick={() => void openPage(page)}>
              {t('获取密钥')}
              <Icon name="external" />
            </button>
          )}
        </div>
      )}
      {blanks.map((name, index) => (
        <Field key={name} label={wordsOf(name)} hint={t('服务地址的一部分，在服务商的控制台中查看')}>
          <input value={values[name] ?? ''} spellCheck={false} autoFocus={index === 0} onChange={(event) => setValues({ ...values, [name]: event.target.value })} />
        </Field>
      ))}
      <KeyField its={key} to={to} onChange={adding.clear} wrong={wrong} names={provider.keyNames} stands={!('key' in key.use) || passed === undefined ? undefined : t('密钥可用 · {seconds}，只保存在本机', { seconds: seconds(passed.firstMs ?? passed.ms) })} autoFocus={blanks.length === 0} {...(first ? { page: null } : {})} />
      <ModelList label={first ? t('模型') : t('模型（可多选）')} short={first && found === undefined ? SHORTEST : SHORT} usual={first ? usual?.id : undefined} models={models} chosen={chosen} there={there} query={found === undefined ? '' : query} autoFocus={blanks.length === 0 && key.from !== undefined} onToggle={(model) => (setChosen(toggled(chosen, model.id)), adding.clear())} />
      {first && usual?.released !== undefined ? <p className="set-hint">{t('默认为最新发布的模型，之后可更换。')}</p> : null}
      <Finish adding={adding} ready={ready} count={picked.length} passed={passed !== undefined} onAdd={add} />
    </form>
  );
}

/** Models an address lists: their names, and how much some of them hold; nothing more is known of them. */
const named = (ids: readonly string[], windows: ReadonlyMap<string, number>): CatalogModel[] => ids.map((id) => ({ id, thinking: false, pictures: false, ...(windows.has(id) ? { window: windows.get(id)! } : {}) }));

/** `note`: the name each goes by in the services' own documents, the same in every language. `adds`: the version that goes after the address by itself, whether written there or not. */
const INTERFACES: readonly { readonly value: string; readonly note: string; readonly adds?: string }[] = [
  { value: 'openai', note: '/chat/completions' },
  { value: 'openai_responses', note: '/responses' },
  { value: 'anthropic', note: '/messages', adds: '/v1' },
  { value: 'google-genai', note: ':generateContent', adds: '/v1beta' },
];

/**
 * Any address that speaks one of the interfaces: the address, a key if it wants one, and the models: chosen from its
 * list, or one by its name. `preset`: the address is known, so its list is read as soon as there is a key.
 */
function Address({ first, preset, given, onKept }: { readonly first: boolean; readonly preset?: Preset | undefined; /** The address, typed before this was opened. */ readonly given?: string | undefined; readonly onKept: Kept }) {
  const [address, setAddress] = useState(preset?.baseUrl ?? given ?? '');
  const [protocol, setProtocol] = useState('openai');
  const [model, setModel] = useState('');
  const [listed, setListed] = useState<{ readonly busy: boolean; readonly at?: string; readonly found?: Listed | undefined; readonly problem?: boolean }>({ busy: false });
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [touched, setTouched] = useState(false);
  const adding = useAdding(first, onKept);
  const connected = useStore((state) => state.settings?.models);
  const baseUrl = addressOf(address);
  const service = preset?.name;
  const to: Reached | undefined = baseUrl === undefined ? undefined : { protocol, baseUrl, ...(service === undefined ? {} : { service }) };
  const key = useKey(to);
  // A list is of the address it was read from.
  const its = listed.at === `${protocol} ${baseUrl ?? ''}` ? listed.found : undefined;
  const models = its?.models ?? [];
  const there = Object.values(connected ?? {}).flatMap((one) => (one.baseUrl === baseUrl ? [one.model] : []));
  // What is typed looks through the list; matching nothing in it, it is a name of its own.
  const typed = model.trim();
  const narrows = typed !== '' && models.some((one) => one.toLowerCase().includes(typed.toLowerCase()));
  const wanted = [...models.filter((one) => chosen.includes(one) && !there.includes(one)), ...(typed === '' || (narrows && !models.includes(typed)) || chosen.includes(typed) ? [] : [typed])];
  const ready = baseUrl !== undefined && wanted.length > 0 && key.fault === undefined;
  const asked = useRef(0);
  const list = async (): Promise<void> => {
    if (baseUrl === undefined) return setTouched(true);
    const mine = (asked.current += 1);
    setListed({ busy: true });
    const answer = await actions.ask({ kind: 'models-at', at: { protocol, baseUrl, ...('keyFrom' in key.use ? { name: key.use.keyFrom } : key.use.key === '' ? {} : { key: key.use.key }) } });
    // Another key was given meanwhile: what this one lists is not asked for any more.
    if (mine !== asked.current) return;
    const found = 'found' in answer ? answer.found[0] : undefined;
    setListed({ busy: false, at: `${protocol} ${baseUrl}`, found, problem: (found?.models ?? []).length === 0 });
    setChosen([]);
  };
  const using = 'keyFrom' in key.use ? `from ${key.use.keyFrom}` : key.use.key;
  const itsOwn = atItsOwn(preset, baseUrl);
  useEffect(() => {
    if (!itsOwn || !key.given || key.fault !== undefined) return;
    const timer = setTimeout(() => void list(), READ_MS);
    return () => (clearTimeout(timer), void (asked.current += 1));
  }, [itsOwn, baseUrl, protocol, using, key.fault]);
  // Of a service known, also what the catalogue has of a model by that name: the services beside a gateway have the same.
  const known = catalog.use((now) => now.list);
  const windows = useMemo(() => windowsOf(its, preset === undefined ? [] : (known ?? [])), [preset, known, its]);
  const add = (anyway: boolean): void => {
    if (ready) void adding.add(wanted.map((one) => ({ title: one, draft: { protocol, model: one, baseUrl, service, window: windows.get(one) } })), key.use, anyway);
    else setTouched(true);
  };
  const failure = adding.failed === undefined ? undefined : fieldOf(adding.failed.failed.why);
  const adds = INTERFACES.find((one) => one.value === protocol)?.adds;
  return (
    <form className="set-form plain" onSubmit={(event) => (event.preventDefault(), add(false))}>
      <Field label={t('服务地址')} wrong={(touched || address.includes(' ')) && baseUrl === undefined && address !== '' ? t('网址无效，例如 https://api.example.com/v1') : failure === 'address' ? '' : undefined} hint={adds === undefined ? t('通常以 /v1 结尾。本机模型填写本机地址，密钥可留空') : t('末尾有无 {version} 均可', { version: adds })}>
        <input autoFocus={preset === undefined && given === undefined} value={address} spellCheck={false} placeholder={adds === undefined ? 'https://…/v1' : 'https://…'} onBlur={() => setTouched(true)} onChange={(event) => (setAddress(event.target.value), adding.clear())} />
      </Field>
      <div className="set-field ifaces">
        <span className="set-label">{t('接口格式')}</span>
        <Choose label={t('接口格式')} options={INTERFACES.map((one) => ({ value: one.value, name: protocolSaid(one.value), note: protocolName(one.value), drawn: <span className="iface"><span>{protocolSaid(one.value)}</span><small>{protocolName(one.value)}</small></span> }))} value={protocol} onChange={(next) => (setProtocol(next), adding.clear())} />
      </div>
      <KeyField its={key} to={to} onChange={adding.clear} wrong={key.fault ?? (failure === 'key' ? '' : undefined)} autoFocus={preset !== undefined || given !== undefined} />
      <Field
        label={t('模型')}
        wrong={failure === 'model' ? '' : undefined}
        hint={listed.problem === true ? (preset === undefined ? t('此地址未返回模型列表，需填写服务商提供的模型名称') : t('未能读取模型列表。检查密钥后重新读取，或填写模型名称')) : preset !== undefined && !key.given ? t('填写密钥后列出可用的模型') : models.length > 0 ? t('在下方勾选，可多选；输入文字可筛选') : t('服务商提供的模型名称，或从地址读取')}
        side={
          <button type="button" className="btn quiet" disabled={listed.busy} onClick={() => void list()}>
            {listed.busy ? t('正在读取…') : t('读取列表')}
          </button>
        }
      >
        <input value={model} spellCheck={false} placeholder={models.length > 0 ? t('在 {n} 个模型中查找', { n: models.length }) : 'model-name'} onChange={(event) => (setModel(event.target.value), adding.clear())} />
      </Field>
      {models.length === 0 ? null : <ModelList label={t('模型')} models={named(models, windows)} chosen={chosen} there={there} typed={models.includes(typed) ? '' : typed} onToggle={(next) => (setChosen(toggled(chosen, next.id)), adding.clear())} />}
      <Finish adding={adding} ready={ready} count={wanted.length} onAdd={add} />
    </form>
  );
}

/** One of a list of ways to add: a service, or another way. */
function Choice({ name, note, does, onPress, ...data }: { readonly name: string; readonly note: string; readonly does: string; readonly onPress: () => void; readonly 'data-service'?: string; readonly 'data-way'?: Way['at'] }) {
  return (
    <button type="button" className="service" {...data} onClick={onPress}>
      <span className="set-name">
        <span className="ell">{name}</span>
        <small className="ell">{note}</small>
      </span>
      <span className="go">{does}</span>
      <Icon name="right" />
    </button>
  );
}
const AddressChoice = ({ onWay }: { readonly onWay: (way: Way) => void }) => <Choice data-way="address" name={t('自定义 API 接入')} note={t('兼容接口的服务地址和模型名称')} does={t('打开')} onPress={() => onWay({ at: 'address' })} />;
/** Models of the person's ChatGPT plan: signed in to first, then chosen among those the account has. */
function ChatGpt({ first, onKept }: { readonly first: boolean; readonly onKept: Kept }) {
  const state = plan.use((now) => now.view?.state);
  return state === 'in' ? <OfPlan first={first} onKept={onKept} /> : <PlanSignIn />;
}
function OfPlan({ first, onKept }: { readonly first: boolean; readonly onKept: Kept }) {
  const { models, problem, again } = usePlanModels();
  const email = plan.use((now) => now.view?.email);
  const adding = useAdding(first, onKept);
  const has = useStore((state) => state.settings?.models);
  const there = Object.values(has ?? {}).flatMap((one) => (one.plan === undefined ? [] : [one.model]));
  const [own, setChosen] = useState<readonly string[] | undefined>();
  const free = (models ?? []).filter((one) => !there.includes(one.model));
  const chosen = own ?? free.slice(0, 1).map((one) => one.model);
  const wanted = free.filter((one) => chosen.includes(one.model)).map((one) => ({ title: one.name, draft: { protocol: 'openai_responses', model: one.model, baseUrl: PLAN_AT, service: PLAN_SERVICE, plan: 'chatgpt' as const, window: one.window, pictures: one.pictures } }));
  const add = (anyway: boolean): void => void adding.add(wanted, { key: '' }, anyway);
  return (
    <form className="set-form plain" onSubmit={(event) => (event.preventDefault(), add(false))}>
      <p className="plan-told">
        <Stands how="ok">{email === undefined ? t('已登录 ChatGPT') : t('已登录：{email}', { email })}</Stands>
        <SignOut />
      </p>
      {problem !== undefined ? (
        <p className="plan-told">
          <span className="set-problem">{t('未能读取账号的模型：{why}', { why: problem })}</span>
          <button type="button" className="link" onClick={again}>{t('重试')}</button>
        </p>
      ) : models === undefined ? (
        <p className="set-hint">{t('正在读取…')}</p>
      ) : models.length === 0 ? (
        <p className="plan-told">
          <span className="set-problem">{t('此账号没有可在 sccode 中使用的模型。')}</span>
          <button type="button" className="link" onClick={again}>{t('重试')}</button>
        </p>
      ) : (
        <ModelList label={t('模型')} models={models.map((one) => ({ id: one.model, name: one.name, ...(one.window === undefined ? {} : { window: one.window }), pictures: one.pictures }) as CatalogModel)} chosen={chosen} there={there} short={8} onToggle={(model) => (setChosen(toggled(chosen, model.id)), adding.clear())} />
      )}
      <Finish adding={adding} ready={wanted.length > 0} count={wanted.length} onAdd={add} />
    </form>
  );
}

/** So many of the services most used where the window's language is spoken. */
const FEW = 4;
/** For the first model there is: a few services, and the other ways a press away. */
function Few({ onWay }: { readonly onWay: (way: Way) => void }) {
  const { list, problem } = catalog.use((now) => now);
  useEffect(() => void fetchCatalog(), []);
  const { usual, all } = useMemo(() => listedBy(list ?? [], []), [list]);
  return (
    <div className="services few">
      <p className="set-hint">{t('sccode 不提供模型，使用已有的服务商账号；费用由服务商收取。')}</p>
      <Sponsor onChoose={(preset) => onWay({ at: 'address', preset })} />
      {/* Side by side, as the usual ones are in the whole list: every way is seen without scrolling. */}
      <div className="service-group usual">
        {list === undefined && problem === undefined ? (
          <div className="service-wait" aria-busy="true" aria-label={t('正在加载服务商列表')}>
            {Array.from({ length: FEW }, (_, index) => (
              <i key={index} />
            ))}
          </div>
        ) : (
          <div>{usual.slice(0, FEW).map((provider) => <Choice key={provider.id} data-service={provider.id} name={titleOf(provider.name)} note={familyOf(provider.id, provider.name) ?? t('{n} 个模型', { n: provider.models.length })} does={t('选择')} onPress={() => onWay({ at: 'service', provider, query: '' })} />)}</div>
        )}
      </div>
      <div className="service-group">
        <Choice data-way="services" name={t('更多服务')} note={all.length === 0 ? t('按名称或模型搜索') : t('共 {n} 家，按名称或模型搜索', { n: all.length })} does={t('打开')} onPress={() => onWay({ at: 'services' })} />
        <Choice data-way="chatgpt" name={t('ChatGPT 接入')} note={t('使用已有的 ChatGPT 套餐，不需要密钥')} does={t('登录|act')} onPress={() => onWay({ at: 'chatgpt' })} />
        <AddressChoice onWay={onWay} />
      </div>
    </div>
  );
}

/**
 * The services: found by name, by a model's name or by an address, or looked through; what runs on this computer is one
 * of them. The search is where the typing goes. `start`: what it was left at.
 */
function Services({ start, onQuery, onWay }: { readonly start?: string; readonly onQuery?: (query: string) => void; readonly onWay: (way: Way) => void }) {
  const { list: newest, at, behind, problem, busy } = catalog.use((now) => now);
  const settings = useStore((state) => state.settings);
  const [query, setTyped] = useState(start ?? '');
  const setQuery = (next: string): void => (setTyped(next), onQuery?.(next));
  const asked = useDeferredValue(query);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void fetchCatalog(), []);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  const usedNames = useMemo(() => Object.values(settings?.models ?? {}).flatMap((one) => (one.service === undefined ? [] : [one.service])), [settings]);
  /** The one looked through: a newer one takes its place when other words are searched for, not under the pointer. */
  const [list, setList] = useState(newest);
  const { used, usual, all } = useMemo(() => listedBy(list ?? [], usedNames), [list, usedNames]);
  const typed = useMemo(() => addressIn(asked), [asked]);
  /** By an address first the services that are there; by words, those they name. */
  const hits = useMemo(() => (list === undefined ? [] : typed?.sure === true ? servedAt(list, typed.address) : searched(list, asked)), [list, asked, typed]);
  // The newest takes its place when it comes, unless the pointer is on the list: what is pointed at stays where it is.
  useEffect(() => {
    if (box.current?.matches(':hover') !== true) setList(newest);
  }, [newest]);
  // Nothing in it by that name: it may have come since.
  if ((list === undefined || (hits.length === 0 && asked.trim() !== '')) && list !== newest) setList(newest);
  const choose = (provider: Provider, models: readonly CatalogModel[]): void => onWay({ at: 'service', provider, query: models.length > 0 ? asked.trim() : '' });
  /** What is said under a service's name: the models found, what it is known by, the catalogue's own name for it, else how it is spoken to. */
  const about = (provider: Provider, models: readonly CatalogModel[], few: boolean): string | undefined => {
    if (models.length > 0) return models.slice(0, 3).map((model) => model.name ?? model.id).join(' · ');
    const family = familyOf(provider.id, provider.name);
    return family ?? (few ? undefined : titleOf(provider.name) === provider.name ? protocolName(provider.protocol) : provider.name);
  };
  const row = (provider: Provider, models: readonly CatalogModel[] = [], few = false) => (
    <Choice
      key={provider.id}
      data-service={provider.id}
      name={titleOf(provider.name)}
      note={[about(provider, models, few), t('{n} 个模型', { n: models.length > 0 ? models.length : provider.models.length })].filter((one) => one !== undefined).join(' · ')}
      does={t('选择')}
      onPress={() => choose(provider, models)}
    />
  );
  const searching = asked.trim() !== '';
  const plans = planIds().flatMap((id) => (list ?? []).filter((one) => one.id === id));
  const stale =
    behind !== true || at === undefined ? null : (
      <span className="service-stale">
        {t('{day} 的列表，未能更新', { day: at.slice(0, 10) })}
        <button type="button" className="link" disabled={busy} onClick={() => void pull(true).then(() => setList(catalog.get().list))}>
          {busy ? t('正在更新…') : t('重试')}
        </button>
      </span>
    );
  const toAddress = (address: string): void => onWay({ at: 'address', address });
  /** One of all of them: its name and how many models it has; what else is known of it is said of the one pointed at. */
  const cell = (provider: Provider, short = false) => (
    <button key={provider.id} type="button" className="service" data-service={provider.id} title={[titleOf(provider.name), about(provider, [], false)].filter((one) => one !== undefined).join('\n')} aria-label={`${titleOf(provider.name)} · ${t('{n} 个模型', { n: provider.models.length })}`} onClick={() => choose(provider, [])}>
      <span className="ell">{short ? planTitle(provider.name) : titleOf(provider.name)}</span>
      <span className="num">{provider.models.length}</span>
    </button>
  );
  return (
    <div
      className="services"
      ref={box}
      onPointerLeave={() => newest !== undefined && setList(newest)}
      onKeyDown={(event) => {
        const typing = event.target === input.current;
        const [step, across] = event.key === 'ArrowDown' ? [1, false] : event.key === 'ArrowUp' ? [-1, false] : !typing && event.key === 'ArrowRight' ? [1, true] : !typing && event.key === 'ArrowLeft' ? [-1, true] : [0, false];
        if (step === 0) return;
        const rows = [...(box.current?.querySelectorAll<HTMLElement>('.service') ?? [])];
        const from = rows.indexOf(document.activeElement as HTMLElement);
        event.preventDefault();
        // The usual ones stand in columns: up and down go to the row above or under, in the same column where it has one.
        const here = rows[from]?.getBoundingClientRect();
        let at = from + step;
        if (!across && here !== undefined) {
          while (rows[at] !== undefined && rows[at]!.getBoundingClientRect().top === here.top) at += step;
          const line = rows[at]?.getBoundingClientRect().top;
          for (let other = at + step; rows[other]?.getBoundingClientRect().top === line && line !== undefined; other += step) if (rows[other]!.getBoundingClientRect().left === here.left) at = other;
        }
        if (at < 0) input.current?.focus();
        else rows[Math.min(rows.length - 1, at)]?.focus();
      }}
    >
      <div className="set-search">
        <Icon name="search" />
        <input
          ref={input}
          type="search"
          value={query}
          placeholder={t('搜索服务商或模型，或粘贴服务地址')}
          aria-label={t('搜索服务商或模型，或粘贴服务地址')}
          spellCheck={false}
          onChange={(event) => (setQuery(event.target.value), setList(newest))}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && hits[0] !== undefined) (event.preventDefault(), choose(hits[0].provider, hits[0].models));
            else if (event.key === 'Enter' && typed !== undefined) (event.preventDefault(), toAddress(typed.address));
            if (event.key === 'Escape' && query !== '') (event.stopPropagation(), setQuery(''));
          }}
        />
      </div>
      {searching ? null : <Sponsor onChoose={(preset) => onWay({ at: 'address', preset })} />}
      {list === undefined && problem === undefined ? (
        <div className="service-wait" aria-busy="true" aria-label={t('正在加载服务商列表')}>
          {Array.from({ length: 5 }, (_, index) => (
            <i key={index} />
          ))}
        </div>
      ) : problem !== undefined ? (
        <div className="set-empty" role="alert">
          <p>{t('未能加载服务商列表。检查网络或代理，也可手动填写服务地址。')}</p>
          <div className="set-acts start">
            <button type="button" className="btn quiet small" disabled={busy} onClick={() => void pull(true)}>
              {busy ? t('正在加载…') : t('重试')}
            </button>
          </div>
        </div>
      ) : searching ? (
        hits.length === 0 && typed === undefined ? (
          <div className="set-empty">
            <p>{t('列表中没有「{query}」，可手动填写服务地址。', { query: asked.trim() })}</p>
            <div className="set-acts start">
              <button type="button" className="btn quiet small" onClick={() => onWay({ at: 'address' })}>
                {t('手动填写')}
              </button>
              {stale}
            </div>
          </div>
        ) : (
          <div className="service-group">
            {hits.map((hit) => row(hit.provider, hit.models))}
            {typed === undefined ? null : <Choice data-way="address" name={t('使用此地址')} note={typed.address} does={t('打开')} onPress={() => toAddress(typed.address)} />}
          </div>
        )
      ) : (
        <>
          {used.length === 0 ? null : (
            <section className="service-group usual" aria-label={t('最近使用')}>
              <h5>{t('最近使用')}</h5>
              <div>{used.map((provider) => row(provider, [], true))}</div>
            </section>
          )}
          {usual.length === 0 ? null : (
            <section className="service-group usual" aria-label={t('常用')}>
              <h5>{t('常用')}</h5>
              <div>{usual.map((provider) => row(provider, [], true))}</div>
            </section>
          )}
          {plans.length === 0 ? null : (
            <section className="service-group every" aria-label="Coding Plan">
              <h5>
                Coding Plan
                <span>{t('使用套餐密钥')}</span>
              </h5>
              <div>{plans.map((one) => cell(one, true))}</div>
            </section>
          )}
          <section className="service-group every" aria-label={t('全部')}>
            <h5>
              {t('全部 · {n} 家', { n: all.length })}
              {stale ?? <span>{busy || at === undefined ? t('正在更新…') : t('{time} 已更新', { time: clock(at) })}</span>}
            </h5>
            <div>{all.map((one) => cell(one))}</div>
          </section>
        </>
      )}
    </div>
  );
}

/** The ways to add a model, each on a page of its own. */
type Kind = 'service' | 'chatgpt' | 'address';
interface At { readonly kind: Kind; readonly address?: string | undefined }
function Ways({ start, onAt, query, onQuery, first, onKept, onWay }: { readonly start?: At; readonly onAt?: (at: At) => void; readonly query?: string; readonly onQuery?: (query: string) => void; readonly first: boolean; readonly onKept: Kept; readonly onWay: (way: Way) => void }) {
  const [at, setOwn] = useState<At>(start ?? { kind: 'service' });
  const setAt = (next: At): void => (setOwn(next), onAt?.(next));
  /** What is one of them is gone to here; a service chosen is a page further in. */
  const go = (way: Way): void => (way.at === 'address' && way.preset === undefined ? setAt({ kind: 'address', address: way.address }) : onWay(way));
  return (
    <div className="ways">
      <Segmented<Kind>
        label={t('添加方式')}
        options={[
          { value: 'service', name: t('选择服务商接入') },
          { value: 'chatgpt', name: t('ChatGPT 接入') },
          { value: 'address', name: t('自定义 API 接入') },
        ]}
        value={at.kind}
        onChange={(kind) => setAt({ kind })}
      />
      {at.kind === 'service' ? <Services {...(query === undefined ? {} : { start: query })} {...(onQuery === undefined ? {} : { onQuery })} onWay={go} /> : at.kind === 'chatgpt' ? <ChatGpt first={first} onKept={onKept} /> : <><Address first={first} given={at.address} onKept={onKept} /><Said way={{ at: 'address' }} /></>}
    </div>
  );
}

/** The form a way leads to. */
function Form({ way, first, onKept, onWay }: { readonly way: Exclude<Way, { at: 'few' | 'services' }>; readonly first: boolean; readonly onKept: Kept; readonly onWay: (way: Way) => void }) {
  if (way.at === 'service') return <Service key={way.provider.id} provider={way.provider} query={way.query} first={first} onKept={onKept} />;
  if (way.at === 'chatgpt') return <ChatGpt first={first} onKept={onKept} />;
  return <Address key={way.preset?.name ?? ''} first={first} preset={way.preset} given={way.address} onKept={onKept} />;
}
const nameOf = (way: Way): string => (way.at === 'service' ? titleOf(way.provider.name) : way.at === 'address' ? (way.preset?.name ?? t('自定义 API 接入')) : way.at === 'services' ? t('更多服务') : way.at === 'chatgpt' ? t('ChatGPT 接入') : t('接入第一个模型'));

/** The service's own words on its models and keys, in the person's browser. */
const Documents = ({ way }: { readonly way: Way }) => {
  const doc = way.at === 'service' ? way.provider.doc : undefined;
  if (doc === undefined) return null;
  return (
    <button type="button" className="link" onClick={() => void openPage(doc)}>
      {t('服务文档')}
      <Icon name="external" />
    </button>
  );
};
/** What is said under a form. A key's field says where it is kept; that a command could read it there is added where that is so. */
function Said({ way }: { readonly way: Way }) {
  const shutIn = useShutIn();
  if (way.at === 'few' || way.at === 'services' || (way.at === 'service' && shutIn)) return null;
  return <p className="set-hint">{sentences(!shutIn && t('本机没有沙箱：命令可读取 sccode 的密钥文件。'), way.at === 'address' && t('测试会发送一条简短消息，使用几十个 token。'))}</p>;
}

/**
 * One more, on a page of the settings: the services, and within it the form of the one chosen, which says its own name
 * and the way back. Gone back to, the list is as it was left.
 */
export function Adding() {
  const [way, setWay] = useState<Way>({ at: 'services' });
  const query = useRef('');
  const kind = useRef<At>({ kind: 'service' });
  const from = useRef(0);
  const box = usePointed<HTMLElement>('connect');
  const page = (): Element | null | undefined => box.current?.closest('.sectioned-page');
  const back = (): void => {
    setWay({ at: 'services' });
    nav.set({ inside: undefined });
    requestAnimationFrame(() => page()?.scrollTo(0, from.current));
  };
  const go = (next: Way): void => {
    if (way.at === 'services') from.current = page()?.scrollTop ?? 0;
    setWay(next);
    nav.set({ inside: { name: nameOf(next), back: t('添加模型'), run: back, side: <Documents way={next} /> } });
    requestAnimationFrame(() => page()?.scrollTo(0, 0));
  };
  useEffect(() => () => nav.set({ inside: undefined }), []);
  return (
    <section className="connect" aria-label={t('添加模型')} ref={box} data-row="connect">
      {way.at === 'services' || way.at === 'few' ? <Ways start={kind.current} onAt={(next) => (kind.current = next)} query={query.current} onQuery={(next) => (query.current = next)} first={false} onKept={() => goTo('models')} onWay={go} /> : <Form way={way} first={false} onKept={() => goTo('models')} onWay={go} />}
      <Said way={way} />
    </section>
  );
}

/**
 * On a page that is about something else, as the first there is (`first`) is added: a few services, the others a press
 * away. Within one of them the form stands alone (`onAlone`), under its own name.
 */
export function Connect({ first, onAlone }: { readonly first: boolean; readonly onAlone: (alone: boolean, kept?: boolean) => void }) {
  const [way, setWay] = useState<Way>({ at: 'few' });
  /** Where a form was come to from. */
  const from = useRef<Way>({ at: 'few' });
  const box = usePointed<HTMLElement>('connect');
  /** The line of the first list that led on: the focus is back on it with the list. */
  const line = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (way.at === 'few' && line.current !== undefined) box.current?.querySelector<HTMLElement>(line.current)?.focus();
  }, [way]);
  const go = (next: Way): void => {
    from.current = way.at === 'services' ? way : { at: 'few' };
    if (way.at === 'few') line.current = next.at === 'service' ? `[data-service="${CSS.escape(next.provider.id)}"]` : `[data-way="${next.at === 'address' && next.preset !== undefined ? 'sponsor' : next.at}"]`;
    setWay(next);
    onAlone(next.at !== 'few');
  };
  const inside = way.at !== 'few';
  const back = (): void => go(way.at === 'services' ? { at: 'few' } : from.current);
  return (
    <section
      className="connect"
      aria-label={t('添加模型')}
      ref={box}
      data-row="connect"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !inside) return;
        event.stopPropagation();
        back();
      }}
    >
      <header>
        {inside ? (
          <button type="button" className="icon" aria-label={t('返回')} title={t('返回')} onClick={back}>
            <Icon name="left" />
          </button>
        ) : null}
        <h4>{!first && way.at === 'few' ? t('添加模型') : nameOf(way)}</h4>
        <Documents way={way} />
      </header>
      {way.at === 'few' ? <Few onWay={go} /> : way.at === 'services' ? <Ways first={first} onKept={() => (setWay({ at: 'few' }), onAlone(false, true))} onWay={go} /> : <Form way={way} first={first} onKept={() => (setWay({ at: 'few' }), onAlone(false, true))} onWay={go} />}
      <Said way={way} />
    </section>
  );
}
