/** The window's language, which key sends, and the keys there are. */

import { bridge } from '../bridge.ts';
import { Segmented } from '../controls.tsx';
import { phrase, t } from '../i18n.ts';
import { tabKeys } from '../tabkeys.ts';
import { setPrefs, usePrefs, type Language } from '../prefs.ts';
import { Part } from '../sections.tsx';
import type { Controls } from './controls.ts';
import { Row, usePointed } from './parts.tsx';

const mac = bridge.platform === 'darwin';
const COMMAND = mac ? '⌘' : 'Ctrl+';
const SEND = mac ? '⌘ Enter' : 'Ctrl+Enter';
const TAB = tabKeys(bridge.platform);
const LATER = mac ? '⌘ Shift Enter' : 'Ctrl+Shift+Enter';

/** The window's language, each by its own name in either: in the settings, and on the first page of all (`welcome.tsx`). */
export function LanguageSwitch() {
  const { language } = usePrefs();
  const options: { value: Language; name: string }[] = [
    { value: 'zh', name: t('简体中文') },
    { value: 'en', name: 'English' },
  ];
  return <Segmented<Language> label={t('界面语言')} options={options} value={language} onChange={(next) => setPrefs({ language: next })} />;
}

export const inputControls = {
  language: ({ query }) => (
    <Row id="language" query={query ?? ''}>
      <LanguageSwitch />
    </Row>
  ),
  send: ({ query }) => {
    const { send } = usePrefs();
    return (
      <Row id="send" query={query ?? ''} note={send === 'enter' ? t('Shift+Enter 换行') : t('Enter 换行')}>
        <Segmented<'enter' | 'command'>
          label={t('发送消息')}
          options={[
            { value: 'enter', name: 'Enter' },
            { value: 'command', name: SEND },
          ]}
          value={send}
          onChange={(next) => setPrefs({ send: next })}
        />
      </Row>
    );
  },
} satisfies Controls;

type Key = readonly [caps: readonly string[], what: string, more?: string];

export function Keys() {
  const { send } = usePrefs();
  const box = usePointed<HTMLDivElement>('keys');
  // What the keys do, and what more there is to say of it.
  const parts: readonly (readonly [name: string, keys: readonly Key[]])[] = [
    [
      phrase('会话和标签'),
      [
        [[`${COMMAND}T`], phrase('新会话')],
        [[TAB.close], phrase('关闭当前标签'), phrase('运行中的任务继续运行')],
        [[TAB.reopen], phrase('重新打开关闭的标签')],
        [[TAB.back, '/', TAB.forth], phrase('切换到最近使用的标签'), phrase('按住时继续选择')],
        [[`${COMMAND}1`, '…', `${COMMAND}9`], phrase('切换到工作台或第 1–8 个标签')],
        [[`${COMMAND}A`], phrase('在会话列表中全选'), phrase('空格选择一个，按住 Shift 选择一段')],
      ],
    ],
    [
      phrase('输入框'),
      [
        [send === 'enter' ? ['Enter', '/', 'Shift+Enter'] : [SEND, '/', 'Enter'], phrase('发送 / 换行')],
        [send === 'enter' ? [SEND] : [LATER], phrase('运行中：本轮结束后发送')],
        [['/'], phrase('在输入框中打开功能菜单')],
        [['!'], phrase('在输入框开头：运行命令，不经过模型')],
      ],
    ],
    [
      phrase('窗口'),
      [
        [[`${COMMAND}K`], phrase('会话|tabs'), phrase('搜索会话、Agent 笔记、项目、功能和设置')],
        [[`${COMMAND}F`], phrase('查找本会话')],
        [[`${COMMAND},`], phrase('设置')],
        [['Esc'], phrase('关闭菜单或小窗；连按两次，停止当前一轮或运行中的命令')],
      ],
    ],
  ];
  return (
    <div className="set-stack" ref={box} data-row="keys">
      {parts.map(([name, keys]) => (
        <Part key={name} name={t(name)}>
          <dl className="set-keys">
            {keys.map(([caps, what, more]) => (
              <div key={what}>
                <dt>{caps.map((cap) => (cap === '…' || (cap === '/' && caps.length > 1) ? <span key={cap}> {cap} </span> : <kbd key={cap}>{cap}</kbd>))}</dt>
                <dd>
                  {t(what)}
                  {more === undefined ? null : <small> {t(more)}</small>}
                </dd>
              </div>
            ))}
          </dl>
        </Part>
      ))}
    </div>
  );
}
