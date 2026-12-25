/** Where a setting is, and what it is found by. */

import { describe, expect, it } from 'vitest';

import { entryOf, found, placeOf, SECTIONS } from './entries.ts';

describe('the settings', () => {
  it('what goes on with the window closed is not found among the notifications', () => {
    for (const id of ['stay', 'login', 'awake', 'tray'] as const) expect(entryOf(id).section).toBe('general');
    expect(found('通知')).not.toContain('stay');
  });

  it('found by what someone looks for: closing, quitting, the background', () => {
    for (const query of ['关闭窗口', '退出', '后台', '常驻', 'quit', 'background']) expect(found(query), query).toContain('stay');
    expect(SECTIONS.map((one) => one.id)).toContain(entryOf('stay').section);
  });

  it('the person\'s own instructions are found by the name of their file, and by what they are for', () => {
    for (const query of ['AGENTS.md', '偏好', '提示词', 'instructions', 'preferences']) expect(found(query), query).toContain('personal');
    expect(found('personal', ['personal'])).toEqual([]);
  });

  it('one with a page of its own is opened there, any other in its section', () => {
    expect((['keys', 'import', 'computer', 'stay', 'room'] as const).map(placeOf)).toEqual(['keys', 'data', 'computer', 'general', 'data']);
  });
});
