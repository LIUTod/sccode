/**
 * The MCP servers: they hang on sccode, each by a line that says how it stands; the project's own apart, which start
 * only after the person's yes. The one that is chosen: how it stands, what its tools may do, tried, signed in to,
 * turned off, written anew.
 */

import { useState, type ReactNode } from 'react';

import type { ServiceList as List, ServiceTool, ServiceView } from '@sccode/session/protocol';

import { BrandMark } from '../brand.tsx';
import { Switch, Waiting } from '../controls.tsx';
import { approveProject, extending, keyOf, removeService, saveService, signIn, signOut, stopService, testService, turnService } from '../extending.ts';
import { projectProblem, serviceLine, startsOf } from '../extendwords.ts';
import type { MenuItem } from '../floating.tsx';
import { t } from '../i18n.ts';
import type { IconName } from '../icons.tsx';
import { causeOf } from '../problems.ts';
import { lookOf, shortLine, type Look } from '../servicechain.ts';
import { stamp } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { byArrows } from './byarrows.ts';
import { Cap, Facts, Head, Row, Tile } from './extendparts.tsx';
import { ServiceForm } from './serviceform.tsx';

const iconOf = (service: ServiceView): IconName => (service.address === undefined ? 'terminal' : 'cloud');

/** The server that is shown: the one chosen, else the first there is. */
function useShown(list: List | undefined): ServiceView | undefined {
  const server = extending.use((now) => now.server);
  if (list === undefined) return undefined;
  return list.services.find((one) => keyOf(one) === server) ?? list.services.find((one) => one.project !== true) ?? list.services[0];
}

// ---------- the list

/** The line from the trunk to one of them; `last`: the trunk ends there. */
const Branch = ({ look, last }: { readonly look: Look; readonly last: boolean }) => (
  <svg className="ext-branch" aria-hidden="true">
    <path className="trunk" d={last ? 'M24 -8V14' : 'M24 -8V48'} />
    <path className="arm" d={look === 'bad' ? 'M24 14a10 10 0 0010 10M43 24h5' : 'M24 14a10 10 0 0010 10h14'} />
    {look === 'live' ? <path className="run" pathLength={100} d="M24 -8V14a10 10 0 0010 10h14" /> : null}
  </svg>
);

const TONE: Readonly<Partial<Record<Look, 'bad' | 'wait' | 'live'>>> = { bad: 'bad', wait: 'wait', live: 'live' };

export function ServiceList() {
  const list = extending.use((now) => now.services);
  const project = extending.use((now) => now.project);
  const adding = extending.use((now) => now.adding);
  const shown = useShown(list);
  if (list === undefined) return <div className="ext-list late"><Waiting /></div>;
  const [own, theirs] = [list.services.filter((one) => one.project !== true), list.services.filter((one) => one.project === true)];
  const rows = (services: readonly ServiceView[], more: boolean): ReactNode =>
    services.map((service, at) => {
      const look = lookOf(service);
      return (
        <li key={keyOf(service)} data-look={look}>
          <Branch look={look} last={!more && at === services.length - 1} />
          <Row on={!adding && shown === service} off={look === 'off'} name={service.name} words={shortLine(service)} look={TONE[look]} tile={<Tile icon={iconOf(service)} />} data={{ 'data-service': service.name }} onPick={() => extending.set({ server: keyOf(service), adding: false })} />
        </li>
      );
    });
  const good = list.services.filter((one) => ['ok', 'live'].includes(lookOf(one))).length;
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
        {rows(own, theirs.length > 0)}
        {theirs.length === 0 ? null : (
          <li className="ext-parted">
            <svg className="ext-branch" aria-hidden="true">
              <path className="trunk" d="M24 -8V48" />
            </svg>
            <Cap name={project === undefined ? t('项目') : t('项目 · {name}', { name: folderName(project) })} note={t('来自项目的 .mcp.json')} />
          </li>
        )}
        {rows(theirs, false)}
      </ul>
      {problem === undefined ? null : <p className="ext-note bad">{problem}</p>}
    </div>
  );
}

// ---------- the one that is chosen

/** What is chosen, at the right; first of all, that the file they are written in cannot be read. */
export function ServiceShown() {
  const list = extending.use((now) => now.services);
  const shown = useShown(list);
  if (list === undefined) return null;
  if (list.problem !== undefined && shown?.project !== true) {
    return (
      <div className="ext-one">
        <Head tile={<Tile icon="plug" />} name="mcp.json" words={t('无法读取，其中的服务未启用')} dot="bad" />
        <div className="ext-page">
          <p className="bad" role="alert">{causeOf(list.problem)}</p>
        </div>
      </div>
    );
  }
  return shown === undefined ? null : <ServicePage key={keyOf(shown)} service={shown} list={list} />;
}

/** Before how it stands: none while it was not started yet, or is not in use. */
const DOT: Readonly<Record<Look, string | undefined>> = { ok: 'ok', live: 'running', bad: 'bad', wait: 'waiting still', off: undefined, rest: undefined };

function ServicePage({ service, list }: { readonly service: ServiceView; readonly list: List }) {
  const [editing, setEditing] = useState(false);
  const { name, state, keys, command, address } = service;
  const own = service.project !== true;
  const written = service.line !== '';
  const busy = state === 'starting' || state === 'signing-in';
  const usable = written && service.covered !== true && state !== 'asks' && state !== 'refused';
  const items: readonly MenuItem[] = [
    ...(own && written ? [{ id: 'edit', icon: 'rename', name: t('编辑'), run: () => setEditing(true) } satisfies MenuItem] : []),
    ...(service.signedIn === undefined || busy ? [] : [{ id: 'sign-out', icon: 'export', name: t('退出登录'), run: () => void signOut(service) } satisfies MenuItem]),
    ...(own || list.project?.said !== 'yes' ? [] : [{ id: 'project-say', icon: 'undo', name: t('撤销批准'), hint: t('项目的 .mcp.json 中的服务都将停止使用'), run: () => void approveProject(false) } satisfies MenuItem]),
  ];
  return (
    <div className="ext-one" data-of={name}>
      <Head
        tile={<Tile icon={iconOf(service)} />}
        name={name}
        words={serviceLine(service, list.confined)}
        dot={DOT[lookOf(service)]}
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
            {usable ? <Switch label={t('启用 {name}', { name })} on={state !== 'off'} onChange={(on) => void turnService(service, on)} /> : null}
          </>
        }
        items={items}
        remove={!own ? undefined : { title: t('移除 {name}', { name }), text: t('服务的配置、密钥和登录信息将从本机删除，无法恢复。'), yes: t('移除'), run: () => void removeService(service) }}
      />
      <div className="ext-page">
        {editing ? (
          <ServiceForm service={service} confined={list.confined} onSave={(_name, edit) => saveService(name, edit, false)} onDone={() => setEditing(false)} />
        ) : (
          <>
            {state === 'asks' || state === 'refused' ? <Approval project={list.project!} /> : null}
            <Tools tools={service.tools ?? []} />
            {!written ? null : (
              <Facts
                rows={[
                  own ? undefined : [t('来自'), t('项目的 .mcp.json')],
                  [address === undefined ? t('命令') : t('地址'), <code>{service.line}</code>],
                  command?.cwd === undefined ? undefined : [t('工作目录'), <code>{command.cwd}</code>],
                  command?.writes === undefined ? undefined : [t('可写入'), <code>{command.writes.join(', ')}</code>],
                  keys.length === 0 ? undefined : [address === undefined ? t('环境变量') : t('请求头'), <code>{keys.map((key) => key.name).join(', ')}</code>],
                  service.signedIn === undefined ? undefined : [t('登录时间'), stamp(service.signedIn)],
                  service.at === undefined ? undefined : [t('上次测试'), stamp(service.at)],
                  [t('代码中调用'), <code>{`mcp.${service.called ?? name}.*`}</code>],
                ]}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** What the project's own file would start, and the person's say on it. */
function Approval({ project }: { readonly project: NonNullable<List['project']> }) {
  const refused = project.said === 'no';
  return (
    <div className="ext-why ask" role="group" aria-label={t('批准项目的 MCP 服务')} data-act="project">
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

/** Its tools, by whether each is asked about. */
export function Tools({ tools }: { readonly tools: readonly ServiceTool[] }) {
  const [free, never] = [tools.filter((tool) => tool.may === 'free'), tools.filter((tool) => tool.may === 'never')];
  const asked = tools.filter((tool) => tool.may === 'asks' || tool.may === 'allowed');
  return (
    <div className="ext-two">
      <ToolGroup id="free" name={t('只读，自动允许')} tools={free} />
      <ToolGroup id="asks" name={t('需要批准')} tools={asked} />
      <ToolGroup id="never" name={t('已禁止（规则）')} tools={never} />
    </div>
  );
}

/** So many of a group are listed; past that, the rest are counted until asked for. */
const FEW = 6;

function ToolGroup({ id, name, tools }: { readonly id: string; readonly name: string; readonly tools: readonly ServiceTool[] }) {
  const [all, setAll] = useState(false);
  if (tools.length === 0) return null;
  const shown = all || tools.length <= FEW ? tools : tools.slice(0, FEW - 1);
  return (
    <section data-may={id}>
      <h4>
        {name}
        <span className="num">{tools.length}</span>
      </h4>
      <ul className="ext-tools">
        {shown.map((tool) => (
          <li key={tool.name} title={tool.description}>
            <code>{tool.name}</code>
            <span>{tool.description}</span>
            {tool.may === 'allowed' ? <em>{t('已允许|tool')}</em> : null}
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
