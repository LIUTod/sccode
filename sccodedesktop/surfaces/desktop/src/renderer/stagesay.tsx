/**
 * Words written to a session on the workbench, on its own card: the key for it, and the input that opens where the steps
 * stand. What is written is the session's own draft (`inputs.ts`), so what is begun here goes on in its conversation, and
 * the other way round; its functions are those of the workbench's foot (`benchbar.ts`), for this session. Nothing is
 * opened for it: the words go, and the card says them.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DOMAttributes, type DragEvent, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';

import { broughtBy, pendingOf } from './attach.tsx';
import { onlyTo, runs, says, useBlind } from './benchbar.ts';
import type { WaitingRow } from './benchrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { AddKey, InputWords, useInput, usePlace, useSendKeys } from './input.tsx';
import { addFiles, filesOf, giveBack, typedIn, useLeft } from './inputs.ts';
import { known, lookAt } from './known.ts';
import { ofFolder } from './mention.ts';
import { getState, useStore } from './store.ts';

/** The key: a sign, and its words where the card is pointed at. `title`: whose card it is. `alone`: that session has the whole stage, and this is one of its keys. */
export function SayKey({ session, title, alone = false, onPress }: { readonly session: string; readonly title: string; readonly alone?: boolean; readonly onPress: () => void }) {
  const left = useLeft(session);
  return (
    <button type="button" className={alone ? 'btn quiet small' : 'st-write'} data-act="write" data-of={session} data-left={left ? '' : undefined} aria-label={left ? t('向「{name}」发送指令，有草稿', { name: title }) : t('向「{name}」发送指令', { name: title })} title={left ? t('发送指令（有草稿）') : t('发送指令')} onClick={onPress}>
      <Icon name="send" />
      <span data-room={alone ? t('发送指令') : undefined}>{left ? t('草稿') : t('发送指令')}</span>
    </button>
  );
}

/** What stands over the page and under it: a list does not go there. */
const [ABOVE, BELOW] = [96, 72];
/** A list under the input only where there is little room over it. */
const ROOM = 320;
/** How wide a list with what each function does is, and a short one. */
const [WIDE, SHORT] = [480, 340];

/** `asks`: what waits for the person there. `leave`: the writing ends, the draft stays. `back`: the words were not taken, and are in the draft again. */
export function Say({ session, asks, leave, back }: { readonly session: string; readonly asks: WaitingRow['kind'] | undefined; readonly leave: () => void; readonly back: () => void }) {
  const project = useStore((state) => state.sessions[session]?.project ?? state.summaries.find((one) => one.id === session)?.project ?? '');
  const running = useStore(() => runs(session));
  const sendKeys = useSendKeys();
  const ids = useMemo(() => [session], [session]);
  const done = useRef({ leave, back });
  done.current = { leave, back };
  const to = useMemo(() => onlyTo(session, () => done.current.leave(), () => done.current.back()), [session]);
  const now = useInput({ ...usePlace(session), project, home: project, running, turns: true, to });
  const { input, ready, something, noGoalYet, goal, commanding, menu, naming } = now;
  // Of one no tab has read, its model, permission and goal are asked for, and again once the service is back: what it can do is by those.
  const away = known.use((state) => state.away);
  useEffect(() => void lookAt(session), [session, away]);
  const blind = useBlind(ids).length > 0;
  const asking = useMemo(() => new Map(asks === undefined ? [] : [[session, asks] as const]), [session, asks]);

  // The lists open where there is room for them, and stay in the window however narrow the card is.
  const box = useRef<HTMLDivElement>(null);
  const [lists, setLists] = useState<{ readonly down: boolean; readonly style: CSSProperties }>();
  const listed = menu?.from === 'plus' ? 'short' : menu !== undefined || naming.open ? 'wide' : undefined;
  useLayoutEffect(() => {
    if (listed === undefined || box.current === null) return;
    const at = box.current.getBoundingClientRect();
    const page = (box.current.closest('.stage') ?? document.documentElement).getBoundingClientRect();
    const [over, under] = [at.top - ABOVE, window.innerHeight - at.bottom - BELOW];
    const down = over < ROOM && under > over;
    const most = page.width - 24;
    const wide = Math.min(most, listed === 'short' ? SHORT : Math.max(WIDE, at.width));
    const shift = Math.min(0, page.right - 12 - at.left - wide);
    setLists({ down, style: { '--over-room': `${String(Math.max(120, down ? under : over))}px`, '--fn-wide': `${String(wide)}px`, '--fn-left': `${String(shift)}px` } as CSSProperties });
  }, [listed]);

  /** Not of what is drawn elsewhere on the page and belongs to it (the words opened over the window). */
  const its = (event: { readonly currentTarget: Element; readonly target: EventTarget }): boolean => event.target instanceof Node && event.currentTarget.contains(event.target);
  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || !its(event)) return;
    event.preventDefault();
    event.stopPropagation();
    leave();
  };
  const left = (event: FocusEvent<HTMLElement>): void => {
    if (event.currentTarget.contains(event.relatedTarget) || !document.hasFocus() || !its(event)) return;
    if (!typedIn(session) && filesOf(session).length === 0) leave();
  };
  const pressed = (event: MouseEvent<HTMLElement>): void => {
    if (!its(event) || (event.target as Element).closest('button, input, textarea, [role="slider"], .fn, .with-rail') !== null) return;
    event.preventDefault();
    input.current?.focus();
  };
  return (
    <div className="capsule st-say" data-keys={now.byKeys ? '' : undefined} data-down={lists?.down === true ? '' : undefined} style={lists?.style} ref={box} role="group" aria-label={t('发送指令')} onKeyDown={keys} onBlur={left} onMouseDown={pressed}>
      <InputWords now={now} says={says(ids, asking)} blind={blind} />
      <div className="st-say-keys">
        <AddKey now={now} />
        <button type="button" className="st-out" data-act="leave" aria-label={t('收起')} onClick={leave}>
          <kbd>Esc</kbd> {t('收起')}
        </button>
        <button
          type="button"
          className="round go"
          disabled={!ready || !something || noGoalYet}
          aria-label={commanding ? t('运行') : goal !== undefined ? t('开始') : t('发送')}
          title={commanding ? t('运行（{keys}）', { keys: sendKeys.enter }) : goal !== undefined ? t('开始（{keys}）', { keys: sendKeys.enter }) : running && now.chip === undefined ? t('补充，下一步前加入（{keys}）', { keys: sendKeys.enter }) : t('发送（{keys}）', { keys: sendKeys.enter })}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => now.send()}
        >
          <Icon name="send" />
        </button>
      </div>
    </div>
  );
}

/** A drag is over once nothing is heard of it for so long. */
const GONE_MS = 600;
/** Files let go over a session on the stage, or over the foot, go into what is written there (`open`); a folder is named in the words, by its place in `project`. `over`: they are held over it. */
export function useDropped(session: string, open: (session: string) => void, project = (): string => getState().summaries.find((one) => one.id === session)?.project ?? ''): { readonly over: boolean; readonly on: Pick<DOMAttributes<HTMLElement>, 'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop'> } {
  const [over, setOver] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const end = (): void => {
    window.clearTimeout(timer.current);
    setOver(false);
  };
  // What is taken here the window does not take (`attach.tsx`).
  const held = (event: DragEvent<HTMLElement>): void => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setOver(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(end, GONE_MS);
  };
  return {
    over,
    on: {
      onDragEnter: held,
      onDragOver: held,
      onDragLeave: (event) => event.currentTarget.contains(event.relatedTarget as Node | null) || end(),
      onDrop(event) {
        end();
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        const { files, folders } = broughtBy(event.dataTransfer);
        open(session);
        for (const place of folders) {
          const its = ofFolder(place, project());
          giveBack(session, { text: `${its.text} `, mentions: [its] }, { gap: ' ' });
        }
        if (files.length > 0) void pendingOf(files).then((more) => addFiles(session, more));
      },
    },
  };
}

export type Saying = ReturnType<typeof useSaying>;
/** On which card of the stage (`root`) words are written: one at a time. What was begun on another stays in its draft. */
export function useSaying(root: { readonly current: HTMLElement | null }): { readonly on: string | undefined; readonly open: (session: string) => void; readonly leave: (session: string) => void; readonly back: (session: string) => void } {
  const [on, setOn] = useState<string | undefined>();
  const keysOf = (session: string): HTMLElement | null => root.current?.querySelector<HTMLElement>(`[data-act="write"][data-of="${CSS.escape(session)}"]`) ?? null;
  return useMemo(
    () => ({
      on,
      open: (session) => setOn(session),
      leave(session) {
        const had = document.activeElement?.closest('.st-say') != null;
        flushSync(() => setOn((now) => (now === session ? undefined : now)));
        // The keys were in it: they go to the key it was opened by.
        if (had) keysOf(session)?.focus({ preventScroll: true });
      },
      // Not over what the person does by then.
      back: (session) => setOn((now) => now ?? (document.activeElement === document.body || document.activeElement === keysOf(session) ? session : undefined)),
    }),
    [on],
  );
}
