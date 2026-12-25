/** 本机环境 (from 关于): what this computer gives sccode, and what it means where something is missing. */

import { useState } from 'react';

import type { ComputerView } from '@sccode/session/protocol';

import { useAnswer } from '../answer.ts';
import { bridge } from '../bridge.ts';
import { CopyWords } from '../ending.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Part, Way } from '../sections.tsx';
import { actions } from '../store.ts';
import { goTo, openConnect } from './nav.ts';
import { Path, usePointed } from './parts.tsx';
import { shortPath } from './paths.ts';
import { howSandbox } from './sandbox.ts';

interface Fact {
  readonly id: string;
  readonly name: string;
  /** There, missing (and what that means), or only a fact. */
  readonly state: 'ok' | 'wait' | 'fact';
  readonly value: string;
  readonly detail?: string | undefined;
  /** What to do about it (`run`: in a terminal), and what the system said. */
  readonly more?: { readonly means: string; readonly how?: string; readonly run?: string; readonly raw?: readonly (readonly [string, string])[] };
}

function factsOf(computer: ComputerView): Fact[] {
  const { sandbox, git, python, browser, shell, models, proxy, proxyFor, proxyUnusable } = computer;
  return [
    sandbox.working
      ? { id: 'sandbox', name: t('沙箱'), state: 'ok', value: t('已开启：命令只能写入项目和临时文件夹') }
      : {
          id: 'sandbox',
          name: t('沙箱'),
          state: 'wait',
          value: t('未开启：命令可写入项目以外的位置'),
          more: { means: t('命令及其启动的进程（包括 Python）不受系统限制：可写入项目以外的位置和 sccode 的数据目录，可读取已保存的密钥。权限规则、批准和文件工具的检查仍然生效。'), ...howSandbox(bridge.platform, sandbox.needs), raw: [['kind', sandbox.kind], ...(sandbox.why === undefined ? [] : [['why', sandbox.why] as const])] },
        },
    git
      ? { id: 'git', name: 'git', state: 'ok', value: t('已安装：撤销可还原命令修改的文件') }
      : { id: 'git', name: 'git', state: 'wait', value: t('未安装：撤销仅还原通过文件工具修改的文件'), more: { means: t('命令修改的文件无法撤销，记忆和技能的变更记录也不保存。'), how: t('安装 git 后重新启动 sccode。') } },
    python === undefined
      ? { id: 'python', name: 'Python', state: 'wait', value: t('未安装：无法使用 Python'), more: { means: t('数据处理和计算改用命令行完成。'), how: t('安装 Python 3 后重新启动 sccode。') } }
      : { id: 'python', name: 'Python', state: 'ok', value: t('已安装：可运行 Python 代码'), detail: shortPath(python, bridge.platform) },
    browser === undefined
      ? { id: 'browser', name: t('浏览器'), state: 'wait', value: t('未找到：无法打开和操作网页'), more: { means: t('仍可读取网页的文字，不能打开页面、点击和填写。'), how: t('安装 Chrome、Edge、Chromium 或 Brave 中的任意一个，然后重新打开此窗口。') } }
      : { id: 'browser', name: t('浏览器'), state: 'ok', value: t('已找到：可打开和操作网页'), detail: browser },
    proxyUnusable !== undefined
      ? { id: 'proxy', name: t('代理'), state: 'wait', value: t('系统设置的 SOCKS 代理暂不支持：直接连接网络'), detail: proxyUnusable, more: { means: t('模型请求、网页访问和命令不经过此代理。'), how: t('在代理软件中开启 HTTP 代理，并设为系统代理。') } }
      : proxy === undefined
        ? { id: 'proxy', name: t('代理'), state: 'fact', value: t('未设置：直接连接网络') }
        : { id: 'proxy', name: t('代理'), state: 'fact', value: proxyFor === undefined ? t('使用代理：模型请求和网页访问经过此代理') : t('部分地址使用代理：{hosts}', { hosts: proxyFor.map((host) => (host === '*' ? t('其他地址') : host)).join(t('、')) }), detail: proxy },
    { id: 'shell', name: t('命令行'), state: 'fact', value: t('命令通过 {shell} 运行', { shell: shell.split(/[\\/]/).at(-1) ?? shell }), detail: shortPath(shell, bridge.platform) },
    models.ready ? { id: 'models', name: t('模型'), state: 'ok', value: t('已配置') } : { id: 'models', name: t('模型'), state: 'wait', value: t('未配置：接入一个模型后才能开始会话') },
  ];
}

function Command({ text }: { readonly text: string }) {
  return (
    <div className="fact-run">
      <pre>{text}</pre>
      <div className="acts">
        <CopyWords text={() => text} label={t('复制命令')} icon />
      </div>
    </div>
  );
}

const useComputer = () => useAnswer(() => actions.ask({ kind: 'computer' }), (answer) => ('computer' in answer ? answer.computer : undefined));

/** The line that leads here, saying how many things want seeing to. */
export function ComputerWay() {
  const computer = useComputer();
  const missing = computer === null || computer === undefined ? undefined : factsOf(computer).filter((fact) => fact.state === 'wait').length;
  return <Way act="computer" name={t('本机环境')} note={t('沙箱、git、Python、浏览器和代理')} value={missing === undefined ? undefined : missing === 0 ? t('正常') : t('{n} 项需要处理', { n: missing })} wait={missing !== undefined && missing > 0} onPress={() => goTo('computer')} />;
}

export function Computer() {
  const computer = useComputer();
  const [open, setOpen] = useState<string | undefined>('sandbox');
  const box = usePointed<HTMLUListElement>('computer');
  if (computer === undefined) return <p className="set-hint">{t('无法读取。')}</p>;
  return (
    <Part name={t('组件')} foot={t('沙箱在后台服务启动时检测；其他项在打开此页时读取。')}>
      <ul className="set-facts" ref={box} data-row="computer" aria-busy={computer === null}>
        {(computer === null ? [] : factsOf(computer)).map((fact) => (
          <li key={fact.id} data-fact={fact.id}>
            <i className={`state-dot ${fact.state}`} />
            <span className="fact">{fact.name}</span>
            <span className="set-name">
              <span>{fact.value}</span>
              {fact.detail === undefined ? null : <Path path={fact.detail} whole={fact.detail} />}
            </span>
            {fact.id === 'models' && fact.state !== 'ok' ? (
              <button type="button" className="btn quiet small" onClick={() => openConnect()}>
                {t('接入模型')}
              </button>
            ) : fact.more === undefined ? null : (
              <button type="button" className="icon" aria-expanded={open === fact.id} aria-label={t('{name}：详情', { name: fact.name })} onClick={() => setOpen(open === fact.id ? undefined : fact.id)}>
                <Icon name={open === fact.id ? 'up' : 'down'} />
              </button>
            )}
            {fact.more === undefined || open !== fact.id ? null : (
              <div className="fact-more">
                <p>{fact.more.means}</p>
                {fact.more.how === undefined ? null : (
                  <>
                    <b>{fact.id === 'sandbox' ? t('开启方法') : t('处理方法')}</b>
                    <p>{fact.more.how}</p>
                  </>
                )}
                {fact.more.run === undefined ? null : <Command text={fact.more.run} />}
                {fact.more.raw === undefined ? null : (
                  <details>
                    <summary>
                      <Icon name="right" />
                      {t('详情')}
                    </summary>
                    <dl>
                      {fact.more.raw.map(([name, value]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Part>
  );
}
