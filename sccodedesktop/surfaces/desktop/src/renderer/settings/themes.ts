/** The papers and inks of the two themes as numbers (`styles/app.css` is where they are decided; `themes.test.ts` holds the two together). */

import type { Rgb, Themes } from './legible.ts';

const LIGHT_INKS = { 'fg-2': [69, 76, 92], 'fg-3': [95, 102, 120], accent: [31, 90, 224], wait: [168, 74, 6], ok: [18, 115, 58], bad: [201, 41, 29] } satisfies Record<string, Rgb>;
const DARK_INKS = { 'fg-2': [185, 191, 204], 'fg-3': [150, 157, 176], accent: [107, 155, 255], wait: [245, 165, 36], ok: [70, 210, 127], bad: [255, 122, 110] } satisfies Record<string, Rgb>;

/** What the words' shadow (`--close`) takes of the ground right beside a thin stroke, by its layers: the last as measured in the window, the others below what they do (`selftest/contrast.ts` holds them to it). On a sharp screen the layers lie closer. */
export const CLOSE = { plain: [0, 0.12, 0.2, 0.26, 0.33], sharp: [0, 0.16, 0.26, 0.34, 0.46] } as const;

export const THEMES: Themes = {
  light: { page: [255, 255, 255], lift: { colour: [255, 255, 255], share: 0.55 }, veil: [255, 255, 255], shade: { colour: [22, 27, 38], share: 0.055 }, well: { colour: [22, 27, 38], share: 0.045 }, close: { colour: [255, 255, 255], share: 0 }, strongest: [18, 21, 28], inks: LIGHT_INKS },
  dark: { page: [22, 24, 30], lift: { colour: [255, 255, 255], share: 0.07 }, veil: [8, 10, 16], shade: { colour: [255, 255, 255], share: 0.07 }, well: { colour: [255, 255, 255], share: 0.05 }, close: { colour: [8, 10, 16], share: 0 }, strongest: [237, 239, 244], inks: DARK_INKS },
};

/** The accents a person can choose, in each theme. */
export const ACCENT_INKS: Readonly<Record<string, Readonly<Record<'light' | 'dark', Rgb>>>> = {
  blue: { light: [31, 90, 224], dark: [107, 155, 255] },
  violet: { light: [124, 58, 237], dark: [167, 139, 250] },
  cyan: { light: [14, 116, 144], dark: [34, 211, 238] },
  pink: { light: [190, 24, 93], dark: [244, 114, 182] },
  graphite: { light: [63, 70, 84], dark: [201, 206, 216] },
};
