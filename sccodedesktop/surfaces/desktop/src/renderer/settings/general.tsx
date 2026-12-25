/** 通用: the language and the key that sends, which notifications come, and what goes on with the window closed. */

import { t } from '../i18n.ts';
import { Part, Way } from '../sections.tsx';
import { inputControls } from './input.tsx';
import { goTo } from './nav.ts';
import { Notices } from './notices.tsx';
import { Service } from './service.tsx';
import { Tray } from './system.tsx';

export function General() {
  const { language: Language, send: Send } = inputControls;
  return (
    <>
      <Part name={t('语言和输入')}>
        <Language />
        <Send />
        <Way act="keys" name={t('快捷键')} onPress={() => goTo('keys')} />
      </Part>
      <Notices />
      <Service />
      <Tray />
    </>
  );
}
