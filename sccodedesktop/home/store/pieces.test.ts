/** A text as the pieces it is indexed by, and what is typed as the same pieces. */

import { describe, expect, it } from 'vitest';

import { fold, matches, parts, pieces, wanted } from './pieces.ts';

const words = (text: string): string[] => pieces(text).map((piece) => piece.text);

describe('pieces', () => {
  it('words where a script has spaces; every two characters, and the last alone, where it has none', () => {
    expect(words('登录超时')).toEqual(['登录', '录超', '超时', '时']);
    expect(words('用pnpm 11，装依赖')).toEqual(['用', 'pnpm', '11', '装依', '依赖', '赖']);
    expect(words('ラーメンを食べた')).toEqual(['ラー', 'ーメ', 'メン', 'ンを', 'を食', '食べ', 'べた', 'た']);
    expect(words("Don't SHOUT, naïve_name: x.y-z")).toEqual(['don', 't', 'shout', 'naïve_name', 'x', 'y', 'z']);
    expect(words('𠮷野')).toEqual(['𠮷野', '野']);
    expect(words(' …「」、\n')).toEqual([]);
  });

  it('each piece says where it stands, whatever became of its letters', () => {
    const text = 'İstanbul ＡＢＣ 登录';
    expect(fold(text)).toHaveLength(text.length);
    expect(pieces(text).map((piece) => text.slice(piece.from, piece.to))).toEqual(['İstanbul', 'ＡＢＣ', '登录', '录']);
    expect(words('ＡＢＣ')).toEqual(['abc']);
  });

  it('a name in code has parts; a word has none', () => {
    expect(parts('refreshTimeoutMs').map((part) => part.text)).toEqual(['refresh', 'timeout', 'ms']);
    expect(parts('parseHTTPHeader2').map((part) => part.text)).toEqual(['parse', 'http', 'header', '2']);
    expect(parts('login_form').map((part) => part.text)).toEqual(['login', 'form']);
    expect(parts('timeout')).toEqual([]);
    expect(parts('README')).toEqual([]);
  });

  it('what is typed: each word its own, words in quotes together, signs nothing', () => {
    expect(wanted('登录 超')).toEqual([{ pieces: ['登录'], begins: false }, { pieces: ['超'], begins: true, one: true }]);
    expect(wanted('go to stag')).toEqual([{ pieces: ['go'], begins: false }, { pieces: ['to'], begins: false }, { pieces: ['stag'], begins: true }]);
    expect(wanted('"in the config" pnpm-lock.yaml')).toEqual([{ pieces: ['in', 'the', 'config'], begins: true }, { pieces: ['pnpm', 'lock', 'yaml'], begins: true }]);
    expect(wanted('timeoutMs')).toEqual([{ pieces: ['timeoutms'], begins: true, parts: ['timeout', 'ms'] }]);
    expect(wanted('" - * " __')).toEqual([]);
    // One letter is a word of its own, not the beginning of a tenth of the dictionary.
    expect(wanted('b')).toEqual([{ pieces: ['b'], begins: false }]);
  });

  it('where what was typed stands', () => {
    const at = (text: string, typed: string): string[] => matches(text, wanted(typed)).map((one) => `${String(one.of)}:${text.slice(one.from, one.to)}`);
    expect(at('登录接口偶尔超时', '接口 超时')).toEqual(['0:接口', '1:超时']);
    expect(at('Shipped to staging with make ship', 'STAGING ship')).toEqual(['1:Ship', '0:staging', '1:ship']);
    expect(at('set refreshTimeoutMs', 'timeoutMs')).toEqual(['0:TimeoutMs']);
    expect(at('nothing of it', 'elephant')).toEqual([]);
  });
});
