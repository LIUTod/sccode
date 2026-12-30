/**
 * How hard a model is told to think, as the window shows it: only what the model takes (`session/protocol.ts`,
 * `levels`), and always the level in force: the one chosen, else the one its settings give, else its usual one. A
 * model nothing is known of is offered the plain ones, and until one is chosen its service decides. What its service
 * refused is not offered.
 */

import { nearestOf, type SettingsView, type Thinking } from '@sccode/session/protocol';

import { phrase } from './i18n.ts';

type Entry = Pick<SettingsView['models'][string], 'levels' | 'usual' | 'thinking' | 'refused'>;

// The words in these tables are keys: each is translated where it is shown (`t()`), in the language of the moment.
export const LEVEL_NAMES: Readonly<Record<Thinking, string>> = { off: phrase('关'), on: phrase('开|thinking'), minimal: phrase('最低'), low: phrase('低'), medium: phrase('中'), high: phrase('高'), xhigh: phrase('极高'), max: phrase('最高') };
export const LEVEL_NOTES: Readonly<Record<Thinking, string>> = {
  off: phrase('不思考，直接回复。响应最快。'),
  on: phrase('回复前思考，程度由模型决定。'),
  minimal: phrase('极少量思考；响应快，用量少。'),
  low: phrase('少量思考；响应较快，用量较少。'),
  medium: phrase('中等程度思考。强度越高，响应越慢，用量越多。'),
  high: phrase('较多思考；响应较慢，用量较多。'),
  xhigh: phrase('大量思考；响应慢，用量大。'),
  max: phrase('思考不设上限；响应最慢，用量最大。'),
};

/** Every level there is, from the least. */
export const DEPTHS = Object.keys(LEVEL_NAMES) as readonly Thinking[];

const PLAIN: readonly Thinking[] = ['off', 'low', 'medium', 'high'];

export type Fixed = 'none' | 'always' | 'refused';
export const FIXED: Readonly<Record<Fixed, { readonly name: string; readonly note: string }>> = {
  none: { name: phrase('不支持'), note: phrase('此模型不思考，直接回复。') },
  always: { name: phrase('始终开启'), note: phrase('此模型始终思考，强度不可调节。') },
  refused: { name: phrase('由模型服务决定'), note: phrase('服务不接受思考强度设置，强度由服务决定。') },
};

export interface Levels {
  /** What there is to choose from; empty where there is nothing to choose. */
  readonly offered: readonly Thinking[];
  /** The level its next question is asked with; undefined: its service decides, or it does not think. */
  readonly now: Thinking | undefined;
  /** Nothing to choose: it does not think, always does as it sees fit, or its service takes nothing said of it. */
  readonly fixed?: Fixed;
  /** The one chosen, when the model does not have it and `now` is the nearest. */
  readonly instead?: Thinking;
}

const levelIn = (name: string | undefined): Thinking | undefined => (name !== undefined && name in LEVEL_NAMES ? (name as Thinking) : undefined);

/** `chosen`: for the session or for new ones; undefined: the model's own settings decide. */
export function levelsFor(entry: Entry | undefined, chosen: Thinking | undefined): Levels {
  const wanted = chosen ?? levelIn(entry?.thinking);
  const levels = entry?.levels;
  if (entry?.refused === true) return { offered: [], now: undefined, fixed: 'refused' };
  if (levels === undefined) return { offered: PLAIN, now: wanted };
  if (levels.length === 0) return { offered: [], now: undefined, fixed: 'none' };
  if (levels.length === 1) return { offered: [], now: levels[0], fixed: 'always' };
  const now = wanted === undefined ? entry?.usual : nearestOf(levels, wanted);
  return { offered: levels, now, ...(wanted === undefined || now === wanted ? {} : { instead: wanted }) };
}
