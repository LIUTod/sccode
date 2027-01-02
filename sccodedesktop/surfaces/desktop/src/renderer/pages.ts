/**
 * The window's knowledge of the browser: the pages of each session as the service says they stand
 * (`session/requests/browser.ts`), and what is asked of them. Which page is in front, and who has them, is the
 * service's to say; the window only shows it. What the person chose (where words are looked for, the addresses they
 * opened lately) is kept on this computer.
 */

import { useEffect } from 'react';

import type { BrowserChange, BrowserDeed, BrowserInput, HandedOver, Pointed } from '@sccode/session/requests/browser';
import type { Notice, Response } from '@sccode/session/protocol';

import { hostOf } from './address.ts';
import { bridge } from './bridge.ts';
import { failure } from './client.ts';
import { phrase, t } from './i18n.ts';
import { live } from './live.ts';
import { actions, onNotice, useStore } from './store.ts';
import { pictures } from './pictures.ts';
import { leadOf } from './work.ts';

export type BrowserView = Extract<Response, { browser: unknown }>['browser'];
export type PageView = BrowserView['pages'][number];
export type StepView = BrowserView['steps'][number];
export type Picture = Extract<Notice, { notice: 'browser-picture' }>;
export type { Pointed };
export type Pressed = Pick<Extract<Response, { cursor?: string }>, 'cursor' | 'choices' | 'text'>;

/** Where words that are no address are looked for. */
export const ENGINES = [
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  { id: 'baidu', name: phrase('百度'), url: 'https://www.baidu.com/s?wd=%s' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
] as const;
export type EngineId = (typeof ENGINES)[number]['id'];

interface Kept {
  readonly engine: EngineId;
  /** The person chose it; until then it goes by the region the system is set to. */
  readonly chosen: boolean;
  /** Addresses the person opened, the latest first. */
  readonly recent: readonly { readonly url: string; readonly title: string }[];
}
const KEPT = 'sccode.browser';
const RECENT = 6;
const kept = ((): Kept => {
  try {
    const read = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as { engine?: unknown; chosen?: unknown; recent?: unknown };
    const recent = (Array.isArray(read.recent) ? read.recent : []) as { url?: unknown; title?: unknown }[];
    const engine = ENGINES.find((one) => one.id === read.engine)?.id;
    // Google was once kept beside the addresses without being chosen.
    const chosen = engine !== undefined && (engine !== 'google' || read.chosen === true);
    return {
      engine: engine ?? 'google',
      chosen,
      recent: recent.flatMap((one) => (typeof one?.url === 'string' && typeof one.title === 'string' ? [{ url: one.url, title: one.title }] : [])).slice(0, RECENT),
    };
  } catch {
    return { engine: 'google', chosen: false, recent: [] };
  }
})();

export const pages = live<{ readonly views: Readonly<Record<string, BrowserView | undefined>>; readonly kept: Kept }>({ views: {}, kept });

void bridge.call('settings.region').then((region) => {
  if (region === 'CN' && !pages.get().kept.chosen) pages.set((now) => ({ kept: { ...now.kept, engine: 'bing' } }));
});

function keep(change: Partial<Kept>): void {
  const now = { ...pages.get().kept, ...change };
  pages.set({ kept: now });
  try {
    localStorage.setItem(KEPT, JSON.stringify(now.chosen ? now : { recent: now.recent }));
  } catch {
    // Kept for this window's life only.
  }
}
export const chooseEngine = (engine: EngineId): void => keep({ engine, chosen: true });
/** A page the person opened has come: it is among those opened lately. */
export function remember(page: PageView): void {
  if (page.by !== 'person' || page.state !== 'ready' || !/^https?:/.test(page.url)) return;
  const { recent } = pages.get().kept;
  const title = page.title === '' ? hostOf(page.url) : page.title;
  if (recent[0]?.url === page.url && recent[0].title === title) return;
  keep({ recent: [{ url: page.url, title }, ...recent.filter((one) => one.url !== page.url)].slice(0, RECENT) });
}

export const nameOf = (page: PageView): string => (page.title !== '' ? page.title : page.url === 'about:blank' ? t('新页面') : hostOf(page.url));

/** A change as it is told: an icon told before is not told again (`true`). */
export function changed(before: BrowserView | undefined, told: BrowserChange): BrowserView {
  const icons = new Map(before?.pages.map((page) => [page.page, page.icon]));
  return {
    ...told,
    pages: told.pages.map(({ icon, ...page }) => {
      const now = icon === true ? icons.get(page.page) : icon;
      return now === undefined ? page : { ...page, icon: now };
    }),
  };
}

/** A picture as it was sent, for drawing. */
export const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at += 1) bytes[at] = text.charCodeAt(at);
  return bytes;
};

/** Pictures go straight to whoever draws them: they are never a part of what the window is drawn from. */
const drawing = pictures<Picture>((picture) => drawn(picture.session, picture.frame));
/** `draw` says whether the picture is one it draws; that one it says is drawn itself (`drawn`). */
export const onPicture = drawing.take;
onNotice((notice) => {
  if (notice.notice === 'browser-picture') drawing.give(notice);
  else if (notice.notice === 'browser') pages.set((now) => ({ views: { ...now.views, [notice.session]: changed(now.views[notice.session], notice.browser) } }));
});

/** Something done with the pages; what does not work is said, and false. */
export async function deed(session: string, what: BrowserDeed): Promise<boolean> {
  const problem = failure(await actions.ask({ kind: 'browser-do', session, deed: what }));
  if (problem === undefined) return true;
  actions.fail(t('网页操作未完成'), /^\d+ pages are open$/.test(problem) ? t('已打开 {n} 个页面，达到上限', { n: parseInt(problem, 10) }) : problem === 'not an address' ? t('地址无效') : problem === 'this file is not opened' ? t('该文件不允许打开') : failureOf(problem));
  return false;
}
/** An address or words, as typed, in a page of its own or in the one named. */
export function visit(session: string, address: string, page?: number): Promise<boolean> {
  const engine = ENGINES.find((one) => one.id === pages.get().kept.engine) ?? ENGINES[0];
  return deed(session, { what: 'open', address, search: engine.url, ...(page === undefined ? {} : { page }) });
}
export async function input(session: string, page: number, given: BrowserInput): Promise<Pressed> {
  const answer = await actions.ask({ kind: 'browser-input', session, page, input: given });
  return failure(answer) === undefined ? (answer as Pressed) : {};
}
/** What is at a place of a page, read and not touched; `take`: with all that goes into the conversation. */
export async function pointAt(session: string, page: number, { x, y }: { readonly x: number; readonly y: number }, take = false): Promise<{ readonly pointed?: Pointed; readonly element?: HandedOver }> {
  const answer = await actions.ask({ kind: 'browser-point', session, page, x, y, ...(take ? { take } : {}) });
  return failure(answer) === undefined ? (answer as { readonly pointed?: Pointed; readonly element?: HandedOver }) : {};
}
export const watch = (session: string, view: string, size?: { readonly width: number; readonly height: number; readonly scale: number; readonly second?: number; readonly glance?: true }): void => void actions.ask({ kind: 'browser-watch', session, view, ...(size === undefined ? {} : { size }) });
export const drawn = (session: string, frame: number): void => void actions.ask({ kind: 'browser-drawn', session, frame });

/** A session's pages: its lead's, for a member. Asked for when the window comes to it, and told of from then on. */
export function useBrowser(id: string): { readonly session: string; readonly view: BrowserView | undefined } {
  const session = leadOf(id);
  const view = pages.use((now) => now.views[session]);
  const connected = useStore((state) => state.connected && !state.hostDown);
  const real = useStore((state) => state.sessions[session] !== undefined);
  useEffect(() => {
    if (!connected || !real) return;
    let there = true;
    void actions.ask({ kind: 'browser', session }).then((answer) => {
      if (there && 'browser' in answer) pages.set((now) => ({ views: { ...now.views, [session]: answer.browser } }));
    });
    return () => {
      there = false;
    };
  }, [connected, real, session]);
  return { session, view };
}

/** Why a page is not shown, in the window's words; the browser's own code when it has none for it. */
export function failureOf(error: string): string {
  const known: readonly (readonly [RegExp, string])[] = [
    [/NAME_NOT_RESOLVED/, t('找不到该网站的地址')],
    [/INTERNET_DISCONNECTED|NETWORK_CHANGED|ADDRESS_UNREACHABLE/, t('网络未连接')],
    [/PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED/, t('未能连接到代理服务器')],
    [/CONNECTION_REFUSED/, t('该网站拒绝了连接')],
    [/TIMED_OUT|did not answer/, t('连接超时')],
    [/CERT_|SSL_/, t('该网站的证书不受信任')],
    [/CONNECTION_(?:RESET|CLOSED)|EMPTY_RESPONSE/, t('连接已中断')],
    [/does not open this file/, t('该文件位于受保护的位置，不允许读取')],
    [/BLOCKED_BY/, t('该地址已被系统策略或网站的安全设置拦截')],
    [/ACCESS_DENIED/, t('系统或安全软件拒绝了对该地址的访问')],
    [/ is not reached: /, t('未能连接到项目所在的服务器')],
    [/lets nobody through to its ports/, t('服务器的 SSH 服务未允许访问端口（AllowTcpForwarding）')],
    [/crashed/, t('页面已崩溃')],
    [/closed itself/, t('页面已自行关闭')],
  ];
  return known.find(([code]) => code.test(error))?.[1] ?? error.replace(/^net::/, '');
}
