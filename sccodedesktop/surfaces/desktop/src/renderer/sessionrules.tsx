/**
 * What was allowed for a session (「本会话批准」 on a card), seen and taken back: in the input's permission menu for the
 * session in front, in the settings for every session open. One taken back keeps its place, to be put back, until the
 * list is left.
 */

import { useCallback, useEffect, useState } from 'react';

import type { Response } from '@sccode/session/protocol';

import { failure } from './client.ts';
import { pathThere, shownPath } from './foldername.ts';
import { phrase, t } from './i18n.ts';
import { partsOfRule, type RuleKindWords } from './keyed.ts';
import { Part } from './sections.tsx';
import { actions, useStore } from './store.ts';
import { dayAndTime } from './when.ts';

type Allowed = Extract<Response, { allowed: unknown }>['allowed'];
type Rule = Allowed[number]['rules'][number];
export interface AllowedRow {
  readonly session: string;
  readonly rule: Rule;
  readonly on: boolean;
}

/** What a rule is about, before its command, folder or site. */
export const RULE_ABOUT: Readonly<Record<RuleKindWords, string>> = { command: phrase('运行'), folder: phrase('写入'), opened: phrase('命令写入'), reading: phrase('读取'), site: phrase('访问|about'), service: phrase('使用 MCP 服务'), pages: phrase('操作网页'), typing: phrase('在终端的程序中输入'), unattended: phrase('设置自动运行的任务'), other: phrase('其他操作') };

const same = (a: { readonly session: string; readonly rule: Rule }, b: { readonly session: string; readonly rule: Rule }): boolean => a.session === b.session && JSON.stringify(a.rule) === JSON.stringify(b.rule);

/** The rows as they were, each saying whether it still holds, and the new ones after them; `about`: the answer is about that session alone. */
export function rowsAfter(rows: readonly AllowedRow[], allowed: Allowed, about?: string): readonly AllowedRow[] {
  const now = allowed.flatMap(({ session, rules }) => rules.map((rule) => ({ session, rule, on: true })));
  const kept = rows.map((row) => (about !== undefined && row.session !== about ? row : { ...row, on: now.some((one) => same(one, row)) }));
  return [...kept, ...now.filter((one) => !kept.some((row) => same(one, row)))];
}

/** The same rule allowed in several sessions, in one row: its place is the first one's. */
export function together(rows: readonly AllowedRow[]): readonly (readonly AllowedRow[])[] {
  const by = new Map<string, AllowedRow[]>();
  for (const row of rows) {
    const { at: _, ...rule } = row.rule;
    const key = JSON.stringify(rule);
    const its = by.get(key);
    if (its === undefined) by.set(key, [row]);
    else its.push(row);
  }
  return [...by.values()];
}

/** Enough of a folder to know it by: from its project on, or its end. */
export function folderWords(path: string, project: string | undefined): string {
  const parts = (text: string): string[] => text.split(/[\\/]/).filter((part) => part !== '');
  const [at, root] = [parts(pathThere(path)), parts(pathThere(project ?? ''))];
  // The system's own name for a project may have more before it (`/private/var` for `/var`).
  const inside = root.length === 0 ? -1 : at.findIndex((_, from) => root.every((part, n) => at[from + n] === part));
  if (inside >= 0) return at.slice(inside + root.length - 1).join('/');
  return at.length <= 4 ? shownPath(path) : `…/${at.slice(-3).join('/')}`;
}

export function SessionRules({ session }: { readonly session?: string }) {
  const [rows, setRows] = useState<readonly AllowedRow[]>([]);
  // One given meanwhile, by answering a card, is among them.
  const questions = useStore((state) => state.questions.length);
  const summaries = useStore((state) => state.summaries);
  const ask = useCallback(async (change: { readonly remove?: Rule; readonly again?: Rule } = {}, of = session): Promise<void> => {
    const answer = await actions.ask({ kind: 'session-rules', ...(of === undefined ? {} : { session: of }), ...change });
    // A lead's rules are what a member's tab shows.
    if ('allowed' in answer) setRows((now) => rowsAfter(now, answer.allowed, answer.allowed[0]?.session ?? of));
    else if (Object.keys(change).length > 0) actions.fail(t('未能更改权限'), failure(answer));
  }, [session]);
  useEffect(() => void ask(), [ask, questions]);
  if (rows.length === 0) return null;
  const page = session === undefined;
  // On the settings' page the same command allowed in three sessions is one row that names the three.
  const listed = page ? together(rows) : rows.map((row) => [row]);
  const on = listed.filter((its) => its.some((row) => row.on));
  const take = (its: readonly AllowedRow[]): void => its.filter((row) => row.on).forEach((row) => void ask({ remove: row.rule }, row.session));
  const all = on.length < 2 ? null : (
    <button type="button" className="btn plain small" data-act="allowed-none" onClick={() => on.forEach(take)}>
      {t('全部收回')}
    </button>
  );
  const list = (
    <ul className={page ? 'allowed-list settled' : 'allowed-list'}>
      {listed.map((its) => {
        const [row] = its as [AllowedRow];
        const held = its.some((one) => one.on);
        const { kind, subject: given, unconfined, on } = partsOfRule(row.rule);
        const subject = shownPath(given);
        const summary = summaries.find((one) => one.id === row.session);
        const short = kind === 'folder' ? folderWords(given, summary?.project) : subject;
        const titleOf = (id: string): string => summaries.find((one) => one.id === id)?.title || t('新会话');
        const last = its.map((one) => one.rule.at ?? '').sort().at(-1) ?? '';
        const said = [
          ...(!page ? [] : [its.length === 1 ? titleOf(row.session) : t('{n} 个会话', { n: its.length })]),
          ...(page && last !== '' ? [dayAndTime(last)] : []),
          ...(unconfined ? [t('在沙箱外')] : []),
          ...(on === undefined ? [] : [t('仅在 {name} 上生效', { name: on })]),
        ];
        const words = `${t(RULE_ABOUT[kind])} ${subject}`.trim();
        return (
          <li key={its.length === 1 ? `${row.session} ${JSON.stringify(row.rule)}` : JSON.stringify(row.rule)} className={held ? '' : 'off'}>
            <span className="what">
              <span className="ell" title={words}>
                {t(RULE_ABOUT[kind])} {short === '' ? null : <code>{short}</code>}
              </span>
              {said.length === 0 ? null : (
                <small className="ell" {...(its.length === 1 ? {} : { title: its.map((one) => titleOf(one.session)).join('\n') })}>
                  {said.join(' · ')}
                </small>
              )}
            </span>
            {held ? null : <small role="status">{t('已收回')}</small>}
            <button type="button" className="btn quiet small" data-act="allowed" aria-label={held ? t('收回：{rule}', { rule: words }) : t('恢复：{rule}', { rule: words })} onClick={() => (held ? take(its) : its.forEach((one) => void ask({ again: one.rule }, one.session)))}>
              {held ? t('收回') : t('撤销')}
            </button>
          </li>
        );
      })}
    </ul>
  );
  if (page)
    return (
      <Part name={t('仅在会话内允许')} count={on.length} side={all}>
        {list}
      </Part>
    );
  return (
    <div className="allowed">
      <div className="pop-sep" />
      <div className="allowed-head">
        <span>{t('本会话已允许')}</span>
        {all}
      </div>
      {list}
    </div>
  );
}
