/**
 * What the parts of the settings (`sections.tsx`) hold: a row with its name and control, a field that is checked, a
 * line that says how something stands. Each control takes effect at once; one that
 * cannot, says why where it is.
 */

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

import { namesIn } from '../changed.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { entryOf, SECTIONS, type EntryId } from './entries.ts';
import { nav } from './nav.ts';

/** A path where there may not be room for it: the folders give way, the last name stays. */
export function Path({ path, whole }: { readonly path: string; /** What is said of it under the pointer. */ readonly whole?: string }) {
  // Its last mark goes with the name.
  const over = namesIn(path).folder.slice(0, -1);
  return (
    <span className="path in-two" title={whole}>
      <bdi>{over}</bdi>
      <bdi>{path.slice(over.length)}</bdi>
    </span>
  );
}

/** The words found, marked in a name. */
export function Marked({ text, query }: { readonly text: string; readonly query: string }) {
  const word = query.trim().split(/\s+/)[0] ?? '';
  const at = word === '' ? -1 : text.toLowerCase().indexOf(word.toLowerCase());
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="matched">{text.slice(at, at + word.length)}</mark>
      {text.slice(at + word.length)}
    </>
  );
}

/** For what a setting is drawn in: led to from elsewhere, it comes into view and is pointed out for a moment, once. */
export function usePointed<T extends HTMLElement>(id: EntryId): RefObject<T | null> {
  const box = useRef<T>(null);
  const pointed = nav.use((now) => now.row === id);
  useEffect(() => {
    if (!pointed) return;
    // A row into the middle; something longer from its beginning.
    box.current?.scrollIntoView({ block: box.current.offsetHeight > 240 ? 'start' : 'center' });
    box.current?.classList.add('pointed');
    const timer = window.setTimeout(() => {
      box.current?.classList.remove('pointed');
      nav.set({ row: undefined });
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [pointed]);
  return box;
}

/**
 * One setting: its name on the left and one line under it, its control on the right (`below`: under them, the whole
 * width). The line says what it does; of one that gives a model something, what, and whose service that is (`sent`).
 */
export function Row({ id, note, sent, below = false, off = false, query = '', more, children }: { /** Under the whole of it: more of it, folded. */ readonly more?: ReactNode; readonly id: EntryId; readonly note?: ReactNode; /** What it sends, and where to (`sent.ts`). */ readonly sent?: string | undefined; readonly below?: boolean; readonly off?: boolean; readonly query?: string; readonly children?: ReactNode }) {
  const entry = entryOf(id);
  const box = usePointed<HTMLDivElement>(id);
  const what = entry.note === undefined ? undefined : t(entry.note);
  const said = note ?? what;
  const section = SECTIONS.find((one) => one.id === entry.section)!;
  return (
    <div className={`set-row${below ? ' below' : ''}${off ? ' off' : ''}`} data-row={id} ref={box}>
      <div className="set-name">
        <span>
          {query === '' ? null : <span className="crumb">{t(section.name)} › </span>}
          <Marked text={t(entry.name)} query={query} />
        </span>
        {sent !== undefined ? (
          <small className="sent" title={what}>
            {sent}
          </small>
        ) : said === undefined ? null : (
          <small>{said}</small>
        )}
      </div>
      {children === undefined ? null : <div className="set-control">{children}</div>}
      {more === undefined ? null : <div className="set-under">{more}</div>}
    </div>
  );
}

/** A setting that stands beside what it changes: its name over its control; what it does is said under the pointer. */
export function Piece({ id, off = false, children }: { readonly id: EntryId; readonly off?: boolean; readonly children: ReactNode }) {
  const { name, note } = entryOf(id);
  const box = usePointed<HTMLDivElement>(id);
  return (
    <div className={`set-piece${off ? ' off' : ''}`} data-row={id} ref={box}>
      <span title={note === undefined ? undefined : t(note)}>{t(name)}</span>
      {children}
    </div>
  );
}

/** A setting of a few steps: one less, what it is, one more; by the arrow keys too. `name`: in short, where its place says the rest. */
export function Steps({ id, name, shown, less, more }: { readonly id: EntryId; readonly name: string; readonly shown: string; /** Undefined: there is none less. */ readonly less: (() => void) | undefined; readonly more: (() => void) | undefined }) {
  const entry = entryOf(id);
  const whole = t(entry.name);
  const box = usePointed<HTMLDivElement>(id);
  const step = (icon: 'minus' | 'plus', label: string, go: (() => void) | undefined): ReactNode => (
    // At the end it stays what the keys are on.
    <button type="button" className="icon" aria-label={label} aria-disabled={go === undefined} onClick={go}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div
      className="set-steps"
      role="group"
      aria-label={whole}
      data-row={id}
      ref={box}
      onKeyDown={(event) => {
        const go = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? less : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? more : undefined;
        if (go === undefined) return;
        event.preventDefault();
        go();
      }}
    >
      {step('minus', t('减小：{name}', { name: whole }), less)}
      <span title={entry.note === undefined ? undefined : t(entry.note)}>
        {name}
        <output>{shown}</output>
      </span>
      {step('plus', t('增大：{name}', { name: whole }), more)}
    </div>
  );
}

/**
 * A field with its label above, what is wrong with it below; `wrong` empty: only marked, what is wrong being said
 * elsewhere. `group`: several controls, or one of buttons: named together, as a press on a label would press the first.
 */
export function Field({ label, side, aside, wrong, hint, group = false, children }: { readonly label: string; readonly side?: ReactNode; /** At the end of the label's line. */ readonly aside?: ReactNode; readonly wrong?: string | undefined; readonly hint?: ReactNode; readonly group?: boolean; readonly children: ReactNode }) {
  const name = <span className="set-label">{label}</span>;
  return (
    <div className={`set-field${wrong === undefined ? '' : ' wrong'}`}>
      {group ? (
        <div className="set-group" role="group" aria-label={label}>
          {name}
          {children}
        </div>
      ) : (
        <label>
          {name}
          {children}
        </label>
      )}
      {side === undefined ? null : <span className="set-side">{side}</span>}
      {aside === undefined || aside === null ? null : <span className="set-aside">{aside}</span>}
      {wrong === undefined || wrong === '' ? hint === undefined ? null : <small className="quiet">{hint}</small> : <small role="alert">{wrong}</small>}
    </div>
  );
}

/** The box of something that can be chosen along with others; `mixed`: some of what it stands for. */
export function Tick({ on }: { readonly on: boolean | 'mixed' }) {
  return (
    <span className="set-tick" data-on={String(on)}>
      {on === false ? null : on === 'mixed' ? <i /> : <Icon name="check" />}
    </span>
  );
}

/** How something stands, said beside or under it: going on, as it should be, needing the person, or failed. */
export function Stands({ how, children }: { readonly how: 'busy' | 'ok' | 'wait' | 'bad'; readonly children: ReactNode }) {
  return (
    <span className={`set-stands on-line ${how}${how === 'busy' ? ' late' : ''}`} role="status">
      {how === 'busy' ? <i className="dot running" /> : <Icon name={how === 'ok' ? 'check' : how === 'wait' ? 'info' : 'warn'} />}
      <span>{children}</span>
    </span>
  );
}

/** A size as people read it. */
export function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1000;
    unit += 1;
  } while (value >= 999.5 && unit < units.length - 1);
  return `${value < 9.95 ? value.toFixed(1) : String(Math.round(value))} ${units[unit]!}`;
}
