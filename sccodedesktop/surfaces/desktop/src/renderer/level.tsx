/**
 * How full a thing is, as what fills it: solid, with an edge that moves while something flows in, and stands still
 * otherwise. `LevelDot`: small and round, beside its per cent (the tools). `Level`: the whole of it, from the left, each
 * kind as wide as its share. Both are moved by the compositor alone (`styles/level.css`): nothing here runs by a clock.
 */

import type { CSSProperties } from 'react';

const set = (name: string, value: number): CSSProperties => ({ [name]: String(value) }) as CSSProperties;

export const LevelDot = ({ share, flows, warn }: { readonly share: number; readonly flows: boolean; readonly warn: boolean }) => (
  <span className={`level-dot${flows ? ' flows' : ''}${warn ? ' warn' : ''}`} style={set('--of', Math.min(1, share))} aria-hidden="true">
    <i />
    <i />
  </span>
);

export interface LevelPart<T extends string> {
  readonly id: T;
  readonly said: string;
  /** Its share of the whole (0–1); they stand one after another. */
  readonly share: number;
}

/** `mark`: a place on the way that means something, and what. `hot`: the kind pointed at or read, the others stand back. */
export function Level<T extends string>({ label, parts, flows, warn, mark, hot, onPoint, onPick }: {
  readonly label: string;
  readonly parts: readonly LevelPart<T>[];
  readonly flows: boolean;
  readonly warn: boolean;
  readonly mark: { readonly at: number; readonly said: string };
  readonly hot?: T | undefined;
  readonly onPoint?: ((id: T | undefined) => void) | undefined;
  readonly onPick?: ((id: T) => void) | undefined;
}) {
  const last = parts.findLastIndex((part) => part.share > 0);
  const ends = parts.map((_, at) => parts.slice(0, at + 1).reduce((sum, part) => sum + part.share, 0));
  return (
    <div className={`level-whole${flows ? ' flows' : ''}${warn ? ' warn' : ''}`} style={set('--mark', mark.at)}>
      <div className="level-box" role="img" aria-label={label} onPointerLeave={() => onPoint?.(undefined)}>
        {/* The first lies on top: each reaches from the left edge to where it ends. */}
        {parts
          .map((part, at) => (
            <i key={part.id} className={`of-${part.id}${at === last ? ' edge' : ''}${hot !== undefined && hot !== part.id ? ' back' : ''}`} style={set('--end', Math.min(1, ends[at]!))} title={part.said} onPointerEnter={() => onPoint?.(part.id)} onClick={() => onPick?.(part.id)}>
              {at === last ? (
                <>
                  <b />
                  <b />
                </>
              ) : null}
            </i>
          ))
          .reverse()}
      </div>
      <i className="level-mark" />
      <span className="level-said">{mark.said}</span>
    </div>
  );
}
