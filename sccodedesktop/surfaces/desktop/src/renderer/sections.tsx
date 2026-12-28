/**
 * What a window about the whole app is made of. `Sectioned`: its sections down the left, each an icon and its name, the
 * one in front on the right under its own name; where the window is too narrow for that, the sections stand in a row
 * above; with none, a page alone. `Part`: one thing on a page, its name above, what belongs to it on one surface, so
 * that it is seen where it begins and ends. `More`: what is seldom changed, under one line that says what it is.
 */

import { Fragment, useEffect, useId, useRef, useState, type ComponentPropsWithRef, type ReactNode, type Ref } from 'react';

import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';

export interface SectionOf<T extends string> {
  readonly value: T;
  readonly name: string;
  readonly icon?: IconName;
  readonly count?: number | undefined;
  /** Said at its end instead of a number. */
  readonly said?: string | undefined;
  /** Something in it was not seen before. */
  readonly fresh?: boolean;
  /** The name of the group that begins with it. */
  readonly cap?: string;
  /** It stands at the foot of the column, with these lines under it. */
  readonly low?: readonly string[];
}

const NO_SECTIONS: readonly never[] = [];

/**
 * The main thing to do in a window, in the same place of every one of them: at the end of its head, before the keys of
 * the window itself. It adds one of what the window holds. `on`: that is being done, and what ends it is the main thing
 * then. Where the window is narrow the picture stands alone; its name is still read.
 */
export const HeadAdd = ({ name, act, on, busy = false, disabled = false, onPress }: { readonly name: string; readonly act: 'new' | 'add'; readonly on?: boolean; readonly busy?: boolean; readonly disabled?: boolean; readonly onPress: () => void }) => (
  <button type="button" className={on === true ? 'btn quiet small' : 'btn primary small'} data-act={act} title={name} aria-pressed={on} disabled={disabled} onClick={onPress}>
    {busy ? <span className="spin" /> : <Icon name="plus" />}
    <span className="head-word">{name}</span>
  </button>
);

/**
 * Over a list, what looks through it: the same in every window. Escape takes away what was typed before it does
 * anything else. `field`: what the list it stands over needs of it.
 */
export function FindField({ label, value, onChange, className, title, field = {} }: { readonly label: string; readonly value: string; readonly onChange: (value: string) => void; readonly className?: string; readonly title?: string; readonly field?: Omit<ComponentPropsWithRef<'input'>, 'value' | 'onChange'> }) {
  return (
    <div className={className === undefined ? 'find-field' : `find-field ${className}`} title={title}>
      <Icon name="search" />
      <input
        type="text"
        role="searchbox"
        aria-label={label}
        placeholder={label}
        spellCheck={false}
        {...field}
        className="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || value === '') return field.onKeyDown?.(event);
          event.preventDefault();
          event.nativeEvent.stopImmediatePropagation();
          event.stopPropagation();
          onChange('');
        }}
      />
      {value === '' ? null : (
        <button
          type="button"
          className="icon"
          data-act="clear"
          aria-label={t('清除')}
          title={t('清除')}
          onClick={(event) => {
            const input = event.currentTarget.parentElement?.querySelector('input');
            onChange('');
            input?.focus();
          }}
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

/** What had the keys is off the page: taken away, or out of sight, which it is told of only once the page is drawn again. */
export const keysLost = (): boolean => document.activeElement === null || document.activeElement === document.body || !document.activeElement.checkVisibility();

export function Sectioned<T extends string>({ label, options = NO_SECTIONS, find, beneath = false, value, onChange, top, page, back, name, beside, side, foot, children }: {
  readonly label: string;
  readonly options?: readonly SectionOf<T>[];
  /** Over the sections: what looks through all of them. */
  readonly find?: ReactNode;
  /** Without sections, but beside a list of its window: `back` leads there where the page has the window to itself, and is nothing where both are seen. */
  readonly beneath?: boolean;
  /** None: what is shown belongs to no section (what a search found). */
  readonly value?: T | undefined;
  readonly onChange?: (value: T) => void;
  /** Above the page, not scrolled with it. */
  readonly top?: ReactNode;
  readonly page?: Ref<HTMLDivElement>;
  /** A page that belongs to a section: the way back to it, with Escape as well. */
  readonly back?: { readonly name: string; readonly run: () => void } | undefined;
  readonly name?: string | undefined;
  /** Right after the page's name: which one of several it is, or what it is, in a few words. */
  readonly beside?: ReactNode;
  /** At the end of the name's line: the one main thing to do there. */
  readonly side?: ReactNode;
  /** Under the page, not scrolled with it: what ends a form. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const at = options.findIndex((one) => one.value === value);
  const alone = options.length === 0;
  const frame = useRef<HTMLDivElement>(null);
  // In a row too narrow for all of them, the one in front is in sight.
  useEffect(() => {
    const row = box.current;
    if (row === null) return;
    // Measured as it first stands, and whenever the window takes another width.
    const watch = new ResizeObserver(() => {
      const tab = row.querySelector<HTMLElement>('[aria-selected="true"]');
      if (tab !== null && row.scrollWidth > row.clientWidth) row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    });
    watch.observe(row);
    return () => watch.disconnect();
  }, [value]);
  // What was pressed to come here is gone with its page: the keys go on in this one.
  useEffect(() => {
    if (keysLost()) frame.current?.querySelector<HTMLElement>('.sectioned-page')?.focus({ preventScroll: true });
  }, [name]);
  const list = (
    <div
      className="sections"
      role="tablist"
      aria-label={label}
      ref={box}
      onKeyDown={(event) => {
        const from = Math.max(at, 0);
        const to = ['ArrowDown', 'ArrowRight'].includes(event.key) ? from + 1 : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? from - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : undefined;
        if (to === undefined) return;
        event.preventDefault();
        const next = (to + options.length) % options.length;
        onChange?.(options[next]!.value);
        box.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
      }}
    >
      {options.map((one, index) => (
        <Fragment key={one.value}>
          {one.cap === undefined ? null : (
            <span className="sections-cap" role="presentation">
              {one.cap}
            </span>
          )}
          <button type="button" role="tab" data-section={one.value} data-low={one.low === undefined ? undefined : ''} aria-selected={index === at} aria-controls={id} tabIndex={index === Math.max(at, 0) ? 0 : -1} onClick={() => onChange?.(one.value)}>
            {one.icon === undefined ? null : <Icon name={one.icon} />}
            <span className="ell">{one.name}</span>
            {one.fresh === true ? <i className="sections-new" role="img" aria-label={t('新增')} /> : null}
            {one.said !== undefined ? <span className="num">{one.said}</span> : one.count === undefined || one.count === 0 ? null : <span className="num">{one.count}</span>}
          </button>
          {one.low === undefined || one.low.length === 0 ? null : (
            <small className="sections-low" role="presentation">
              {one.low.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </small>
          )}
        </Fragment>
      ))}
    </div>
  );
  return (
    <div
      ref={frame}
      className={beneath ? 'sectioned beneath' : alone ? 'sectioned alone' : 'sectioned'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || back === undefined || event.nativeEvent.isComposing) return;
        if (beneath && frame.current?.querySelector('.page-name > [data-act="back"]')?.checkVisibility() !== true) return;
        event.stopPropagation();
        event.preventDefault();
        back.run();
      }}
    >
      {alone || beneath ? null : find === undefined ? (
        list
      ) : (
        <div className="sections-side">
          {find}
          {list}
        </div>
      )}
      <div className="sectioned-main">
        {top}
        <div className="sectioned-page soft-end" id={id} tabIndex={-1} role={alone ? undefined : 'tabpanel'} aria-label={name} ref={page}>
          {name === undefined ? null : (
            <header className="page-name">
              {back === undefined ? null : (
                <button type="button" className="link" data-act="back" onClick={back.run}>
                  <Icon name="left" />
                  {back.name}
                </button>
              )}
              {beside === undefined || beside === null ? (
                <h3>{name}</h3>
              ) : (
                <div className="page-title">
                  <h3>{name}</h3>
                  {beside}
                </div>
              )}
              {side}
            </header>
          )}
          {children}
        </div>
        {foot === undefined ? null : <footer className="page-foot">{foot}</footer>}
      </div>
    </div>
  );
}

/** `note`: said of it, under its name; `foot`: said under all of it; `bare`: what is in it has surfaces of its own. */
export function Part({ name, count, note, side, foot, bare = false, children }: {
  readonly name: ReactNode;
  readonly count?: number | undefined;
  readonly note?: ReactNode;
  readonly side?: ReactNode;
  readonly foot?: ReactNode;
  readonly bare?: boolean;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="part" aria-labelledby={id}>
      <header className="part-head">
        <h4 id={id}>
          {name}
          {count === undefined || count === 0 ? null : <span className="num">{count}</span>}
        </h4>
        {side}
        {note === undefined ? null : <p>{note}</p>}
      </header>
      <div className={bare ? 'part-body bare' : 'part-body'}>{children}</div>
      {foot === undefined ? null : <p className="part-foot">{foot}</p>}
    </section>
  );
}

/** `open`: something in it was asked for; `now`: how what is in it stands, read without opening it. */
export function More({ name, now, open = false, children }: { readonly name: string; readonly now?: string; readonly open?: boolean; readonly children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const id = useId();
  useEffect(() => {
    if (open) setShown(true);
  }, [open]);
  return (
    <div className="part-more">
      <button type="button" className="on-line" aria-expanded={shown} aria-controls={id} onClick={() => setShown(!shown)}>
        <Icon name="right" />
        {name}
        {now === undefined ? null : <span className="ell">{now}</span>}
      </button>
      {shown ? (
        <div className="part-more-body" id={id}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** A line that leads to a page of its own; `value`: how it stands. */
export function Way({ name, note, more, value, wait = false, act, onPress }: { readonly name: string; readonly note?: string | undefined; /** On a line of its own under the note. */ readonly more?: string | undefined; readonly value?: string | undefined; /** The value needs the person. */ readonly wait?: boolean; readonly act?: string; readonly onPress: () => void }) {
  return (
    <button type="button" className="part-way" data-act={act} onClick={onPress}>
      <span className="set-name">
        <span>{name}</span>
        {note === undefined ? null : <small>{note}</small>}
        {more === undefined ? null : <small>{more}</small>}
      </span>
      {value === undefined ? null : <span className={wait ? 'st wait' : 'st'}>{value}</span>}
      <Icon name="right" />
    </button>
  );
}
