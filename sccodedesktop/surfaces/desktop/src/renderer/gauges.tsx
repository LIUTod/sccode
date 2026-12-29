/**
 * The instruments at the top of the workbench: laid out for one session at work, for several, and for none. What stands at
 * the right, the computer and its address, is in the same place in both. Numbers of the sessions come as they are told
 * (`gauges.ts`); the computer is asked every two seconds, only while this is on the page and the window can be seen.
 */

import { useEffect, useMemo, type CSSProperties, type ReactNode } from 'react';

import { bench } from './bench.ts';
import { bridge } from './bridge.ts';
import { ANSWERS, DOTS, dotsOf, gaugesOf, paced, type Full } from './gauges.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { nearly, percent, seconds, tokens } from './meters.ts';
import { useEvery } from './still.ts';
import { useModelTitle } from './modeltitle.ts';
import { actions, onNotice, useStore } from './store.ts';
import { called } from './tabwords.ts';

/** How fast all of them wrote together lately: followed from when the window opened, whatever page is looked at. */
const pace = live<{ readonly speeds: readonly number[] }>({ speeds: [] });
onNotice((notice) => {
  if (notice.notice !== 'doing') return;
  const { speeds } = pace.get();
  const next = paced(speeds, bench.get().doing);
  if (next !== speeds) pace.set({ speeds: next });
});

interface Computer {
  readonly cpu: number;
  readonly own: number;
  readonly memory: { readonly used: number; readonly all: number; readonly own: number };
  readonly ip?: string;
  readonly proxy: boolean;
}
/** As it was read last: shown at once when the workbench comes back. */
const computer = live<{ readonly now?: Computer | undefined }>({});
let reading = false;
async function readComputer(): Promise<void> {
  if (reading) return;
  reading = true;
  try {
    const answer = await actions.ask({ kind: 'program' });
    const now = (await bridge.call('platform.computer', 'program' in answer ? answer.program : undefined)) as Computer | undefined;
    if (now !== undefined) computer.set({ now });
  } catch {
    // What was read last stays.
  } finally {
    reading = false;
  }
}
const EVERY_MS = 2000;
/** So many of one session's latest answers are told of (`session/doing.ts`). */
const ROOM = 20;
function useComputer(): Computer | undefined {
  const tick = useEvery(EVERY_MS);
  useEffect(() => void readComputer(), [tick]);
  return computer.use((all) => all.now);
}

const share = (value: number): string => `${String(percent(value))}%`;
const size = (bytes: number): string => (bytes < 1024 ** 3 ? `${String(Math.round(bytes / 1024 ** 2))} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`);
/** What is not known yet. */
const NONE = '—';

const Level = ({ of, line, over = false }: { readonly of: number; readonly line?: number; readonly over?: boolean }) => (
  <span className={over ? 'gg-level over' : 'gg-level'} aria-hidden="true">
    <i style={{ '--of': Math.min(1, of) } as CSSProperties} />
    {line === undefined ? null : <s style={{ '--line': line } as CSSProperties} />}
  </span>
);
/** `most`: the longest of all that stand together; `room`: for so many there is a place, so that its edges stand still while they come. */
const Bars = ({ of, most, room }: { readonly of: readonly number[]; readonly most: number; readonly room: number }) => (
  <span className="gg-bars" aria-hidden="true">
    {of.map((ms, n) => (
      <i key={n} style={{ '--of': Math.max(0.12, ms / Math.max(most, 1)) } as CSSProperties} />
    ))}
    {Array.from({ length: Math.max(0, room - of.length) }, (_, n) => (
      <i key={of.length + n} className="none" />
    ))}
  </span>
);
const Dots = ({ of }: { readonly of: readonly number[] }) => (
  <span className="gg-dots" aria-hidden="true">
    {dotsOf(of).map((high, n, all) => (
      <i key={n} className={n === all.length - 1 ? 'now' : undefined} style={{ '--high': Math.min(high, DOTS) } as CSSProperties} />
    ))}
  </span>
);

const Cell = ({ name, title, rows = false, children }: { readonly name: string; readonly title?: string | undefined; /** Names of any length before one column of levels. */ readonly rows?: boolean; readonly children: ReactNode }) => (
  <div className={rows ? 'gg-cell gg-rows' : 'gg-cell'} title={title}>
    <h4>{name}</h4>
    {children}
  </div>
);
const One = ({ value, unit }: { readonly value: string; readonly unit?: string | undefined }) => (
  <p className="gg-one">
    <b>{value}</b>
    {unit === undefined ? null : <small>{unit}</small>}
  </p>
);
const Row = ({ name, value, late = false, children }: { readonly name: string; readonly value: string; readonly late?: boolean; readonly children: ReactNode }) => (
  <p className={late ? 'gg-row late' : 'gg-row'}>
    <span title={name}>{name}</span>
    {children}
    <b>{value}</b>
  </p>
);

/** One of the three parts of the box, each over one of the boxes under the stage. */
const Part = ({ children }: { readonly children: ReactNode }) => <div className="gg-part">{children}</div>;

function ComputerCells() {
  const now = useComputer();
  return (
    <Part>
      <Cell name={t('电脑')} rows title={t('每 2 秒更新，只在查看工作台时读取')}>
        <Row name="CPU" value={now === undefined ? NONE : share(now.cpu)}>
          <Level of={now?.cpu ?? 0} />
        </Row>
        <Row name={t('内存')} value={now === undefined ? NONE : share(now.memory.used / now.memory.all)}>
          <Level of={now === undefined ? 0 : now.memory.used / now.memory.all} />
        </Row>
        <p className="gg-sub">{now === undefined ? NONE : t('sccode 占用 {cpu} · {memory}', { cpu: share(now.own), memory: size(now.memory.own) })}</p>
      </Cell>
      <Cell name="IP" title={t('本机在当前网络中的地址，在本机读取')}>
        <One value={now === undefined ? NONE : (now.ip ?? t('未连接网络'))} />
        <p className="gg-sub">{now === undefined ? NONE : now.proxy ? t('经系统代理') : t('未使用系统代理')}</p>
      </Cell>
    </Part>
  );
}
function ComputerLine() {
  const now = useComputer();
  return (
    <>
      <p>
        <small>{t('电脑')}</small>
        <span>CPU</span>
        <b>{now === undefined ? NONE : share(now.cpu)}</b>
        <span>{t('内存')}</span>
        <b>{now === undefined ? NONE : share(now.memory.used / now.memory.all)}</b>
      </p>
      <p>
        <small>IP</small>
        <b>{now === undefined ? NONE : (now.ip ?? t('未连接网络'))}</b>
        {now === undefined ? null : <span>{now.proxy ? t('经系统代理') : t('未使用系统代理')}</span>}
      </p>
    </>
  );
}

const said = ({ share: of }: Full): string => (of === undefined ? NONE : share(of));
/** Where it is handed over, in words. */
const handsOver = ({ line }: Full): string => t('达到 {handoff}% 时先生成交接摘要', { handoff: percent(line) });

export function Gauges() {
  const doing = bench.use((all) => all.doing);
  const summaries = useStore((state) => state.summaries);
  const speeds = pace.use((all) => all.speeds);
  const titled = useModelTitle();
  const gauges = useMemo(() => gaugesOf(doing), [doing]);
  if (gauges.kind === 'rest')
    return (
      <section className="gg-box gg-rest" aria-label={t('仪表')}>
        <ComputerLine />
      </section>
    );
  if (gauges.kind === 'single') {
    const { its, full } = gauges;
    return (
      <section className="gg-box gg-single" aria-label={t('仪表')}>
        <Part>
          <Cell name={t('上下文')} title={handsOver(full)}>
            <One value={said(full)} unit={its === undefined ? undefined : full.share === undefined ? t('已压缩，下一次请求后更新') : `${nearly(its.context.used, its.context.estimated)} / ${tokens(its.context.window)}`} />
            <Level of={full.share ?? 0} line={full.line} over={full.over} />
          </Cell>
          <Cell name={t('速度')} title={t('最近几次请求的输出速度，不含首字等待')}>
            <One value={its?.speed === undefined ? NONE : String(Math.round(its.speed))} unit="tok/s" />
            <Dots of={its?.speeds ?? []} />
          </Cell>
        </Part>
        <Part>
          <Cell name={t('首字延迟')} title={t('最近一次请求；柱形为最近 {n} 次', { n: its?.waits.length ?? 0 })}>
            <One value={its?.firstMs === undefined ? NONE : seconds(its.firstMs)} unit={its === undefined || its.waits.length === 0 ? undefined : t('最近 {n} 次', { n: its.waits.length })} />
            <Bars of={its?.waits.map(([, ms]) => ms) ?? []} most={Math.max(...(its?.waits.map(([, ms]) => ms) ?? [0]))} room={ROOM} />
          </Cell>
          <Cell name={t('缓存命中')} title={t('本会话的输入中来自缓存的部分')}>
            <One value={its?.hit === undefined ? NONE : share(its.hit)} unit={t('本会话|cache')} />
            <Level of={its?.hit ?? 0} />
          </Cell>
        </Part>
        <ComputerCells />
      </section>
    );
  }
  const { count, fullest, speed, models } = gauges;
  const most = Math.max(...models.flatMap(({ waits }) => waits), 1);
  return (
    <section className="gg-box gg-many" aria-label={t('仪表')}>
      <Part>
        <Cell name={t('上下文')} rows title={t('占用最高的 {n} 个会话', { n: fullest.length })}>
          {fullest.map((full) => (
            <Row key={full.session} name={called(summaries.find((one) => one.id === full.session))} value={said(full)}>
              <Level of={full.share ?? 0} line={full.line} over={full.over} />
            </Row>
          ))}
        </Cell>
      </Part>
      <Part>
        <Cell name={t('速度')} title={t('各会话最近几次请求的输出速度相加，不含首字等待')}>
          <One value={speed === 0 ? NONE : String(Math.round(speed))} unit={`tok/s · ${t('{n} 个会话', { n: count })}`} />
          <Dots of={speeds} />
        </Cell>
        <Cell name={t('模型首字延迟')} rows title={t('最近一次请求；柱形为该模型最近的请求')}>
          {models.length === 0 ? <One value={NONE} /> : models.map(({ model, waits, late }) => (
            <Row key={model} name={titled(model)} value={seconds(waits.at(-1)!)} late={late}>
              <Bars of={waits} most={most} room={ANSWERS} />
            </Row>
          ))}
        </Cell>
      </Part>
      <ComputerCells />
    </section>
  );
}
