/**
 * The settings about the system around the window: the icon in the menu bar or the tray and what its small window shows,
 * and on Linux the system's own title bar. The main process keeps them in `prefs.json`; what it does itself (`tray`,
 * `systemBar`) it is told at once.
 */

import { useEffect, useState } from 'react';

import { bridge } from '../bridge.ts';
import { Switch } from '../controls.tsx';
import { frame } from '../frame.ts';
import { t } from '../i18n.ts';
import { live } from '../live.ts';
import { keepPrefs, setPrefs, usePref, type Prefs } from '../prefs.ts';
import { Part } from '../sections.tsx';
import type { Control, Controls } from './controls.ts';
import { entryOf, isHere } from './entries.ts';
import { Row } from './parts.tsx';

// What the page was given at its start, and the changes made since.
const kept = live({ tray: bridge.prefs['tray'] !== false, systemBar: bridge.prefs['systemBar'] === true });
const change = async (name: 'tray' | 'systemBar', value: boolean): Promise<void> => {
  kept.set({ [name]: value });
  await keepPrefs({ [name]: value });
  await bridge.call('platform.look');
};

/** Not every Linux desktop shows such icons; the main process has asked this one. */
function useTrays(): boolean {
  const [shown, setShown] = useState(true);
  useEffect(() => void bridge.call('platform.trays').then((can) => setShown(can !== false)), []);
  return shown;
}

/** One part of what the icon and its small window show. */
const shows = (id: 'trayCount' | 'trayWork' | 'trayNext' | 'trayAsk' | 'trayUsed'): Control =>
  function Shows({ query }) {
    const on = usePref(id);
    return (
      <Row id={id} query={query ?? ''}>
        <Switch label={t(entryOf(id).name)} on={on} onChange={(next) => setPrefs({ [id]: next } satisfies Partial<Prefs>)} />
      </Row>
    );
  };

export const systemControls = {
  tray: ({ query }) => {
    const on = kept.use((now) => now.tray);
    const shown = useTrays();
    const note = bridge.platform === 'darwin' ? undefined : !shown ? t('当前桌面环境不显示托盘图标，关闭窗口时退出') : on ? undefined : t('关闭窗口时退出 sccode');
    return (
      <Row id="tray" query={query ?? ''} note={note} off={!shown}>
        {shown ? <Switch label={t(entryOf('tray').name)} on={on} onChange={(next) => void change('tray', next)} /> : undefined}
      </Row>
    );
  },
  trayCount: shows('trayCount'),
  trayWork: shows('trayWork'),
  trayNext: shows('trayNext'),
  trayAsk: shows('trayAsk'),
  trayUsed: shows('trayUsed'),
  systemBar: ({ query }) => {
    const on = kept.use((now) => now.systemBar);
    const drawn = frame.use((now) => now.bar === 'system');
    return (
      <Row id="systemBar" query={query ?? ''} note={on === drawn ? undefined : t('重新打开窗口后生效')}>
        {on === drawn ? null : (
          <button type="button" className="btn quiet small" onClick={() => void bridge.call('platform.reopen')}>
            {t('重新打开窗口')}
          </button>
        )}
        <Switch label={t(entryOf('systemBar').name)} on={on} onChange={(next) => void change('systemBar', next)} />
      </Row>
    );
  },
} satisfies Controls;

/** The icon, and under it what it shows, while there is one. */
export function Tray() {
  const { tray: Icon } = systemControls;
  const on = kept.use((now) => now.tray);
  const shown = useTrays();
  return (
    <Part name={bridge.platform === 'darwin' ? t('菜单栏图标') : t('托盘图标')}>
      <Icon />
      {!on || !shown
        ? null
        : (['trayCount', 'trayWork', 'trayNext', 'trayAsk', 'trayUsed'] as const).filter(isHere).map((id) => {
            const Shows = systemControls[id];
            return <Shows key={id} />;
          })}
    </Part>
  );
}
