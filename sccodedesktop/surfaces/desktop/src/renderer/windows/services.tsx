/**
 * The MCP servers: how each stands and what its tools may do, tried, signed in to, turned off; the project's own apart,
 * which start only after the person's yes.
 */

import { memo, useId, useState, type ReactNode } from 'react';

import type { ServiceList, ServiceTool, ServiceView } from '@sccode/session/protocol';

import { Switch, Waiting } from '../controls.tsx';
import { approveProject, extending, removeService, saveService, signIn, signOut, stopService, testService, turnService } from '../extending.ts';
import { mayWords, projectProblem, restOfTools, serviceLine, startsOf } from '../extendwords.ts';
import { Confirm } from '../floating.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { MidPath } from '../midpath.tsx';
import { causeOf } from '../problems.ts';
import { Part } from '../sections.tsx';
import { stamp } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { ServiceForm } from './serviceform.tsx';

export function ServicesPage() {
  const list = extending.use((now) => now.services);
  const [open, setOpen] = useState<string | undefined>();
  if (list === undefined)
    return (
      <div className="late">
        <Waiting />
      </div>
    );
  const rows = (project: boolean): ReactNode => {
    const services = list.services.filter((service) => (service.project === true) === project);
    if (services.length === 0) return null;
    return (
      <ul className="ext-list">
        {services.map((service) => {
          const key = keyOf(service);
          return <ServiceRow key={key} service={service} confined={list.confined} open={open === key} onOpen={setOpen} />;
        })}
      </ul>
    );
  };
  const own = rows(false);
  return (
    <>
      {list.problem === undefined ? null : (
        <div className="ext-card" role="alert">
          <p className="why bad">{t('mcp.json 无法读取，MCP 服务未启用：{why}', { why: causeOf(list.problem) })}</p>
        </div>
      )}
      {list.project === undefined ? null : <OfProject list={list}>{rows(true)}</OfProject>}
      {own === null ? (
        list.project === undefined && list.problem === undefined ? (
          <div className="page-none">
            <p>{t('暂无 MCP 服务。MCP 服务为 Agent 接入其他工具和数据。')}</p>
          </div>
        ) : null
      ) : (
        <Part name={t('个人服务')} count={list.services.filter((service) => service.project !== true).length} note={t('用于所有项目')}>
          {own}
        </Part>
      )}
    </>
  );
}
const keyOf = (service: ServiceView): string => `${service.project === true ? 'project' : 'own'}/${service.name}`;

/** What the project's own file names, and the person's say on it. */
function OfProject({ list, children }: { readonly list: ServiceList; readonly children: ReactNode }) {
  const path = extending.use((now) => now.project);
  const project = list.project!;
  const problem = projectProblem(project);
  const said = project.said === 'yes' || project.said === 'no' ? project.said : undefined;
  return (
    <Part
      name={path === undefined ? t('项目服务') : t('项目服务 · {name}', { name: folderName(path) })}
      count={list.services.filter((service) => service.project === true).length}
      note={problem !== undefined || said === undefined ? t('来自项目的 .mcp.json') : said === 'yes' ? t('来自项目的 .mcp.json · 已批准') : t('来自项目的 .mcp.json · 已拒绝')}
      side={
        problem !== undefined || said === undefined ? null : (
          <button type="button" className="btn quiet small" data-act="project-say" onClick={() => void approveProject(said === 'no')}>
            {said === 'yes' ? t('撤销批准') : t('批准')}
          </button>
        )
      }
    >
      {problem !== undefined ? (
        <p className="why bad ext-asks">{problem}</p>
      ) : said !== undefined ? null : (
        <div className="ext-asks" role="group" aria-label={t('批准项目的 MCP 服务')} data-act="project">
          <p className="why">{project.said === 'changed' ? t('文件已更改，需重新批准。批准后，Agent 调用时启动以下命令或连接以下地址。') : t('批准后，Agent 调用时启动以下命令或连接以下地址。文件更改后需重新批准。')}</p>
          <pre className="well-text">{startsOf(project.starts)}</pre>
          <div className="row">
            <button type="button" className="btn quiet small" onClick={() => void approveProject(false)}>
              {t('拒绝')}
            </button>
            <button type="button" className="btn primary small" onClick={() => void approveProject(true)}>
              {t('批准')}
            </button>
          </div>
        </div>
      )}
      {children}
    </Part>
  );
}

/** Before how it stands: grey while not started yet; none for one not in use. */
const DOT: Readonly<Partial<Record<ServiceView['state'], string>>> = { idle: 'unknown', connected: 'ok', ready: 'ok', failed: 'bad', 'sign-in': 'waiting still', asks: 'waiting still', starting: 'running', 'signing-in': 'running' };

const ServiceRow = memo(function ServiceRow({ service, confined, open, onOpen }: { readonly service: ServiceView; readonly confined: boolean; readonly open: boolean; readonly onOpen: (key: string | undefined) => void }) {
  const id = useId();
  const { name, state } = service;
  const line = serviceLine(service, confined);
  const dot = service.covered === true ? undefined : DOT[state];
  const off = state === 'off' || state === 'refused' || service.covered === true;
  return (
    <li className={`${open ? 'open' : ''}${off ? ' off' : ''}`} data-service={name}>
      <div className="line">
        <button type="button" className="ext-row" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onOpen(open ? undefined : keyOf(service))}>
          <span className="text">
            <span className="name">
              {name}
              {service.line === '' ? null : <span className="kind">{service.address === undefined ? t('本地命令') : t('远程地址')}</span>}
            </span>
            <span className={`why${state === 'failed' ? ' bad' : ''}`} title={line}>
              {dot === undefined ? null : <i className={`dot ${dot}`} />}
              {line}
            </span>
          </span>
          <Icon name="right" />
        </button>
        {state === 'sign-in' && !open ? (
          <button type="button" className="btn quiet small" data-act="sign-in" onClick={() => void signIn(service)}>
            {t('登录')}
          </button>
        ) : null}
        {service.line === '' || service.covered === true || state === 'asks' || state === 'refused' ? null : <Switch label={t('启用 {name}', { name })} on={state !== 'off'} onChange={(on) => void turnService(service, on)} />}
      </div>
      {open ? <ServiceOpen id={id} service={service} confined={confined} onDone={() => onOpen(undefined)} /> : null}
    </li>
  );
});

function ServiceOpen({ id, service, confined, onDone }: { readonly id: string; readonly service: ServiceView; readonly confined: boolean; readonly onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [asked, setAsked] = useState<Element | undefined>();
  const { name, state, keys } = service;
  if (editing) {
    return (
      <div className="indent" id={id}>
        <ServiceForm service={service} confined={confined} onSave={(_name, edit) => saveService(name, edit, false)} onDone={() => setEditing(false)} />
      </div>
    );
  }
  const own = service.project !== true;
  const busy = state === 'starting' || state === 'signing-in';
  const usable = state !== 'asks' && state !== 'refused' && service.line !== '' && service.covered !== true;
  return (
    <div className="indent" id={id}>
      {service.line === '' ? null : (
        <div className="file-head">
          <MidPath className="path" path={service.line} />
          <span className="spacer" />
          <span className="calls">
            {t('代码中调用')} <code>{`mcp.${service.called ?? name}.*`}</code>
          </span>
        </div>
      )}
      {keys.length === 0 ? null : <div className="file-head">{service.address === undefined ? t('环境变量 {names}', { names: keys.map((key) => key.name).join(', ') }) : t('请求头 {names}', { names: keys.map((key) => key.name).join(', ') })}</div>}
      {service.signedIn === undefined ? null : <div className="file-head">{t('{date} 登录', { date: stamp(service.signedIn) })}</div>}
      <Tools tools={service.tools ?? []} />
      <div className="row start">
        {state === 'sign-in' ? (
          <button type="button" className="btn primary small" data-act="sign-in" onClick={() => void signIn(service)}>
            {t('登录')}
          </button>
        ) : null}
        {!usable ? null : busy ? (
          <button type="button" className="btn quiet small" onClick={() => void stopService(service)}>
            {t('停止')}
          </button>
        ) : state === 'off' ? null : (
          <button type="button" className="btn quiet small" data-act="test" onClick={() => void testService(service)}>
            {t('测试连接')}
          </button>
        )}
        {service.signedIn === undefined || busy ? null : (
          <button type="button" className="btn quiet small" onClick={() => void signOut(service)}>
            {t('退出登录')}
          </button>
        )}
        {own && service.line !== '' ? (
          <button type="button" className="btn quiet small" data-act="edit" onClick={() => setEditing(true)}>
            {t('编辑')}
          </button>
        ) : null}
        {own ? (
          <button type="button" className="btn quiet small danger apart" data-act="remove" onClick={(event) => setAsked(event.currentTarget)}>
            {t('移除')}
          </button>
        ) : null}
      </div>
      {asked === undefined ? null : (
        <Confirm
          at={asked}
          title={t('移除 {name}', { name })}
          text={t('服务的配置、密钥和登录信息将从本机删除，无法恢复。')}
          yes={t('移除')}
          onYes={() => {
            onDone();
            void removeService(service);
          }}
          onClose={() => setAsked(undefined)}
        />
      )}
    </div>
  );
}

/** Its tools and whether each is asked about; past a handful, the rest are counted until asked for. */
export function Tools({ tools }: { readonly tools: readonly ServiceTool[] }) {
  const [all, setAll] = useState(false);
  if (tools.length === 0) return null;
  const shown = all || tools.length <= 6 ? tools : tools.slice(0, 5);
  const rest = tools.slice(shown.length);
  return (
    <div className="tools-in">
      <ul className="tool-rows">
        {shown.map((tool) => (
          <li key={tool.name}>
            <span className="grow">
              <span className="path">{tool.name}</span>
              <span className="muted" title={tool.description}>
                {tool.description}
              </span>
            </span>
            <span className={`how${tool.may === 'free' ? ' free' : ''}`}>{mayWords(tool.may)}</span>
          </li>
        ))}
      </ul>
      {rest.length === 0 ? null : (
        <button type="button" className="more" onClick={() => setAll(true)}>
          {restOfTools(rest)}
        </button>
      )}
    </div>
  );
}
