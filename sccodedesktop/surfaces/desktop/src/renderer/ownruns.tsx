/**
 * A command the person ran themselves, in the conversation where they ran it: the command, how long it takes or took
 * and how it ended, what it printed. Stopped from here while it runs; run again, or in a terminal when it did not go
 * well: a program that asks for something needs one.
 */

import { memo, useState } from 'react';

import type { OwnCommand } from '@sccode/session/owncommands';
import type { CallView } from '@sccode/session/transcript';

import { clock } from './clock.ts';
import { CopyWords } from './ending.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Output, shownOf } from './printed.tsx';
import { brokeWords } from './resultwords.ts';
import { printedOf, tookOf, TIMED_MS } from './stepview.ts';
import { Running } from './steps.tsx';
import { actions } from './store.ts';
import { terminals } from './terminals.ts';
import { runOwn, stopOwn, work } from './work.ts';

/** How it ended, when that is more than that it did. */
function endingOf({ end }: OwnCommand, own: ReturnType<typeof printedOf>): { readonly word: string; readonly bad?: true } | undefined {
  if (end === undefined) return undefined;
  if (end.lost === true) return { word: t('已中断') };
  if (end.stopped !== undefined) return { word: end.stopped === 'app' ? t('随会话停止') : t('已停止') };
  if (own.broke !== undefined) return { word: t('连接中断'), bad: true };
  if (own.notRun !== undefined) return { word: t('无法运行'), bad: true };
  if (own.signal !== undefined) return { word: t('被 {signal} 结束', { signal: own.signal }), bad: true };
  if (!end.ok) return { word: t('退出码 {code}', { code: own.code ?? '' }), bad: true };
  return own.output.trim() === '' ? { word: t('没有输出') } : undefined;
}

/** Opens a terminal of theirs in the project with the command typed into it and begun. */
async function inTerminal(session: string, project: string, command: string): Promise<void> {
  const opened = await terminals.open(session, project);
  if (opened === undefined) return;
  terminals.pick(session, opened.id);
  actions.showTool(session, 'terminal');
  terminals.write(opened.id, `${command}\r`);
}

const printedBy = ({ id, command, end }: OwnCommand): ReturnType<typeof printedOf> => printedOf({ id, tool: 'shell', args: { command }, nested: [], ...(end === undefined ? {} : { result: { ok: end.ok, text: end.text ?? '' } }) } satisfies CallView);

/** What finding looks through: the command, and what is shown of what it printed. */
export function wordsOfRun(one: OwnCommand): string {
  const own = printedBy(one);
  return [one.command, shownOf(own.output), own.notRun ?? ''].join('\n');
}

export const OwnRun = memo(function OwnRun({ session, project, one }: { readonly session: string; readonly project: string; readonly one: OwnCommand }) {
  const tail = work.use((now) => (one.end === undefined ? now.tails[`${session}:${one.id}`] : undefined));
  const [asked, setAsked] = useState(false);
  const { end, command } = one;
  const own = printedBy(one);
  const ending = endingOf(one, own);
  const failed = ending?.bad === true;
  return (
    <div className={failed ? 'own-run failed' : 'own-run'} role="group" aria-label={t('运行的命令：{command}', { command })}>
      <div className="own-head">
        <Icon name="terminal" />
        <code className="own-command">{command}</code>
        <span className="own-meta">
          {end === undefined ? <Running began={one.at} said /> : end.ms === undefined || end.ms < TIMED_MS ? null : <span className="step-time">{tookOf(end.ms)}</span>}
          {ending === undefined ? null : <span className={failed ? 'step-word bad' : 'step-word'}>{ending.word}</span>}
          {end === undefined ? (
            <button
              type="button"
              className="btn quiet small"
              data-act="stop-own"
              disabled={asked}
              title={t('停止命令（连按两次 Esc）')}
              onClick={() => {
                setAsked(true);
                void stopOwn(session, one.id).then((done) => done || setAsked(false));
              }}
            >
              {asked ? t('正在停止') : t('停止')}
            </button>
          ) : null}
        </span>
      </div>
      {end === undefined ? (
        tail === undefined || tail.trim() === '' ? null : (
          <Output name={`${session}:${one.id}`} text={tail} live />
        )
      ) : own.output.trim() === '' ? null : (
        <Output name={`${session}:${one.id}`} text={own.output} source={end.file === undefined ? undefined : { session, file: end.file }} />
      )}
      {own.notRun === undefined ? null : <p className="step-note">{own.notRun}</p>}
      {own.broke === undefined ? null : <p className="step-note">{brokeWords(own.broke)}</p>}
      <div className="acts">
        <time dateTime={one.at}>{clock(one.at)}</time>
        <CopyWords text={() => command} label={t('复制命令')} icon />
        {end === undefined ? null : (
          <button type="button" data-act="again-own" title={t('再次运行此命令')} onClick={() => void runOwn(command, session)}>
            <Icon name="refresh" />
            {t('再次运行')}
          </button>
        )}
        {failed ? (
          <button type="button" data-act="own-terminal" title={t('在新终端中运行；需要输入密码或打开编辑器的命令只能在终端中运行')} onClick={() => void inTerminal(session, project, command)}>
            <Icon name="terminal" />
            {t('在终端中运行')}
          </button>
        ) : null}
      </div>
    </div>
  );
});
