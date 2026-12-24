/** Which pages ask for proof that a person is there. The pages are made up after the kinds that are met. */

import { describe, expect, it } from 'vitest';

import { asksForPerson, type Signs } from './human.ts';

const page = (its: Partial<Signs>): Signs => ({ title: '', address: 'https://shop.example/', words: '', size: its.words?.length ?? 0, fields: 0, parts: [], ...its });
const box = { width: 304, height: 78, over: true };

describe('a page that asks for proof that a person is there', () => {
  it('says so and little else, in any of the languages it is met in; a field for words to look for may be on it', () => {
    for (const words of [
      'Verify you are human by completing the action below.',
      'Our systems have detected unusual traffic from your computer network.',
      'Please complete the following challenge to confirm this search was made by a human.',
      'One last step. Confirm that you’re not a robot',
      '请完成人机验证后继续访问',
      '需要确认您是真人',
      '亲，请按住滑块，拖动到最右边',
      '請證明您不是機器人',
      '私はロボットではありません',
      '계속하려면 로봇이 아닙니다를 선택하세요',
      'Bitte bestätigen Sie, dass Sie ein Mensch sind',
      'Je ne suis pas un robot',
      'Подтвердите, что вы не робот',
    ]) expect(asksForPerson(page({ words })), words).toBe(true);
    expect(asksForPerson(page({ title: '安全验证', words: '请稍候' }))).toBe(true);
    expect(asksForPerson(page({ words: 'Please confirm you are not a robot', fields: 1 }))).toBe(true);
  });

  it('is nothing but such a check by the names of its parts or its address', () => {
    expect(asksForPerson(page({ parts: [box] }))).toBe(true);
    expect(asksForPerson(page({ address: 'https://pass.example/static/captcha' }))).toBe(true);
  });

  it('has the check opened over it, however much is under it', () => {
    expect(asksForPerson(page({ size: 40_000, fields: 6, parts: [{ width: 400, height: 580, over: true }] }))).toBe(true);
  });
});

describe('a page that does not', () => {
  it('only has one in a form, or its badge in a corner', () => {
    expect(asksForPerson(page({ words: 'Sign in', fields: 2, parts: [box] }))).toBe(false);
    // A box of its own to tick beside the name and the password.
    expect(asksForPerson(page({ words: 'Sign in. Name. Password. I am not a robot', fields: 2 }))).toBe(false);
    expect(asksForPerson(page({ words: 'Welcome', parts: [{ width: 256, height: 60, over: true }] }))).toBe(false);
  });

  it('is about such checks, or about robots', () => {
    expect(asksForPerson(page({ title: 'How a site asks whether you are a human', words: 'Verify you are human', size: 9000 }))).toBe(false);
    // An article put under that word: a part of its text, not laid over it.
    expect(asksForPerson(page({ size: 9000, parts: [{ width: 800, height: 3000, over: false }] }))).toBe(false);
    expect(asksForPerson(page({ address: 'https://docs.example/api/captcha', words: 'How to add one to your site. '.repeat(30) }))).toBe(false);
    for (const words of ['扫地机器人 ¥1,999.00', 'Robot vacuum, 499 €', 'Human Resources', '请输入短信验证码', 'Are you sure?', 'Do you want to be a real estate agent']) expect(asksForPerson(page({ words })), words).toBe(false);
  });

  it('is empty, or small', () => {
    expect(asksForPerson(page({}))).toBe(false);
    expect(asksForPerson(page({ title: 'Example Domain', words: 'This domain is for use in examples.' }))).toBe(false);
  });
});
