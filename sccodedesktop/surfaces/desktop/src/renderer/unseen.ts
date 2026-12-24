/**
 * Pictures of the conversation its model was not sent, as the record says it:
 * which, why, and where in the conversation it is said.
 */

import { t } from './i18n.ts';
import { scanned } from './scanned.ts';
import type { Line } from './store.ts';

type Why = NonNullable<Extract<Line, { kind: 'model' }>['unseen']>[number]['why'];

export interface UnseenPictures {
  /** Where in the record: it is said before what came after it. */
  readonly line: number;
  readonly why: Why;
  /** How many; and the names of those that came with the person's words. */
  readonly count: number;
  readonly names: readonly string[];
}

/** By turn: the pictures its questions went without, those for the same reason together. */
export const unseenIn = (lines: readonly Line[]): ReadonlyMap<number, readonly UnseenPictures[]> => seenIn(lines).found;
const seenIn = scanned<{ readonly found: Map<number, readonly UnseenPictures[]>; readonly names: Map<string, string>; turn: number }>(
  () => ({ found: new Map(), names: new Map(), turn: 0 }),
  (seen, line) => {
    if (line.kind === 'turn-start') seen.turn = line.n;
    if (line.kind === 'said') for (const part of line.parts ?? []) if (part.type === 'image' && part.name !== undefined) seen.names.set(part.path, part.name);
    if (line.kind !== 'model') return;
    for (const why of new Set((line.unseen ?? []).map((one) => one.why))) {
      const its = line.unseen!.filter((one) => one.why === why);
      seen.found.set(seen.turn, [...(seen.found.get(seen.turn) ?? []), { line: line.line, why, count: its.length, names: its.flatMap(({ path }) => seen.names.get(path) ?? []) }]);
    }
  },
);

export function unseenWords({ why, count, names }: UnseenPictures): string {
  if (why === 'model') return t('当前模型不支持读取图片，{n} 张图片未发送', { n: count });
  const name = count === 1 ? names[0] : undefined;
  switch (why) {
    case 'refused':
      return name === undefined ? t('{n} 张图片被模型服务拒绝，未发送', { n: count }) : t('图片 {name} 被模型服务拒绝，未发送', { name });
    case 'large':
      return name === undefined ? t('{n} 张图片超过模型服务的大小上限，未发送', { n: count }) : t('图片 {name} 超过模型服务的大小上限，未发送', { name });
    case 'gone':
      return name === undefined ? t('{n} 张图片的文件已不存在，未发送', { n: count }) : t('图片 {name} 的文件已不存在，未发送', { name });
    case 'format':
      return name === undefined ? t('{n} 张图片的格式不受模型服务支持，未发送', { n: count }) : t('图片 {name} 的格式不受模型服务支持，未发送', { name });
  }
}
