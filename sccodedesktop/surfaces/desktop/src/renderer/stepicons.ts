/** An icon for each kind of step (`session/words.ts`, `kindOfStep`), where steps stand under each other and a glance is to tell them apart. */

import type { Verb } from '@sccode/session/words';

import type { IconName } from './icons.tsx';

export const STEP_ICONS: Readonly<Record<Verb, IconName>> = {
  read: 'doc',
  write: 'rename',
  edit: 'rename',
  run: 'terminal',
  python: 'terminal',
  terminal: 'terminal',
  type: 'terminal',
  watch: 'terminal',
  fetch: 'browser',
  browse: 'browser',
  search: 'search',
  recall: 'search',
  service: 'plug',
  member: 'members',
  ask: 'question',
  remember: 'book',
  seed: 'sprout',
  schedule: 'clock',
  todo: 'list',
  compact: 'compress',
  other: 'chip',
};
