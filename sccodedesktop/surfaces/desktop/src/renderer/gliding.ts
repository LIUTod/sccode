/**
 * How what is written pushes up what stands over it: evenly, not by a line at a time. The layout is the new one at
 * once. What moved for it goes on from where it stood, and every part moves by the same law, so that what ends up where
 * it was does not move on the way either.
 */

import { goes } from './giving.ts';
import { wrote, type Written } from './inputheight.ts';
import { reducedMotion } from './motion.ts';

/** How strongly what moves is drawn to its place, per ms: nearly there (95%) after a fifth of a second. */
const PULL = 0.024;
/** Nearer than this, in px, and slower than this, in px per ms, it is there. */
const NEAR = 0.3;
const SLOW = 0.01;
/** The longest frame that counts: after a stop it goes on from where it was. */
const LONGEST_FRAME_MS = 34;
/** A row goes down no further than this under its place: what is under the end of the view would have it scrolled. */
const UNDER = 80;

/** Told by a view each time it was put somewhere on its way: what floats over it goes along in the same frame, where the scroll itself is told in the next. */
export const GLIDED = 'glided';

/** Something on its way: how far it still is from its place, and how fast that changes. */
export interface Way {
  readonly far: number;
  readonly speed: number;
}
export const THERE: Way = { far: 0, speed: 0 };

/** After `ms`: drawn to its place without going past it. Two that began together and are added up move as one would. */
export function onWay({ far, speed }: Way, ms: number): Way {
  const gone = Math.exp(-PULL * ms);
  const along = speed + PULL * far;
  const next = { far: (far + along * ms) * gone, speed: (speed - PULL * along * ms) * gone };
  return Math.abs(next.far) < NEAR && Math.abs(next.speed) < SLOW ? THERE : next;
}

const further = (way: Way, by: number): Way => (by === 0 ? way : { far: way.far + by, speed: way.speed });

/** What is asked of the view that glides. */
export interface View {
  readonly box: HTMLElement;
  /** What its rows stand in. */
  readonly content: HTMLElement;
  /** Its rows, in order; none where only the view as a whole moves. */
  readonly rows?: () => readonly HTMLElement[];
  /** Whether it still keeps to its end. */
  readonly follows: () => boolean;
  /** What is written in the input. A line more there takes its room at once; what else comes over the input moves the view as it moves itself. */
  readonly typed?: () => Written;
  /** It was put somewhere. */
  readonly seen?: () => void;
}

interface Stood {
  /** Where each row stood in the view, by its name. */
  readonly tops: ReadonlyMap<string, number>;
  readonly tall: number;
  readonly wide: number;
  readonly end: number;
  readonly typed: Written | undefined;
}

/** Keeps a view at its end. */
export class Gliding {
  readonly #view: View;
  #stood: Stood | undefined;
  /** How far the view is over its end. */
  #late: Way = THERE;
  /** The rows that are not at their place. */
  #rows = new Map<HTMLElement, Way>();
  /** The rows drawn, and where each has its place. */
  #order: readonly { readonly row: HTMLElement; readonly top: number; readonly height: number }[] = [];
  #clipped = new Set<HTMLElement>();
  #frame: number | undefined;
  #last = 0;

  constructor(view: View) {
    this.#view = view;
  }

  /** How far the view still is from its end because it is on its way there. */
  get late(): number {
    return this.#late.far;
  }

  /**
   * Something in the view changed its height, or came or went: it is at its end, or `glides` there. Seen for the first
   * time, or laid out for another width, it is there at once.
   */
  toEnd(glides: boolean): void {
    const { box } = this.#view;
    // One that is further from it on its way there (`fromHere`) goes on from where it is.
    const half = box.clientHeight / 2;
    const most = this.#late.far > half ? this.#late.far + half : half;
    const was = this.#stood;
    const now = this.#look();
    if (!glides || was === undefined || was.wide !== now.wide || document.hidden || reducedMotion()) {
      this.#rest();
      box.scrollTop = now.end;
      this.#view.seen?.();
      return;
    }
    if (this.#view.rows === undefined) this.#late = further(this.#late, now.end - was.end);
    else this.#moved(was, now);
    this.#late = { far: Math.min(Math.max(0, this.#late.far), now.end, most), speed: this.#late.speed };
    this.#put();
    this.#go();
  }

  /** Glides to its end from where it is. */
  fromHere(): void {
    const { end } = this.#look();
    this.#rest();
    if (reducedMotion()) return this.toEnd(false);
    this.#late = { far: Math.max(0, end - this.#view.box.scrollTop), speed: 0 };
    this.#go();
  }

  /** What is there now is where it belongs: nothing of it is on its way. */
  stay(): void {
    this.#look();
    this.#rest();
  }

  #look(): Stood {
    const { box, content, rows } = this.#view;
    const end = Math.max(0, box.scrollHeight - box.clientHeight);
    // While what they stand in is itself on its way (`giving.ts`), they tell their place in that.
    this.#order = (rows?.() ?? []).map((row) => ({ row, top: row.offsetTop + (row.offsetParent === content && content !== box ? content.offsetTop : 0), height: row.offsetHeight })).filter(({ height }) => height > 0);
    this.#stood = { tops: new Map(this.#order.map(({ row, top }) => [row.dataset['entry'] ?? '', top - end])), tall: content.offsetHeight, wide: content.offsetWidth, end, typed: this.#view.typed?.() };
    return this.#stood;
  }

  /** By how much each row is now over or under where it stood: what they all are is the view's to make up, the rest their own. */
  #moved(was: Stood, now: Stood): void {
    const by = new Map<HTMLElement, number>();
    let all: number | undefined;
    const from = this.#order[0]?.row.offsetParent === this.#view.box ? 0 : this.#view.box.offsetTop;
    for (const { row, height } of this.#order) {
      const name = row.dataset['entry'] ?? '';
      const before = was.tops.get(name);
      if (before === undefined) continue;
      const moved = before - now.tops.get(name)!;
      by.set(row, moved);
      if (all === undefined && before + height > from) all = moved;
    }
    let common = all ?? 0;
    // As tall as before, and all of it elsewhere: the input under it took room, or gave it back.
    if (was.tall === now.tall) {
      for (const [row, moved] of by) by.set(row, moved - common);
      if (common !== 0 && !wrote(was.typed, now.typed)) goes(this.#view.content, [0, common]);
      common = 0;
    }
    // Shorter, the view has nothing under its end to come up from: the rows come down by themselves.
    const down = Math.min(0, this.#late.far + common);
    const shared = was.tall === now.tall ? 0 : common;
    this.#late = down < 0 ? THERE : further(this.#late, common);
    for (const [row, moved] of by) {
      const own = moved - shared + down;
      if (Math.abs(own) < 0.5) continue;
      const way = further(this.#rows.get(row) ?? THERE, own);
      this.#rows.set(row, { far: Math.max(-this.#view.box.clientHeight / 2, Math.min(UNDER, way.far)), speed: way.speed });
    }
    // What has only now come under a row that is still on its way up goes along with it, not over its words.
    let above: Way = THERE;
    for (const { row } of this.#order) {
      if (!by.has(row) && above.far > 0) this.#rows.set(row, above);
      above = this.#rows.get(row) ?? THERE;
    }
  }

  #go(): void {
    if (this.#frame !== undefined || (this.#late === THERE && this.#rows.size === 0)) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#next);
  }

  readonly #next = (now: number): void => {
    this.#frame = undefined;
    if (!this.#view.follows()) return this.#rest();
    const ms = Math.min(LONGEST_FRAME_MS, Math.max(0, now - this.#last));
    this.#last = now;
    this.#late = onWay(this.#late, ms);
    for (const [row, way] of this.#rows) {
      const next = onWay(way, ms);
      if (next === THERE || !row.isConnected) {
        this.#rows.delete(row);
        row.style.translate = '';
      } else this.#rows.set(row, next);
    }
    this.#put();
    if (this.#late !== THERE || this.#rows.size > 0) this.#frame = requestAnimationFrame(this.#next);
  };

  #put(): void {
    const { box, seen } = this.#view;
    for (const [row, { far }] of this.#rows) row.style.translate = `0 ${far.toFixed(2)}px`;
    this.#clip();
    box.scrollTop = this.#stood!.end - this.#late.far;
    seen?.();
  }

  /** What is new stands where the next row still is: it is uncovered as that one gives way. */
  #clip(): void {
    if (this.#rows.size === 0 && this.#clipped.size === 0) return;
    const now = new Set<HTMLElement>();
    let edge = Infinity;
    for (const { row, top, height } of this.#order.toReversed()) {
      const from = top + (this.#rows.get(row)?.far ?? 0);
      const over = from + height - edge;
      if (over > 0.5) {
        row.style.clipPath = `inset(-100vh -100vw ${Math.min(over, height).toFixed(2)}px)`;
        now.add(row);
      }
      edge = Math.min(edge, from);
    }
    for (const row of this.#clipped) if (!now.has(row)) row.style.clipPath = '';
    this.#clipped = now;
  }

  #rest(): void {
    if (this.#frame !== undefined) cancelAnimationFrame(this.#frame);
    this.#frame = undefined;
    this.#late = THERE;
    for (const row of this.#rows.keys()) row.style.translate = '';
    for (const row of this.#clipped) row.style.clipPath = '';
    this.#rows.clear();
    this.#clipped.clear();
  }
}
