/** Copying by a key that is gone when it is done, as a menu's: how it went is said among the messages. */

import { copyText } from './copying.tsx';
import { t } from './i18n.ts';
import { actions } from './store.ts';

/** `said`: that it is there. */
export const copyAndSay = async (text: string, said: string): Promise<void> => ((await copyText(text)) ? actions.done(said) : actions.say(t('未能复制')));
