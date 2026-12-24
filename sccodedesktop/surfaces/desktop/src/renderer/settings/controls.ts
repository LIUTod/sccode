/** The settings that are one row with its control, by name: a section draws them, and a search gives them where it finds them. */

import type { ComponentType } from 'react';

import type { EntryId } from './entries.ts';

/** `query`: found by a search; the row says its section, and marks the words. */
export type Control = ComponentType<{ readonly query?: string }>;
export type Controls = Partial<Record<EntryId, Control>>;

/** Stands for a setting with no single control. */
export const EMPTY_CONTROL: Control = () => null;
