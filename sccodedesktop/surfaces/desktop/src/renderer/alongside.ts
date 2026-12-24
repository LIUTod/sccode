/** Another session at work in the project of the one in front: what the line over the input says of it (`alongsideline.tsx`). */

import type { SessionSummary } from '@sccode/session/protocol';

import type { Doings } from './benchrows.ts';
import { within } from './changed.ts';
import { t } from './i18n.ts';
import { called } from './tabwords.ts';

export interface Alongside {
  readonly session: string;
  readonly title: string;
  /** Held on a key or a question of its own: nothing goes on in it until the person has seen to that. */
  readonly held: boolean;
  /** Files changed in both: by this session on the branch it stands on, by the other in the turn it is at. */
  readonly both: readonly string[];
  /** How many more run here; those held on the person do not. */
  readonly more: number;
}

/**
 * The one to name: the one with a file in common first, then the latest that runs. One held on the person changes nothing
 * here: the dot on its tab and the workbench say that it waits, and it is named only for a file both have changed.
 */
export function alongside(from: {
  readonly session: string;
  readonly project: string;
  /** Whose member this session is. */
  readonly lead?: string | undefined;
  readonly mine: readonly string[];
  readonly summaries: readonly SessionSummary[];
  readonly doing: Doings;
  readonly waiting: ReadonlySet<string>;
}): Alongside | undefined {
  const mine = new Set(from.mine);
  const others = from.summaries.flatMap((one): Omit<Alongside, 'more'>[] => {
    if (!one.running || one.project !== from.project || one.id === from.session || one.id === from.lead) return [];
    const held = from.waiting.has(one.id);
    const both = (from.doing[one.id]?.files ?? []).filter((path) => mine.has(path)).map((path) => within(path, from.project));
    return held && both.length === 0 ? [] : [{ session: one.id, title: called(one), held, both }];
  });
  const first = others.find((one) => one.both.length > 0) ?? others[0];
  return first === undefined ? undefined : { ...first, more: others.filter((one) => one !== first && !one.held).length };
}

/** Longer than this a title is cut: the file comes after it. */
const TITLE = 22;
export function alongsideWords({ title: whole, held, both, more }: Alongside): string {
  const [file] = both;
  const title = whole.length > TITLE ? `${whole.slice(0, TITLE - 1).trimEnd()}…` : whole;
  return [
    held ? t('「{title}」在此项目中等待处理', { title }) : t('「{title}」正在此项目中运行', { title }),
    file === undefined ? '' : both.length === 1 ? t('，两个会话都修改过 {file}', { file }) : t('，两个会话都修改过 {file} 等 {n} 个文件', { file, n: both.length }),
    more === 0 ? '' : t('；另有 {n} 个会话在运行', { n: more }),
  ].join('');
}
