/** The window's page: its system (for the title bar) set before the first frame. */

import { createRoot } from 'react-dom/client';

import { App } from './app.tsx';
import { bridge } from './bridge.ts';
import { Caught } from './caught.tsx';
import { followFocus } from './focusback.ts';
import { followFrame } from './frame.ts';
import { leaveToMethod } from './keys.ts';
import { keepInStep } from './marks.ts';
import { Opening } from './opening.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { usePref } from './prefs.ts';
import { hangWall } from './settings/wall.ts';
import './styles/index.css';

document.documentElement.dataset['platform'] = bridge.platform;
if (bridge.shot) document.documentElement.dataset['shot'] = '';
followFrame();
keepInStep();
leaveToMethod(window);
followFocus();

// The menu's 设置… (⌘,) on macOS. Once for the page: the bridge keeps each listener it is given.
bridge.onOpen((what) => what === 'settings' && toggleSmallWindow('settings'));

// What lies behind the window, outside the page's own drawing.
hangWall();

/**
 * The window in the person's language: a new language draws it again from here, so every word is asked for anew
 * (`i18n.ts`). What the window knows lives in the store, outside it, and stays.
 */
function Root() {
  const language = usePref('language');
  return (
    <>
      <App key={language} />
      <Opening />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <Caught page again={() => window.location.reload()}>
    <Root />
  </Caught>,
);
/** False in a build that goes out (`build.mjs`): the walks through the window are not in it. */
declare const CHECKS: boolean;
if (CHECKS && bridge.shot) void import('./shot.ts').then((shot) => shot.play(bridge.shotScript));
if (CHECKS && bridge.selftest) void import('./selftest.ts').then((selftest) => selftest.run());
