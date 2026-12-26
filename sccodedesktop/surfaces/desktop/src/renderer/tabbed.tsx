/**
 * What the windows that hold many share, pages and terminals alike: whether the one in front follows
 * the agent, the line that says where else it is at work, and the way to those whose tabs do not fit.
 */

import { useLayoutEffect, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';

import { useFills } from './enlarged.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';

/** A press of the middle button on a tab closes it; as it goes down it would begin scrolling the row by itself (Windows). */
export const middleCloses = (close: () => void): { readonly onMouseDown: (event: MouseEvent) => void; readonly onAuxClick: (event: MouseEvent) => void } => ({
  onMouseDown: (event) => event.button === 1 && event.preventDefault(),
  onAuxClick(event) {
    if (event.button !== 1) return;
    event.preventDefault();
    close();
  },
});

/** In a window's head. `kept`: what it says while one is kept in front. */
export function Follow({ pinned, kept, onPin }: { readonly pinned: boolean; readonly kept: string; readonly onPin: (on: boolean) => void }) {
  return (
    <button type="button" className={`follow${pinned ? ' pinned' : ''}`} aria-pressed={!pinned} title={pinned ? t('恢复跟随 Agent') : t('Agent 正在操作的项自动显示在前面；点击可固定当前项')} onClick={() => onPin(!pinned)}>
      <Icon name={pinned ? 'pin' : 'follow'} />
      {pinned ? kept : t('跟随 Agent')}
    </button>
  );
}

/** The agent is at work in another than the one shown. Where the window has the page to itself it is said at the foot: what is shown stays as large. */
export function Elsewhere({ children, onGo }: { readonly children: ReactNode; readonly onGo: () => void }) {
  const fills = useFills();
  return (
    <div className={fills ? 'telsewhere in-foot' : 'telsewhere'} role="status">
      <Icon name="pointer" />
      <span>{children}</span>
      <button type="button" className="btn primary" onClick={onGo}>
        {t('切换')}
      </button>
    </div>
  );
}

/** How many tabs of a row are not wholly in sight. */
function useHidden(list: RefObject<HTMLElement | null>, open: number): number {
  const [hidden, setHidden] = useState(0);
  useLayoutEffect(() => {
    const row = list.current;
    if (row === null) return;
    const count = (): void => {
      const { left, right } = row.getBoundingClientRect();
      // Where there is more of the row, its edge fades instead of cutting a tab through.
      row.classList.toggle('more-before', row.scrollLeft > 1);
      row.classList.toggle('more-after', row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
      setHidden([...row.children].filter((tab) => tab.getBoundingClientRect().left < left - 2 || tab.getBoundingClientRect().right > right + 2).length);
    };
    // The row gave way to the words beside it: the one in front stays in sight.
    const sizes = new ResizeObserver(() => {
      row.querySelector('.ttab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      count();
    });
    sizes.observe(row);
    // Their names change with what runs in them, and their widths with it.
    for (const tab of row.children) sizes.observe(tab);
    row.addEventListener('scroll', count, { passive: true });
    count();
    return () => {
      sizes.disconnect();
      row.removeEventListener('scroll', count);
    };
  }, [list, open]);
  return hidden;
}

/** The end of the row: everything about them, and how many are out of sight. */
export function More({ list, count, title, open, onOpen }: { readonly list: RefObject<HTMLElement | null>; readonly count: number; readonly title: string; readonly open: boolean; readonly onOpen: () => void }) {
  const hidden = useHidden(list, count);
  return (
    <button type="button" className={hidden === 0 ? 'icon' : 'ttab-more'} data-act="more" aria-label={title} aria-haspopup="menu" aria-expanded={open} title={title} onClick={onOpen}>
      {hidden === 0 ? null : t('更多 {n}', { n: hidden })}
      <Icon name={hidden === 0 ? 'more' : 'down'} />
    </button>
  );
}
