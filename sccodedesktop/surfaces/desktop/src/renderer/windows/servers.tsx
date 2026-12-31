/**
 * The servers: all of them down the left, hung on sccode as they stand; at the right the one that is chosen, what is
 * wrong with it before all else, then what is read there now and over a day, what runs on it, and what happened. A line
 * from which on the person is told is set on the level itself.
 */

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

import { standIn } from '@sccode/session/standinpath';

import { bench } from '../bench.ts';
import { BrandMark } from '../brand.tsx';
import { bridge } from '../bridge.ts';
import { Segmented, Switch } from '../controls.tsx';
import { extending } from '../extending.ts';
import { openThere } from '../farchoose.ts';
import { Menu, type MenuItem } from '../floating.tsx';
import { shownPath } from '../foldername.ts';
import { folderNames } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { useDoneThere, type DoneThere } from '../machines.tsx';
import { handOverTo, useMending } from '../mending.ts';
import { isFar, signOf } from '../reading.ts';
import { openPage } from '../saved.ts';
import { HeadAdd } from '../sections.tsx';
import { DOT, loadKnown, lookOf, needing, overIn, overLine, projectFor, serverActions, servers, TONE, useServersNear, type ReadingView, type ServerComing, type ServerView } from '../servers.ts';
import { Level } from '../servermark.tsx';
import { aboutOf, ASKED, askLine, askedToLook, lasted, lineOf, linksOf, NAMES, noteWords, otherAsking, projectNames, rate, reachedAt, serviceWords, share, shortWhy, span, togetherWords, triesAgain, unreadWords, troubleTitle, troubleWords, whyWords } from '../serverwords.ts';
import { useSeconds } from '../still.ts';
import { useStore } from '../store.ts';
import { dayAndTime } from '../when.ts';
import { Chain } from './chain.tsx';
import { Ask, Head, Row, Tile, useKeysAfter } from './extendparts.tsx';
import { Handled, OpenSession } from './handled.tsx';
import { Branch } from './services.tsx';

const wordsOf = (one: ServerView, done: DoneThere | undefined): string => (done?.looks === true ? (done.is === 'wait' ? t('sccode 等待批准或回答') : t('sccode 正在检查')) : lineOf(one, done !== undefined));

export function Servers() {
  const { list, adding, open, coming } = servers.use((now) => now);
  const doing = useDoneThere();
  useSeconds();
  useServersNear();
  const shown = list.find(({ name }) => name === open) ?? list[0];
  const adds = adding || shown === undefined;
  return (
    <div className={adding || open !== undefined ? 'ext in' : 'ext'} tabIndex={-1}>
      <aside className="ext-side">
        <div className="ext-list">
          <div className="ext-root">
            <span className="ext-tile mark">
              <BrandMark className="mark" />
            </span>
            <span className="text">
              <b>sccode</b>
              <small>{togetherWords(list, needing(list))}</small>
            </span>
          </div>
          <ul className="ext-tree">
            {list.map((one) => {
              const done = doing.get(one.name);
              const look = lookOf(one, done?.is);
              return (
                <li key={one.name} data-look={look}>
                  <Branch look={look} />
                  <Row on={!adds && one.name === shown?.name} off={look === 'off'} name={one.name} beside={projectNames(one)} words={wordsOf(one, done)} look={TONE[look]} tile={<Tile icon="server" />} data={{ 'data-server': one.name }} onPick={() => servers.set({ open: one.name, adding: false })} />
                </li>
              );
            })}
            {coming === undefined ? null : <Arriving one={coming} on={adds} />}
          </ul>
        </div>
      </aside>
      <section className="ext-main" onClickCapture={(event) => (event.target as Element).closest('[data-act="back"]') !== null && servers.set({ open: undefined, adding: false })}>
        {adds ? <Add /> : <One key={shown.name} one={shown} done={doing.get(shown.name)} />}
      </section>
    </div>
  );
}
/** The one on its way in, among the others: its page is where it was typed. */
function Arriving({ one, on }: { readonly one: ServerComing; readonly on: boolean }) {
  const look = one.asks !== undefined ? 'wait' : one.why !== undefined ? 'bad' : 'live';
  const words = one.asks !== undefined ? askLine(one.asks.kind) : one.why !== undefined ? shortWhy(one.why) : t('正在添加');
  return (
    <li data-look={look}>
      <Branch look={look} />
      <Row on={on} name={one.name} words={words} look={look} tile={<Tile icon="server" />} data={{ 'data-server': one.name }} onPick={() => servers.set({ adding: true })} />
    </li>
  );
}
export function ServersHead() {
  const adding = servers.use((now) => now.adding);
  return (
    <span className="head-acts">
      <HeadAdd name={t('添加服务器')} act="add" on={adding} onPress={() => servers.set({ adding: !adding, notAdded: undefined })} />
    </span>
  );
}

function One({ one, done }: { readonly one: ServerView; readonly done: DoneThere | undefined }) {
  const over = overIn(one);
  const [picked, pick] = useState<ReadingView['id'] | undefined>();
  const [editing, edit] = useState<string | undefined>();
  /** Another file of its key, chosen beside the address; null: none any more; undefined: as it is. */
  const [file, choose] = useState<string | null | undefined>();
  /** Why the address that was given is not taken. */
  const [not, setNot] = useState<string | undefined>();
  // What went over its line stays in sight once it is back under it.
  const [last, keep] = useState(over?.id);
  if (over !== undefined && over.id !== last) keep(over.id);
  const project = projectFor(one, extending.use((now) => now.project));
  const shown = one.readings.find(({ id }) => id === (picked ?? last)) ?? one.readings[0];
  const { name, address, inner, state, asks, net, delay, notes, services, others } = one;
  const reached = state === 'ok' || state === 'over';
  const late = !reached && state !== 'off';
  const patrolled = notes.find(({ kind }) => kind === 'patrol');
  const change = (patch: Parameters<typeof serverActions.change>[1]): void => void serverActions.change(name, patch);
  return (
    <div className="ext-one" data-of={name}>
      <Head
        tile={<Tile icon="server" />}
        name={name}
        words={reachedAt(one)}
        dot={DOT[lookOf(one, done?.is)]}
        side={
          <>
            <button type="button" className="btn quiet" data-act="terminal" onClick={() => void serverActions.terminal(name)}>
              {t('打开终端')}
            </button>
            <button type="button" className="btn quiet" data-act="session" disabled={one.apart} title={one.apart === true ? t('会话不能使用此服务器') : undefined} onClick={() => void serverActions.begin(name, project)}>
              {t('新会话')}
            </button>
          </>
        }
        items={[
          { id: 'edit', icon: 'rename', name: t('修改地址'), run: () => (setNot(undefined), choose(undefined), edit(one.jump === undefined ? address : `${address} -J ${one.jump}`)) },
          { id: 'pause', icon: state === 'off' ? 'play' : 'pause', name: state === 'off' ? t('继续监测') : t('暂停监测'), run: () => change({ paused: state === 'off' ? null : new Date().toISOString() }) },
        ]}
        remove={{ title: t('移除 {name}', { name }), text: t('连接信息、阈值和记录将从本机删除。服务器上没有安装任何内容。'), yes: t('移除'), run: () => serverActions.act(name, 'remove') }}
      />
      <div className="ext-page pair">
        {editing === undefined ? null : (
          <section className="whole">
            <h4>{t('修改地址')}</h4>
            <Ask name="to" label={t('用户@地址')} value={editing} go={t('保存')} primary invalid={not !== undefined && not !== ''} onChange={(value) => (setNot(undefined), edit(value))} onGo={() => void serverActions.move(name, editing, file).then((why) => (why === undefined ? edit(undefined) : setNot(why)))} />
            {not === undefined || not === '' ? null : (
              <p className="bad" role="alert">
                {not}
              </p>
            )}
            <KeyFile file={file === undefined ? one.key : (file ?? undefined)} onChange={(to) => (setNot(undefined), choose(to ?? null))} />
          </section>
        )}
        {reached || state === 'off' ? null : <Chain name={name} links={linksOf(one)} calls={false} />}
        {asks === undefined ? <Trouble one={one} project={project} /> : <Asked name={name} address={address} asks={asks} known />}
        {one.apart === true ? <p className="quiet whole">{t('以密码登录时，Windows 的 SSH 不能共享连接：可监测状态和打开终端，会话无法运行命令。改用密钥登录后可用。')}</p> : null}
        {one.unread === undefined || !reached ? null : (
          <div className="ext-why calm whole" data-is="unread">
            <div>
              <b>{t('已连接，状态不可读取')}</b>
              <p>{unreadWords(one)}</p>
            </div>
            {one.unread === 'rights' && one.said !== undefined ? <Raw text={one.said} /> : null}
          </div>
        )}
        {shown === undefined ? null : (
          <section className={late ? 'sv-well whole late' : 'sv-well whole'} aria-label={t('读数')}>
            <div className="sv-rows">
              {one.readings.map((reading) => (
                <Reads key={reading.id} server={name} reading={reading} about={aboutOf(reading, one.cores)} on={reading.id === shown.id} pick={() => pick(reading.id)} />
              ))}
              <p className="sv-row">
                <span className="sv-name">{t('网络')}</span>
                <span className="sv-net">
                  {t('接收 {n}', { n: net === undefined ? '—' : rate(net.down) })}
                  <span>{t('发送 {n}', { n: net === undefined ? '—' : rate(net.up) })}</span>
                </span>
                <small>{state === 'away' && one.since !== undefined ? t('{time}前的读数', { time: lasted(one.since) }) : delay === undefined ? '' : t('延迟 {n} 毫秒', { n: delay })}</small>
              </p>
            </div>
            <Day reading={shown} />
          </section>
        )}
        <Projects one={one} />
        {(services.length === 0 && one.system === undefined) || one.unread !== undefined ? null : (
          <section>
            <h4>{t('服务和容器')}</h4>
            <ul className="sv-things">
              {services.map((its) => {
                const { words, look } = serviceWords(its);
                return (
                  <li key={`${its.kind} ${its.name}`}>
                    <i className={`dot ${MARK[look]}`} aria-hidden="true" />
                    <span className="ell">{its.name}</span>
                    <small className={look === 'bad' ? 'bad' : undefined}>{words}</small>
                  </li>
                );
              })}
            </ul>
            {others === 0 ? null : <p className="quiet">{t('另有 {n} 个系统服务正常', { n: others })}</p>}
            <p className="quiet">{[one.system, inner === undefined ? undefined : t('内网 {ip}', { ip: inner }), one.up === undefined ? undefined : t('已运行 {time}', { time: span(one.up * 1000) })].filter((part) => part !== undefined).join(' · ')}</p>
          </section>
        )}
        <section>
          <h4>{t('记录')}</h4>
          <ul className="sv-notes">
            {notes.slice(0, NOTES).map((note) => {
              const { words, look } = noteWords(note);
              return (
                <li key={note.at + words}>
                  <time>{dayAndTime(note.at)}</time>
                  <i className={`dot ${MARK[look]}`} aria-hidden="true" />
                  <span>{words}</span>
                  {'session' in note && note.session !== undefined ? <OpenSession id={note.session} /> : null}
                </li>
              );
            })}
          </ul>
        </section>
        <Opened one={one} />
        {one.unread !== undefined ? null : <section className="whole">
          <h4>{t('巡检和通知')}</h4>
          <div className="sv-set">
            <span>
              {t('每天巡检')}
              <small>{one.patrol === undefined ? t('未开启') : [one.patrol, t('只读'), ...(patrolled === undefined ? [] : [t('上次结果：{result}', { result: patrolled.kind === 'patrol' && patrolled.needs > 0 ? t('{n} 项需要处理', { n: patrolled.needs }) : t('正常') })])].join(' · ')}</small>
            </span>
            <Switch label={t('每天巡检')} on={one.patrol !== undefined} onChange={(on) => change({ patrol: on ? PATROL_AT : null })} />
          </div>
          <div className="sv-set">
            <span>
              {t('超过阈值时')}
              <small>{one.looks ? t('检查为只读，每天最多 3 次') : t('发送系统通知，不使用 token')}</small>
            </span>
            <Segmented
              label={t('超过阈值时')}
              options={[
                { value: 'tell', name: t('仅通知') },
                { value: 'look', name: t('通知并检查') },
              ]}
              value={one.looks ? 'look' : 'tell'}
              onChange={(value) => change({ looks: value === 'look' ? true : null })}
            />
          </div>
        </section>}
      </div>
    </div>
  );
}
/** The projects that work with it: those of the sessions that did, and those put here by hand. A new session of each is a press away. */
function Projects({ one: { name, projects } }: { readonly one: ServerView }) {
  const all = useStore((state) => state.projects);
  const [at, setAt] = useState<Element | undefined>();
  const named = folderNames([...projects, ...all]);
  const add = (project: string): void => serverActions.project(name, project);
  const pick = async (): Promise<void> => {
    const folder = await bridge.pickFolder();
    if (folder !== undefined) add(folder);
  };
  // One that lies on another server works there.
  const others = all.filter((path) => !projects.includes(path) && (!isFar(path) || standIn(path)?.server === name));
  const items: (MenuItem | null)[] = [...others.map((path): MenuItem => ({ id: path, icon: signOf(path), name: named.get(path)!, hint: shownPath(path), run: () => add(path) })), ...(others.length === 0 ? [] : [null]), { id: 'pick', icon: 'plus', name: t('选择文件夹…'), run: () => void pick() }, { id: 'there', icon: 'server', name: t('打开此服务器上的文件夹'), run: () => void openThere(at, name) }];
  return (
    <section className="whole">
      <div className="sv-head">
        <h4>{t('项目')}</h4>
        <button type="button" className="btn quiet small" data-act="project" aria-haspopup="menu" aria-expanded={at !== undefined} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
          {t('添加项目')}
        </button>
      </div>
      {at === undefined ? null : <Menu at={at} label={t('添加项目')} items={items} onClose={() => setAt(undefined)} />}
      {projects.length === 0 ? (
        <p className="quiet">{t('会话接入此服务器后，所在的项目会列在这里。')}</p>
      ) : (
        <ul className="sv-projects">
          {projects.map((path) => (
            <li key={path} data-project={path}>
              <Icon name={signOf(path)} />
              <span>
                <b>{named.get(path)}</b>
                <small title={shownPath(path)}>{shownPath(path)}</small>
              </span>
              <button type="button" className="btn quiet small" data-act="begin" onClick={() => void serverActions.begin(name, path)}>
                {t('新会话')}
              </button>
              <button type="button" className="icon" data-act="off" aria-label={t('移除 {name}', { name: named.get(path)! })} title={t('从此服务器移除，不影响项目文件')} onClick={() => serverActions.project(name, path, true)}>
                <Icon name="x" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
/** Its ports on this computer: for the system's browser and other programs here. A session's browser needs none. */
function Opened({ one: { name, ports = [], listens = [] } }: { readonly one: ServerView }) {
  const [typed, type] = useState<string | undefined>();
  // What stands open here already is in the list below.
  const others = listens.filter((its) => !ports.some(({ port }) => port === its.port));
  const port = Number(typed);
  const fits = Number.isInteger(port) && port > 0 && port < 65_536;
  return (
    <section className="whole">
      <div className="sv-head">
        <h4>{t('端口')}</h4>
        <button type="button" className="btn quiet small" data-act="port" aria-expanded={typed !== undefined} onClick={() => (typed === undefined && serverActions.act(name, 'listens'), type(typed === undefined ? '' : undefined))}>
          {t('转发端口')}
        </button>
      </div>
      {typed === undefined ? null : (
        <Ask
          name="port"
          label={t('服务器上的端口，例如 3000')}
          value={typed}
          go={t('转发')}
          primary
          invalid={typed !== '' && !fits}
          onChange={type}
          onGo={() => void (fits && serverActions.port(name, port).then((is) => is && type(undefined)))}
        />
      )}
      {typed === undefined || others.length === 0 ? null : (
        <div className="sv-listens" role="group" aria-label={t('服务器上正在监听')}>
          <small>{t('服务器上正在监听')}</small>
          {others.map((its) => (
            <button key={its.port} type="button" className="btn quiet small" data-listens={its.port} title={t('转发 {name}', { name: String(its.port) })} onClick={() => void serverActions.port(name, its.port)}>
              <b>{its.port}</b>
              {its.by}
            </button>
          ))}
        </div>
      )}
      {ports.length === 0 ? (
        <p className="quiet">{t('转发后，本机的浏览器和其他程序可通过 localhost 访问服务器上的端口。')}</p>
      ) : (
        <ul className="sv-projects">
          {ports.map((its) => (
            <li key={its.here} data-port={its.port}>
              <Icon name="link" />
              <span>
                <b>{`localhost:${String(its.here)}`}</b>
                <small>{t('服务器端口 {n}', { n: its.port })}</small>
              </span>
              <button type="button" className="btn quiet small" data-act="port-page" onClick={() => void openPage(`http://localhost:${String(its.here)}/`)}>
                {t('在系统浏览器中打开')}
              </button>
              <button type="button" className="icon" data-act="port-off" aria-label={t('停止转发 {name}', { name: `localhost:${String(its.here)}` })} title={t('停止转发')} onClick={() => serverActions.portOff(name, its.here)}>
                <Icon name="x" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
const PATROL_AT = '08:00';
/** So many of what happened are in sight. */
const NOTES = 12;

/** What was, or runs by itself: it stands, nothing in it moves. */
const MARK = { ok: 'ok', wait: 'waiting still', bad: 'bad', off: 'unread' } as const;

const [LEAST, MOST] = [0.5, 0.98];
/** So long after its answer a change is in the list as well. */
const TOLD_MS = 400;
/** One reading: as a level, with the line on it that the person can move. Pressed, its day is shown under it. */
function Reads({ server, reading, about, on, pick }: { readonly server: string; readonly reading: ReadingView; readonly about: string; readonly on: boolean; readonly pick: () => void }) {
  const { id, of } = reading;
  const bar = useRef<HTMLSpanElement>(null);
  const [held, hold] = useState<number | undefined>();
  /** What was set last, until it is told back: several quick presses count from it. */
  const [last, keep] = useState<number | undefined>();
  const line = held ?? last ?? reading.line;
  const kept = (value: number): number => Math.min(MOST, Math.max(LEAST, Math.round(value * 100) / 100));
  const at = (event: PointerEvent): number => {
    const { left, width } = bar.current!.getBoundingClientRect();
    return kept((event.clientX - left) / width);
  };
  const set = (to: number): void => {
    keep(to);
    void serverActions.change(server, { lines: { [id]: to } }).then(() => setTimeout(() => keep((now) => (now === to ? undefined : now)), TOLD_MS));
  };
  const keys = (event: KeyboardEvent): void => {
    const by = { ArrowRight: 0.01, ArrowUp: 0.01, ArrowLeft: -0.01, ArrowDown: -0.01 }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    set(kept(line + by));
  };
  const over = overLine({ of, line });
  return (
    <div className="sv-row" data-on={on ? '' : undefined} data-over={over ? '' : undefined}>
      <button type="button" className="sv-name" aria-pressed={on} title={t('查看最近 24 小时')} onClick={pick}>
        {NAMES[id]()}
      </button>
      <span className="sv-bar" ref={bar} data-held={held === undefined ? undefined : ''}>
        <Level of={of} over={over} />
        <button
          type="button"
          className="sv-mark"
          role="slider"
          aria-label={t('{name}的通知阈值', { name: NAMES[id]() })}
          aria-valuemin={LEAST * 100}
          aria-valuemax={MOST * 100}
          aria-valuenow={Math.round(line * 100)}
          aria-valuetext={share(line)}
          title={t('拖动设置通知阈值')}
          style={{ '--at': line } as CSSProperties}
          onPointerDown={(event) => (event.currentTarget.setPointerCapture(event.pointerId), hold(line))}
          onPointerMove={(event) => held !== undefined && hold(at(event))}
          onPointerUp={() => (held !== undefined && held !== (last ?? reading.line) && set(held), hold(undefined))}
          onPointerCancel={() => hold(undefined)}
          onKeyDown={keys}
        >
          <span>{share(line)}</span>
        </button>
      </span>
      <b>{share(of)}</b>
      <small>{about}</small>
    </div>
  );
}

const ROWS = 8;
const DAY_MS = 24 * 3_600_000;
const clock = (ms: number): string => new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
/** A day of one reading, a column of dots for each part of it; where nothing was read there are none. */
function Day({ reading: { id, past, line } }: { readonly reading: ReadingView }) {
  const [at, point] = useState<number | undefined>();
  const now = Date.now();
  const when = (n: number): number => now - DAY_MS + ((n + 1) / past.length) * DAY_MS;
  const value = at === undefined ? undefined : past[at];
  return (
    <figure className="sv-day">
      <figcaption>
        <span>{t('{name} · 最近 24 小时', { name: NAMES[id]() })}</span>
        <small>{at === undefined ? t('阈值 {n}', { n: share(line) }) : `${clock(when(at))} · ${value === null || value === undefined ? t('未监测') : share(value)}`}</small>
      </figcaption>
      <div className="sv-dots" role="img" aria-label={t('{name} · 最近 24 小时', { name: NAMES[id]() })} onPointerLeave={() => point(undefined)}>
        {past.map((one, n) => (
          <i key={n} className={one === null ? 'none' : one >= line ? 'over' : n === past.length - 1 ? 'now' : undefined} data-at={at === n ? '' : undefined} style={{ '--high': one === null ? 0 : Math.max(1, Math.round(one * ROWS)) } as CSSProperties} onPointerEnter={() => point(n)} />
        ))}
      </div>
      <p className="sv-hours" aria-hidden="true">
        {[0, 0.25, 0.5, 0.75].map((part) => (
          <span key={part}>{clock(now - DAY_MS + part * DAY_MS)}</span>
        ))}
        <span>{t('现在')}</span>
      </p>
    </figure>
  );
}

/** What is wrong, and what is done about it, where it stands: told by the program, looked into by the agent, changed after a yes. */
function Trouble({ one, project }: { readonly one: ServerView; readonly project: string | undefined }) {
  const about = { kind: 'machine', name: one.name } as const;
  const handed = useMending(about) !== undefined;
  const watched = useWatched(one);
  useKeysAfter(handed);
  if (handed) return <Handled of={about} />;
  const { state, why } = one;
  if (state !== 'away' && (state !== 'over' || one.quiet === true)) return <Watched session={watched} />;
  const away = state === 'away';
  const look = (
    <button type="button" className={`btn ${away ? 'quiet' : 'primary'} small`} data-act="look" onClick={() => void handOverTo(about, askedToLook(one), project)}>
      {t('检查原因')}
    </button>
  );
  return (
    <>
      <Watched session={watched} />
      <div className={away ? 'ext-why whole' : 'ext-why ask whole'} role="alert">
        <div>
          <b>{away ? t('{why}，已持续 {time}', { why: shortWhy(why), time: lasted(one.since) }) : troubleTitle(one)}</b>
          <p>{away ? `${whyWords(why, one.address, one.said)}${triesAgain(why) ? t('每 30 秒重试一次，恢复后继续监测。') : ''}` : troubleWords(one)}</p>
        </div>
        {away ? <Said by={one} /> : null}
        <div className="ext-btns">
          {away ? (
            <button type="button" className="btn primary small" data-act="retry" onClick={() => serverActions.act(one.name, 'retry')}>
              {t('立即重试')}
            </button>
          ) : null}
          {watched !== undefined || (away && !triesAgain(why)) ? null : look}
          {away ? null : (
            <button type="button" className="btn quiet small" data-act="quiet" onClick={() => serverActions.act(one.name, 'hush')}>
              {t('恢复前不再提示')}
            </button>
          )}
        </div>
        {away && !triesAgain(why) ? null : <p className="quiet">{t('检查只读取信息。需要更改服务器时，每条命令单独请求批准。')}</p>}
      </div>
    </>
  );
}
/** What ssh said, as it said it, where the words here do not say it all. */
const Said = ({ by: { why, said } }: { readonly by: Pick<ServerView, 'why' | 'said'> }) =>
  said === undefined || why === undefined || !['other', 'closed', 'changed', 'denied'].includes(why) ? null : <Raw text={said} />;
const Raw = ({ text }: { readonly text: string }) => (
  <pre className="out" tabIndex={0} aria-label={t('原始输出')}>
    {text}
  </pre>
);
/** The session in which sccode looks into it by itself, as the person set it to: for as long as that goes on. */
function useWatched({ notes }: ServerView): string | undefined {
  const doing = bench.use((now) => now.doing);
  return notes.flatMap((note) => ('session' in note && note.session !== undefined && doing[note.session]?.turn?.by === 'schedule' ? [note.session] : []))[0];
}
function Watched({ session }: { readonly session: string | undefined }) {
  if (session === undefined) return null;
  return (
    <div className="ext-why calm whole ext-hand" data-is="works">
      <div className="ext-doing">
        <i className="dot running" />
        <b role="status">{t('sccode 正在检查')}</b>
        <span className="ext-meta">{t('只读')}</span>
        <OpenSession id={session} />
      </div>
    </div>
  );
}

/** What ssh asks, where it stands: whether its key is the right one, or what only the person knows. `known`: it is one of theirs already. */
function Asked({ name, address, asks, known = false }: { readonly name: string; readonly address: string; readonly asks: NonNullable<ServerView['asks']>; readonly known?: boolean }) {
  const [typed, type] = useState('');
  const { kind, text, key, again } = asks;
  const server = known ? name : undefined;
  const { title, label } = ASKED[kind];
  useKeysAfter(`${kind} ${text}`);
  const no = (
    <button type="button" className="btn quiet small" data-act="ask-no" onClick={() => (known ? serverActions.answer(server) : serverActions.leave())}>
      {t('取消')}
    </button>
  );
  return (
    <div className="ext-why ask whole" role="group" aria-label={t(title)}>
      <div>
        <b>{t(title)}</b>
        <p>{kind === 'print' ? t('首次连接 {at}。指纹与服务器上的一致时再确认。', { at: otherAsking(text, address) ?? address }) : again === true ? t('上次输入的内容未被接受。') : text}</p>
      </div>
      {kind === 'print' ? (
        <>
          <pre className="out">{key === undefined ? text : `${key.kind}  ${key.print}`}</pre>
          <div className="ext-btns">
            <button type="button" className="btn primary small" data-act="print-yes" onClick={() => serverActions.answer(server, 'yes')}>
              {t('确认')}
            </button>
            {no}
          </div>
        </>
      ) : (
        <>
          <Ask name="secret" label={t(label)} value={typed} go={t('继续')} primary secret onChange={type} onGo={() => (serverActions.answer(server, typed), type(''))} />
          <div className="ext-btns">{no}</div>
          <p className="quiet">{kind === 'code' ? t('仅用于这次登录。') : t('只保存在内存中，不写入磁盘；sccode 后台停止后需重新输入。')}</p>
        </>
      )}
    </div>
  );
}

/** The file of its key, where it has one of its own: where that is, chosen in the system's dialog. */
function KeyFile({ file, onChange }: { readonly file: string | undefined; readonly onChange: (file: string | undefined) => void }) {
  const pick = async (): Promise<void> => {
    const picked = (await bridge.call('servers.pick-key')) as string | undefined;
    if (picked !== undefined) onChange(picked);
  };
  // Its name first: of a long way there the end is what goes out of sight.
  const cut = file === undefined ? 0 : Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return (
    <div className="sv-set sv-key">
      <span>
        {t('密钥文件（可选）')}
        {file === undefined ? <small>{t('也可粘贴带 -i 的 ssh 命令。只保存文件的位置，不保存内容。')}</small> : <small className="path" title={file}>{`${file.slice(cut + 1)} · ${shownPath(file.slice(0, cut))}`}</small>}
      </span>
      <button type="button" className="btn quiet small" data-act="key" onClick={() => void pick()}>
        {t('选择密钥文件')}
      </button>
      {file === undefined ? null : (
        <button type="button" className="icon" data-act="key-off" aria-label={t('移除密钥文件')} title={t('移除密钥文件')} onClick={() => onChange(undefined)}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}
/** A new one: chosen from those this computer knows, or written in a line; then its way in, a part at a time. */
function Add() {
  const { known, coming, notAdded, adding } = servers.use((now) => now);
  const [typed, type] = useState('');
  /** What was given last: tried again as it was. */
  const [last, keep] = useState<{ readonly to: string; readonly known: boolean; readonly key: string | undefined } | undefined>();
  const [file, choose] = useState<string | undefined>();
  useEffect(() => void loadKnown(), []);
  const page = useRef<HTMLDivElement>(null);
  // Asked for by its key, it is written at once; the empty window leaves the keys where they were.
  useEffect(() => {
    if (adding) page.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [adding]);
  useKeysAfter(coming === undefined);
  const connect = (to: string, theirs = false, key?: string): void => {
    keep({ to, known: theirs, key });
    void serverActions.add(to, theirs, key);
  };
  return (
    <div className="ext-one" ref={page}>
      <div className="ext-page sv-add">
        <section>
          <h4>{t('添加服务器')}</h4>
          <Ask name="at" label={t('用户@地址，例如 deploy@192.0.2.10')} value={typed} go={t('连接')} primary invalid={notAdded !== undefined} onChange={(value) => (type(value), servers.set({ notAdded: undefined }))} onGo={() => connect(typed.trim(), false, file)} />
          {notAdded === undefined ? null : (
            <p className="bad" role="alert">
              {notAdded}
            </p>
          )}
          <KeyFile file={file} onChange={(to) => (choose(to), servers.set({ notAdded: undefined }))} />
          <p className="quiet">{t('使用系统的 SSH 连接。服务器上不安装任何内容，也不需要 root 权限。')}</p>
        </section>
        {coming === undefined ? null : (
          <>
            <Chain name={coming.name} links={linksOf(coming)} calls={false} />
            {coming.asks !== undefined ? <Asked name={coming.name} address={coming.address} asks={coming.asks} /> : coming.why === undefined ? null : <NotIn one={coming} again={() => connect(last?.to ?? coming.address, last?.known, last?.key ?? coming.key)} />}
          </>
        )}
        {coming !== undefined || known.length === 0 ? null : (
          <section>
            <h4>{t('本机 SSH 配置中的主机')}</h4>
            <ul className="sv-known">
              {known.map(({ name, to, port }) => (
                <li key={name}>
                  <Tile icon="server" />
                  <span>
                    <b>{name}</b>
                    <small>{port === undefined ? to : `${to}:${String(port)}`}</small>
                  </span>
                  <button type="button" className="btn quiet small" data-host={name} onClick={() => (type(''), connect(name, true, file))}>
                    {t('连接')}
                  </button>
                  <button type="button" className="icon" data-act="unlist" aria-label={t('移除 {name}', { name })} title={t('移除')} onClick={() => void serverActions.unlist(name)}>
                    <Icon name="x" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="quiet">{t('来自 ~/.ssh/config，仅读取名称和地址，不读取私钥。移除不更改该文件，之后仍可输入名称连接。')}</p>
          </section>
        )}
      </div>
    </div>
  );
}
function NotIn({ one, again }: { readonly one: ServerComing; readonly again: () => void }) {
  return (
    <div className="ext-why whole" role="alert">
      <div>
        <b>{shortWhy(one.why)}</b>
        <p>{whyWords(one.why, one.address, one.said)}</p>
      </div>
      <Said by={one} />
      <div className="ext-btns">
        <button type="button" className="btn primary small" data-act="retry" onClick={again}>
          {t('重试')}
        </button>
        <button type="button" className="btn quiet small" data-act="ask-no" onClick={() => serverActions.leave()}>
          {t('取消')}
        </button>
      </div>
    </div>
  );
}
