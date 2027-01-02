/**
 * What is said at the top of the page, one under another: the service being reached, that it had
 * ended by itself, a result that
 * goes by itself, a thing that could not be done (it stays until it is closed, with its cause to read and copy), and
 * the scheduled runs that did not happen while the person was away, as one.
 */

import { useEffect, useId, useState, type ReactNode } from 'react';

import { bench } from './bench.ts';
import { hoursLate, missedWhy } from './benchrows.ts';
import { tail } from './extendwords.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { copiedWords, copyText, useCopied } from './copying.tsx';
import { Leaving } from './leaving.ts';
import { actions, BENCH, useStore, type Message, type Problem } from './store.ts';
import { openTasks } from './taskview.ts';
import { terms } from './terminals.ts';
import { dayAndTime } from './when.ts';

/** A result stays this long, and as long as the pointer is on it. */
const STAYS_MS = 6000;
/** Reaching the service takes less than this as a rule: not said. */
const SOON_MS = 700;

function Reaching() {
  const down = useStore((state) => state.hostDown);
  const connected = useStore((state) => state.connected);
  const [late, setLate] = useState(false);
  const reaching = down || !connected;
  useEffect(() => {
    if (!reaching) return setLate(false);
    const timer = window.setTimeout(() => setLate(true), SOON_MS);
    return () => window.clearTimeout(timer);
  }, [reaching]);
  if (!reaching || !(late || down)) return null;
  return (
    <Leaving className="banner" role="status">
      <i className="dot running" aria-hidden="true" />
      <span>{down ? t('sccode 正在重新启动…') : t('正在连接 sccode…')}</span>
    </Leaving>
  );
}

function Said({ message }: { readonly message: Message }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => actions.unsay(message), STAYS_MS);
    return () => window.clearTimeout(timer);
  }, [message, held]);
  const { text, act, ok, path } = message;
  return (
    <Leaving className="banner" role="status" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      {ok === true ? <i className="dot ok" aria-hidden="true" /> : null}
      <span>
        {text}
        {path === undefined ? null : <span className="path" title={path}> {/^(~|[\\/]|[A-Za-z]:)/.test(path) ? tail(path) : path}</span>}
      </span>
      {act === undefined ? null : (
        <button type="button" className="link" onClick={act.run}>
          {act.label}
        </button>
      )}
    </Leaving>
  );
}

const Close = ({ onClick }: { readonly onClick: () => void }) => (
  <button type="button" className="icon" aria-label={t('关闭')} title={t('关闭')} onClick={onClick}>
    <Icon name="x" />
  </button>
);

function Failed({ problem }: { readonly problem: Problem }) {
  const { what, why, raw, note } = problem;
  // With no words for the cause, the cause as it came is what there is to read.
  const [open, setOpen] = useState(why === undefined);
  const { how, take } = useCopied();
  const id = useId();
  const head = why === undefined ? what : t('{what}：{why}', { what, why });
  return (
    <Leaving as="section" className="banner card" role="alert">
      <header className="banner-head">
        <i className="dot bad" aria-hidden="true" />
        <span className="what" title={head}>
          {head}
        </span>
        {raw.length === 0 ? null : (
          <>
            <button type="button" className="banner-fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
              <Icon name="right" />
              {t('详情')}
            </button>
            <button type="button" className="btn quiet small" onClick={() => take(copyText([head, ...raw].join('\n')))}>
              {copiedWords(how, t('复制详情'))}
            </button>
          </>
        )}
        <Close onClick={actions.closeProblem} />
      </header>
      {(open && raw.length > 0) || note !== undefined ? (
        <div className="banner-body" id={id}>
          {open && raw.length > 0 ? <pre className="banner-raw">{raw.join('\n')}</pre> : null}
          {note === undefined ? null : <p>{note}</p>}
        </div>
      ) : null}
    </Leaving>
  );
}

/** The service ended without meaning to and runs again: what that took away. Sessions say for themselves what broke off in them. */
function Fell() {
  const fell = useStore((state) => state.fell && state.connected && !state.hostDown);
  const ended = terms.use((now) => now.ended);
  const active = useStore((state) => state.active);
  const project = useStore((state) => state.sessions[state.active]?.project);
  if (!fell) return null;
  const here = project !== undefined && ended.some((one) => one.project === project);
  return (
    <Leaving as="section" className="banner card" role="status">
      <header className="banner-head">
        <i className="dot missed" aria-hidden="true" />
        <span className="what">{ended.length === 0 ? t('sccode 意外停止，已重新启动') : t('sccode 意外停止，已重新启动；{n} 个终端已结束', { n: ended.length })}</span>
        {here ? (
          <button type="button" className="link" onClick={() => (actions.closeFell(), actions.showTool(active, 'terminal'))}>
            {t('查看终端')}
          </button>
        ) : null}
        <Close onClick={actions.closeFell} />
      </header>
    </Leaving>
  );
}

/** Not on the workbench: its report of the time away has them. Closed, or seen there, they are not said again. */
function Missed() {
  const missed = bench.use((now) => now.missed);
  const told = bench.use((now) => now.told);
  const active = useStore((state) => state.active);
  const [open, setOpen] = useState(false);
  const id = useId();
  const done = (): void => bench.set({ told: true });
  useEffect(() => {
    if (active === BENCH && missed.length > 0) done();
  }, [active, missed]);
  if (missed.length === 0 || told || active === BENCH) return null;
  const row = (one: (typeof missed)[number]): ReactNode => (
    <li key={one.schedule}>
      <span className="slot">
        <i className="dot missed" />
      </span>
      <span className="grow">
        <span>{one.task}</span>
        <span className="why">{missedWhy(one.why, hoursLate(one.at, one.noted))}</span>
      </span>
      <span className="time">{dayAndTime(one.at)}</span>
    </li>
  );
  return (
    <Leaving as="section" className="banner card" role="status">
      <header className="banner-head">
        <button type="button" className="banner-fold only" aria-expanded={open} aria-controls={id} aria-label={t('详情')} onClick={() => setOpen(!open)}>
          <Icon name="right" />
        </button>
        <span className="what">{t('{n} 个定时任务未运行', { n: missed.length })}</span>
        <button
          type="button"
          className="link"
          onClick={() => {
            done();
            openTasks({ page: 'list' });
          }}
        >
          {t('查看任务')}
        </button>
        <Close onClick={done} />
      </header>
      {open ? (
        <div className="banner-body" id={id}>
          <ul className="rows">{missed.map(row)}</ul>
          <p>{t('错过的运行不再补做，下次按计划运行。')}</p>
        </div>
      ) : null}
    </Leaving>
  );
}

export function Notices() {
  const message = useStore((state) => state.message);
  const problem = useStore((state) => state.problem);
  return (
    <div className="notices">
      <Reaching />
      <Fell />
      {message === undefined ? null : <Said message={message} />}
      {problem === undefined ? null : <Failed key={problem.what} problem={problem} />}
      <Missed />
    </div>
  );
}
