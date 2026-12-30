/** What the pages of skills and MCP servers are made of: a row of the list, the head of the one that is shown, its facts. */

import { useEffect, useState, type ReactNode } from 'react';

import { extending } from '../extending.ts';
import { Confirm, Menu, type MenuItem } from '../floating.tsx';
import { t } from '../i18n.ts';
import { Icon, type IconName } from '../icons.tsx';
import { openPage } from '../saved.ts';

export const Tile = ({ icon }: { readonly icon: IconName }) => (
  <span className="ext-tile">
    <Icon name={icon} />
  </span>
);

/** A page of instructions, with as many former ones under it as are known of. */
export const Sheet = ({ versions }: { readonly versions: number }) => (
  <span className="ext-sheet" data-n={Math.max(1, Math.min(versions, 3))} aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

export const Cap = ({ name, note }: { readonly name: string; readonly note?: string }) => (
  <div className="ext-cap" title={note}>
    {name}
  </div>
);

/** `after`: said after `words`, and cut short before them; `look`: how what it says is coloured; `off`: not in use. */
export function Row({ on, off = false, name, beside, words, after, look, tile, data, onPick }: {
  readonly on: boolean;
  readonly off?: boolean;
  readonly name: string;
  /** What tells it from others, as far as there is room after its name. */
  readonly beside?: string | undefined;
  readonly words: string;
  readonly after?: string | undefined;
  readonly look?: 'bad' | 'wait' | 'live' | undefined;
  readonly tile: ReactNode;
  readonly data: Readonly<Record<`data-${string}`, string>>;
  readonly onPick: () => void;
}) {
  return (
    <button type="button" className={off ? 'ext-row off' : 'ext-row'} aria-current={on} onClick={onPick} {...data}>
      {tile}
      <span className="text">
        {beside === undefined || beside === '' ? (
          <b>{name}</b>
        ) : (
          <span className="ext-named" title={`${name} · ${beside}`}>
            <b>{name}</b>
            <i>{beside}</i>
          </span>
        )}
        {after === undefined ? (
          <small className={look} title={words}>
            {words}
          </small>
        ) : (
          <small className={look} title={`${words} · ${after}`}>
            <span className="ell">{words}</span>
            <span className="ell">{` · ${after}`}</span>
          </small>
        )}
      </span>
    </button>
  );
}

export interface Asked {
  readonly title: string;
  readonly text: string;
  readonly yes: string;
  readonly run: () => void;
}

/** The one that is shown: what it is and how it stands, what is done with it most at the right, the rest in a menu. `remove`: asked before. */
export function Head({ tile, name, words, dot, side, items = [], remove }: {
  readonly tile: ReactNode;
  readonly name: string;
  readonly words: string;
  readonly dot?: string | undefined;
  readonly side?: ReactNode;
  readonly items?: readonly MenuItem[];
  readonly remove?: Asked | undefined;
}) {
  const [menu, setMenu] = useState<Element | undefined>();
  const [asked, setAsked] = useState<Element | undefined>();
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const all: readonly (MenuItem | null)[] = [...items, ...(remove === undefined ? [] : [...(items.length === 0 ? [] : [null]), { id: 'remove', icon: 'trash', name: t('移除…'), danger: true, run: () => setAsked(button ?? undefined) } satisfies MenuItem])];
  return (
    <header className="ext-head">
      <button type="button" className="icon ext-back" data-act="back" aria-label={t('返回列表')} title={t('返回列表')} onClick={backToList}>
        <Icon name="left" />
      </button>
      {tile}
      <div className="ext-title">
        <h3>{name}</h3>
        <p title={words}>
          {dot === undefined ? null : <i className={`dot ${dot}`} />}
          {words}
        </p>
      </div>
      {side}
      {all.length === 0 ? null : (
        <button ref={setButton} type="button" className="icon" data-act="more" aria-label={t('更多操作')} title={t('更多操作')} aria-haspopup="menu" aria-expanded={menu !== undefined} onClick={(event) => setMenu(menu === undefined ? event.currentTarget : undefined)}>
          <Icon name="more" />
        </button>
      )}
      {menu === undefined ? null : <Menu at={menu} label={t('更多操作')} items={all} onClose={() => setMenu(undefined)} />}
      {asked === undefined || remove === undefined ? null : <Confirm at={asked} title={remove.title} text={remove.text} yes={remove.yes} onYes={remove.run} onClose={() => setAsked(undefined)} />}
    </header>
  );
}

/** What was pressed is gone when `shown` changes, or with all of it: the keys go on in this window then. */
export function useKeysAfter(shown: boolean | string): void {
  useEffect(
    () => () => {
      if (document.activeElement === document.body) document.querySelector<HTMLElement>('.ext')?.focus({ preventScroll: true });
    },
    [shown],
  );
}

/** From the one that is shown, where it has the window to itself, back to the list. */
export const backToList = (): void => extending.set(({ part }) => ({ adding: false, ...(part === 'skills' ? { open: undefined } : { server: undefined }) }));

/** One thing asked for in a line, with what does it at its end. */
export function Ask({ name, label, value, go, primary = false, invalid = false, secret = false, onChange, onGo }: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  /** The words of the button. */
  readonly go: string;
  readonly primary?: boolean;
  readonly invalid?: boolean;
  /** Not shown as it is typed. */
  readonly secret?: boolean;
  readonly onChange: (value: string) => void;
  readonly onGo: () => void;
}) {
  return (
    <form
      className="ext-ask"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() !== '') onGo();
      }}
    >
      <input name={name} type={secret ? 'password' : 'text'} aria-label={label} placeholder={label} spellCheck={false} autoComplete="off" value={value} aria-invalid={invalid} onChange={(event) => onChange(event.target.value)} />
      <button type="submit" className={`btn small ${primary ? 'primary' : 'quiet'}`} data-act={`go-${name}`} disabled={value.trim() === ''}>
        {go}
      </button>
    </form>
  );
}

/** What is known of one, a line each; what is not known is left out. */
export function Facts({ rows }: { readonly rows: readonly (readonly [name: string, value: ReactNode] | undefined)[] }) {
  return (
    <section>
      <h4>{t('信息')}</h4>
      <dl className="ext-facts">
        {rows.map((row) =>
          row === undefined ? null : (
            <div key={row[0]}>
              <dt>{row[0]}</dt>
              <dd>{row[1]}</dd>
            </div>
          ),
        )}
      </dl>
    </section>
  );
}

/** A page of its own, by a name that says more than its address. */
export const PageLink = ({ page, name }: { readonly page: string; readonly name: string }) => (
  <button type="button" className="ext-link" title={page} onClick={() => void openPage(page)}>
    {name}
    <Icon name="external" />
  </button>
);
