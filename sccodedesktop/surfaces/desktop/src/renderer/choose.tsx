/**
 * One of a list, chosen from a button that shows the one chosen. The list opens in the page's top layer,
 * so no window cuts it off; a long one has a field to narrow it by. The keys are the list's while it is open.
 */

import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { t } from './i18n.ts';
import { Icon } from './icons.tsx';

export interface Option {
  readonly value: string;
  readonly name: string;
  readonly note?: string | undefined;
  /** Its name as the button shows it, where a part of it gives way before the rest. */
  readonly drawn?: ReactNode;
}

/** From this many on there is a field to find one by. */
const MANY = 15;

export function Choose({ label, value, options, onChange, shown, small = false, inline = false, word, wrong }: { /** It is a word of a sentence, under this name there (`sentence.tsx`). */ readonly word?: string; /** What is wrong with the one chosen; said by the word. */ readonly wrong?: string | undefined; /** The list opens among what is around it, which makes room for it: for a window too low to have it over its page. */ readonly inline?: boolean; /** Among small buttons, as wide as its words. */ readonly small?: boolean; readonly label: string; readonly value: string; readonly options: readonly Option[]; readonly onChange: (value: string) => void; /** What the button says instead of the chosen one's name. */ readonly shown?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const finds = options.length >= MANY;
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().replace(/ /g, '_');
    return words === '' ? options : options.filter((option) => `${option.value}\n${option.name}\n${option.note ?? ''}`.toLowerCase().replace(/ /g, '_').includes(words));
  }, [options, query]);
  const now = options.find((option) => option.value === value);

  const show = (): void => {
    setQuery('');
    setAt(Math.max(0, options.findIndex((option) => option.value === value)));
    setOpen(true);
  };
  const close = (): void => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const pick = (option: Option | undefined): void => {
    if (option === undefined) return;
    close();
    if (option.value !== value) onChange(option.value);
  };

  useLayoutEffect(() => {
    const element = box.current;
    const from = button.current?.getBoundingClientRect();
    if (!open || element === null || from === undefined) return;
    if (inline) return (element.querySelector<HTMLElement>('input') ?? element).focus({ preventScroll: true });
    element.showPopover();
    element.style.width = `${String(Math.max(200, from.width))}px`;
    // Under the button, or over it where there is more room; never taller than the room there is.
    const under = window.innerHeight - from.bottom - 12;
    const over = from.top - 12;
    const up = under < Math.min(280, element.scrollHeight) && over > under;
    element.style.maxHeight = `${String(Math.min(300, up ? over : under))}px`;
    element.style.left = `${String(Math.max(8, Math.min(from.left, window.innerWidth - element.offsetWidth - 8)))}px`;
    element.style.top = up ? 'auto' : `${String(from.bottom + 4)}px`;
    element.style.bottom = up ? `${String(window.innerHeight - from.top + 4)}px` : 'auto';
    (element.querySelector<HTMLElement>('input') ?? element).focus({ preventScroll: true });
    const away = (): void => setOpen(false);
    window.addEventListener('resize', away);
    return () => window.removeEventListener('resize', away);
  }, [open]);
  useLayoutEffect(() => {
    if (open) box.current?.querySelector('[data-at="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, at, found]);

  const keys = (event: KeyboardEvent): void => {
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    if (event.nativeEvent.isComposing) return;
    const last = found.length - 1;
    const to = { ArrowDown: at >= last ? 0 : at + 1, ArrowUp: at <= 0 ? last : at - 1, PageDown: Math.min(last, at + 8), PageUp: Math.max(0, at - 8), ...(finds ? {} : { Home: 0, End: last }) }[event.key];
    if (to !== undefined) setAt(to);
    else if (event.key === 'Enter' || (event.key === ' ' && !finds)) pick(found[at]);
    else if (event.key === 'Escape' || event.key === 'Tab') close();
    else return;
    event.preventDefault();
  };
  const list = {
    role: 'listbox',
    id: `${id}-list`,
    'aria-label': label,
  } as const;
  const active = found.length === 0 ? undefined : `${id}-${String(at)}`;
  return (
    <>
      <button
        type="button"
        ref={button}
        className={word === undefined ? `choose${small ? ' small' : ''}` : `sentence-word${wrong === undefined ? '' : ' wrong'}`}
        data-word={word}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${now?.name ?? shown ?? ''}`}
        title={[...new Set([shown ?? now?.name ?? value, now?.note])].filter((one) => one !== undefined && one !== '').join('\n')}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          show();
        }}
      >
        <span className="ell">{shown ?? now?.drawn ?? now?.name ?? value}</span>
        {word === undefined ? <Icon name="down" /> : null}
      </button>
      {!open ? null : (
        <div ref={box} {...(inline ? { className: 'choices', onBlur: (event) => ![box.current, button.current].some((its) => its?.contains(event.relatedTarget) === true) && setOpen(false) } : { popover: 'auto', className: 'floating choices' })} tabIndex={-1} {...(finds ? {} : { ...list, 'aria-activedescendant': active })} onKeyDown={keys} onToggle={(event) => event.newState === 'closed' && setOpen(false)}>
          {finds ? (
            <input
              className="search"
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={list.id}
              aria-activedescendant={active}
              aria-label={t('查找：{what}', { what: label })}
              placeholder={t('查找')}
              spellCheck={false}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setAt(0);
              }}
            />
          ) : null}
          <div className="choice-list" {...(finds ? list : { role: 'none' })}>
            {found.map((option, index) => (
              <div key={option.value} id={`${id}-${String(index)}`} role="option" aria-selected={option.value === value} data-at={index === at} data-value={option.value} className="choice" onPointerMove={() => index !== at && setAt(index)} onClick={() => pick(option)}>
                <span className="ell">{option.name}</span>
                {option.note === undefined || option.note === '' ? null : <small className="ell">{option.note}</small>}
                {option.value === value ? <Icon name="check" /> : null}
              </div>
            ))}
            {found.length > 0 ? null : <p className="find-none">{t('没有匹配的结果')}</p>}
          </div>
        </div>
      )}
    </>
  );
}
