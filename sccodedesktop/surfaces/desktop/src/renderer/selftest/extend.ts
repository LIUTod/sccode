/** The self-test's part of one area: skills and outside services (`selftest-seed/extend.mjs`). */

import { bridge } from '../bridge.ts';
import { extending, keyOf, refreshServices, showPart } from '../extending.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { openSessions } from '../sessionsview.ts';
import { FRAME_TITLES, sameFrame } from './oneframe.ts';
import { daylight, painted, hang } from './hang.ts';
import { approveAll, box, drawnOn, keyIn, pause, present, press, running, setField, typeIn, until, sizeTo, type AreaWalk } from './kit.ts';

/** The key the seed keeps for a service. */
const SECRET = 'not-to-be-shown-4417';

const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const click = (selector: string): void => find(selector)?.click();
const text = (selector: string): string => find(selector)?.textContent ?? '';
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const buttonIn = (within: string, name: string): HTMLButtonElement | undefined => all(`${within} button`).find((button): button is HTMLButtonElement => (button.textContent ?? '').trim() === name);
const skill = (name: string): string => `.ext-list [data-skill="${name}"]`;
const service = (name: string): string => `.ext-list [data-service="${name}"]`;
/** What its row says of it. */
const line = (row: string): string => text(`${row} small`);
/** The one that is shown at the right, and what its head says. */
const SHOWN = '.ext-main > .ext-one:not([hidden])';
const said = (): string => text(`${SHOWN} .ext-title p`);
const open = async (row: string): Promise<void> => {
  const name = /"([^"]+)"\]$/.exec(row)?.[1] ?? '';
  find(row)?.scrollIntoView({ block: 'nearest' });
  click(row);
  await until(() => present(`${SHOWN}[data-of="${name}"]`), 5000);
};
/** What is done with the one that is shown, from its menu. */
const more = async (item: string): Promise<void> => {
  await until(() => present(`${SHOWN} [data-act="more"]`), 5000);
  click(`${SHOWN} [data-act="more"]`);
  await until(() => present(`[data-item="${item}"]`), 3000);
  click(`[data-item="${item}"]`);
};
/** Escape, where a menu is open: with none it would close the page. */
const shutMenu = async (): Promise<void> => {
  if (!present('[role="menu"]')) return;
  press('Escape');
  await until(() => !present('[role="menu"]'), 3000);
};
/** Nothing in the window is wider than what holds it. */
const fits = (): boolean => {
  const parts = all('.ext-side, .ext-list, .ext-main, .ext-head, .ext-page').filter((part) => part.checkVisibility());
  return parts.length > 0 && parts.every((part) => part.scrollWidth <= part.clientWidth + 1);
};
const page = (name: 'skills' | 'services'): void => all('.ext-side .segmented button')[name === 'skills' ? 0 : 1]?.click();
/** One of the ways a skill is added. */
const addSkill = async (way: string): Promise<void> => {
  click('.panel-head [data-act="add"]');
  await until(() => present(`${SHOWN} [data-act="${way}"]`), 3000);
  click(`${SHOWN} [data-act="${way}"]`);
};
/** What stands below the person's own skills. */
const foot = (): string => text('[data-group="home"] .ext-note');
/** The list as a service gives it whose history git could not make; gives the way back. */
const unkept = async (): Promise<() => void> => {
  const { skills } = extending.get();
  if (skills === undefined) return () => {};
  extending.set({ skills: { ...skills, kept: false, problem: `git could not make the history: error: could not lock config file ${bridge.selftestProject}/history/config: File exists\nfatal: could not set 'core.repositoryformatversion' to '0'` } });
  await until(() => foot() !== '', 3000);
  return () => extending.set({ skills });
};
/** The page a server is written on. */
const addService = async (): Promise<void> => {
  click('.panel-head [data-act="add"]');
  await until(() => find('.ext-add')?.checkVisibility() === true, 3000);
  await pause(60);
};
/** Neither in its words nor in a field. */
const unseen = (secret: string): boolean => !document.body.innerHTML.includes(secret) && all('input, textarea').every((field) => !(field as HTMLInputElement).value.includes(secret));

export const walk: AreaWalk = {
  titles: {
    ...FRAME_TITLES,
    'extend-skills': '技能：每個一行，說明、所在、誰添加的，一個開關',
    'skills-listed': '人共用的技能也在',
    'skill-broken': '沒有 description 的寫明原因',
    'extend-skill-open': '展開一個：說明的開頭、腳本、打開文件夾',
    'skill-start': '有說明的開頭和腳本名',
    'extend-skill-broken': '壞的一個：原因，可以交給 sccode 修復',
    'extend-skill-off': '停用一個：整行變淡，寫「已停用」',
    'skill-off': '寫著已停用，宿主也這麼說', 'skill-useless': '壞的那個寫明原因，沒有開關', 'skill-handled': '交給 sccode 時前面的會話沒換，結束後可以打開那個會話，也可以再交一次', 'skill-where': '共用的那個寫著所在的文件夾',
    'skill-on': '再點一次，又在用',
    'extend-skill-add': '添加技能：由 sccode 編寫、鏈接、從本機', 'add-ways': '焦點在第一個輸入框，空著不能開始',
    'link-focus': '焦點在鏈接的輸入框',
    'drop-here': '拖到這裡由這裡接，不是技能的說明原因，不落到輸入框',
    'form-kinds': '填地址時是請求頭，填命令時是環境變量', 'paste-apart': '兩種方式各在各的',
    'extend-link': '從鏈接安裝：連不上，一句話說怎麼辦',
    'link-why': '原因在輸入框下面，地址還在',
    'extend-bring': '從文件夾安裝：裡面三個，壞的不能選，還沒有放入任何東西',
    'bring-three': '列著三個，選了兩個，壞的寫明原因',
    'bring-nothing-yet': '清單裡還沒有它們',
    'bring-installed': '裝好了兩個，標著「已安装」',
    'extend-archive': '從壓縮包安裝：名稱、放入哪裡、包含什麼、腳本怎麼跑',
    'archive-facts': '寫著兩個腳本和放入的位置',
    'extend-skill-remove': '移除前問一次，停在「取消」',
    'remove-asked': '確認打開，焦點在取消',
    'remove-done': '移除後不在清單裡',
    'extend-services': 'MCP 服務：狀態、種類、開關',
    'services-listed': '五個都在，停用的寫著已停用',
    'services-idle': '打開窗口沒有啟動任何一個',
    'extend-service-tools': '測試後展開：工具各自怎麼批准',
    'service-ready': '可用，三個工具',
    'service-may': '只讀的自動允許，會改東西的需要批准',
    'extend-service-failed': '啟動失敗：找不到命令，寫明怎麼辦；工具多的只列前幾個',
    'service-no-command': '寫著找不到命令 files-sync',
    'service-rest': '其餘的數出來，按批准方式',
    'extend-preset-godot': '預設 Godot：圖、安裝內容、示例', 'preset-drawn': '圖畫出來了',
    'extend-preset': '預設 Blender：還沒接入', 'preset-still': '圖自己不動，按方向鍵才轉', 'preset-brings': '列著程序、uv、Git、服務和插件，三個示例，寫明不受沙箱限制',
    'extend-installing': '安裝中：程序打印的內容和「停止」', 'installing-shown': '鏈路停在 MCP 服務，樹上有光', 'installing-once': '連點兩下只接入一個，預設裡不再列',
    'extend-stopped': '停止安裝', 'stopped-shown': '回到未启动，沒有輸出',
    'extend-install-failed': '安裝失敗：斷在 MCP 服務，原始輸出', 'install-failed': '寫著打印的錯誤',
    'extend-mute': '服務起來了，程序沒有應答', 'mute-shown': '斷在插件前，有原始輸出',
    'extend-mending': '由 sccode 处理：在另一個會話裡', 'mending-shown': '前面的會話沒換，鏈路寫「处理中」，連點只開一個', 'extend-mending-waits': '處理中等人批准', 'mending-waits': '樹上寫著等待',
    'extend-preset-ready': '處理好了：四環都通', 'preset-ready': '每一環都應答，紅塊不在了', 'preset-own': '資料寫的是這個服務自己的設定，路徑是這台電腦上的',
    'extend-wide': '放大：示例和信息並排', 'wide-beside': '兩樣在同一行', 'extend-wide-preset': '放大：預設的頁',
    'extend-allowed': '允許此服務的全部工具', 'allowed-shown': '標題是「已允许」，規則裡有它', 'allowed-back': '收回後又是「需要批准」',
    'extend-live': '正在調用：光沿著線走', 'live-shown': '寫著正在調用哪個工具', 'live-over': '停止後光也停了',
    'extend-backed-light': '淺色，有壁紙：樹、鏈路、不可用的原因', 'extend-mark': '連接圖上 sccode 的圓標有自己的底', 'extend-backed': '深色，有壁紙',
    'extend-unread': 'mcp.json 讀不出來', 'unread-shown': '寫明原因，不能添加',
    'extend-sign-in': '遠程服務要求登錄',
    'sign-in-asked': '寫著需要登錄，行裡有「登录」',
    'extend-signed-in': '登錄之後：工具列出來了，寫著何時登錄',
    'signed-in': '可用，兩個工具，有「退出登录」',
    'extend-edit': '編輯：保存過的密鑰只寫「已保存」，不顯示',
    'key-field-empty': '名字在，值是空的',
    'key-unseen': '整個頁面裡找不到密鑰',
    'extend-form-left': '填到一半去看「技能」再回來', 'form-focus': '打開時焦點在第一個輸入框', 'form-there': '填的還在',
    'extend-form': '添加：填好命令，先測試，寫出有幾個工具',
    'form-tried': '連接成功，還沒有加進清單',
    'form-added': '添加後回到清單，自己試過一次；再添加時表單是空的',
    'extend-paste': '粘貼配置：讀出裡面有哪些服務，已有的標出會替換',
    'paste-found': '讀出兩個，新的選中，已有的沒選',
    'paste-added': '新的加進了清單',
    'extend-called': '模型用代碼調用服務的工具，結果回到對話',
    'called-answered': '這一輪做完，兩個議題都在',
    'extend-project': '項目自帶的服務：先批准，寫明會啟動什麼',
    'project-asked': '卡片寫著 team 和它的命令，行裡是待批准',
    'extend-project-key': '沒批准時模型去調用：輸入框裡問人',
    'project-key': '卡片寫「启动此项目的 MCP 服务」和命令',
    'project-yes': '批准後這一輪做完，窗口裡也是已批准',
    'project-whole': '項目的服務也能允許全部工具，再收回',
    'extend-light': '淺色主題',
    'extend-narrow': '480 寬：只有列表', 'narrow-list': '右邊不在', 'extend-narrow-one': '480 寬：點開的一個佔滿', 'narrow-one': '列表不在，有「返回列表」', 'narrow-back': '按 Esc 回到列表，窗口還在', 'narrow-keys': '點了一行以後，焦點在窗口裡，不在藏起來的那一行上', 'extend-narrow-services': '480 寬：MCP 服務', 'extend-narrow-form': '480 寬：表單一欄', 'extend-narrow-broken': '480 寬：鏈路豎著排', 'narrow-why': '每一環都在，斷處寫著原因',
    'extend-fits': '內容不超出窗口的寬',
    'extend-not-kept': '歷史留不下來：技能頁寫出原因',
    'extend-not-kept-english': '歷史留不下來：英文界面寫出原因',
    'not-kept': '寫的是「变更记录不可用」和原因，不說沒裝 git',
    'extend-english': '英文界面',
    'english-shown': '分頁是 Skills 和 MCP servers',
    'extend-search': '搜索 mcp：找到技能和MCP 服務的窗口',
    'mcp-found': '那一行寫著 MCP servers',
    'extend-slash': '輸入 /mcp：菜單裡選中的是MCP 服務',
    'mcp-listed': '選中的一行寫著 MCP servers',
    'mcp-opened': '從技能分頁找過去，打開的是MCP 服務那一頁',
    'extend-slash-done': '回車後打開MCP 服務那一頁',
    'extend-new': '由 sccode 編寫：新會話，寫下的用途已經發出',
    'new-said': '新會話在前面，寫的那句在裡面，輸入框是空的',
  },
  async run({ step }) {
    actions.togglePanel('skills');
    await until(() => present('.ext-list [data-skill]') && present('.ext-paper'), 15_000);
    const list = (): readonly string[] => (extending.get().skills?.skills ?? []).map((one) => one.name);

    // ---------- skills
    await step('extend-skills', [
      ['skills-listed', () => present(`[data-group="shared"] [data-skill="dep-audit"]`) && line(skill('dep-audit')) === '列出过期和有已知漏洞的依赖'],
      ['skill-broken', () => line(skill('page-compare')).includes('description')],
    ]);
    // The seed's own: `release-notes` of the home when this area is run by itself (`review-checklist` tells), and with
    // others, which may have a skill of that name too, the shared one.
    const one = present(skill('review-checklist')) ? 'release-notes' : 'dep-audit';
    await open(skill(one));
    await until(() => find('.ext-one')?.dataset['of'] === one && present('.ext-paper'), 5000);
    await step('extend-skill-open', [['skill-start', () => present('.ext-paper .lead') && present('.ext-paper .md') && !text('.ext-paper').includes('name:') && all('.ext-scripts code').length > 0]]);
    await open(skill('page-compare'));
    await until(() => present('.ext-paper'), 5000);
    await step('extend-skill-broken', [['skill-useless', () => text('.ext-why p').includes('description') && present('.ext-why [data-act="hand-over"]') && !present(`${SHOWN} .switch`)]]);
    // Given to the agent behind the session in front; one that has ended is there to be opened, and it can be given again.
    const here = getState().active;
    // A press by hand has the focus first.
    find('.ext-why [data-act="hand-over"]')?.focus();
    click('.ext-why [data-act="hand-over"]');
    const handled = (await until(() => present('.ext-why.calm [data-act="session"]:not(:disabled)'), 8000)) && getState().active === here;
    // What was pressed is gone: the keys are still in this window.
    const keysIn = document.activeElement?.closest('.ext') != null && line(skill('page-compare')) === 'sccode 正在处理';
    const ended = await until(() => present('.ext-why [data-act="hand-over"]') && present('.ext-why [data-act="session"]'), 15_000);
    await open(skill('dep-audit'));
    const where = said().includes('~/.agents/skills/dep-audit/');
    await until(() => find(SHOWN)?.dataset['of'] === 'dep-audit' && present('.ext-paper'), 5000);
    click(`${SHOWN} .switch`);
    await until(() => extending.get().skills?.skills.some((each) => each.name === 'dep-audit' && each.off !== undefined) === true && find(`${skill('dep-audit')}.off`) !== null, 5000);
    await pause(400);
    await step('extend-skill-off', [['skill-off', () => line(skill('dep-audit')).startsWith('已停用')], ['skill-handled', () => handled && ended && keysIn], ['skill-where', () => where]]);
    click(`${SHOWN} .switch`);
    const on = await until(() => find(`${skill('dep-audit')}.off`) === null, 5000);

    click('.panel-head [data-act="add"]');
    await until(() => present('.ext-drop'), 3000);
    const wanted = document.activeElement === document.querySelector('.ext-ask [name="want"]');
    await step('extend-skill-add', [['add-ways', () => wanted && all('.ext-ask').length === 2 && all('.ext-drop button').length === 2 && find<HTMLButtonElement>('[data-act="go-want"]')?.disabled === true]]);
    // Dropped where skills are taken from: neither the window nor the input takes it.
    const data = new DataTransfer();
    data.items.add(new File(['x'], 'notes.txt'));
    const dropped = (kind: string): void => void document.querySelector('.ext-drop')?.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }));
    dropped('dragenter');
    dropped('dragover');
    const over = await until(() => present('.ext-drop.over') && !present('.drop-veil'), 2000);
    dropped('drop');
    const refused = await until(() => !present('.ext-drop.over') && getState().problem?.what === '未能安装技能', 2000);
    actions.fail('未能安装技能', undefined);
    setField('.ext-ask [name="link"]', 'https://nowhere.invalid/skills/review.zip');
    await pause(100);
    click('[data-act="go-link"]');
    await until(() => present('.ext-from-link p.bad'), 40_000);
    await step('extend-link', [
      ['skill-on', () => on],
      ['drop-here', () => over && refused && !present('.with-rail')],
      ['link-focus', () => document.activeElement?.getAttribute('name') === 'link'],
      ['link-why', () => text('.ext-from-link p.bad').length > 0 && (find<HTMLInputElement>('.ext-ask [name="link"]')?.value ?? '').endsWith('review.zip')],
    ]);
    setField('.ext-ask [name="link"]', '');

    await addSkill('from-folder');
    await until(() => present('.ext-card .picks'), 15_000);
    await step('extend-bring', [
      ['bring-three', () => all('.picks li').length === 3 && all('.picks [aria-checked="true"]').length === 2 && all('.picks .why.bad').length === 1],
      ['bring-nothing-yet', () => !list().includes('api-review')],
    ]);
    click('[data-act="install"]');
    const installed = await until(() => present(skill('api-review')) && present(skill('copy-check')), 10_000);
    const tagged = await until(() => said().startsWith('已安装'), 3000);
    await addSkill('from-archive');
    await until(() => present('.ext-card .ext-brought'), 15_000);
    await step('extend-archive', [
      ['bring-installed', () => installed && tagged],
      ['archive-facts', () => text('.ext-card .ext-brought').includes('skills/changelog-check/') && all('.ext-card .ext-brought code').length === 2],
    ]);
    click('[data-act="install"]');
    await until(() => present(skill('changelog-check')), 10_000);
    await open(skill('changelog-check'));
    await more('remove');
    await until(() => present('.floating.confirm'), 3000);
    await step('extend-skill-remove', [['remove-asked', () => document.activeElement?.getAttribute('data-act') === 'no']]);
    click('.floating.confirm [data-act="yes"]');
    const removed = await until(() => !present(skill('changelog-check')) && !list().includes('changelog-check'), 8000);

    // Said below the person's own skills: by now there are some, whatever else is walked.
    const notKept = await unkept();
    await step('extend-not-kept', [['not-kept', () => foot().startsWith('变更记录不可用：git could not make the history') && !foot().includes('未安装')], ['extend-fits', fits]]);
    notKept();

    // ---------- outside services
    page('services');
    await until(() => present(service('tracker')), 5000);
    await step('extend-services', [
      ['remove-done', () => removed],
      ['services-listed', () => all('.ext-list [data-service]').length === 5 && line(service('wiki')).startsWith('已停用')],
      ['services-idle', () => line(service('tracker')).startsWith('未启动')],
    ]);
    await open(service('tracker'));
    click(`${SHOWN} [data-act="test"]`);
    await until(() => line(service('tracker')).startsWith('可用'), 20_000);
    await step('extend-service-tools', [
      ['service-ready', () => line(service('tracker')).includes('3 个工具')],
      ['service-may', () => all('[data-may="free"] li').length === 2 && all('[data-may="asks"] li').length === 1],
    ]);
    await open(service('files-sync'));
    click(`${SHOWN} [data-act="test"]`);
    await until(() => said().startsWith('启动失败'), 20_000);
    const failed = said().includes('找不到命令 files-sync') && line(service('files-sync')) === '找不到命令 files-sync';
    await open(service('reports'));
    click(`${SHOWN} [data-act="test"]`);
    await until(() => present('.ext-more'), 20_000);
    await step('extend-service-failed', [
      ['service-no-command', () => failed],
      ['service-rest', () => /^其余 \d+ 个$/.test(text('.ext-more'))],
    ]);

    // ---------- those known beforehand
    const preset = (id: string): string => `[data-group="presets"] [data-preset="${id}"]`;
    const pick = async (id: string): Promise<void> => {
      click(preset(id));
      await until(() => present(`${SHOWN}[data-of="${id}"]`) && drawnOn(document.querySelector('.ext-view canvas')), 5000);
    };
    const chain = (link: string): string | undefined => find(`${SHOWN} [data-link="${link}"]`)?.dataset['is'];
    await pick('godot');
    await step('extend-preset-godot', [['preset-drawn', () => drawnOn(document.querySelector('.ext-view canvas'))]]);
    await pick('blender');
    const canvas = document.querySelector<HTMLCanvasElement>('.ext-view canvas')!;
    const before3d = canvas.toDataURL();
    await pause(300);
    const still = canvas.toDataURL() === before3d;
    canvas.focus();
    press('ArrowRight');
    const turned = await until(() => canvas.toDataURL() !== before3d, 2000);
    press('ArrowLeft');
    canvas.blur();
    await pause(100);
    await step('extend-preset', [
      ['preset-still', () => still && turned],
      ['preset-brings', () => all('.ext-needs li').length === 5 && all('.ext-says button').length === 3 && text('.ext-page p.quiet').includes('不受 sccode 沙箱限制')],
      ['extend-fits', fits],
    ]);
    // Only the seed's own stand-in is started: what else there may be on this computer would bring something from the network.
    const root = bridge.selftestProject.replace(/[\\/]project$/, '');
    const uv = extending.get().services?.presets.find((one) => one.id === 'blender')?.needs[0]?.at;
    if (uv?.startsWith(root) === true) {
      click(`${SHOWN} [data-act="connect"]`);
      click(`${SHOWN} [data-act="connect"]`);
      await until(() => text('.ext-log').includes('Building'), 10_000);
      await step('extend-installing', [['installing-shown', () => chain('server') === 'now' && text('.ext-log').includes('Building blender-mcp') && find(`${service('blender')}`)?.closest('li')?.dataset['look'] === 'live'], ['installing-once', () => all('.ext-list [data-service="blender"]').length === 1 && !present(preset('blender')) && getState().problem === undefined]]);
      click(`${SHOWN} [data-act="stop"]`);
      const halted = await until(() => chain('server') === 'rest' && !present('.ext-log'), 8000);
      await step('extend-stopped', [['stopped-shown', () => halted && line(service('blender')) === '未启动']]);
      click(`${SHOWN} [data-act="test"]`);
      await until(() => present('.ext-why .out'), 10_000);
      await step('extend-install-failed', [['install-failed', () => chain('server') === 'bad' && text('.ext-why .out').includes('Failed to fetch') && line(service('blender')) === '进程已退出']]);
      click('.ext-why [data-act="retry"]');
      await until(() => chain('part') === 'bad', 10_000);
      await step('extend-mute', [['mute-shown', () => chain('server') === 'ok' && text('.ext-why b') === 'Blender 没有应答' && text('.ext-why .out').includes('Cannot connect to Blender') && line(service('blender')) === 'Blender 没有应答']]);
      const front = getState().active;
      click('.ext-why [data-act="hand-over"]');
      click('.ext-why [data-act="hand-over"]');
      await until(() => present('.ext-why.calm [data-act="session"]:not(:disabled)'), 8000);
      await step('extend-mending', [['mending-shown', () => getState().active === front && chain('part') === 'now' && line(service('blender')) === 'sccode 正在处理' && !present('.ext-why:not(.calm)')]]);
      const its = (): string => extending.get().mending[keyOf({ name: 'blender' })] ?? '';
      // Where commands are not shut in, this one is asked about.
      if (await until(() => getState().questions.some((one) => one.session === its()), 5000)) {
        await until(() => text('.ext-why.calm').includes('等待批准'), 3000);
        await step('extend-mending-waits', [['mending-waits', () => line(service('blender')) === 'sccode 等待批准或回答']]);
        click('.ext-why.calm [data-act="session"]');
        await until(() => getState().active === its(), 5000);
        await until(() => present('.capsule .ask'), 5000);
        approveAll();
      }
      await until(() => getState().sessions[its()]?.running === false && its() !== '', 20_000);
      const done = its();
      const told = (getState().sessions[done] !== undefined || getState().summaries.some((one) => one.id === done)) && done !== front;
      await actions.open(front);
      if (!present('.ext')) actions.togglePanel('skills');
      await until(() => present(service('blender')), 5000);
      await open(service('blender'));
      await until(() => chain('program') === 'ok', 8000);
      await step('extend-preset-ready', [['preset-own', () => { const written = text(`${SHOWN} .ext-facts`); return written.includes('可写入') && !written.includes('${'); }], ['preset-ready', () => told && ['need', 'server', 'part', 'program'].every((link) => chain(link) === 'ok') && line(service('blender')) === '可用 · 2 个工具' && !present('.ext-why')]]);
      await sizeTo(1500, 940);
      click('.panel-head [data-act="full"]');
      await pause(500);
      await step('extend-wide', [['extend-fits', fits], ['wide-beside', () => Math.abs((find('.ext-says')?.getBoundingClientRect().top ?? 0) - (find('.ext-facts')?.getBoundingClientRect().top ?? 99)) < 20]]);
      click(preset('godot'));
      await until(() => present('.ext-view'), 3000);
      await step('extend-wide-preset', [['extend-fits', fits]]);
      click('.panel-head [data-act="full"]');
      await sizeTo();
    }

    await open(service('docs'));
    click(`${SHOWN} [data-act="test"]`);
    await until(() => present(`${SHOWN} [data-act="sign-in"]`), 20_000);
    await step('extend-sign-in', [['sign-in-asked', () => present(`${SHOWN} [data-act="sign-in"]`) && line(service('docs')).includes('登录')]]);
    click(`${SHOWN} [data-act="sign-in"]`);
    await until(() => line(service('docs')).startsWith('可用'), 20_000);
    click(`${SHOWN} [data-act="more"]`);
    await until(() => present('[role="menu"]'), 3000);
    const out = present('[data-item="sign-out"]');
    await shutMenu();
    await step('extend-signed-in', [['signed-in', () => line(service('docs')).includes('2 个工具') && out]]);

    await open(service('tracker'));
    await more('edit');
    await until(() => present(`${SHOWN} .key-in`), 3000);
    await step('extend-edit', [
      ['key-field-empty', () => all(`${SHOWN} .key-in input[type="password"]`).every((field) => (field as HTMLInputElement).value === '') && all(`${SHOWN} .key-in`).length === 2],
      ['key-unseen', () => unseen(SECRET)],
    ]);
    buttonIn(SHOWN, '取消')?.click();

    // All of its tools at once, and taken back.
    await until(() => present('[data-act="let-whole"]'), 5000);
    click('[data-act="let-whole"]');
    await until(() => present('[data-act="take-back"]') && text('[data-may="allowed"] h4').startsWith('已允许') && !present('[data-may="asks"]'), 5000);
    await step('extend-allowed', [['allowed-shown', () => text('[data-may="allowed"] h4').startsWith('已允许') && !present('[data-may="asks"]') && extending.get().rules?.some((rule) => rule.allow === 'service' && rule.tool === 'tracker') === true]]);
    click('[data-act="take-back"]');
    const taken = await until(() => present('[data-act="let-whole"]') && text('[data-may="asks"] h4').startsWith('需要批准'), 5000);

    // A new one: the program that runs the window's own stand-in service is taken from one that is listed.
    const tracker = extending.get().services?.services.find((each) => each.name === 'tracker')?.command;
    await addService();
    const inForm = document.activeElement === document.querySelector('.ext-add [name="want"]');
    const its = `"${tracker?.command ?? ''}" ${tracker?.args ?? ''}`;
    // An address is given headers, a command variables, as it is typed.
    setField('.ext-add [name="first"]', 'https://board.invalid/mcp');
    await pause(100);
    const asAddress = text('.ext-add .ext-form').includes('请求头') && !text('.ext-add .ext-form').includes('环境变量');
    setField('.ext-add [name="name"]', 'board');
    setField('.ext-add [name="first"]', its);
    // The other part looked at in between: what was written is still there.
    page('skills');
    await until(() => find('.ext-add')?.checkVisibility() !== true, 3000);
    const away = find('.ext-add')?.checkVisibility() !== true;
    page('services');
    await until(() => present('.ext-tree'), 3000);
    await addService();
    const shownAgain = await until(() => find('.ext-add')?.checkVisibility() === true, 3000);
    await step('extend-form-left', [['form-focus', () => inForm], ['form-kinds', () => asAddress && text('.ext-add .ext-form').includes('环境变量')], ['form-there', () => away && shownAgain && document.querySelector<HTMLInputElement>('.ext-add [name="name"]')?.value === 'board']]);
    if (document.querySelector<HTMLInputElement>('.ext-add [name="name"]')?.value !== 'board') {
      setField('.ext-add [name="name"]', 'board');
      setField('.ext-add [name="first"]', its);
    }
    await pause(100);
    click('.ext-add [data-act="try"]');
    await until(() => text('.ext-add .ext-form').includes('连接成功'), 20_000);
    await step('extend-form', [['form-tried', () => text('.ext-add .ext-form').includes('个工具') && !present(service('board'))]]);
    click('.ext-add [data-act="save"]');
    const added = await until(() => line(service('board')).startsWith('可用'), 20_000);
    const came = find('.ext-add')?.checkVisibility() !== true && present(`${SHOWN}[data-of="board"]`);
    await addService();
    const fresh = document.querySelector<HTMLInputElement>('.ext-add [name="name"]')?.value === '';

    buttonIn('.ext-add .segmented', '粘贴 JSON')?.click();
    await until(() => find('.ext-add textarea')?.checkVisibility() === true, 3000);
    setField('.ext-add textarea', JSON.stringify({ mcpServers: { calendar: { command: 'calendar-mcp', args: ['--stdio'], env: { CALENDAR_KEY: 'x' } }, docs: { url: 'https://docs.invalid/mcp' } } }, null, 2));
    await until(() => present('.ext-add .picks'), 5000);
    await step('extend-paste', [
      ['form-added', () => added && came && fresh],
      ['paste-apart', () => find('.ext-add [name="name"]')?.checkVisibility() === false],
      ['paste-found', () => all('.ext-add .picks li').length === 2 && all('.ext-add .picks [aria-checked="true"]').length === 1],
    ]);
    all('.ext-add [data-act="save"]').find((one) => one.checkVisibility())?.click();
    const pasted = await until(() => present(service('calendar')), 8000);
    actions.togglePanel('skills');
    await until(() => !present('.panel'), 3000);

    // ---------- called by the model, from code
    await actions.choose('mode', 'trust');
    await actions.send('extend: use tracker');
    await until(running, 5000);
    const called = await until(() => !running(), 40_000);
    await step('extend-called', [
      ['paste-added', () => pasted],
      ['called-answered', () => called && text('.chat').includes('#12')],
      ['allowed-back', () => taken],
    ]);
    // One that is being called now: the light goes along its line, and stops with the call.
    await actions.send('extend: hold reports');
    await until(running, 5000);
    actions.togglePanel('skills');
    await until(() => present(service('reports')), 8000);
    await open(service('reports'));
    const look = (): string | undefined => find(service('reports'))?.closest('li')?.dataset['look'];
    await until(() => look() === 'live', 10_000);
    await step('extend-live', [['live-shown', () => look() === 'live' && line(service('reports')) === '正在调用 wait' && present(`${SHOWN} .ext-chain.calls`)]]);
    await actions.stop();
    const quiet = await until(() => look() === 'ok', 8000);
    // The file the servers are kept in, as it is when it cannot be read; a list still on its way would take its place.
    await refreshServices();
    const { services } = extending.get();
    extending.set({ services: { ...services!, services: [], problem: 'mcp.json is not valid JSON: Unexpected token } in JSON at position 214' } });
    await until(() => present(`${SHOWN} [data-act="hand-over"]`), 3000);
    await step('extend-unread', [['live-over', () => quiet], ['unread-shown', () => text(`${SHOWN} h3`) === 'mcp.json' && find('.ext-list [aria-current="true"]')?.dataset['pick'] === 'file' && !present('[data-preset]') && find<HTMLButtonElement>('.panel-head [data-act="add"]')?.disabled === true]]);
    extending.set({ services });
    actions.togglePanel('skills');
    await until(() => !present('.panel'), 3000);

    // ---------- a project's own
    const team = `${bridge.selftestProject.replace(/[\\/]project$/, '')}/team-app`;
    await actions.newSession(team);
    await until(() => getState().sessions[getState().active]?.project.endsWith('team-app') === true, 8000);
    actions.togglePanel('skills');
    await until(() => present(service('team')), 8000);
    await open(service('team'));
    await until(() => present('[data-act="project"]'), 3000);
    await step('extend-project', [['project-asked', () => text('[data-act="project"] pre').startsWith('team: ') && line(service('team')).startsWith('待批准')]]);
    actions.togglePanel('skills');
    await until(() => !present('.panel'), 3000);
    await actions.choose('mode', 'trust');
    await actions.send('extend: use team');
    await until(() => present('.capsule.wait .ask'), 20_000);
    await step('extend-project-key', [['project-key', () => text('.capsule .ask .q-head').includes('启动此项目的 MCP 服务') && text('.capsule .ask .cmd').startsWith('team: ')]]);
    buttonIn('.capsule .ask', '批准 Enter')?.click();
    const used = await until(() => !running(), 40_000);
    actions.togglePanel('skills');
    await until(() => present(service('team')), 8000);
    // The page shows the list as it last was until the one it asks for has come: that one knows of the approval.
    await refreshServices();
    await open(service('team'));
    await until(() => present(`${SHOWN} [data-act="more"]`), 5000);
    click(`${SHOWN} [data-act="more"]`);
    await until(() => present('[data-item="project-say"]'), 5000);
    const approved = present('[data-item="project-say"]') && line(service('team')).includes('个工具');
    await shutMenu();
    // The rule for all of a project's server, by what the lock calls it: its tools are allowed by it, and asked about again without it.
    await until(() => present('[data-act="let-whole"]'), 5000);
    click('[data-act="let-whole"]');
    const teamLet = await until(() => present('[data-act="take-back"]') && text('[data-may="allowed"] h4').startsWith('已允许') && !present('[data-may="asks"]'), 5000);
    click('[data-act="take-back"]');
    const teamAsked = await until(() => present('[data-act="let-whole"]') && text('[data-may="asks"] h4').startsWith('需要批准'), 5000);

    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 5000);
    await step('extend-light', [['project-yes', () => used && approved], ['project-whole', () => teamLet && teamAsked]]);
    // Over a light picture and a dark one: the tree, the chain and what is wrong with one.
    await open(service('files-sync'));
    await hang(await daylight());
    await step('extend-backed-light', [['extend-fits', fits]]);
    await hang(painted('dusk'));
    // sccode's own mark keeps its ground of ink, which its sign is read on.
    const mark = (): boolean => ((its) => its !== null && getComputedStyle(its).backgroundImage === 'none' && getComputedStyle(its).backgroundColor === getComputedStyle(document.body).color)(find('.ext-chain .node.mark'));
    await step('extend-backed', [['extend-fits', fits], ['extend-mark', mark]]);
    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 5000);
    showPart('skills');
    extending.set({ open: undefined });
    await until(() => present(skill('dep-audit')), 3000);
    await sizeTo(480);
    await step('extend-narrow', [['extend-fits', fits], ['narrow-list', () => find('.ext-main')?.checkVisibility() === false]]);
    // Pressed with the keys on it, as the pointer leaves them: it is out of sight then.
    find(skill('dep-audit'))?.focus();
    await open(skill('dep-audit'));
    await until(() => present('.ext-paper'), 3000);
    await step('extend-narrow-one', [['extend-fits', fits], ['narrow-one', () => find('.ext-side')?.checkVisibility() === false && find(`${SHOWN} [data-act="back"]`)?.checkVisibility() === true], ['narrow-keys', () => document.activeElement === find('.ext')]]);
    press('Escape');
    const back = await until(() => find('.ext-side')?.checkVisibility() === true, 2000);
    showPart('services');
    await until(() => present('.ext-tree'), 3000);
    extending.set({ server: undefined });
    await step('extend-narrow-services', [['extend-fits', fits], ['narrow-back', () => back && present('.panel')]]);
    // The chain runs down there.
    await open(service('files-sync'));
    await step('extend-narrow-broken', [['extend-fits', fits], ['narrow-why', () => present(`${SHOWN} .ext-why`) && all(`${SHOWN} .ext-chain [data-link]`).length > 1]]);
    find('.ext')?.focus();
    press('Escape');
    await until(() => find('.ext-side')?.checkVisibility() === true, 2000);
    await addService();
    await step('extend-narrow-form', [['extend-fits', fits]]);
    await sizeTo();
    setPrefs({ theme: 'dark', language: 'en' });
    extending.set({ adding: false });
    await until(() => present('.ext-tree'), 8000);
    await open(service('tracker'));
    await step('extend-english', [['english-shown', () => text('.ext-side .segmented').includes('MCP servers')], ['extend-fits', fits]]);
    // By the name other agents have for it, in either language.
    showPart('skills');
    const kept = await unkept();
    await step('extend-not-kept-english', [['not-kept', () => foot().startsWith('Change history is not available: git could not make the history') && !foot().includes('installed')], ['extend-fits', fits]]);
    kept();
    openSessions({ query: 'mcp' });
    const named = await until(() => text('[data-hit="w:skills"]').includes('MCP servers'), 3000);
    await step('extend-search', [['mcp-found', () => named]]);
    click('[data-hit="w:skills"] .title');
    const there = await until(() => !present('.is-sessions') && present(service('tracker')), 3000);
    showPart('skills');
    typeIn('/mcp');
    const listed = await until(() => text('.fn-item.on').includes('MCP servers'), 3000);
    await step('extend-slash', [['mcp-opened', () => there], ['mcp-listed', () => listed]]);
    keyIn('Enter');
    const again = await until(() => present(service('tracker')), 3000);
    await step('extend-slash-done', [['mcp-opened', () => again]]);
    setPrefs({ language: 'zh' });
    await until(() => present('.ext-list'), 8000);
    showPart('skills');
    const before = getState().active;
    click('.panel-head [data-act="add"]');
    await until(() => present('.ext-ask [name="want"]'), 3000);
    setField('.ext-ask [name="want"]', '整理会议纪要');
    await pause(100);
    click('[data-act="go-want"]');
    click('[data-act="go-want"]');
    const begun = await until(() => getState().active !== before && text('.chat').includes('新建一个技能，用途是：整理会议纪要'), 8000);
    await until(() => !running(), 10_000);
    await step('extend-new', [['new-said', () => begun && box()?.value === '' && extending.get().want.skills === '']]);
    await sameFrame(step);
    if (getState().active === BENCH) await actions.newSession(bridge.selftestProject);
  },
};
