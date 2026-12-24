/**
 * Choosing several rows of a list, as file managers have it: one, a range from the last one pressed, all; and removing
 * several of them, some of which may be refused. Pure: what asks the host is in `several.ts`.
 */

import { t } from './i18n.ts';

export interface Picked {
  readonly ids: ReadonlySet<string>;
  /** Where a range begins: the row pressed last, whether it was chosen or let go by it, and what was chosen then. */
  readonly from?: { readonly id: string; readonly on: boolean; readonly base: ReadonlySet<string> };
}

export const NONE_PICKED: Picked = { ids: new Set() };

/** One row, chosen or let go. */
export function pickOne(now: Picked, id: string): Picked {
  const ids = new Set(now.ids);
  const on = !ids.delete(id);
  if (on) ids.add(id);
  return { ids, from: { id, on, base: ids } };
}

/** From the row pressed last to this one, all as that one is; the range moves with its end, so drawn back it lets go again. */
export function pickTo(now: Picked, order: readonly string[], id: string): Picked {
  const start = now.from === undefined ? -1 : order.indexOf(now.from.id);
  const end = order.indexOf(id);
  if (now.from === undefined || start < 0 || end < 0) return now.ids.has(id) ? { ...now, from: { id, on: true, base: now.ids } } : pickOne(now, id);
  const ids = new Set(now.from.base);
  for (const one of order.slice(Math.min(start, end), Math.max(start, end) + 1)) {
    if (now.from.on) ids.add(one);
    else ids.delete(one);
  }
  return { ids, from: now.from };
}

export const allOf = (order: readonly string[]): Picked => ({ ids: new Set(order) });

/** Without those that are gone from the list; the same one when none is. */
export function stillThere(now: Picked, there: ReadonlySet<string>): Picked {
  const ids = [...now.ids].filter((id) => there.has(id));
  return ids.length === now.ids.size ? now : { ids: new Set(ids) };
}

export type Removal = { readonly removed: boolean; readonly why?: 'running' | 'carried' | 'elsewhere' };
export interface Left {
  readonly id: string;
  readonly why: NonNullable<Removal['why']> | 'failed';
}
/** Told how many are done; answering true ends it there. */
export type Progress = (done: number) => unknown;

/** One after another. Of those a chosen one carries on, the later goes first: tried again while others still went. */
export async function removeEach(ids: readonly string[], ask: (id: string) => Promise<Removal | undefined>, told: Progress = () => {}): Promise<{ readonly removed: readonly string[]; readonly left: readonly Left[] }> {
  const removed: string[] = [];
  const left: Left[] = [];
  let waiting = ids;
  while (waiting.length > 0) {
    const again: string[] = [];
    for (const id of waiting) {
      const answer = await ask(id);
      if (answer?.removed === true) told(removed.push(id));
      else if (answer?.why === 'carried') again.push(id);
      else left.push({ id, why: answer?.why ?? 'failed' });
    }
    if (again.length === waiting.length) {
      left.push(...again.map((id) => ({ id, why: 'carried' as const })));
      break;
    }
    waiting = again;
  }
  return { removed, left };
}

export function leftWords(left: readonly Left[]): string {
  const of = (why: Left['why']): number => left.filter((one) => one.why === why).length;
  const parts = [
    ...(of('running') > 0 ? [t('{n} 个正在运行', { n: of('running') })] : []),
    ...(of('carried') > 0 ? [t('{n} 个有另开的会话', { n: of('carried') })] : []),
    ...(of('elsewhere') > 0 ? [t('{n} 个正由另一个 sccode 使用', { n: of('elsewhere') })] : []),
    ...(of('failed') > 0 ? [t('{n} 个出错', { n: of('failed') })] : []),
  ];
  return parts.join(t('、'));
}
