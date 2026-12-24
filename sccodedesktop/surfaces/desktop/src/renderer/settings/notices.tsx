/** Which system notifications come while the window is not in front (under 通用). */

import { useState } from 'react';

import { Switch } from '../controls.tsx';
import { t } from '../i18n.ts';
import { setPrefs, usePrefs } from '../prefs.ts';
import { Part } from '../sections.tsx';
import type { Controls } from './controls.ts';
import { entryOf } from './entries.ts';
import { Row } from './parts.tsx';

export const noticeControls = {
  tellKey: ({ query }) => {
    // What waits for the person is one matter: something to approve, or a question.
    const { tellKey, tellAnswer } = usePrefs();
    return (
      <Row id="tellKey" query={query ?? ''}>
        <Switch label={t(entryOf('tellKey').name)} on={tellKey || tellAnswer} onChange={(next) => setPrefs({ tellKey: next, tellAnswer: next })} />
      </Row>
    );
  },
  tellDone: ({ query }) => {
    const { tellDone } = usePrefs();
    return (
      <Row id="tellDone" query={query ?? ''}>
        <Switch label={t(entryOf('tellDone').name)} on={tellDone} onChange={(next) => setPrefs({ tellDone: next })} />
      </Row>
    );
  },
} satisfies Controls;

export function Notices() {
  const { tellKey: Waiting, tellDone: Done } = noticeControls;
  const [sent, setSent] = useState(false);
  return (
    <Part
      name={t('通知|section')}
      note={sent ? t('已发送。未显示时，在系统设置的通知中允许 sccode。') : t('窗口不在前台时发送系统通知')}
      side={
        <button
          type="button"
          className="btn quiet small"
          data-act="test-notice"
          onClick={() => {
            new Notification('sccode', { body: t('通知可以正常显示') });
            setSent(true);
          }}
        >
          {t('发送测试通知')}
        </button>
      }
    >
      <Waiting />
      <Done />
    </Part>
  );
}
