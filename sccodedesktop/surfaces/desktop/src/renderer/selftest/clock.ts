/** Put into the page while it is measured (`scripts/load/app.mjs`): the clock beside what it does. It reads what is drawn and hears what is pressed; it changes nothing. */

import { watchFrames, type Frames } from './frames.ts';

const round = (value: number): number => Math.round(value * 10) / 10;
const middle = (values: readonly number[], share: number): number => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? 0;
const spread = (values: readonly number[]) => ({ n: values.length, p50: round(middle(values, 0.5)), p95: round(middle(values, 0.95)), max: round(Math.max(0, ...values)) });

/** Heard once the frame under way has been handed over: what is on screen can be read then without laying it out. */
function drawn(then: (ended: number) => void): void {
  requestAnimationFrame(() => {
    const after = new MessageChannel();
    after.port1.onmessage = () => {
      after.port1.close();
      then(performance.now());
    };
    after.port2.postMessage(0);
  });
}

interface Pressed {
  /** When the key went down, by the system. */
  readonly at: number;
  /** From there to the frame with it handed over; and before the page took it up. */
  shown?: number;
  readonly waited: number;
  /** What the page did for it: the time its events took, in which what they change is rendered. The frame after is not in it: when that ends cannot be told apart from waiting for the screen, and frames are watched on their own. */
  work: number;
}
let pressed: Pressed[] = [];
let last: Pressed | undefined;
/** Of the event being heard: when it came in at the window; it goes out there too. */
let came = 0;
const PRESSES = ['keydown', 'compositionupdate'];
const HEARD = [...PRESSES, 'compositionstart', 'compositionend', 'keypress', 'beforeinput', 'input'];
for (const type of HEARD) {
  window.addEventListener(
    type,
    (event) => {
      came = performance.now();
      if (!PRESSES.includes(type)) return;
      const one: Pressed = { at: event.timeStamp, waited: came - event.timeStamp, work: 0 };
      last = one;
      pressed.push(one);
      drawn((ended) => (one.shown = ended - one.at));
    },
    true,
  );
  window.addEventListener(type, () => {
    if (last !== undefined) last.work += performance.now() - came;
  });
}

let clicked: number | undefined;
const click = (event: Event): void => void (clicked ??= event.timeStamp);
for (const type of ['click', 'keydown', 'input']) window.addEventListener(type, click, true);

let stop: (() => Frames) | undefined;
/** The pixels of a box in which nothing stands but the room left for rows not drawn. */
function empty(box: Element): number {
  const { top, bottom } = box.getBoundingClientRect();
  return [...box.querySelectorAll('.undrawn')].reduce((sum, one) => {
    const its = one.getBoundingClientRect();
    return sum + Math.max(0, Math.min(bottom, its.bottom) - Math.max(top, its.top));
  }, 0);
}

let release: (() => { readonly moved: number; readonly lost: number; readonly frames: number }) | undefined;
Object.assign(window, {
  load: {
    frames: () => void (stop = watchFrames()),
    framesSeen: () => stop?.(),
    /** The time from the next press to the first frame in which `holds` holds; `same`: from the press another is already waiting on. */
    when: (holds: string, most = 30_000, same = false): Promise<number | null> => {
      if (!same) clicked = undefined;
      const check = new Function(`return (${holds});`) as () => boolean;
      const end = performance.now() + most;
      return new Promise((done) => {
        const look = (): void => {
          if (performance.now() > end) return done(null);
          if (clicked === undefined || !check()) return void requestAnimationFrame(look);
          drawn(() => done(round(performance.now() - clicked!)));
        };
        requestAnimationFrame(look);
      });
    },
    pressed: () => {
      const all = pressed.filter((one) => one.shown !== undefined);
      pressed = [];
      return { shown: spread(all.map((one) => one.shown!)), waited: spread(all.map((one) => one.waited)), work: spread(all.map((one) => one.work)) };
    },
    /** The scrollbar taken from `from` to `to` (shares of the whole) in so many seconds, moved every frame; how many frames showed room with nothing drawn in it. */
    drag: (find: string, from: number, to: number, seconds: number): Promise<{ readonly frames: number; readonly empty: number }> => {
      const box = document.querySelector(find)!;
      const began = performance.now();
      const seen = { frames: 0, empty: 0 };
      return new Promise((done) => {
        const move = (): void => {
          const share = Math.min(1, (performance.now() - began) / 1000 / seconds);
          box.scrollTop = (box.scrollHeight - box.clientHeight) * (from + (to - from) * share);
          drawn(() => {
            seen.frames += 1;
            if (empty(box) > 40) seen.empty += 1;
            if (share < 1) move();
            else done(seen);
          });
        };
        move();
      });
    },
    /** What is being read, a block in the middle of the view: from here to `released`, by how many pixels it moved between two frames at most, and in how many it was gone. */
    hold: (find: string, blocks: string): string => {
      const box = document.querySelector(find)!;
      const view = box.getBoundingClientRect();
      const within = (): HTMLElement[] => [...box.querySelectorAll<HTMLElement>(blocks)];
      const middleOf = (one: Element): number => Math.abs(one.getBoundingClientRect().top - (view.top + view.height * 0.4));
      let held = within().sort((a, b) => middleOf(a) - middleOf(b))[0]!;
      const words = held.textContent;
      let was = held.getBoundingClientRect().top;
      const seen = { moved: 0, lost: 0, frames: 0 };
      let going = true;
      const look = (): void => {
        if (!going) return;
        seen.frames += 1;
        if (!held.isConnected) held = within().find((one) => one.textContent === words) ?? held;
        if (!held.isConnected) seen.lost += 1;
        else {
          const top = held.getBoundingClientRect().top;
          seen.moved = Math.max(seen.moved, Math.abs(top - was));
          was = top;
        }
        drawn(look);
      };
      drawn(look);
      release = () => ((going = false), { ...seen, moved: round(seen.moved) });
      return words;
    },
    released: () => release?.(),
  },
});
