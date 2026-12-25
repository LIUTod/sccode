/**
 * What changes in its place by a short roll (`turnline.tsx`): the new comes up in its place as the old goes on up and
 * out of sight. Where words count, the words stand and only the digits that are others roll: up as a number grows, down as
 * it gets less. The compositor moves it; what is read, copied and searched is the new one alone.
 */

import { memo, useState, type ReactNode } from 'react';

/** What stands there, what stood there before the last roll, and how often it rolled. */
export interface Turned<T> {
  readonly now: T;
  readonly was?: T;
  readonly turn: number;
}

/** What stands there once it is `value`. `stays`: it is the same thing said anew, and nothing rolls. */
export function turnedTo<T>(at: Turned<T>, value: T, stays: (was: T, now: T) => boolean): Turned<T> {
  if (Object.is(at.now, value)) return at;
  return stays(at.now, value) ? { ...at, now: value } : { now: value, was: at.now, turn: at.turn + 1 };
}

export function useTurned<T>(value: T, stays: (was: T, now: T) => boolean): Turned<T> {
  const [at, setAt] = useState<Turned<T>>({ now: value, turn: 0 });
  const next = turnedTo(at, value, stays);
  if (next !== at) setAt(next);
  return next;
}

/** A place that rolls: what stands there now, and what went out with the last roll. */
export function Rolls({ turn, was, down = false, children }: { readonly turn: number; readonly was?: ReactNode; readonly down?: boolean; readonly children: ReactNode }) {
  return (
    <span key={turn} className={turn === 0 ? 'rolls' : down ? 'rolls down' : 'rolls up'}>
      <span className="rolls-now">{children}</span>
      {was === undefined ? null : (
        <span className="rolls-was" aria-hidden="true">
          {was}
        </span>
      )}
    </span>
  );
}

/** Words of a line; `lit`: written by the style, so that they are in the page once. */
const Text = ({ text, lit }: { readonly text: string; readonly lit: boolean }) => (lit ? <span data-said={text} /> : text);

const NUMBER = /(\d[\d,]*)/;
/** Words with every number in them left out: what stands while they count. */
export const shapeOf = (text: string): string => text.split(NUMBER).map((part, at) => (at % 2 === 0 ? part : '#')).join('');
const valueOf = (number: string): number => Number(number.replaceAll(',', ''));

const Digit = memo(function Digit({ digit, down, lit }: { readonly digit: string; readonly down: boolean; readonly lit: boolean }) {
  const { now, was, turn } = useTurned(digit, () => false);
  return (
    <span className="rolls-digit">
      <Rolls turn={turn} was={was === undefined ? undefined : <Text text={was} lit />} down={down}>
        <Text text={now} lit={lit} />
      </Rolls>
    </span>
  );
});

const Digits = memo(function Digits({ number, lit }: { readonly number: string; readonly lit: boolean }) {
  const [at, setAt] = useState({ number, down: false });
  const next = at.number === number ? at : { number, down: valueOf(number) < valueOf(at.number) };
  if (next !== at) setAt(next);
  // Each by its place from the last: the units stay the units when tens come.
  return [...number].map((one, n) => (one === ',' ? <Text key={number.length - n} text="," lit={lit} /> : <Digit key={number.length - n} digit={one} down={next.down} lit={lit} />));
});

/**
 * One line of words: others roll in in its place, those still being written only grow. `counts`: the same words with
 * other numbers stand, and their digits roll.
 */
export const Rolled = memo(function Rolled({ text, counts = false, lit = false }: { readonly text: string; readonly counts?: boolean; readonly lit?: boolean }) {
  const { now, was, turn } = useTurned(text, (before, after) => (counts ? shapeOf(before) === shapeOf(after) : before !== '' && after.startsWith(before)));
  return (
    <Rolls turn={turn} was={was === undefined ? undefined : <Text text={was} lit />}>
      {counts ? now.split(NUMBER).map((part, at) => (part === '' ? null : at % 2 === 0 ? <Text key={at} text={part} lit={lit} /> : <Digits key={at} number={part} lit={lit} />)) : <Text text={now} lit={lit} />}
    </Rolls>
  );
});
