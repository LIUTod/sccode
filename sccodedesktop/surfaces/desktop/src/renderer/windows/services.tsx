/**
 * The MCP servers: they hang on sccode, each by a line that says how it stands; the project's own apart, which start
 * only after the person's yes. The one that is chosen: how it stands, what its tools may do, tried, signed in to,
 * turned off, written anew.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { ServiceList as List, ServiceTool, ServiceView } from '@sccode/session/protocol';

import { bench } from '../bench.ts';
import { BrandMark } from '../brand.tsx';
import { Switch, Waiting } from '../controls.tsx';
import { approveProject, extending, keyOf, letWhole, presetKey, removeService, saveService, signIn, signOut, stopService, testService, troubleKey, turnService, useMending } from '../extending.ts';
import { projectProblem, startsOf, whyWords } from '../extendwords.ts';
import type { MenuItem } from '../floating.tsx';
import { t } from '../i18n.ts';
import type { IconName } from '../icons.tsx';
import { glyphOf, whatOf } from '../presetwords.ts';
import { causeOf } from '../problems.ts';
import { callsNow, chainOf, handOver, headLine, isUp, lookOf, shortLine, troubleOf, type Look, type PresetView } from '../servicechain.ts';
import { ruleNameOf, wholeAt } from '../servicerules.ts';
import { useStore } from '../store.ts';
import { stamp } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { byArrows } from './byarrows.ts';
import { Broken, Chain, Handled, Printed } from './chain.tsx';
import { Cap, Facts, Head, Row, Tile } from './extendparts.tsx';
import { Examples, presetFacts, PresetPage } from './preset.tsx';
import { ServiceForm } from './serviceform.tsx';

const iconOf = (service: ServiceView): IconName => (service.preset !== undefined ? glyphOf(service.preset) : service.address === undefined ? 'terminal' : 'cloud');
const presetIn = (list: List, service: ServiceView): PresetView | undefined => (service.preset === undefined ? undefined : list.presets.find((one) => one.id === service.preset));
/** What it is called to the person: one known beforehand, by its own name where it was not given another. */
const titleOf = (service: ServiceView, preset: PresetView | undefined): string => (preset?.id === service.name ? preset.title : service.name);
const unconnected = (list: List): readonly PresetView[] => list.presets.filter((one) => one.as === undefined);

type Shown = { readonly service: ServiceView } | { readonly preset: PresetView };
/** What is chosen in the list where the file of the person's own cannot be read: no server has this key. */
const FILE = 'mcp.json';
/** What is shown: the one chosen, else the first there is; none where that file cannot be read. */
function useShown(list: List | undefined): Shown | undefined {
  const server = extending.use((now) => now.server);
  if (list === undefined) return undefined;
  const service = list.services.find((one) => keyOf(one) === server);
  if (service !== undefined) return { service };
  if (list.problem !== undefined) return undefined;
  const free = unconnected(list);
  const preset = free.find((one) => presetKey(one) === server);
  if (preset !== undefined) return { preset };
  const first = list.services.find((one) => one.project !== true) ?? list.services[0];
  return first !== undefined ? { service: first } : free[0] === undefined ? undefined : { preset: free[0] };
}

/** Which tool of each is being called now, by any session. */
function useCalls(list: List | undefined): Readonly<Record<string, string>> {
  const doing = bench.use((now) => now.doing);
  const project = extending.use((now) => now.project);
  const summaries = useStore((state) => state.summaries);
  const sessions = useStore((state) => state.sessions);
  return useMemo(() => callsNow(doing, list?.services ?? [], keyOf, (id) => project !== undefined && (sessions[id]?.project ?? summaries.find((one) => one.id === id)?.project) === project), [doing, list, project, sessions, summaries]);
}

// ---------- the list

/** The line from the trunk to one of them. */
const Branch = ({ look }: { readonly look: Look }) => (
  <svg className="ext-branch" aria-hidden="true">
    <path className="arm" d={look === 'bad' ? 'M24 14a10 10 0 0010 10M43 24h5' : 'M24 14a10 10 0 0010 10h14'} />
    {look === 'live' ? <path className="run" pathLength={100} d="M24 -8V14a10 10 0 0010 10h14" /> : null}
  </svg>
);

const TONE: Readonly<Partial<Record<Look, 'bad' | 'wait' | 'live'>>> = { bad: 'bad', wait: 'wait', live: 'live' };

function ServiceRow({ service, list, on, calls }: { readonly service: ServiceView; readonly list: List; readonly on: boolean; readonly calls: string | undefined }) {
  const key = keyOf(service);
  const preset = presetIn(list, service);
  const mending = useMending(troubleKey(service))?.is;
  const look = mending === 'running' ? 'live' : mending === 'waits' ? 'wait' : lookOf(service, calls);
  const words = mending === 'running' ? t('sccode 正在处理') : mending === 'waits' ? t('sccode 等待批准或回答') : shortLine(service, preset?.program.name, calls);
  return (
    <li data-look={look}>
      <Branch look={look} />
      <Row on={on} off={look === 'off'} name={titleOf(service, preset)} words={words} look={TONE[look]} tile={<Tile icon={iconOf(service)} />} data={{ 'data-service': service.name }} onPick={() => extending.set({ server: key, adding: false })} />
    </li>
  );
}

export function ServiceList() {
  const list = extending.use((now) => now.services);
  const project = extending.use((now) => now.project);
  const adding = extending.use((now) => now.adding);
  const shown = useShown(list);
  const calls = useCalls(list);
  if (list === undefined) return <div className="ext-list late"><Waiting /></div>;
  const [own, theirs] = [list.services.filter((one) => one.project !== true), list.services.filter((one) => one.project === true)];
  const on = (one: Shown): boolean => !adding && shown !== undefined && ('service' in one ? 'service' in shown && shown.service === one.service : 'preset' in shown && shown.preset === one.preset);
  const rows = (services: readonly ServiceView[]): ReactNode => services.map((service) => <ServiceRow key={keyOf(service)} service={service} list={list} on={on({ service })} calls={calls[keyOf(service)]} />);
  const good = list.services.filter((one) => one.covered !== true && isUp(one) && one.tried?.ok !== false).length;
  // Nothing is added to a file that cannot be read.
  const free = list.problem === undefined ? unconnected(list) : [];
  const problem = list.project === undefined ? undefined : projectProblem(list.project);
  return (
    <div className="ext-list" onKeyDown={byArrows}>
      <div className="ext-root">
        <span className="ext-tile mark">
          <BrandMark className="mark" />
        </span>
        <span className="text">
          <b>sccode</b>
          <small>{list.services.length === 0 ? t('暂无 MCP 服务') : t('{n} 个服务 · {good} 个可用', { n: list.services.length, good })}</small>
        </span>
      </div>
      <ul className="ext-tree">
        {rows(own)}
        {theirs.length === 0 ? null : (
          <li className="ext-parted">
            <Cap name={project === undefined ? t('项目') : t('项目 · {name}', { name: folderName(project) })} note={t('来自项目的 .mcp.json')} />
          </li>
        )}
        {rows(theirs)}
      </ul>
      {problem === undefined ? null : <p className="ext-note bad">{problem}</p>}
      {list.problem === undefined ? null : <Row on={!adding && shown === undefined} name={FILE} words={t('无法读取')} look="bad" tile={<Tile icon="plug" />} data={{ 'data-pick': 'file' }} onPick={() => extending.set({ server: FILE, adding: false })} />}
      {free.length === 0 ? null : (
        <div role="group" aria-label={t('预设')} data-group="presets">
          <Cap name={t('预设')} />
          {free.map((preset) => (
            <Row key={preset.id} on={on({ preset })} name={preset.title} words={whatOf(preset)} tile={<Tile icon={glyphOf(preset.id)} />} data={{ 'data-preset': preset.id }} onPick={() => extending.set({ server: presetKey(preset), adding: false })} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- the one that is chosen

/** What is chosen, at the right; first of all, that the file they are written in cannot be read. */
export function ServiceShown() {
  const list = extending.use((now) => now.services);
  const shown = useShown(list);
  const calls = useCalls(list);
  if (list === undefined) return null;
  if (shown === undefined) return list.problem === undefined ? null : <Unread why={list.problem} />;
  if ('preset' in shown) return <PresetPage key={shown.preset.id} preset={shown.preset} />;
  const key = keyOf(shown.service);
  return <ServicePage key={key} service={shown.service} list={list} calls={calls[key]} />;
}

function Unread({ why }: { readonly why: string }) {
  const title = t('mcp.json 无法读取');
  const cause = causeOf(why);
  return (
    <div className="ext-one">
      <Head tile={<Tile icon="plug" />} name={FILE} words={t('其中的服务未启用')} dot="bad" />
      <div className="ext-page">
        <Handled of={FILE} title={title} />
        <Broken of={FILE} trouble={{ title, words: cause, lacks: [] }} words={t('sccode 的 mcp.json 无法读取：{why}。查明原因并修复，保留其中的服务。', { why: cause })} />
      </div>
    </div>
  );
}

/** Before how it stands: none while it was not started yet, or is not in use. */
const DOT: Readonly<Record<Look, string | undefined>> = { ok: 'ok', live: 'running', bad: 'bad', wait: 'waiting still', off: undefined, rest: undefined };

function ServicePage({ service, list, calls }: { readonly service: ServiceView; readonly list: List; readonly calls: string | undefined }) {
  const [editing, setEditing] = useState(false);
  const { name, state, keys, command, address, why } = service;
  const key = troubleKey(service);
  const mending = useMending(key)?.is;
  const worked = mending === 'running' || mending === 'waits';
  const preset = presetIn(list, service);
  const title = titleOf(service, preset);
  const own = service.project !== true;
  const written = service.line !== '';
  const busy = state === 'starting' || state === 'signing-in';
  const usable = written && service.covered !== true && state !== 'asks' && state !== 'refused';
  const trouble = troubleOf(service, preset);
  // What is being worked on is shown as that, at the link where it was broken.
  const links = chainOf(service, preset, list.confined).map((link) => (link.is === 'bad' && worked ? ({ ...link, is: 'now', words: t('处理中') } as const) : link));
  const items: readonly MenuItem[] = [
    ...(own && written ? [{ id: 'edit', icon: 'rename', name: t('编辑'), run: () => setEditing(true) } satisfies MenuItem] : []),
    ...(service.signedIn === undefined || busy ? [] : [{ id: 'sign-out', icon: 'export', name: t('退出登录'), run: () => void signOut(service) } satisfies MenuItem]),
    ...(own || list.project?.said !== 'yes' ? [] : [{ id: 'project-say', icon: 'undo', name: t('撤销批准'), hint: t('项目的 .mcp.json 中的服务都将停止使用'), run: () => void approveProject(false) } satisfies MenuItem]),
  ];
  return (
    <div className="ext-one" data-of={name}>
      <Head
        tile={<Tile icon={iconOf(service)} />}
        name={title}
        words={worked ? (mending === 'waits' ? t('sccode 等待批准或回答') : t('sccode 正在处理')) : headLine(service, preset?.program.name, calls)}
        dot={DOT[mending === 'waits' ? 'wait' : worked ? 'live' : lookOf(service, calls)]}
        side={
          <>
            {state === 'sign-in' ? (
              <button type="button" className="btn primary" data-act="sign-in" onClick={() => void signIn(service)}>
                {t('登录')}
              </button>
            ) : null}
            {!usable || state === 'off' || editing ? null : busy ? (
              <button type="button" className="btn quiet" data-act="stop" onClick={() => void stopService(service)}>
                {t('停止')}
              </button>
            ) : (
              <button type="button" className="btn quiet" data-act="test" onClick={() => void testService(service)}>
                {t('测试连接')}
              </button>
            )}
            {usable ? <Switch label={t('启用 {name}', { name: title })} on={state !== 'off'} onChange={(on) => void turnService(service, on)} /> : null}
          </>
        }
        items={items}
        remove={!own ? undefined : { title: t('移除 {name}', { name: title }), text: t('服务的配置、密钥和登录信息将从本机删除，无法恢复。'), yes: t('移除'), run: () => void removeService(service) }}
      />
      <div className="ext-page pair">
        {editing ? (
          <div className="whole">
            <ServiceForm service={service} confined={list.confined} onSave={(_name, edit) => saveService(name, edit, false)} onDone={() => setEditing(false)} />
          </div>
        ) : (
          <>
            <Chain name={title} links={links} calls={calls !== undefined} />
            {state === 'asks' || state === 'refused' ? <Approval project={list.project!} /> : null}
            {state === 'starting' && preset !== undefined && (service.said ?? '') === '' ? <p className="quiet whole">{t('首次启动时下载 MCP 服务及其依赖，用时取决于网络。')}</p> : null}
            {state !== 'starting' || (service.said ?? '') === '' ? null : <Printed text={service.said ?? ''} />}
            {state === 'sign-in' && why !== undefined ? <SignIn words={why.kind === 'sign-in' ? undefined : whyWords(why, state)} /> : null}
            <Handled of={key} title={trouble?.title ?? title} />
            {trouble === undefined ? null : <Broken of={key} trouble={trouble} words={handOver(service, trouble)} onRetry={() => void testService(service)} />}
            {preset !== undefined && isUp(service) && trouble === undefined ? <Examples of={preset.id} title={title} /> : null}
            {preset === undefined && isUp(service) ? <Tools service={service} tools={service.tools ?? []} project={list.project?.path} /> : null}
            {!written ? null : (
              <Facts
                rows={
                  preset !== undefined
                    ? [...presetFacts(preset), service.at === undefined ? undefined : [t('上次测试'), stamp(service.at)], [t('代码中调用'), <code key="called">{`mcp.${service.called ?? name}.*`}</code>]]
                    : [
                        own ? undefined : [t('来自'), t('项目的 .mcp.json')],
                        [address === undefined ? t('命令') : t('地址'), <code key="line">{service.line}</code>],
                        command?.cwd === undefined ? undefined : [t('工作目录'), <code key="cwd">{command.cwd}</code>],
                        command?.writes === undefined ? undefined : [t('可写入'), <code key="writes">{command.writes.join(', ')}</code>],
                        keys.length === 0 ? undefined : [address === undefined ? t('环境变量') : t('请求头'), <code key="keys">{keys.map((one) => one.name).join(', ')}</code>],
                        service.signedIn === undefined ? undefined : [t('登录时间'), stamp(service.signedIn)],
                        service.at === undefined ? undefined : [t('上次测试'), stamp(service.at)],
                        [t('代码中调用'), <code key="called">{`mcp.${service.called ?? name}.*`}</code>],
                      ]
                }
              />
            )}
            {preset !== undefined && isUp(service) ? <Tools service={service} tools={service.tools ?? []} project={undefined} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

/** What the person signs in for; `words`: why the last time came to nothing. */
const SignIn = ({ words }: { readonly words: string | undefined }) => (
  <div className="ext-why ask whole">
    {words === undefined ? null : <p role="alert">{words}</p>}
    <p>{t('地址已连接，登录后可用。登录在浏览器中完成，登录信息保存在本机，不发送给模型。')}</p>
  </div>
);

/** What the project's own file would start, and the person's say on it. */
function Approval({ project }: { readonly project: NonNullable<List['project']> }) {
  const refused = project.said === 'no';
  return (
    <div className="ext-why ask whole" role="group" aria-label={t('批准项目的 MCP 服务')} data-act="project">
      <div>
        <b>{refused ? t('项目的 MCP 服务已拒绝') : t('批准项目的 MCP 服务')}</b>
        <p>{project.said === 'changed' ? t('文件已更改，需重新批准。批准后，Agent 调用时启动以下命令或连接以下地址。') : t('批准后，Agent 调用时启动以下命令或连接以下地址。文件更改后需重新批准。')}</p>
      </div>
      <pre className="out">{startsOf(project.starts)}</pre>
      <div className="ext-btns">
        {refused ? null : (
          <button type="button" className="btn quiet small" data-act="project-no" onClick={() => void approveProject(false)}>
            {t('拒绝')}
          </button>
        )}
        <button type="button" className="btn primary small" data-act="project-yes" onClick={() => void approveProject(true)}>
          {t('批准')}
        </button>
      </div>
    </div>
  );
}

/** Its tools, by whether each is asked about; of one that is kept (`service`), all of them can be let run without asking. `project`: the file it is named in. */
export function Tools({ tools, service, project }: { readonly tools: readonly ServiceTool[]; readonly service?: ServiceView; readonly project?: string | undefined }) {
  const [free, never] = [tools.filter((tool) => tool.may === 'free'), tools.filter((tool) => tool.may === 'never')];
  const asked = tools.filter((tool) => tool.may === 'asks' || tool.may === 'allowed');
  if (tools.length === 0) return null;
  return (
    <div className="ext-two whole">
      <ToolGroup id="free" name={t('只读，自动允许')} tools={free} />
      <ToolGroup id="asks" name={asked.length > 0 && asked.every((tool) => tool.may === 'allowed') ? t('已允许|tools') : t('需要批准')} tools={asked} side={service === undefined ? null : <Whole service={service} project={project} />} />
      <ToolGroup id="never" name={t('已禁止（规则）')} tools={never} />
    </div>
  );
}

/** All the tools of a server run without asking, or are asked about again. */
function Whole({ service, project }: { readonly service: ServiceView; readonly project: string | undefined }) {
  const rules = extending.use((now) => now.rules);
  const [name, setName] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let there = true;
    void ruleNameOf(service, project).then((now) => (there ? setName(now) : undefined));
    return () => {
      there = false;
    };
  }, [service.name, service.project, project]);
  if (rules === undefined || name === undefined) return null;
  const on = wholeAt(rules, name) >= 0;
  const turn = async (): Promise<void> => {
    setBusy(true);
    await letWhole(name, !on);
    setBusy(false);
  };
  return (
    <span className="ext-whole">
      {on ? <span>{t('此服务的全部工具运行前不再请求批准')}</span> : null}
      <button type="button" className="btn quiet small" data-act={on ? 'take-back' : 'let-whole'} title={on ? undefined : t('运行前不再请求批准，包括此服务以后新增的工具')} disabled={busy} onClick={() => void turn()}>
        {on ? t('收回') : t('允许此服务的全部工具')}
      </button>
    </span>
  );
}

/** So many of a group are listed; past that, the rest are counted until asked for. */
const FEW = 6;

function ToolGroup({ id, name, tools, side }: { readonly id: string; readonly name: string; readonly tools: readonly ServiceTool[]; readonly side?: ReactNode }) {
  const [all, setAll] = useState(false);
  if (tools.length === 0) return null;
  const shown = all || tools.length <= FEW ? tools : tools.slice(0, FEW - 1);
  return (
    <section data-may={id}>
      <div className="ext-bar">
        <h4>
          {name}
          <span className="num">{tools.length}</span>
        </h4>
        {side}
      </div>
      <ul className="ext-tools">
        {shown.map((tool) => (
          <li key={tool.name} title={tool.description}>
            <code>{tool.name}</code>
            <span>{tool.description}</span>
          </li>
        ))}
      </ul>
      {shown.length === tools.length ? null : (
        <button type="button" className="ext-more" onClick={() => setAll(true)}>
          {t('其余 {n} 个', { n: tools.length - shown.length })}
        </button>
      )}
    </section>
  );
}
