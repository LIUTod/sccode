/** The order the skills stand in, and which of them is shown while none was chosen. */

import type { SkillView } from '@sccode/session/protocol';

/** Taken out of use by the program, or back as it was before. */
export const acted = (skill: SkillView): boolean => skill.harm !== undefined || skill.aside !== undefined;
const PLACES = ['home', 'project', 'shared'] as const;
/** As they stand in the list: those the program acted on, then by where they are. */
export const ordered = (skills: readonly SkillView[]): readonly SkillView[] => [...skills.filter(acted), ...PLACES.flatMap((place) => skills.filter((one) => one.place === place && !acted(one)))];

/** The one shown when none is chosen: the first, and that one still when the order changes under it (`was`, by its path). */
export const firstOf = (skills: readonly SkillView[], was: string | undefined): SkillView | undefined => skills.find((one) => one.path === was) ?? ordered(skills)[0];
