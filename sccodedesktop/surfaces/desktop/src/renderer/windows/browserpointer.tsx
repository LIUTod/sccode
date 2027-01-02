/**
 * An agent's pointer over the picture of the page it works on: where it is, what it acts on and what it does there. The
 * page has none of it, nor has a picture the agent takes. What is drawn when is `pointer.ts`.
 *
 * Its place is a share of the picture, so it is right at every size; it glides by transitions, which go on from
 * wherever it is when another act comes first. One across and one down, each with a pace of its own, make its way bend
 * a little. The words do not fly with it: they come where it goes, on the side that has room for them there. Nothing
 * runs while it stands still.
 */

import { useEffect, useReducer, useRef } from 'react';

import type { BrowserView, PageView } from '../pages.ts';
import { besideAt, follow, nextAt, outlined, saidOf, type Shown } from '../pointer.ts';
import { useStore } from '../store.ts';

export function AgentPointer({ page, view, session, at, hidden, small = false }: {
  readonly page: PageView;
  readonly view: BrowserView;
  readonly session: string;
  /** Where the picture stands, and its share of the page's own measure. */
  readonly at: { readonly left: number; readonly width: number; readonly height: number; readonly scale: number };
  readonly hidden: boolean;
  /** Over a small picture, whose head says what is done. */
  readonly small?: boolean;
}) {
  const busy = useStore((state) => state.sessions[session]?.running === true);
  const [turn, again] = useReducer((n: number) => n + 1, 0);
  const kept = useRef<Shown | undefined>(undefined);
  const act = view.act?.page === page.page ? view.act : undefined;
  kept.current = follow(kept.current, { act, step: act === undefined ? undefined : view.steps.find((step) => step.id === act.step), size: page.size, scale: at.scale, busy, hidden }, performance.now());
  const shown = kept.current;
  const next = shown === undefined ? undefined : nextAt(shown, busy);
  useEffect(() => {
    if (next === undefined) return;
    const timer = window.setTimeout(again, Math.max(0, next - performance.now()) + 1);
    return () => window.clearTimeout(timer);
  }, [next, turn]);

  if (shown === undefined) return null;
  const { width, height } = shown.size;
  const share = (n: number, of: number): string => `${String((n / of) * 100)}%`;
  const box = outlined(shown);
  const said = shown.rests ? undefined : saidOf(shown.step);
  const { x, y, down } = shown.act;
  const across = { transform: `translateX(${share(x, width)})` };
  const along = { transform: `translateY(${share(y, height)})` };
  return (
    <div
      key={shown.life}
      className={`bhand${shown.going !== undefined ? ' going' : shown.rests ? ' rests' : ''}${down ? ' down' : ''}${shown.drags ? ' drags' : ''}${small ? ' small' : ''}`}
      style={{ left: at.left, width: at.width, height: at.height, '--glide': `${String(shown.glide)}ms` } as React.CSSProperties}
      aria-hidden="true"
    >
      {box === undefined ? null : <i key={shown.act.n} className="on" style={{ left: share(box.x, width), top: share(box.y, height), width: share(box.width, width), height: share(box.height, height) }} />}
      {shown.ring === undefined ? null : <i key={shown.ring.key} className="ring" style={{ left: share(shown.ring.x, width), top: share(shown.ring.y, height), animationDelay: `${String(shown.ring.after)}ms` }} />}
      <div className="across" style={across}>
        <div className="along" style={along}>
          <svg viewBox="0 0 20 20">
            <path d="M2 2 17.2 8.2 10.6 10.6 8.2 17.2Z" />
          </svg>
        </div>
      </div>
      {said === undefined ? null : (
        <div key={`does ${String(shown.act.n)}`} className="across" style={across}>
          <div className="along" style={along}>
            <span className="tip">
              <span className="does" style={besideAt({ x: x * at.scale, y: y * at.scale }, at)}>
                {said.who === undefined ? null : <b>{said.who}</b>}
                {said.what}
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
