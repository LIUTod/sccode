import { describe, expect, it } from 'vitest';

import { changeable, systemTheme, type Run } from './systemtheme.ts';

const RUNNER = { CI: 'true', GITHUB_ACTIONS: 'true' };
/** What was run, each as one line; `says`: what a command that begins like this prints, or that it fails. */
function computer(says: Readonly<Record<string, string | Error>> = {}): { readonly ran: string[]; readonly run: Run } {
  const ran: string[] = [];
  const run: Run = async (command, args) => {
    const line = [command, ...args].join(' ');
    ran.push(line);
    const said = Object.entries(says).find(([start]) => line.startsWith(start))?.[1] ?? '';
    if (said instanceof Error) throw said;
    return said;
  };
  return { ran, run };
}

describe('the system’s theme is changed on a computer lent for one run only', () => {
  it('on anyone else’s nothing is read and nothing is changed, whichever of the two is set', async () => {
    for (const env of [{}, { CI: 'true' }, { GITHUB_ACTIONS: 'true' }, { CI: '1', GITHUB_ACTIONS: 'true' }]) {
      const { ran, run } = computer();
      expect(changeable(env)).toBe(false);
      for (const platform of ['win32', 'darwin', 'linux'] as const) expect(await systemTheme({ env, platform, run })).toBeUndefined();
      expect(ran).toEqual([]);
    }
  });

  it('Windows: the programs’ and the taskbar’s, then each as it was; one that was not there is gone again', async () => {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
    const { ran, run } = computer({ [`reg query ${key} /v AppsUseLightTheme`]: '    AppsUseLightTheme    REG_DWORD    0x1\r\n', 'reg query': new Error('not there') });
    const system = await systemTheme({ env: RUNNER, platform: 'win32', run });
    ran.length = 0;
    expect(await system!.turn(true)).toBe(true);
    await system!.back();
    expect(ran.map((line) => line.replace(key, 'KEY'))).toEqual([
      'reg add KEY /v AppsUseLightTheme /t REG_DWORD /d 0 /f',
      'reg add KEY /v SystemUsesLightTheme /t REG_DWORD /d 0 /f',
      'reg add KEY /v AppsUseLightTheme /t REG_DWORD /d 1 /f',
      'reg delete KEY /v SystemUsesLightTheme /f',
    ]);
  });

  it('macOS: where it may not be steered, it is written down for the next start, and said not to be told', async () => {
    const { ran, run } = computer({ 'defaults read': new Error('not set'), osascript: new Error('not allowed') });
    const system = await systemTheme({ env: RUNNER, platform: 'darwin', run });
    expect(await system!.turn(true)).toBe(false);
    expect(ran.at(-1)).toBe('defaults write -g AppleInterfaceStyle Dark');
    await system!.back();
    expect(ran.at(-1)).toBe('defaults delete -g AppleInterfaceStyle');
  });

  it('Linux: told once the portal says so; without a portal, or one that says something else, not', async () => {
    const from = async (gdbus: string | Error): Promise<boolean> => (await systemTheme({ env: RUNNER, platform: 'linux', run: computer({ gdbus }).run, wait: 0 }))!.turn(true);
    expect(await from('(<<uint32 1>>,)\n')).toBe(true);
    expect(await from('(<<uint32 0>>,)\n')).toBe(false);
    expect(await from(new Error('no such name'))).toBe(false);
  });
});
