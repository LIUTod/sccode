/**
 * Choosing an element of a page, over its picture: the one under the pointer is outlined with its size, a click hands
 * it to the input with its facts and picture. The page is only read (`browser-point`): it gets neither the pointer nor
 * the click, so it works on a page an agent is at work on too. The wheel still scrolls it.
 */

import { useEffect, useRef, useState, type RefObject } from 'react';

import { showInput, useFills } from '../enlarged.tsx';
import { handElements } from '../handed.ts';
import { t } from '../i18n.ts';
import { pointAt, type PageView, type Pointed } from '../pages.ts';
import { labelAt, nameFor } from '../pointing.ts';
import { actions, getState } from '../store.ts';

/** A page moved by the wheel stands still again after this, whether it was drawn anew or not. */
const STILL_MS = 150;

export function Picking({ page, session, at, where, redrawn, onEnd }: {
  readonly page: PageView;
  readonly session: string;
  /** Where the picture stands, and its share of the page's own measure. */
  readonly at: { readonly left: number; readonly width: number; readonly height: number; readonly scale: number };
  readonly where: (event: { readonly clientX: number; readonly clientY: number }) => { readonly x: number; readonly y: number };
  /** Called by the picture when it was drawn anew: what is under the pointer may be another thing. */
  readonly redrawn: RefObject<(() => void) | undefined>;
  readonly onEnd: () => void;
}) {
  const [pointed, setPointed] = useState<Pointed | undefined>();
  const [taking, setTaking] = useState(false);
  const fills = useFills();
  /** The pointer, while it is over the picture. */
  const spot = useRef<{ readonly x: number; readonly y: number } | undefined>(undefined);
  const there = useRef(true);
  const asking = useRef(false);
  const again = useRef(false);
  /** Asks what is under the pointer: one question at a time, then the latest place. */
  const look = async (): Promise<void> => {
    again.current = true;
    if (asking.current) return;
    asking.current = true;
    while (again.current && there.current) {
      again.current = false;
      const { pointed: found } = spot.current === undefined ? {} : await pointAt(session, page.page, spot.current);
      if (there.current) setPointed(spot.current === undefined ? undefined : found);
    }
    asking.current = false;
  };
  const latest = useRef(look);
  latest.current = look;
  const still = useRef(0);
  useEffect(() => {
    there.current = true;
    redrawn.current = () => void latest.current();
    return () => {
      there.current = false;
      redrawn.current = undefined;
      window.clearTimeout(still.current);
    };
  }, [redrawn]);

  const take = async (event: React.MouseEvent): Promise<void> => {
    if (taking) return;
    setTaking(true);
    // It goes with the words of the session it was chosen in, whichever is in front once it is read.
    const to = getState().active;
    const { element } = await pointAt(session, page.page, where(event), true);
    if (!there.current) return;
    setTaking(false);
    if (element === undefined) return actions.say(t('未能添加此元素，需重新选取'));
    handElements([{ name: nameFor(element), text: element.text, ...(element.picture === undefined ? {} : { picture: element.picture }) }], to);
    onEnd();
    // Seen where it went, also where the input is out of sight.
    if (fills) showInput();
  };

  const box = pointed?.box;
  return (
    <div
      className={`bpick${taking ? ' taking' : ''}`}
      style={{ left: at.left, width: at.width, height: at.height }}
      onMouseMove={(event) => {
        if (taking) return;
        spot.current = where(event);
        void look();
      }}
      onMouseLeave={() => {
        if (taking) return;
        spot.current = undefined;
        setPointed(undefined);
      }}
      onWheel={() => {
        setPointed(undefined);
        window.clearTimeout(still.current);
        still.current = window.setTimeout(() => void latest.current(), STILL_MS);
      }}
      // The cursor stays where it is: Escape is heard there.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => void take(event)}
    >
      {pointed === undefined || box === undefined ? null : (
        <>
          <i className="spot" style={{ left: box.x * at.scale, top: box.y * at.scale, width: box.width * at.scale, height: box.height * at.scale }} />
          <span className="size" style={labelAt(box, at)}>
            {pointed.tag} <b>{`${String(Math.round(box.width))} × ${String(Math.round(box.height))}`}</b>
          </span>
        </>
      )}
    </div>
  );
}
