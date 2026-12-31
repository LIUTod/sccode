/** What a setting sends to a model, and whose service that is. */

import { describe, expect, it } from 'vitest';

import { sentBy } from './sent.ts';

const connection = (more: object = {}) => ({ protocol: 'openai', model: 'm', hasKey: true, ...more }) as never;
const settings = (more: object = {}) => ({ default: 'main', models: { main: connection({ baseUrl: 'https://api.example.com/v1' }), small: connection({ baseUrl: 'http://127.0.0.1:11434/v1' }) }, ...more }) as never;

describe('what goes to which service', () => {
  it('the background model, or the default while none is chosen, with the place it answers at', () => {
    expect(sentBy('lookBack', settings(), true)).toBe('发送给 main（api.example.com）：新会话的第一条消息，以及以前会话中消息的开头和文件名');
    expect(sentBy('lookBack', settings({ background: 'small' }), true)).toBe('发送给 small（本机 127.0.0.1:11434）：新会话的第一条消息，以及以前会话中消息的开头和文件名');
    expect(sentBy('keep', settings(), true)).toBe('发送给 main（api.example.com）：会话中的消息、每条回复的开头、打开过的文件名和已有的笔记');
  });

  it('a new way of working goes to the default model, whichever the background has', () => {
    expect(sentBy('grow', settings({ background: 'small' }), true)).toBe('发送给 main（api.example.com）：行为准则、笔记中的纠正和决定，以及试行后未保留的修改');
  });

  it('switched off, it says what it would send; without a model, nothing', () => {
    expect(sentBy('lookBack', settings(), false)).toBe('开启后发送给 main（api.example.com）：新会话的第一条消息，以及以前会话中消息的开头和文件名');
    expect(sentBy('lookBack', undefined, true)).toBeUndefined();
    expect(sentBy('lookBack', settings({ default: '', models: {} }), true)).toBeUndefined();
    expect(sentBy('backgroundModel', settings({ default: '', models: {}, problem: 'x' }), true)).toBeUndefined();
  });
});
