/**
 * One area of the self-test: a server the person names in the conversation, added by the agent and joined to the
 * session. Their yes, the fingerprint, a password that is wrong and one that is right are all asked at the input. The
 * servers are made up (`surfaces/service/scripts/servers.ts`), over a program that connects to nothing.
 */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { serverActions, servers } from '../servers.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { hang, painted } from './hang.ts';
import { approveAll, armed, box, pause, present, press, running, setField, sizeTo, until, whole, type AreaWalk } from './kit.ts';

const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const text = (selector: string): string => find(selector)?.textContent ?? '';
const click = (selector: string): void => find(selector)?.click();
const CARD = '.capsule .ask.of-server';
const FIELD = `${CARD} input[name="secret"]`;
const NEW = '198.51.100.36';
const asks = (): string | undefined => questionsIn(getState(), getState().active)[0]?.server?.asks.kind;
const fits = (): boolean => document.documentElement.scrollWidth <= innerWidth && whole('.capsule');
const give = async (word: string): Promise<void> => {
  setField(FIELD, word);
  // A press right after the card came into view is not taken.
  await armed();
  await pause(80);
  click(`${CARD} [data-act="go-secret"]`);
};
const ended = (): Promise<boolean> => until(() => !running(), 20_000);

export const walk: AreaWalk = {
  titles: {
    'attach-asks': '會話裡說「幫我登錄」：先請求添加這台服務器並接入', 'asks-what': '寫明添加服務器並接入本會話，以及地址', 'asks-rule': '寫明持續監測、密碼在窗口中填寫', 'attach-fits': '內容不超出輸入框和窗口',
    'attach-print': '首次連接：指紋在會話的輸入框確認', 'print-said': '待登錄，寫著地址和指紋',
    'attach-password': '要密碼：在會話的輸入框填寫', 'password-hidden': '是密碼框，焦點在其中', 'chat-away': '寫給 Agent 的輸入框收起，密碼不會寫進對話', 'attach-unlisted': '還沒有加進清單',
    'attach-again': '密碼不對：寫明未被接受，再問一次', 'again-said': '寫著未被接受，輸入框是空的',
    'attach-light': '淺色、英文', 'attach-wall': '壁紙', 'attach-narrow': '480 寬',
    'attach-bench': '工作台：這個會話寫著待登錄', 'bench-waits': '在等待處理的裡面',
    'attach-joined': '登錄之後：接入本會話，繼續查看磁盤', 'joined-named': '權限旁邊寫著它的名字', 'joined-told': '那一步展開，寫著已添加並接入本會話', 'joined-ran': '命令在它上面運行，沒有再問', 'joined-secret': '窗口裡沒有密碼', 'joined-field': '寫給 Agent 的輸入框回來了',
    'attach-listed': 'SSH 頁：多了一台，讀數、記錄和項目', 'listed-one': '清單裡一台，寫著項目', 'attach-refused': '另一台連不上：原因告訴 Agent', 'refused-said': '清單裡沒有它，會話沒有接入它',
    'attach-declined': '指紋沒有確認：按 Esc', 'declined-said': '沒有添加，本輪繼續到結束',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    await sizeTo(1280, 860);
    for (const { name } of servers.get().list) serverActions.act(name, 'remove');
    await until(() => servers.get().list.length === 0, 8000);
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && box() !== null);
    const mine = getState().active;

    await actions.send(`帮我登录 root@${NEW}，看看磁盘`);
    await until(() => present('.capsule .ask'), 12_000);
    await armed();
    await step('attach-asks', [
      ['asks-what', () => text('.ask .q-head').includes('添加服务器并接入本会话') && text('.ask').includes(`root@${NEW}`)],
      ['asks-rule', () => text('.ask .rule').includes('在此窗口中填写')],
      ['attach-fits', fits],
    ]);
    approveAll();
    await until(() => asks() === 'print' && present(CARD), 12_000);
    await step('attach-print', [['print-said', () => text(CARD).includes(`root@${NEW}`) && text(`${CARD} pre`).includes('SHA256:')], ['attach-fits', fits]]);
    await armed();
    click(`${CARD} [data-act="print-yes"]`);
    await until(() => present(FIELD), 12_000);
    await pause(200);
    await step('attach-password', [
      ['password-hidden', () => find<HTMLInputElement>(FIELD)!.type === 'password' && document.activeElement === find(FIELD)],
      ['chat-away', () => ((its) => its === null || its.getClientRects().length === 0)(box())],
      ['attach-unlisted', () => servers.get().list.length === 0],
      ['attach-fits', fits],
    ]);
    await give('open says me');
    await until(() => text(CARD).includes('未被接受'), 12_000);
    await step('attach-again', [['again-said', () => text(CARD).includes('未被接受') && find<HTMLInputElement>(FIELD)?.value === ''], ['attach-fits', fits]]);
    setPrefs({ theme: 'light', language: 'en' });
    await pause(400);
    await step('attach-light', [['attach-fits', fits]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await hang(painted('dusk'));
    await step('attach-wall', [['attach-fits', fits]]);
    setPrefs({ back: NO_BACKING });
    await sizeTo(480, 720);
    await step('attach-narrow', [['attach-fits', fits]]);
    await sizeTo(1280, 860);
    actions.activate(BENCH);
    await until(() => present(`.st-card[data-node="${mine}"]`), 5000);
    await pause(400);
    await step('attach-bench', [['bench-waits', () => text('.overview').includes('待登录')]]);
    actions.activate(mine);
    await until(() => present(FIELD), 5000);
    await give('open sesame');
    await until(() => (getState().sessions[mine]?.servers?.length ?? 0) === 1, 12_000);
    await ended();
    click('.chat .stretch-line[aria-expanded="false"]');
    await until(() => present('.chat .step-line'), 3000);
    click('.chat .step-line[aria-expanded="false"]');
    await pause(400);
    await step('attach-joined', [
      ['joined-named', () => text('.pick.server') === NEW],
      ['joined-told', () => text('.chat').includes(`已添加 ${NEW}，并接入本会话`)],
      ['joined-ran', () => [...document.querySelectorAll('.chat .sv-at')].some((its) => its.textContent === NEW) && questionsIn(getState(), mine).length === 0],
      ['joined-secret', () => !document.body.innerHTML.includes('open sesame') && !document.body.innerHTML.includes('open says me')],
      ['joined-field', () => (box()?.getClientRects().length ?? 0) > 0],
    ]);
    if (!present('.panel .ext-list')) actions.togglePanel('servers');
    await until(() => present(`.ext-list [data-server="${NEW}"]`), 5000);
    click(`.ext-list [data-server="${NEW}"]`);
    await until(() => servers.get().list[0]?.state === 'ok' && servers.get().list[0]!.readings.length > 0, 8000);
    await step('attach-listed', [['listed-one', () => servers.get().list.length === 1 && servers.get().list[0]!.projects.includes(getState().sessions[mine]!.project)]]);
    closeSmallWindow();

    await actions.send('帮我登录 root@198.51.100.37');
    await until(() => present('.capsule .ask'), 12_000);
    await armed();
    approveAll();
    await ended();
    await step('attach-refused', [['refused-said', () => servers.get().list.length === 1 && getState().sessions[mine]?.servers?.join() === NEW]]);

    // Taken out, it is as one never seen: its key is known by now, so only the password is asked, and not given.
    serverActions.act(NEW, 'remove');
    await until(() => servers.get().list.length === 0, 5000);
    await actions.send(`帮我登录 root@${NEW}`);
    await until(() => present('.capsule .ask'), 12_000);
    await armed();
    approveAll();
    await until(() => present(FIELD), 12_000);
    await armed();
    press('Escape');
    const gone = await until(() => !present(CARD), 5000);
    await ended();
    await step('attach-declined', [['declined-said', () => gone && servers.get().list.length === 0 && servers.get().coming === undefined && (getState().sessions[mine]?.servers?.length ?? 0) === 0]]);
    await sizeTo(...was);
  },
};
