/** What is copied for a report names neither the person nor their folders, their proxy or their models. */

import { describe, expect, it } from 'vitest';

import { reportOf } from './report.ts';

describe('the facts for a report', () => {
  it('what helps to find a fault', () => {
    const text = reportOf(
      { app: '0.1.0', system: 'darwin 25.5.0 arm64', runtime: 'Electron 45, Chromium 140, Node 24', locale: 'zh-CN', screen: '1512x982 @2x' },
      { sandbox: { working: true, kind: 'seatbelt', why: '/Users/ana/x' }, git: true, python: '/Users/ana/.pyenv/shims/python3', shell: '/Users/ana/bin/zsh', models: { ready: false, problem: 'there is no /Users/ana/.sccode/models.json' }, proxy: 'http://ana.example:7890' },
    );
    expect(text).toBe('sccode 0.1.0\ndarwin 25.5.0 arm64\nElectron 45, Chromium 140, Node 24\nLocale zh-CN, screen 1512x982 @2x\nSandbox on (seatbelt)\ngit yes, Python yes, shell zsh\nProxy yes, model not set up');
    expect(text).not.toContain('ana');
  });
  it('nothing known: only that it is sccode', () => expect(reportOf(undefined, undefined)).toBe('sccode (development)'));
});
