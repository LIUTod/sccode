/**
 * What other apps on this computer have, beside the places of the sessions' window: the apps, then one of them with the
 * kinds of what it has, each chosen as a whole or one by one, then how far it is and what came of it (`bringing.ts`).
 */

import { useEffect, type ReactNode } from 'react';

import type { ImportSource } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { canCome, chosenAs, chosenOf, countOf, FIRST, howMany, KINDS, picksOf, pressed, pressedOne, ranged, standsOf, type Choice, type Has, type Holds, type Kind, type Thing } from '../bringchoice.ts';
import { bring, bringing, bringTo, choose, look, readSessions, seen, stop, type Run } from '../bringing.ts';
import { Segmented, Waiting } from '../controls.tsx';
import { everyWords } from '../every.ts';
import { showPart } from '../extending.ts';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { toggleSmallWindow } from '../panels.tsx';
import { causeOf } from '../problems.ts';
import { Part, Sectioned, Way } from '../sections.tsx';
import { goTo as toSettings, openSettings } from '../settings/nav.ts';
import { Tick } from '../settings/parts.tsx';
import { change, goTo, leave, view } from '../sessionsview.ts';
import { actions } from '../store.ts';
import { dayAndTime } from '../when.ts';
import { Windowed } from '../windowed.tsx';
import { folderName } from '../workbench.tsx';

const NAMES: Readonly<Record<Kind, string>> = {
  sessions: phrase('会话'),
  connections: phrase('模型连接'),
  services: phrase('MCP 服务'),
  skills: phrase('技能'),
  schedules: phrase('定时任务'),
  grown: phrase('Agent 笔记和技能'),
};
/** Said on the app's line: how many it has. */
const COUNTS: Readonly<Record<Kind, string>> = {
  sessions: phrase('{n} 个会话'),
  connections: phrase('{n} 个模型连接'),
  services: phrase('{n} 个 MCP 服务'),
  skills: phrase('{n} 个技能'),
  schedules: phrase('{n} 个定时任务'),
  grown: phrase('{n} 份 Agent 笔记和技能'),
};
/** What is to be known of a kind before it is brought in. */
const ABOUT: Readonly<Partial<Record<Kind, string>>> = {
  connections: phrase('密钥直接保存到本机的 sccode 密钥文件，不会显示'),
  services: phrase('密钥直接保存到本机的服务配置，不会显示'),
  skills: phrase('仅复制文件，不运行其中的脚本'),
  schedules: phrase('导入后为停用状态，需手动启用'),
  grown: phrase('格式相同，按原样导入'),
};
/** Where to look at it after. */
const GO: Readonly<Record<Kind, { readonly name: string; readonly run: () => void }>> = {
  sessions: { name: phrase('查看会话'), run: () => goTo({}) },
  connections: { name: phrase('查看模型'), run: () => (toSettings('models'), openSettings()) },
  services: { name: phrase('查看 MCP 服务'), run: () => (showPart('services'), toggleSmallWindow('skills')) },
  skills: { name: phrase('查看技能'), run: () => (showPart('skills'), toggleSmallWindow('skills')) },
  schedules: { name: phrase('查看定时任务'), run: () => toggleSmallWindow('tasks') },
  grown: { name: phrase('查看自进化记录'), run: () => toggleSmallWindow('grown') },
};
const WHY: Readonly<Record<string, string>> = {
  interface: phrase('不支持此接口'),
  unfinished: phrase('配置不完整'),
  remote: phrase('在其他电脑上启动'),
  theirs: phrase('仅能在原应用中运行'),
  'worked-out': phrase('命令或地址由原应用生成'),
  'too-big': phrase('文件过多或过大'),
  past: phrase('时间已过'),
  months: phrase('不支持按月份限定的时间'),
  'both-days': phrase('不支持同时按日期和星期的时间'),
};
const WITHOUT: Readonly<Record<string, string>> = {
  'sign-in': phrase('需重新登录'),
  headers: phrase('不含自定义请求头'),
  'other-keys': phrase('仅导入第一个密钥'),
  tools: phrase('不含工具的筛选条件'),
  'worked-out': phrase('部分值需手动填写'),
  links: phrase('不含链接的文件'),
  'report-only': phrase('「仅报告」改为写入任务内容'),
  folder: phrase('项目文件夹不存在'),
};

const NONE: Holds = {};
const nameOf = (source: ImportSource): string => source.name;
const toApps = (): void => (seen(), change({ page: {} }));

function Mark({ source }: { readonly source: ImportSource }) {
  return <span className="bring-mark">{source.mark === undefined ? <Icon name="terminal" /> : <img src={source.mark} alt="" {...(source.light === true ? { className: 'light' } : {})} />}</span>;
}

export function BringIn() {
  const { source: id, kind } = view.use((now) => now.page) ?? {};
  const sources = bringing.use((now) => now.sources);
  const run = bringing.use((now) => now.run);
  // Asked again each time it is opened: what is there may have changed; what was known stands until then.
  useEffect(() => void look(), []);
  const source = sources?.find((one) => one.id === (run?.ended === false ? run.source : id));
  if (source === undefined) return <Apps />;
  if (run?.source === source.id) return <Going source={source} run={run} />;
  return kind === undefined ? <App source={source} /> : <OneByOne source={source} kind={kind} />;
}

/** The apps found on this computer, each with how much it has. */
function Apps() {
  const { sources, problem, holds } = bringing.use((now) => now);
  return (
    <Sectioned label={t('从其他应用导入')} name={t('从其他应用导入')} back={{ name: t('会话|tabs'), run: () => goTo({}) }}>
      <div className="page-parts">
        {problem !== undefined ? (
          <p className="set-hint bad" role="alert">
            {t('无法读取：{why}', { why: causeOf(problem) })}
          </p>
        ) : sources === undefined ? (
          <Waiting />
        ) : sources.length === 0 ? (
          <div className="page-none">
            <p>{t('本机未找到可导入的应用。')}</p>
          </div>
        ) : (
          <Part name={t('本机的 {n} 个应用', { n: sources.length })} note={t('只读取，不改动原文件；已存在的内容不重复导入。')}>
            {sources.map((source) => (
              <AppRow key={source.id} source={source} holds={holds[source.id] ?? NONE} />
            ))}
          </Part>
        )}
      </div>
    </Sectioned>
  );
}

function AppRow({ source, holds }: { readonly source: ImportSource; readonly holds: Holds }) {
  const has = KINDS.map((kind) => ({ kind, things: holds[kind]?.things ?? [] })).filter(({ things }) => things.some((one) => one.state !== 'cannot'));
  const said = has.map(({ kind, things }) => t(COUNTS[kind], { n: countOf(things.filter((one) => one.state !== 'cannot')) }));
  const broken = holds.sessions?.why;
  const later = holds.sessions === undefined ? (source.large === true ? t('会话较多，打开后读取') : t('正在读取…')) : broken === undefined ? undefined : t('无法读取：{why}', { why: causeOf(broken) });
  const line = [...said, ...(later === undefined ? [] : [later])].join(' · ') || t('没有可导入的内容');
  return (
    <button type="button" className="bring-app" data-source={source.id} onClick={() => change({ page: { source: source.id } })}>
      <Mark source={source} />
      <span className="set-name bring-name">
        <span className="ell">{nameOf(source)}</span>
        <small className="ell">{line}</small>
      </span>
      {later === undefined && has.length > 0 && has.every(({ kind, things }) => kind === 'grown' || canCome(things).length === 0) && holds.grown?.things.length !== 1 ? <small className="num">{t('已导入')}</small> : null}
      <Icon name="right" />
    </button>
  );
}

/** One app: the kinds of what it has, and the button that brings in what is chosen. */
function App({ source }: { readonly source: ImportSource }) {
  const holds = bringing.use((now) => now.holds[source.id]) ?? NONE;
  const choice = bringing.use((now) => now.choices[source.id]) ?? FIRST;
  const broken = bringing.use((now) => now.broken[source.id]) ?? [];
  useEffect(() => {
    if (source.empty !== true && bringing.get().holds[source.id]?.sessions === undefined) void readSessions(source.id);
  }, [source.id, source.empty]);
  const now = Date.now();
  const kinds = KINDS.flatMap((kind) => ((has) => (has === undefined || (has.things.length === 0 && has.why === undefined) ? [] : [{ kind, has }]))(holds[kind]));
  const n = howMany(picksOf(holds, choice, now));
  return (
    <Sectioned
      label={t('从其他应用导入')}
      name={nameOf(source)}
      back={{ name: t('从其他应用导入'), run: toApps }}
      foot={
        <>
          <button type="button" className="btn primary" data-act="bring" disabled={n === 0} onClick={() => void bring(source.id)}>
            {n === 0 ? t('导入|act') : t('导入 {n} 项', { n })}
          </button>
          <span className="set-hint grow">{t('只读取，不改动原文件；已存在的内容不重复导入。')}</span>
        </>
      }
    >
      <div className="page-parts">
        {broken.length === 0 ? null : (
          <div role="alert">
            {broken.map(({ file, line }) => (
              <p key={file} className="set-hint bad">
                {line === undefined ? t('无法读取 {file}，其中的内容未列出', { file }) : t('无法读取 {file}（第 {line} 行），其中的内容未列出', { file, line })}
              </p>
            ))}
          </div>
        )}
        {kinds.length === 0 && holds.sessions !== undefined ? (
          <div className="page-none">
            <p>{t('没有可导入的内容')}</p>
          </div>
        ) : (
          <Part name={t('选择内容')}>
            {kinds.map(({ kind, has }) => (
              <KindRow key={kind} source={source.id} kind={kind} has={has} choice={choice} now={now} />
            ))}
            {holds.sessions === undefined && source.empty !== true ? <p className="set-hint bring-wait">{t('正在读取会话…')}</p> : null}
          </Part>
        )}
      </div>
    </Sectioned>
  );
}

function KindRow({ source, kind, has, choice, now }: { readonly source: string; readonly kind: Kind; readonly has: Has; readonly choice: Choice; readonly now: number }) {
  const { things, why } = has;
  const [can, chosen] = [canCome(things), chosenOf(kind, things, choice, now)];
  if (why !== undefined)
    return (
      <div className="bring-kind" data-kind={kind}>
        <span className="set-name bring-name">
          <span>{t(NAMES[kind])}</span>
          <small className="bad">{t('无法读取：{why}', { why: causeOf(why) })}</small>
        </span>
      </div>
    );
  const about = ABOUT[kind];
  return (
    <div className="bring-kind" data-kind={kind}>
      <button type="button" role="checkbox" aria-checked={standsOf(kind, things, choice, now)} disabled={can.length === 0} onClick={() => choose(source, (was) => pressed(kind, things, was, now))}>
        <Tick on={can.length === 0 ? false : standsOf(kind, things, choice, now)} />
        <span className="set-name bring-name">
          <span>
            {t(NAMES[kind])}
            <span className="num">{can.length === 0 ? (!things.some((one) => one.state === 'there') ? t('不支持导入') : kind === 'sessions' ? t('已导入') : t('已存在')) : kind === 'grown' ? countOf(can) : t('{n} / {all}', { n: chosen.length, all: can.length })}</span>
          </span>
          {about === undefined || can.length === 0 ? null : <small>{t(about)}</small>}
        </span>
      </button>
      {kind !== 'sessions' || can.length === 0 ? null : (
        <Segmented
          label={t('会话的时间')}
          options={[
            { value: 'late', name: t('最近 30 天') },
            { value: 'ever', name: t('全部') },
          ]}
          value={choice.own.sessions !== undefined || choice.off.has('sessions') ? ('' as 'late') : choice.ever ? 'ever' : 'late'}
          onChange={(value) => choose(source, (was) => ranged(was, value === 'ever'))}
        />
      )}
      {kind === 'grown' ? null : (
        <button type="button" className="link" data-act="one-by-one" onClick={() => change({ page: { source, kind } })}>
          {t('逐项选择')}
        </button>
      )}
    </div>
  );
}

const ROW = 50;

/** All of a kind, chosen one by one. */
function OneByOne({ source, kind }: { readonly source: ImportSource; readonly kind: Kind }) {
  const has = bringing.use((now) => now.holds[source.id]?.[kind]);
  const choice = bringing.use((now) => now.choices[source.id]) ?? FIRST;
  const now = Date.now();
  const things = has?.things ?? [];
  const chosen = new Set(chosenOf(kind, things, choice, now).map((one) => one.key));
  const can = canCome(things);
  const all = chosen.size === 0 ? false : chosen.size === can.length ? true : 'mixed';
  const back = (): void => change({ page: { source: source.id } });
  return (
    <Sectioned
      label={t('从其他应用导入')}
      name={t(NAMES[kind])}
      back={{ name: nameOf(source), run: back }}
      foot={
        <>
          <button type="button" className="btn primary" data-act="chosen" onClick={back}>
            {t('完成')}
          </button>
          <span className="set-hint grow">{t('已选 {n} / {all}', { n: chosen.size, all: can.length })}</span>
        </>
      }
    >
      <div className="page-parts">
        <div className="bring-list">
          {can.length === 0 ? null : (
            <button type="button" className="imp all bring-all" data-act="all" role="checkbox" aria-checked={all} onClick={() => choose(source.id, (was) => chosenAs(kind, was, new Set(all === true ? [] : can.map((one) => one.key))))}>
              <Tick on={all} />
              <span>{t('全选')}</span>
            </button>
          )}
          <Windowed items={things} height={() => ROW} label={t(NAMES[kind])}>
            {(thing) => <ThingRow thing={thing} on={chosen.has(thing.key)} press={() => choose(source.id, (was) => pressedOne(kind, things, was, thing.key, now))} />}
          </Windowed>
        </div>
        {(has?.unread ?? 0) === 0 ? null : <p className="set-hint">{t('{n} 个文件无法读取，未列出。', { n: has!.unread! })}</p>}
        {(has?.older ?? 0) === 0 ? null : <p className="set-hint">{t('另有 {n} 个更早的文件未列出。', { n: has!.older! })}</p>}
      </div>
    </Sectioned>
  );
}

/** Under a thing's name: when and where it was had; where it leads, and what of it stays behind. */
function lineOf({ entry, item }: Thing): string {
  if (entry !== undefined) return [dayAndTime(entry.updated), ...(entry.project === '' ? [] : [folderName(entry.project)]), ...(entry.there ? [] : [t('文件夹不存在')])].join(' · ');
  if (item === undefined) return '';
  const about = item.every === undefined ? item.about : [everyWords(item.every), ...item.about.map(folderName)];
  return [...about, ...(item.key === true ? [t('含密钥')] : []), ...(item.off === true ? [t('已停用')] : []), ...(item.without ?? []).map((one) => t(WITHOUT[one] ?? one))].join(' · ');
}

function ThingRow({ thing, on, press }: { readonly thing: Thing; readonly on: boolean; readonly press: () => void }) {
  const line = lineOf(thing);
  const words = (
    <span className="set-name">
      <span className="ell">{thing.name}</span>
      {line === '' ? null : (
        <small className="ell" title={line}>
          {line}
        </small>
      )}
    </span>
  );
  if (thing.state === 'new')
    return (
      <button type="button" className="imp" role="checkbox" aria-checked={on} onClick={press}>
        <Tick on={on} />
        {words}
        {thing.entry?.session === undefined ? null : <small className="num">{t('导入后有更新')}</small>}
      </button>
    );
  const opens = thing.entry?.session;
  if (opens !== undefined)
    return (
      <button type="button" className="imp" title={t('打开导入的会话')} onClick={() => (leave(), void actions.open(opens))}>
        <i className="dot ok still" />
        {words}
        <small className="num">{t('已导入')}</small>
      </button>
    );
  return (
    <div className={thing.state === 'cannot' ? 'imp still cannot' : 'imp still'}>
      <i className={thing.state === 'there' ? 'dot ok still' : 'dot still'} />
      {words}
      <small className="num">{thing.state === 'cannot' ? t(WHY[thing.item?.why ?? 'unfinished'] ?? '') : t('已存在')}</small>
    </div>
  );
}

/** How far it is; then what came, what did not and why, and the conversations whose folder is to be named. */
function Going({ source, run }: { readonly source: ImportSource; readonly run: Run }) {
  const { at, of, ended, stopping, came, failed, lost, made } = run;
  const kinds = KINDS.filter((kind) => came[kind] !== undefined);
  const n = kinds.reduce((sum, kind) => sum + came[kind]!, 0);
  const said = ended ? t('没有导入新的内容') : stopping ? t('正在停止…') : t('正在导入 {at} / {of}', { at: Math.min(at + 1, of), of });
  let foot: ReactNode;
  if (!ended)
    foot = (
      <button type="button" className="btn quiet" data-act="stop" disabled={stopping} onClick={stop}>
        {t('停止')}
      </button>
    );
  else
    foot = (
      <>
        {made.length === 1 ? (
          <button type="button" className="btn primary" data-act="open" onClick={() => (seen(), leave(), void actions.open(made[0]!))}>
            {t('打开会话')}
          </button>
        ) : made.length > 1 ? (
          <button type="button" className="btn primary" data-act="view" onClick={() => (seen(), goTo({}))}>
            {t('查看会话')}
          </button>
        ) : null}
        <button type="button" className={made.length === 0 ? 'btn primary' : 'btn quiet'} data-act="done" onClick={toApps}>
          {t('完成')}
        </button>
      </>
    );
  return (
    <Sectioned label={t('从其他应用导入')} name={nameOf(source)} {...(ended ? { back: { name: t('从其他应用导入'), run: toApps } } : {})} foot={foot}>
      <div className="page-parts">
        {ended && n > 0 ? null : (
          <div className="bring-going">
            <p role="status">{said}</p>
            {ended ? null : (
              <div className="bring-bar" role="progressbar" aria-valuemin={0} aria-valuemax={of} aria-valuenow={at} aria-label={said}>
                <i style={{ transform: `scaleX(${String(of === 0 ? 0 : at / of)})` }} />
              </div>
            )}
          </div>
        )}
        {!ended || kinds.length === 0 ? null : (
          <Part name={t('已导入 {n} 项', { n })}>
            {kinds.map((kind) => (
              <Way key={kind} act={`view-${kind}`} name={t(NAMES[kind])} value={String(came[kind])} onPress={() => (seen(), GO[kind].run())} />
            ))}
          </Part>
        )}
        {!ended || lost.length === 0 ? null : (
          <Part name={t('原文件夹不存在')} count={lost.reduce((sum, one) => sum + one.things.length, 0)} note={t('选择文件夹现在的位置后导入其中的会话。')}>
            {lost.map(({ folder, things }) => (
              <div key={folder} className="bring-lost" data-folder={folder}>
                <span className="set-name bring-name">
                  <span className="ell" title={folder}>
                    {folder === '' ? t('未记录文件夹') : folderName(folder)}
                  </span>
                  <small>{t('{n} 个会话', { n: things.length })}</small>
                </span>
                <button type="button" className="btn quiet small" data-act="where" onClick={() => void bridge.pickFolder().then((to) => (to === undefined ? undefined : bringTo(folder, to)))}>
                  {t('选择位置…')}
                </button>
              </div>
            ))}
          </Part>
        )}
        {!ended || failed.length === 0 ? null : (
          <Part name={t('未能导入')} count={failed.length}>
            {failed.map(({ name, why }, index) => (
              <div key={index} className="bring-lost">
                <span className="set-name bring-name">
                  <span className="ell">{name}</span>
                  <small className="bad">{causeOf(why)}</small>
                </span>
              </div>
            ))}
          </Part>
        )}
      </div>
    </Sectioned>
  );
}
