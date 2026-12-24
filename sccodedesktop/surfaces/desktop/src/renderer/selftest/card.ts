/**
 * How long a frame may take is said for a person's computer, where a graphics card draws the window. A computer in a
 * test farm often has none: a program does the card's work on the processor, and every frame is many times longer
 * whatever the page does. A virtual computer's card passes the work on to another computer's, shared with others, and
 * is as slow. There what was measured is printed and stands in the report, and no limit is held against it.
 */

import type { Check, Walk } from './kit.ts';

type Asked = NonNullable<Parameters<Walk['step']>[1]>[number];

const INSTEAD = /SwiftShader|Basic Render|llvmpipe|softpipe|software/i;
const VIRTUAL = /paravirtual|virgl|VMware|VirtualBox|Parallels|Hyper-V/i;
/** `name`: what the page is told draws for it; undefined where it may draw nothing of the kind. */
export const drawsWithCard = (name: string | undefined): name is string => name !== undefined && !INSTEAD.test(name) && !VIRTUAL.test(name);

let known: { readonly name: string | undefined } | undefined;
function drawnBy(): string | undefined {
  if (known !== undefined) return known.name;
  const drawing = document.createElement('canvas').getContext('webgl');
  const more = drawing?.getExtension('WEBGL_debug_renderer_info');
  const name: unknown = drawing?.getParameter(more?.UNMASKED_RENDERER_WEBGL ?? drawing.RENDERER);
  drawing?.getExtension('WEBGL_lose_context')?.loseContext();
  known = { name: typeof name === 'string' ? name : undefined };
  console.warn(`the window is drawn by: ${known.name ?? 'no graphics card'}`);
  return known.name;
}

/** A graphics card of this computer's own draws the window. */
export const withCard = (): boolean => drawsWithCard(drawnBy());

export function limitWith(name: string | undefined, what: Check['what'], measured: string, holds: () => boolean): Asked {
  return drawsWithCard(name) ? [what, holds] : [`沒有顯卡，只記下，不判斷：${measured}`, () => true];
}
/** A check of a step: `what` holds where a card draws; elsewhere `measured`, what was measured with its numbers, stands in its place. */
export function limit(what: Check['what'], measured: string, holds: () => boolean): Asked {
  const name = drawnBy();
  if (!drawsWithCard(name)) console.warn(`without a graphics card, not judged: ${measured}`);
  return limitWith(name, what, measured, holds);
}
