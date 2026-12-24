/**
 * An element of a page a person points at, on its way into the conversation: what says it to a model that does not see
 * the page. Where it is and how large is said as fact; what the page itself says (its tag, its words, the names it is
 * found by, where it says it was written) is framed as the page's words. What the person typed is not among it.
 */

import { fenced } from '../fence.ts';
import type { Box } from './page.ts';
import { plain } from './problems.ts';

/** What is at a place of a page: enough to outline it. */
export interface Pointed {
  readonly tag: string;
  /** In what is in view, in the page's own measure. */
  readonly box: Box;
}
/** The same as `reader.js` tells it whole. */
export interface Found extends Pointed {
  /** Empty for what is neither a control nor given a role by the page. */
  readonly role: string;
  readonly words: string;
  readonly opening: string;
  readonly selector: string;
  /** What it is in, from the nearest: a frame, a shadow root; found there by its own selector. */
  readonly around: readonly { readonly what: string; readonly selector: string; readonly url?: string }[];
}
/** Ready to go with the person's words: facts as text, and a picture when one could be made. */
export interface HandedOver extends Pointed {
  readonly role: string;
  readonly words: string;
  readonly text: string;
  readonly picture?: { readonly name: string; readonly base64: string };
}

/** Where a page of this computer says the element was written. */
export interface Source {
  readonly file: string;
  readonly line?: number;
  readonly component?: string;
}

/** Whether an address is served by this computer: only there a page tells of files the person has. */
export const local = (url: string): boolean => /^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : '') && /^(?:localhost|.+\.localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/.test(new URL(url).hostname);

/**
 * Run on the element in the page's own world, whose scripts leave there where they were written while a page is being
 * developed (React, Vue, Svelte). Only what is told of this very element: none is worked out from what is around it.
 * React from 19 on tells the place as built, whose lines are not the file's: then the file alone is given.
 */
export const SOURCE = `function () {
  const fiber = this[Object.keys(this).find((key) => /^__react(Fiber|InternalInstance)\\$/.test(key))];
  const named = (type) => type?.displayName ?? type?.name ?? type?.__name;
  if (fiber) {
    const component = named(fiber._debugOwner?.type) ?? fiber._debugOwner?.name;
    const at = fiber._debugSource;
    if (at?.fileName) return { file: at.fileName, line: at.lineNumber, component };
    for (const line of String(fiber._debugStack?.stack ?? '').split('\\n').slice(1)) {
      const file = /((?:https?|webpack-internal|file|rsc):[^\\s()]+?)(?::\\d+){1,2}\\)?$/.exec(line)?.[1];
      if (file === undefined || /node_modules|\\.vite\\//.test(file)) continue;
      const path = file.replace(/[?#].*$/, '').replace(/^webpack-internal:\\/+(?:\\([^)]*\\)\\/)?(?:\\.\\/)?/, '').replace(/^https?:\\/\\/[^/]+/, '');
      return /\\.(?:tsx|jsx|ts|vue|svelte)$|\\/src\\//.test(path) ? { file: path, component } : undefined;
    }
    return undefined;
  }
  const vue = this.__vueParentComponent?.type ?? this.__vue__?.$options;
  if (vue?.__file) return { file: vue.__file, component: named(vue) };
  const svelte = this.__svelte_meta?.loc;
  return svelte?.file ? { file: svelte.file } : undefined;
}`;

/** What came back of `SOURCE`, taken for what it is: a page's words. */
export function sourceOf(value: unknown): Source | undefined {
  const { file, line, component } = (value ?? {}) as Record<string, unknown>;
  if (typeof file !== 'string' || file === '' || file.length > 1000) return undefined;
  return { file, ...(typeof line === 'number' && Number.isInteger(line) && line > 0 ? { line } : {}), ...(typeof component === 'string' && component !== '' ? { component: component.slice(0, 100) } : {}) };
}

/** What of a box can be seen, with a little around it and never tiny; undefined when none of it can. */
export function seen(box: Box, view: { readonly width: number; readonly height: number }): (Box & { readonly whole: boolean }) | undefined {
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  const right = Math.min(view.width, box.x + box.width);
  const bottom = Math.min(view.height, box.y + box.height);
  if (right - left < 1 || bottom - top < 1) return undefined;
  const around = (from: number, to: number, most: number): readonly [number, number] => {
    const more = Math.max(8, (64 - (to - from)) / 2);
    const begins = Math.max(0, Math.floor(from - more));
    return [begins, Math.min(most, Math.ceil(to + more)) - begins];
  };
  const [x, width] = around(left, right, view.width);
  const [y, height] = around(top, bottom, view.height);
  return { x, y, width, height, whole: right - left >= box.width - 1 && bottom - top >= box.height - 1 };
}

export function factsOf(page: { readonly number: number; readonly url: string; readonly width: number; readonly height: number }, found: Found, source: Source | undefined, picture: 'whole' | 'part' | undefined): string {
  const { box } = found;
  const at = [box.x, box.y].map((place) => String(Math.round(place))).join(', ');
  const around = found.around.map(({ what, selector, url }) => `, in the ${what}${what === 'frame' ? '' : ' of'} ${selector}${url === undefined ? '' : ` (${url})`}`).join('');
  const lines = [
    `Element: ${found.opening}`,
    found.role === '' ? undefined : `Role: ${found.role}`,
    found.words === '' ? undefined : `Words: ${found.words}`,
    `Selector: ${found.selector}${around}`,
    source === undefined ? undefined : `Source, as the page holds it: ${source.file}${source.line === undefined ? '' : `:${String(source.line)}`}${source.component === undefined ? '' : `, component ${source.component}`}`,
  ];
  return [
    `The person points at an element of page ${String(page.number)} in the browser: ${page.url}`,
    `It is ${String(Math.round(box.width))} × ${String(Math.round(box.height))}, at ${at} of what is in view (${String(page.width)} × ${String(page.height)}).${picture === undefined ? '' : ` A picture of ${picture === 'whole' ? 'it' : 'its part in view'} goes with this.`}`,
    fenced(`page ${String(page.number)}`, plain(lines.filter((line) => line !== undefined).join('\n'))),
  ].join('\n');
}
