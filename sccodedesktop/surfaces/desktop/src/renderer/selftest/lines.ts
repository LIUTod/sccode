/**
 * What a new line in the input costs with a long conversation over it, on a computer a quarter as fast: the input grows,
 * and all that makes room for it moves. Walked only when asked for by name: it is a measurement.
 */

import { actions } from '../store.ts';
import { box, pause, present, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';
import { counters, keepNumbers, slowed, spentBetween } from './smooth.ts';

/** A session of four hundred turns that the example home has. */
const LONG = '20261103T010000Z-0410';

export const walk: AreaWalk = {
  titles: { 'lines-over': '量完了', 'lines-grew': '輸入框長高了' },
  async run({ step }) {
    await sizeTo(1440, 900);
    await actions.open(LONG);
    await until(() => present('.chat .msg'), 15_000);
    await pause(1500);
    const least = box()?.offsetHeight ?? 0;
    let most = 0;
    await slowed(4);
    for (let n = 1; n <= 3; n += 1) {
      typeIn('');
      await pause(500);
      const before = await counters(true);
      for (let lines = 1; lines <= 6; lines += 1) {
        typeIn(Array.from({ length: lines }, () => '一行').join('\n'));
        await pause(250);
      }
      most = Math.max(most, box()?.offsetHeight ?? 0);
      await keepNumbers(`six lines #${String(n)}`, { ...spentBetween(before, await counters()), elements: document.querySelectorAll('*').length });
    }
    await slowed(1);
    typeIn('');
    await step('lines-over', [['lines-grew', () => most > least + 40]]);
  },
};
