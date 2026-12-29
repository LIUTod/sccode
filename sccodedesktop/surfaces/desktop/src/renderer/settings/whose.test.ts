import { describe, expect, it } from 'vitest';
import type { SettingsView } from '@sccode/session';
import { aboutModel, modelTitle, titleIn } from './whose.ts';

const at = (model: string, baseUrl: string, more: object = {}): SettingsView['models'][string] => ({ protocol: 'chat', model, baseUrl, ...more }) as SettingsView['models'][string];

describe('a model as it is shown', () => {
  const far = at('flash-4.1-1214', 'https://one.example.com/v1', { window: 262_144, sees: true, levels: ['low', 'high'] });

  it('goes by its own name where the service stands before it in the name kept', () => {
    expect(titleIn('custom-one.example.com-v1/flash-4.1-1214', far)).toBe('flash-4.1-1214');
    expect(titleIn('team/open:120b', at('team/open:120b', 'http://localhost:11434'))).toBe('team/open:120b');
    expect(titleIn('one/team/open:120b', at('team/open:120b', 'http://localhost:11434'))).toBe('team/open:120b');
  });

  it('keeps a name of the person\'s own, and one whose connection is gone', () => {
    expect(titleIn('my writer', far)).toBe('my writer');
    expect(modelTitle('one/flash', {})).toBe('one/flash');
    expect(modelTitle('one/flash', undefined)).toBe('one/flash');
  });

  it('goes without the service after it too: that is said beside it, and where nothing is, only when another is shown alike', () => {
    const [plain, second] = [at('large-2026', 'https://one.example.com/v1', { service: 'One' }), at('large-2026', 'https://two.example.com/v1', { service: 'Two' })];
    expect(titleIn('large-2026 · Two', second)).toBe('large-2026');
    expect(titleIn('large-2026 · fast', second)).toBe('large-2026 · fast');
    expect(modelTitle('large-2026 · Two', { 'large-2026': plain, 'large-2026 · Two': second })).toBe('large-2026 · Two');
    expect(modelTitle('large-2026 · Two', { 'large-2026 · Two': second })).toBe('large-2026');
  });

  it('says whose it is where two are shown alike and nothing beside it does', () => {
    const models = { 'one/flash-4.1-1214': far, 'two/flash-4.1-1214': at('flash-4.1-1214', 'https://two.example.com/v1'), 'one/other': at('other', 'https://one.example.com/v1') };
    expect(modelTitle('one/flash-4.1-1214', models)).toBe('flash-4.1-1214 · one.example.com');
    expect(modelTitle('two/flash-4.1-1214', models)).toBe('flash-4.1-1214 · two.example.com');
    expect(modelTitle('one/other', models)).toBe('other');
  });

  it('keeps the whole name where another of the same service is shown alike: nothing else tells the two apart', () => {
    const models = { 'flash-4.1-1214': far, 'one/flash-4.1-1214': far };
    expect(titleIn('one/flash-4.1-1214', far, models)).toBe('one/flash-4.1-1214');
    expect(titleIn('flash-4.1-1214', far, models)).toBe('flash-4.1-1214');
    expect(modelTitle('one/flash-4.1-1214', models)).toBe('one/flash-4.1-1214');
  });

  it('has under it its address and what it does; its own name only when it goes by another', () => {
    expect(aboutModel('one/flash-4.1-1214', far, 'one/flash-4.1-1214')).toEqual(['one.example.com', '默认', '上下文 26.2 万', '读取图片', '思考']);
    expect(aboutModel('my writer', far)).toEqual(['one.example.com', 'flash-4.1-1214', '上下文 26.2 万', '读取图片', '思考']);
    expect(aboutModel('flash-4.1-1214 · 2', far)).toEqual(['one.example.com', '上下文 26.2 万', '读取图片', '思考']);
  });
});
