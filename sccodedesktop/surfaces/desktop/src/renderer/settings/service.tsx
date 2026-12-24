/** What goes on with the window closed (under 通用): whether the service does, whether it starts when the person logs in, and whether the computer stays awake for its work. */

import { useEffect, useState } from 'react';

import { setBackground, useBackground } from '../background.ts';
import { bridge } from '../bridge.ts';
import { Segmented, Switch } from '../controls.tsx';
import { t } from '../i18n.ts';
import { setPrefs, usePrefs } from '../prefs.ts';
import { Part } from '../sections.tsx';
import { setStay } from '../store.ts';
import type { Controls } from './controls.ts';
import { entryOf } from './entries.ts';
import { Row } from './parts.tsx';
import { systemControls } from './system.tsx';

/** What the system says of the login item: it keeps it, so it is asked, not remembered. */
interface Login {
  readonly can: boolean;
  readonly on: boolean;
  readonly problem?: string;
}
function useLogin(): { readonly login: Login | undefined; readonly set: (on: boolean) => void } {
  const [login, setLogin] = useState<Login | undefined>();
  useEffect(() => {
    void bridge.call('settings.login').then((found) => setLogin(found as Login));
  }, []);
  return {
    login,
    set: (on) => {
      setLogin((was) => (was === undefined ? was : { can: was.can, on }));
      void bridge.call('settings.login', on).then((found) => setLogin(found as Login));
    },
  };
}

export const serviceControls = {
  stay: ({ query }) => {
    const { stay } = usePrefs();
    const { login, set } = useLogin();
    return (
      <Row id="stay" query={query ?? ''} note={stay ? undefined : t('关闭窗口后完成当前一轮；目标和定时任务仅在窗口打开时运行')}>
        <Switch
          label={t('关闭窗口后继续运行')}
          on={stay}
          onChange={(on) => {
            setPrefs({ stay: on });
            setStay(on);
            // Started at login only to leave again would be of no use: without staying, it does not start there either.
            if (!on && login?.on === true) set(false);
          }}
        />
      </Row>
    );
  },
  login: ({ query }) => {
    const { stay } = usePrefs();
    const { login, set } = useLogin();
    const note = login?.can === false ? t('当前系统暂不支持') : login?.problem === undefined ? undefined : t('未能写入系统的登录项：{why}', { why: login.problem });
    return (
      <Row id="login" query={query ?? ''} note={note} off={login?.can === false}>
        <Switch
          label={t('登录后自动启动')}
          on={login?.on === true && stay}
          onChange={(on) => {
            if (login?.can !== true) return;
            if (on && !stay) {
              setPrefs({ stay: true });
              setStay(true);
            }
            set(on);
          }}
        />
      </Row>
    );
  },
  awake: ({ query }) => {
    const now = useBackground();
    if (now === undefined) return null;
    return (
      <Row id="awake" query={query ?? ''} off={now.cannotWake === true} note={now.cannotWake === true ? t('当前系统暂不支持') : undefined}>
        {now.cannotWake === true ? undefined : (
          <Segmented
            label={t(entryOf('awake').name)}
            options={[
              { value: 'never', name: t('关闭|awake') },
              { value: 'mains', name: t('接通电源时|awake') },
              { value: 'always', name: t('始终|awake') },
            ]}
            value={now.awake}
            onChange={(awake) => void setBackground({ awake })}
          />
        )}
      </Row>
    );
  },
} satisfies Controls;

export function Service() {
  const { stay: Stay, login: LoginRow, awake: AwakeRow } = serviceControls;
  const { tray: Tray } = systemControls;
  const { stay } = usePrefs();
  return (
    <Part name={t('后台运行')}>
      {/* The two depend on each other: drawn again together when one of them changes. */}
      <Stay key={`stay-${String(stay)}`} />
      <LoginRow key={`login-${String(stay)}`} />
      <AwakeRow />
      <Tray />
    </Part>
  );
}
