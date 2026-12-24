/**
 * The settings about the system around the window: the icon in the menu bar or the tray, and on Linux the
 * system's own title bar. The main process keeps them (`tray`, `systemBar` in `prefs.json`) and does what they say.
 */

import { useEffect, useState } from 'react';

import { bridge } from '../bridge.ts';
import { Switch } from '../controls.tsx';
import { frame } from '../frame.ts';
import { t } from '../i18n.ts';
import type { Controls } from './controls.ts';
import { entryOf } from './entries.ts';
import { Row } from './parts.tsx';

// What the page was given at its start, and the changes made since.
const kept: Record<string, unknown> = { ...bridge.prefs };
const change = async (name: string, value: boolean): Promise<void> => {
  kept[name] = value;
  await bridge.setPrefs({ [name]: value });
  await bridge.call('platform.look');
};

export const systemControls = {
  tray: ({ query }) => {
    const [on, setOn] = useState(kept['tray'] !== false);
    // Not every Linux desktop shows such icons; the main process has asked this one.
    const [shown, setShown] = useState(true);
    useEffect(() => void bridge.call('platform.trays').then((can) => setShown(can !== false)), []);
    const note = bridge.platform === 'darwin' ? undefined : !shown ? t('当前桌面环境不显示托盘图标，关闭窗口时退出') : on ? undefined : t('关闭窗口时退出 sccode');
    return (
      <Row id="tray" query={query ?? ''} note={note} off={!shown}>
        {shown ? (
          <Switch
            label={t(entryOf('tray').name)}
            on={on}
            onChange={(next) => {
              setOn(next);
              void change('tray', next);
            }}
          />
        ) : undefined}
      </Row>
    );
  },
  systemBar: ({ query }) => {
    const [on, setOn] = useState(kept['systemBar'] === true);
    const drawn = frame.use((now) => now.bar === 'system');
    return (
      <Row id="systemBar" query={query ?? ''} note={on === drawn ? undefined : t('重新打开窗口后生效')}>
        {on === drawn ? null : (
          <button type="button" className="btn quiet small" onClick={() => void bridge.call('platform.reopen')}>
            {t('重新打开窗口')}
          </button>
        )}
        <Switch
          label={t(entryOf('systemBar').name)}
          on={on}
          onChange={(next) => {
            setOn(next);
            void change('systemBar', next);
          }}
        />
      </Row>
    );
  },
} satisfies Controls;
