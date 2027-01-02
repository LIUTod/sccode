/**
 * What opens over a list, at the row it is about: a menu of what can be done, a question before something is
 * removed, a small field for a word of a sentence. In the page's top layer, so no panel cuts it off; one press outside or Escape closes it, and the focus goes
 * back to where it was. Every question before something is lost is this one: at what it is about, inside the window that
 * is in, 取消 first and the deed after it.
 */

import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { moved, placed, type Room } from './floatplace.ts';
import { GLIDED } from './gliding.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { useLeaving } from './leaving.ts';

/** Where it opens: at the pointer (`of`: on what), or under an element. */
export type At = { readonly x: number; readonly y: number; readonly of?: Element } | Element;

interface Props {
  readonly at: At;
  readonly onClose: () => void;
  readonly className: string;
  /** A dialog grows with what is in it, and is over once the keys have left it. */
  readonly role: 'menu' | 'alertdialog' | 'dialog';
  readonly label: string;
  /** Which of its buttons begins with the focus. */
  readonly first: string;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** All of it inside the small window of what it is about, not only inside the page. */
  readonly inside?: boolean;
  /** Its left edge in line with that of what it is about, as a dialog's always is; else the right ones are. */
  readonly begin?: boolean;
  /** At its right instead of under it. */
  readonly beside?: boolean;
  readonly children: ReactNode;
}

const PAGE = (): Room => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
/** The small window an element is in, as far as it is on the page. */
const windowOf = (at: At): Room | undefined => {
  const its = at instanceof Element ? at.closest('.panel, .side-dock')?.getBoundingClientRect() : undefined;
  const page = PAGE();
  return its === undefined ? undefined : { left: Math.max(its.left, page.left), top: Math.max(its.top, page.top), right: Math.min(its.right, page.right), bottom: Math.min(its.bottom, page.bottom) };
};

export function Floating({ at, onClose, className, role, label, first, onKeyDown, inside = false, begin = role === 'dialog', beside = false, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(document.activeElement);
  useLeaving(box);
  // Again when it is about something else: a press on the next row's button closes it over this one, and opens it over that.
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const its = inside ? windowOf(at) : undefined;
    // Narrower than it is wide: as wide as the window lets it.
    if (its !== undefined) element.style.maxWidth = `${String(its.right - its.left - 16)}px`;
    if (!element.matches(':popover-open')) element.showPopover();
    let [left, top] = [0, 0];
    const move = (to: { readonly x: number; readonly y: number }): void => {
      element.style.left = `${String(to.x)}px`;
      element.style.top = `${String(to.y)}px`;
    };
    const put = (): void => {
      const { offsetWidth: width, offsetHeight: height } = element;
      // A window lower than the question itself holds none of it: then the page does.
      const room = its !== undefined && its.bottom - its.top >= height + 16 ? its : PAGE();
      const pointer = !(at instanceof Element);
      const from: Room = pointer ? { left: at.x, top: at.y, right: at.x, bottom: at.y } : at.getBoundingClientRect();
      const { x, y } = placed({ from, size: { width, height }, room, pointer, begin, beside });
      [left, top] = [x, y];
      move({ x, y });
      // It grows out of what it is about.
      const out = pointer ? from.left : beside ? x : (from.left + from.right) / 2;
      element.style.setProperty('--from-x', `${String(Math.round(Math.max(0, Math.min(width, out - x))))}px`);
      element.style.setProperty('--from-y', beside ? `${String(Math.round((from.top + from.bottom) / 2 - y))}px` : y < from.top ? '100%' : '0');
    };
    put();
    const grows = role === 'dialog' ? new ResizeObserver(put) : undefined;
    grows?.observe(element);
    element.querySelector<HTMLElement>(first)?.focus({ preventScroll: true });
    const away = (): void => onClose();
    window.addEventListener('resize', away);
    // A menu goes along with what it is about as that is scrolled, and is over once that is out of the view.
    const about = role !== 'menu' ? undefined : at instanceof Element ? at : at.of;
    const begun = about?.getBoundingClientRect();
    const along = ({ target }: Event): void => {
      if (about === undefined || begun === undefined || !(target instanceof Element) || !target.contains(about)) return;
      const [now, view] = [about.getBoundingClientRect(), target.getBoundingClientRect()];
      // Not drawn just now, as a button that shows only under the pointer: nothing to go along with.
      if (now.width === 0) return;
      if (now.bottom <= view.top || now.top >= view.bottom || now.right <= view.left || now.left >= view.right) onClose();
      else move(moved({ x: left, y: top, by: { x: now.left - begun.left, y: now.top - begun.top }, size: { width: element.offsetWidth, height: element.offsetHeight }, room: PAGE() }));
    };
    for (const one of ['scroll', GLIDED]) window.addEventListener(one, along, { capture: true, passive: true });
    return () => {
      grows?.disconnect();
      window.removeEventListener('resize', away);
      for (const one of ['scroll', GLIDED]) window.removeEventListener(one, along, { capture: true });
      // Gone while the focus was in it: it goes back to the row, unless something else has taken it.
      const now = document.activeElement;
      if (back.current instanceof HTMLElement && back.current.isConnected && (now === document.body || now === null || element.contains(now))) back.current.focus({ preventScroll: true });
    };
  }, [at instanceof Element ? at : `${String(at.x)} ${String(at.y)}`]);
  return (
    <div
      ref={box}
      popover="auto"
      className={`floating ${className}`}
      role={role}
      aria-label={label}
      // Heard of a moment later, when it may be open again.
      onToggle={(event) => event.newState === 'closed' && !event.currentTarget.matches(':popover-open') && onClose()}
      onContextMenu={(event) => event.preventDefault()}
      onBlur={(event) => {
        // To what it is about: pressing that closes it by itself.
        if (role === 'dialog' && event.relatedTarget !== null && event.relatedTarget !== at && !event.currentTarget.contains(event.relatedTarget)) onClose();
      }}
      onKeyDown={(event) => {
        // The keys are its own while it is open: Escape closes it, not the window under it.
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else onKeyDown?.(event);
      }}
    >
      {children}
    </div>
  );
}

export interface MenuItem {
  readonly id: string;
  readonly icon: IconName;
  readonly name: string;
  /** The same as it is drawn, where a part of it gives way before the rest. */
  readonly drawn?: ReactNode;
  readonly run: () => void;
  readonly danger?: true;
  /** The keys that do the same, as this system writes them. */
  readonly key?: string;
  /** What comes of it, in a word, where that is not in its name. */
  readonly note?: string;
  /** More of it, while the pointer rests on it. */
  readonly hint?: string;
}

/** `null`: a line between groups. */
export function Menu({ at, label, items, begin = false, onClose }: { readonly at: At; readonly label: string; readonly items: readonly (MenuItem | null)[]; /** Under a name that stands alone, not at a row's end: from where the name begins. */ readonly begin?: boolean; readonly onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent): void => {
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const now = buttons.indexOf(document.activeElement as HTMLElement);
    const to = event.key === 'ArrowDown' ? now + 1 : event.key === 'ArrowUp' ? now - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : undefined;
    if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
    if (to === undefined) return;
    event.preventDefault();
    buttons[(to + buttons.length) % buttons.length]?.focus();
  };
  return (
    <Floating at={at} begin={begin} label={label} role="menu" className="menu" first={'[role="menuitem"]'} onClose={onClose} onKeyDown={move}>
      <div ref={list} role="none">
        {items.map((item, index) =>
          item === null ? (
            <div key={`line-${String(index)}`} className="menu-sep" role="separator" />
          ) : (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-item={item.id}
              title={item.hint}
              className={`menu-item on-line${item.danger === true ? ' danger' : ''}`}
              onPointerMove={(event) => event.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                onClose();
                item.run();
              }}
            >
              <Icon name={item.icon} />
              {item.drawn ?? <span className="ell">{item.name}</span>}
              {item.note === undefined ? null : <span className="menu-key">{item.note}</span>}
              {item.key === undefined ? null : <span className="menu-key">{item.key}</span>}
            </button>
          ),
        )}
      </div>
    </Floating>
  );
}

interface Question {
  readonly at: At;
  readonly title: string;
  readonly text: string;
  readonly yes: string;
  /** Nothing is lost by a yes. */
  readonly harmless?: true;
  readonly className?: string;
  /** What it is about, between the words and the buttons. */
  readonly children?: ReactNode;
  readonly onYes: () => void;
  readonly onClose: () => void;
}

/** Asked before something is removed, or run that the person has not seen; it begins on 取消. */
export function Confirm({ at, title, text, yes, harmless, className, children, onYes, onClose }: Question) {
  const id = useId();
  return (
    <Floating at={at} label={title} role="alertdialog" className={className === undefined ? 'confirm' : `confirm ${className}`} first='[data-act="no"]' inside onClose={onClose}>
      <b>{title}</b>
      <p id={id}>{text}</p>
      {children}
      <div className="row">
        <button type="button" className="btn quiet small" data-act="no" aria-describedby={id} onClick={onClose}>
          {t('取消')}
        </button>
        <button
          type="button"
          className={`btn quiet small${harmless === true ? '' : ' danger'}`}
          data-act="yes"
          onClick={() => {
            onClose();
            onYes();
          }}
        >
          {yes}
        </button>
      </div>
    </Floating>
  );
}
