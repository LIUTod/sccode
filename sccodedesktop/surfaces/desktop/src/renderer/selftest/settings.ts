import { bridge } from '../bridge.ts';
import { FIXED } from '../levels.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { getPrefs, NO_BACKING, setPrefs, type Backing } from '../prefs.ts';
import { DRAWN } from '../settings/drawn.ts';
import { contrast, mix, rgbOf, type Rgb } from '../settings/legible.ts';
import { changeConnections } from '../settings/models.tsx';
import { goTo, openSettings } from '../settings/nav.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState, setSettings } from '../store.ts';
import { aligned } from './aligned.ts';
import { limit } from './card.ts';
import { approveAll, comesBack, pause, present, press, running, setField, until, type AreaWalk } from './kit.ts';
import { keepNumbers, watchFrames, type Frames } from './smooth.ts';
import { besideFrames, knowFastest, type Fair } from './yardstick.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string): boolean => {
  const element = $(selector);
  element?.click();
  return element !== null;
};
/** The button that says so. */
const say = (words: string, within = '.is-settings'): boolean => {
  const button = all(`${within} button`).find((one) => (one.textContent ?? '').trim() === words);
  button?.click();
  return button !== undefined;
};
/** What is folded under that line, shown. */
const unfold = (words: string): void => void all('.is-settings .part-more > button[aria-expanded="false"]').find((one) => one.textContent?.startsWith(words) === true)?.click();
/** The services to choose from are behind 「添加模型」 once there is a model. */
const addModel = async (): Promise<boolean> => {
  if (!present('.connect')) click('[data-act="add-model"]');
  return until(() => present('.connect'), 3000);
};
const text = (selector: string): string => $(selector)?.textContent ?? '';
/** The form for an address of one's own, in the settings, filled in. */
async function byHand(address: string, model: string): Promise<void> {
  await until(() => present('.panel [data-way="address"]'), 5000);
  click('.panel [data-way="address"]');
  await until(() => present('.panel .connect form'), 3000);
  setField('.panel .connect form .set-field input', address);
  setField('.panel .connect input[placeholder="model-name"]', model);
  await pause(100);
}
const typedAddress = (): string | undefined => $<HTMLInputElement>('.panel .connect form .set-field input')?.value;
const key = (selector: string, name: string): void => void $(selector)?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
/** What looks through all the sections, over them; its key, pressed among them, leads there. */
const SEARCH = '.is-settings .sections-side .find-field input';
function lookFor(): boolean {
  $('.is-settings [role="tab"][tabindex="0"]')?.focus();
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
  return document.activeElement === $(SEARCH);
}
const row = (id: string): string => `[data-row="${id}"]`;
const none: Backing = NO_BACKING;

/** Controls the system would draw, that the settings must not hold. */
const drawnBySystem = (): number => all('.set :is(select, input[type="checkbox"], input[type="radio"], input[type="number"], input[type="range"], input[type="color"])').length;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
/** What is left of a box after everything around it that cuts off what sticks out: a tab scrolled away, a name with an ellipsis. */
function cutTo(box: Box, from: HTMLElement): Box {
  let { left, top, right, bottom } = box;
  for (let up: HTMLElement | null = from; up !== null; up = up.parentElement) {
    const style = getComputedStyle(up);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const edge = up.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
  }
  return { left, top, right, bottom };
}
/** The columns of a box where its own words are on top: what floats over the rest hides them. */
function onTop({ left, top, right, bottom }: Box, parent: HTMLElement): Box[] {
  const parts: Box[] = [];
  const own = (x: number, y: number): boolean => {
    const there = document.elementFromPoint(x, y);
    return there !== null && (parent.contains(there) || there.contains(parent));
  };
  for (let x = left; x < right; x += 6) {
    const end = Math.min(x + 6, right);
    if ([top + 1, (top + bottom) / 2, bottom - 1].every((y) => own(x + 0.5, y) && own(end - 0.5, y))) parts.push({ left: x, top, right: end, bottom });
  }
  return parts;
}

/**
 * The least contrast of the words on screen, against the points really behind them: the words are made see-through, the
 * window's points are taken, and each word's ink is held against the worst point where the word can be seen.
 */
async function leastContrast(within: string): Promise<{ readonly least: number; readonly of: string }> {
  const found: { boxes: readonly Box[]; ink: Rgb; share: number; words: string }[] = [];
  for (const root of all(within)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement!;
      if ((node.textContent ?? '').trim() === '' || parent.closest('svg, .mini, .panel, [disabled], .tip, .katex, .count, .badge, .btn.primary, .thumb') !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const boxes = [...range.getClientRects()]
        .map((line) => cutTo(line, parent))
        .filter((box) => box.right - box.left >= 2 && box.bottom - box.top >= 2 && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight)
        .flatMap((box) => onTop(box, parent));
      if (boxes.length === 0) continue;
      // Drawn at its full strength.
      let faint = false;
      for (let up: HTMLElement | null = parent; up !== null; up = up.parentElement) faint ||= Number(getComputedStyle(up).opacity) < 1;
      const style = getComputedStyle(parent);
      if (faint || style.color === 'rgba(0, 0, 0, 0)') continue;
      const ink = rgbOf(style.color);
      if (ink !== undefined) found.push({ boxes, ink, share: Number(/\/\s*([\d.]+)\)$/.exec(style.color)?.[1] ?? 1), words: `${parent.className === '' ? parent.localName : `.${parent.className.replaceAll(' ', '.')}`} ${(node.textContent ?? '').trim().slice(0, 24)}` });
    }
  }
  const hide = document.createElement('style');
  hide.textContent = '* { -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; } svg { visibility: hidden !important; }';
  document.head.append(hide);
  await pause(350);
  const points = (await bridge.call('settings.points', 0, 0, innerWidth, innerHeight)) as Uint8Array;
  hide.remove();
  const scale = Math.sqrt(points.length / 4 / (innerWidth * innerHeight));
  const wide = Math.round(innerWidth * scale);
  let least = Infinity;
  let of = '';
  for (const { boxes, ink, share, words } of found) {
    for (const box of boxes) {
      for (let y = Math.ceil(box.top * scale); y < Math.floor(box.bottom * scale); y += 1) {
        for (let x = Math.ceil(box.left * scale); x < Math.floor(box.right * scale); x += 1) {
          const at = (y * wide + x) * 4;
          if (at + 2 >= points.length) continue;
          // The points come blue first.
          const back: Rgb = [points[at + 2]!, points[at + 1]!, points[at]!];
          const seen = contrast(mix(ink, back, share), back);
          if (seen < least) (least = seen), (of = `${words} @${String(Math.round(x / scale))},${String(Math.round(y / scale))}`);
        }
      }
    }
  }
  return { least, of };
}
const WORDS_ON = '.titlebar, .rail, .tabs, .tools, .chat, .overview';

/** Whether every word is readable with each of these behind it, and the least contrast found with each, for the report. */
async function readable(names: readonly { readonly name: string; readonly back: Backing }[], theme: 'light' | 'dark'): Promise<{ readonly good: boolean; readonly said: string }> {
  let good = true;
  const measures: string[] = [];
  for (const { name, back } of names) {
    setPrefs({ backApart: false, backLight: back, backDark: back });
    await until(() => back.kind === 'none' || wallState.get().shown, 4000);
    await pause(450);
    const { least, of } = await leastContrast(WORDS_ON);
    measures.push(`${name} ${least.toFixed(2)}`);
    if (least >= 4.5) continue;
    good = false;
    console.warn(`contrast ${theme} ${name}: ${least.toFixed(2)} (${of})`);
  }
  return { good, said: measures.join('、') };
}

/** Something moved a little in every frame, as a hand on a slider or on the window's edge would. */
type Measured = Frames & { readonly fair: Fair };
function watched(): () => Measured {
  const beside = besideFrames();
  const stop = watchFrames(beside.after);
  return () => ({ ...stop(), fair: beside.fair() });
}
async function moving(frames: number, move: (share: number) => void): Promise<Measured> {
  const stop = watched();
  for (let n = 1; n <= frames; n += 1) {
    await new Promise((done) => requestAnimationFrame(done));
    move(n / frames);
  }
  await new Promise((done) => requestAnimationFrame(done));
  return stop();
}
/** As long as they would have been on this computer with nothing else going on (`yardstick.ts`). */
const smooth = ({ fair, long }: Measured): boolean => fair.p95 <= 16 && long.max <= 50 * fair.slower;
const saidOf = (name: string, { work, long, fair }: Measured): string => `${name} 一般 ${String(work.p50)}、最慢的 5% ${String(work.p95)}、最長 ${String(work.max)} 毫秒${long.count === 0 ? '' : `，${String(long.count)} 段超過 50 毫秒`}；當時電腦慢 ${String(fair.slower)} 倍，扣除後最慢的 5% 是 ${String(fair.p95)}`;

const inTheme = async (theme: 'light' | 'dark' | 'system'): Promise<void> => {
  setPrefs({ theme });
  await until(() => theme === 'system' || matchMedia('(prefers-color-scheme: dark)').matches === (theme === 'dark'), 3000);
  await pause(200);
};

export const walk: AreaWalk = {
  titles: {
    'set-bench': '工作台的工具行：模型、導入、本機在設置裡', 'set-tools-moved': '三個按鈕不在工具行',
    'set-look': '設置 → 外觀：左邊七個分區，右邊一塊一塊，窗口高度固定', 'set-sections': '七個分區', 'set-nothing-native': '沒有系統自己畫的下拉框、勾選框、數字框、取色器', 'set-panel-size': '窗口和輸入框一樣寬，左右邊在一條線上，不超出頁面',
    'set-drawn': '選了「極光」：窗口後面換上，列出薄紗、虛化、壓暗、飽和度', 'set-wall-shown': '窗口後面有壁紙', 'set-legible-said': '滑塊的提示裡寫著正文對比度', 'set-own-larger': '按 +、滾輪、加號都能放大；縮到鋪滿窗口為止，再滾就是捲頁面', 'set-tried': '指著一張壁紙：小窗口先換上', 'set-tried-small': '只有小窗口換，移開就換回來', 'set-through': '壁紙可見度：從頭滑到尾', 'set-through-all': '每一步窗口都有變化，到頭就是字還看得清的極限', 'set-halves': '主題跟隨系統：小窗口一半淺一半深', 'set-halves-both': '兩半各是自己主題的壁紙', 'set-zoom': '界面大小', 'set-zoom-closed': '按下後馬上關窗口，選的大小也留下', 'set-zoom-rests': '按鍵停下以後才生效',
    'set-drawn-light': '內置壁紙，淺色主題',
    'set-own': '自定義圖片：鋪法、位置、放大', 'set-own-kept': '存了一份副本，放進選項裡', 'set-own-moved': '按住拖動，圖片跟著走，放開就停；方向鍵也能挪', 'set-overtaken': '一張大圖片還在讀取時，選了別的壁紙', 'set-overtaken-pressed': '留在剛選的那一張，讀好的圖片放進選項裡', 'set-overtaken-dropped': '先後拖入兩張：用的是後一張，和哪張先讀好無關', 'set-heic': 'HEIC 圖片也能用', 'set-not-a-picture': '不是圖片的文件：寫明原因',
    'set-dropped': '拖入一張圖片：放開前寫明會做什麼', 'set-dropped-said': '拖著時有提示', 'set-pasted': '粘貼一張圖片，用作壁紙',
    'set-fits': '平鋪', 'set-fits-all': '四種鋪法，各自的位置和大小',
    'set-tuned': '虛化 12 px、壓暗、飽和度 40%：停下以後換成烘焙好的一張', 'set-tuned-baked': '停下以後不再有濾鏡，畫面不跳',
    'set-hard-dark': '最難的圖片（噪點和黑白大塊），深色主題', 'set-hard-light': '最難的圖片，淺色主題',
    'set-apart': '兩種主題分別設置：選「浅色」時預覽淺色主題', 'set-apart-other': '預覽的是沒在前面的主題', 'set-picture-removed': '移除圖片以後，用著它的主題回到沒有壁紙', 'set-wall-again': '移除圖片以後，再選一張自帶的壁紙', 'set-type': '對話字號、代碼字號、間距：下面的預覽跟著變', 'set-type-applied': '字號用上了',
    'set-search': '搜索「字」（板子 7.5）：按名稱找到的直接給控件，字號帶預覽', 'set-search-found': '控件、預覽，和去到那裡的一行', 'set-search-keys': '⌘F 到左欄頂上的搜索框；Esc 先清掉字，回到原來的分區，窗口還在', 'set-search-none': '沒有相關的設置時寫明', 'set-search-models': '搜索「模型」', 'set-search-four': '默認、後台、備用的控件直接給出；搜「思考强度」也是，不能調的模型寫明原因', 'set-default-chosen': '移除默認模型以後，從那句話裡另選一個', 'set-default-no-way-back': '原來是「未選擇」，沒有可以退回的，不給「撤銷」',
    'set-notices': '通用：語言和輸入、通知兩種分別開關', 'set-background': '通用：關窗以後在後台繼續，登錄後常駐', 'set-stay-there': '「关闭窗口后继续运行」在這裡', 'set-login-stays': '打開登錄後常驻，同時打開繼續運行', 'set-awake': '通用：有任務時電腦不睡，選了「始终」', 'set-awake-mains': '原來是接通電源時', 'set-awake-kept': '選了的就是服務那裡的',
    'model-gone': '會話用的模型移除以後，它的輸入框', 'model-gone-said': '寫著已移除，沒有悄悄換成別的', 'model-gone-asked': '按發送打開模型選單，沒有發出', 'model-gone-kept': '寫的字還在',
    'set-models': '模型：一個服務一塊，測過，狀態只說一次', 'set-model-tried': '測試：寫著多久開始回答', 'set-model-still': '測試前後下面的東西不動', 'set-model-add': '添加模型：搜索服務商、模型，或貼地址', 'set-model-around': '本機正在運行的自己找到', 'set-model-back': 'Esc 回到「模型」', 'set-aligned': '沒有差一點點沒對上的', 'set-more-one': '同一家三個模型在一塊，狀態一處', 'set-address-pasted': '搜索框裡貼地址按回車：地址填好，光標在密鑰框', 'set-key-left': 'Esc 收起密鑰框，不關窗', 'set-order': '在菜單裡的位置移了一個', 'set-narrow-models': '寬 480：一個模型展開', 'set-english-connect': '英文：添加模型', 'set-narrow-english': '寬 480，英文：最後一個分區', 'set-narrow-tab': '選中的分區看得到', 'set-model-open': '展開一個模型：地址、上下文大小、思考強度、圖片、在菜單裡的位置、移除', 'set-model-open-shown': '展開了', 'set-model-list': '「添加模型」是自己的一頁，光標在搜索框，列著目錄裡的服務商', 'set-choice': '後台模型的選項列表', 'set-choice-open': '列表打開', 'set-choice-sent': '後台模型：寫著把什麼發給哪個服務',
    'set-sponsor': '添加模型：todapi 在最上面', 'set-sponsor-said': '寫明是贊助商', 'set-sponsor-drawn': '標誌畫出來了，不從網上取', 'set-sponsor-form': '點接入：地址已填好', 'set-sponsor-filled': '服務地址是 https://todapi.work/v1', 'set-sponsor-focus': '光標在密鑰框', 'set-sponsor-key-page': '有獲取密鑰的鏈接', 'set-sponsor-listed': '貼上密鑰，模型自己列出來', 'set-sponsor-models': '四個模型',
    'set-first': '還沒有模型：直接是服務商列表', 'set-first-search': '搜索框在，光標在裡面', 'set-first-removed': '移除以後可以撤銷', 'set-first-one-list': '首次引導裡的同一份列表讓開', 'set-service': '選了一個服務商：光標在密鑰框，最新的模型已選好', 'set-service-ready': '光標在密鑰框，選好了模型',
    'set-bad-key': '密鑰不對：一句話說明該做什麼', 'set-bad-key-said': '寫明密鑰無效', 'set-connected': '第一個模型接好了', 'set-key-gone': '密鑰不再出現在頁面上，只有掩碼',
    'set-levels': '模型的思考強度：只有它自己的幾檔，標著現在用的', 'menu-levels-back': '繪圖中斷時點陣不顯示，恢復後重新畫上', 'set-levels-own': '六檔都在，默認中', 'set-levels-few': '只有三檔的只給三檔', 'set-levels-none': '不思考的寫明', 'set-levels-every': '七檔都有的模型', 'set-levels-seven': '「最低」也在，默認中', 'set-levels-seven-room': '七個名字各佔各的位置', 'set-levels-like': '服務自己起的名字：認出它是哪個模型，寫明依據', 'set-levels-tuned': '帶前綴和後綴的名字，用原模型的六檔', 'set-levels-unheard': '目錄裡沒有的：四檔常用的，寫明由服務決定', 'menu-levels': '輸入框的模型菜單：六檔，選了最高', 'menu-levels-under': '刻度線正對著選中那一檔的字', 'menu-levels-six': '六檔，最高亮著', 'menu-levels-pill': '膠囊寫最高', 'menu-one-name': '膠囊、菜單和設置裡是同一個名稱', 'menu-levels-room': '檔名各在一行，之間不擠', 'menu-levels-near': '換到沒有這一檔的模型：用最接近的，寫明', 'menu-levels-said': '寫了用哪一檔代替', 'menu-levels-none': '換到不思考的模型：滑條和膠囊裡的思考都沒了', 'menu-levels-gone': '都沒了',
    'set-more': '同一家再接模型：沿用已存的密鑰，一次勾兩個，不重貼', 'set-more-ready': '沒有密鑰框，寫著掩碼；接過的標「已接入」不能再選，最新的一個已勾上，光標在它上面', 'set-more-done': '三個模型共用一把密鑰，各自測過', 'set-more-key': '選「使用另一个密钥」才有密鑰框，光標在裡面', 'set-more-kept': '兩個都接上，三個共用一把密鑰', 'set-key-page': '常用服務商：密鑰框右上角有「获取密钥」', 'set-key-page-there': '有直達鏈接；沒有核實過的服務沒有', 'set-here': '本機模型：查找後列出', 'set-here-found': '找到一個服務、兩個模型',
    'set-late': '地址改對以後，舊地址的測試才超時', 'set-late-kept': '仍寫著連接正常，舊的回答不算', 'set-late-line': '「由服务决定」和「默认思考强度」在一條線上',
    'set-first-left': '第一個模型還在測試，已改填另一個', 'set-first-typed': '正在填的表單留在前面，填的都在', 'set-left': '測試時離開「添加模型」', 'set-left-kept': '存下了，人留在原來的頁', 'set-left-said': '頂上說已接入', 'set-left-shown': '「查看模型」帶到列表', 'set-left-failed': '離開以後才知道連不上', 'set-left-not-kept': '沒有存，頂上寫著未能接入',
    'set-moved': '填著新密鑰時，把同一把密鑰的另一個模型上移到第一', 'set-moved-typed': '填的還在', 'set-moved-focus': '焦點還在按鈕上',
    'set-size-wrong': '上下文大小填了看不懂的內容（原本沒設）', 'set-size-said': '寫明怎麼填', 'set-size-level': '旁邊的地址框還和它一樣高',
    'set-address': '手動填寫：讀取模型列表', 'set-address-listed': '列出了模型', 'set-row-bad': '一把密鑰失效：塊頭說一次，「更換密鑰」直接到密鑰框', 'set-row-bad-said': '三個模型共用它，只有一處紅字', 'set-key-kept': '密鑰寫到一半，先改了上下文大小', 'set-key-typed': '寫到一半的密鑰還在', 'set-size-focus': '焦點還在那一欄', 'set-rules-one': '連按兩次「移除」，只移除那一條', 'set-key-shared': '在一處換密鑰，共用它的三個一起換、一起測試', 'set-row-bad-key': '光標在密鑰框', 'set-default-moved': '設為默認：標記換到另一個', 'set-permissions': '權限（板子 7.3）：默認檔、允許、禁止', 'set-rule-refused': '不合規矩的規則：寫明原因', 'set-rule-refused-said': '說明允許的命令只能是一條', 'set-rules': '移除一條以後', 'set-rules-two': '各一條，允許在前', 'set-rule-undone': '移除後撤銷，回到原處',
    'set-personal': '記憶：個人說明，還沒有這個文件', 'set-personal-none': '寫著位置和「尚未创建」', 'set-personal-saved': '寫了三行，停下以後自己保存', 'set-personal-kept': '文件建好了，一字不差，末尾有換行',
    'set-personal-moved': '別的程序同時改了這個文件', 'set-personal-stands': '它寫的還在，沒有被蓋過', 'set-personal-ways': '合併、用我的、用磁盤上的、查看差異，四條路都在', 'set-personal-both': '合併兩邊的修改', 'set-personal-merged': '兩邊改的都在，一次就保存了',
    'set-personal-read': '用量小窗：這個會話讀取了哪些說明文件', 'set-personal-listed': '個人的在前，項目的在後', 'set-personal-emptied': '從那一行回到設置，把內容清空', 'set-personal-empty': '文件是空的，仍在原處', 'set-personal-line': '文件末尾沒有換行：按 Enter，停到自動保存，再接著打', 'set-personal-begun': '保存以後新的一行還在，光標還在那一行', 'set-personal-went': '接著打的字在新的一行，沒有接到上一行',
    'set-growing': '權限最下面：自動記錄筆記、自動查找以前的會話、自動改進工作方式（關掉以後）', 'set-growing-both': '三個開關都在', 'set-growing-off': '關掉以後，服務說的也是關', 'set-growing-sent': '每一行寫著開了以後把什麼發給哪個模型的服務',
    'set-computer': '本機（板子 5.6）', 'set-computer-facts': '七項，瀏覽器也在', 'set-keys': '快捷鍵：從「通用」進去的一頁，分三塊', 'set-keys-there': '按這個系統寫，有回到「通用」的路', 'set-about': '數據：導入和導出、存儲', 'set-about-order': '數據位置寫成 ~ 或原樣', 'set-data': '數據：佔用空間、清除緩存、導出', 'set-data-sizes': '各類大小讀到了', 'set-exported': '導出到一個新文件夾', 'set-report': '關於：系統信息', 'set-report-private': '系統信息裡沒有路徑和用戶名', 'set-no-licences': '不列依賴和許可',
    'set-setup': '導入：舊應用的模型連接、MCP 服務、定時任務，導入前先列出來', 'set-setup-kinds': '三類都在，默認全選', 'set-setup-list': '逐項選擇：舊應用的模型連接', 'set-setup-why': '帶不過來的寫明原因', 'set-setup-no-key': '寫著「含密鑰」和地址，密鑰本身哪裡都沒有', 'set-setup-done': '一次導入以後：每一類各一行，寫著數目，能點過去看', 'set-setup-there': '四類都在；原文件夹不在的一個等著選位置', 'set-setup-models': '兩個連接在模型裡，有密鑰；原有的都在，默認模型不變', 'set-setup-masked': '界面和它收到的設置裡都沒有密鑰', 'set-setup-paused': '定時任務導入後都是暫停的',
    'set-import': '逐項選擇會話：全選是半選的樣子', 'set-import-some': '選了三個，寫著已選 3 / 4', 'set-import-lost': '選了文件夾現在的位置：剩下的那個也導入了', 'set-import-found': '會話三個，不再等著選位置', 'set-imported': '再打開同一個應用', 'set-imported-two': '導入過的標著已導入，不再算在要導入的裡面', 'set-imported-day': '會話的時間是它在原處最後一次的時間',
    'set-wall-wide': '寬 1600，對話後面的壁紙', 'set-wall-even': '頁面自己沒有底，兩邊就是壁紙', 'set-wall-panel': '壁紙上的小窗和輸入框', 'set-wall-clear': '對話旁邊的小窗和輸入框沒有自己的底，跟著頁面透', 'set-wall-panel-light': '淺色主題的小窗和輸入框', 'set-wall-docked': '壁紙上停靠在右側的窗口', 'set-tools-kept': '停靠以後，工具行還是一行、一樣高', 'set-wall-wide-light': '寬 1600，淺色主題的「黃昏」', 'set-wall-smooth': '壁紙開著時拖滑塊、換壁紙、縮放窗口',
    'set-full': '設置鋪滿整頁', 'set-full-fits': '內容居中，控件不超過 320', 'set-narrow': '寬 480 的窗口', 'set-narrow-fits': '七個分區和每一行都在小窗以內', 'set-narrow-connect': '寬 480：添加模型', 'set-nothing-through': '後面的頁面不透出來', 'set-search-even': '搜索框和標題左邊對齊', 'set-english': '英文界面，外觀', 'set-english-fits': '七個分區一行放得下', 'set-english-models': '英文界面，模型', 'set-english-about': '英文界面，關於', 'set-light': '淺色主題的模型分區', 'set-background-kept': '標出「后台」', 'set-light-look': '淺色主題的外觀分區',
  },
  async run({ step, failed }) {
    // A session of its own: what it counts is only what it did.
    await actions.newSession(bridge.selftestProject);
    const session = getState().active;
    const before = { theme: getPrefs().theme };
    // A turn, so there are words of every kind in the conversation to be measured on a background.
    await actions.send('self-test: every kind of answer');
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 60_000);
    actions.activate(BENCH);
    await pause(300);
    await step('set-bench', [['set-tools-moved', () => !present('.tools [data-tool="models"]') && !present('.tools [data-tool="import"]') && !present('.tools [data-tool="computer"]')]]);
    click('.rail [data-rail="settings"]');
    await until(() => present('.is-settings .set-body'), 4000);
    goTo('look');
    await inTheme('dark');
    const inside = (): boolean => {
      const [panel, page] = ['.panel.is-settings', '.page'].map((selector) => $(selector)!.getBoundingClientRect());
      const input = document.querySelector('.capsule')?.getBoundingClientRect();
      return panel!.width >= 560 && Math.abs(panel!.left - input!.left) <= 1 && Math.abs(panel!.right - input!.right) <= 1 && panel!.bottom <= page!.bottom && panel!.top >= page!.top;
    };
    await step('set-look', [['set-sections', () => all('.sections [role="tab"]').length === 7], ['set-panel-size', inside], ['set-nothing-native', () => drawnBySystem() === 0]]);

    // Those sccode draws: in the window, and measured in both themes.
    all('.wall-pick [role="radio"]')[1]?.click();
    await until(() => wallState.get().shown, 5000);
    unfold('调整壁纸');
    await pause(200);
    await step('set-drawn', [['set-wall-shown', () => present('.wall.there') && ['veil', 'blur', 'dim', 'saturation'].every((id) => present(row(id)))], ['set-legible-said', () => /\d\.\d : 1/.test($('[data-row="through"] .slider')?.title ?? '')], ['set-aligned', () => aligned('.is-settings')]]);
    const drawn = DRAWN.map((id) => ({ name: id, back: { ...none, kind: 'drawn' as const, id } }));
    actions.activate(session);
    await pause(300);
    const drawnDark = await readable(drawn, 'dark');
    await inTheme('light');
    const drawnLight = await readable(drawn, 'light');
    setPrefs({ backLight: drawn[0]!.back, backDark: drawn[0]!.back });
    actions.activate(BENCH);
    await pause(500);
    await step('set-drawn-light', [[`${String(DRAWN.length)} 種內置壁紙，深色主題：窗口裡每個字的對比度都不低於 4.5（按實際的像素量）（${drawnDark.said}）`, () => drawnDark.good], [`${String(DRAWN.length)} 種內置壁紙，淺色主題：每個字都不低於 4.5（${drawnLight.said}）`, () => drawnLight.good]]);
    await inTheme('dark');

    // The person's own: chosen, moved, one in HEIC, one that is no picture.
    const own = async (name: string): Promise<string | undefined> => {
      const had = getPrefs().pictures[0];
      await bridge.call('settings.choose', name);
      await until(() => getPrefs().pictures[0] !== had, 15_000);
      return getPrefs().pictures[0] === had ? undefined : getPrefs().pictures[0];
    };
    const hills = await own('hills.png');
    // Folded again since the other tab was in front.
    unfold('调整壁纸');
    await until(() => present('.mini.movable'), 5000);
    const small = $('.mini')!;
    small.scrollIntoView({ block: 'center' });
    await pause(300);
    // By a hand on it: the picture goes down with the pointer; then by the keys, the other way.
    const box = small.getBoundingClientRect();
    const mouse = async (type: string, dy: number, button?: number): Promise<void> => {
      await bridge.call('browser.selftest-mouse', type, box.left + 60, box.top + 60 + dy, button);
      await pause(40);
    };
    const places = [getPrefs().backDark.y];
    await mouse('mouseMove', 0);
    await mouse('mouseDown', 0, 1);
    for (const dy of [4, 8, 12]) await mouse('mouseMove', dy, 1);
    const held = small.classList.contains('held');
    await mouse('mouseUp', 12, 1);
    places.push(getPrefs().backDark.y);
    await mouse('mouseMove', 30);
    places.push(getPrefs().backDark.y);
    small.focus();
    for (let n = 0; n < 6; n += 1) key('.mini', 'ArrowDown');
    places.push(getPrefs().backDark.y);
    // Larger by the key, by the wheel once it is pressed, and by the button under it; never smaller than the window.
    const zooms = [getPrefs().backDark.zoom];
    key('.mini', '+');
    zooms.push(getPrefs().backDark.zoom);
    const wheel = (deltaY: number): boolean => small.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY }));
    wheel(-100);
    zooms.push(getPrefs().backDark.zoom);
    await pause(60);
    click('[data-row="enlarge"] button:last-child');
    zooms.push(getPrefs().backDark.zoom);
    await pause(60);
    wheel(4000);
    const least = getPrefs().backDark.zoom;
    const scrolls = wheel(100);
    await pause(700);
    $(row('background'))?.scrollIntoView({ block: 'start' });
    await step('set-own', [['set-own-kept', () => hills !== undefined && all('.wall-x').length === 1], ['set-own-moved', () => held && places[1]! < places[0]! && places[2] === places[1] && places[3]! > places[2]!], ['set-own-larger', () => zooms.every((zoom, n) => n === 0 || zoom > zooms[n - 1]!) && least === 1 && scrolls], ['set-aligned', () => aligned('.is-settings')]]);

    // One pointed at is tried on in the small window alone, and comes off again.
    const seen = (): string => $('.mini-wall i')?.style.backgroundImage ?? '';
    const worn = [seen(), $('.wall > .on')!.style.backgroundImage];
    const point = (from: HTMLElement, to: HTMLElement): void => void from.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: to }));
    const last = all('.wall-pick:not(.add)').at(-1)!;
    point(small, last);
    const tried = await until(() => seen() !== worn[0], 3000);
    const untouched = $('.wall > .on')!.style.backgroundImage === worn[1] && getPrefs().backDark.id === hills;
    await pause(300);
    await step('set-tried', [['set-tried-small', () => tried && untouched]]);
    point(last, small);
    if (!(await until(() => seen() === worn[0], 3000))) failed('set-tried', 'set-tried-small');

    // The four ways it can lie; then blurred, dimmed and paled: a copy with it worked in takes the filter's place.
    const placed: string[] = [];
    for (const option of all('[data-row="fit"] [role="radio"]')) {
      option.click();
      await pause(350);
      const sheet = $('.wall > .on')!.style;
      placed.push(`${sheet.backgroundSize} ${sheet.backgroundRepeat}`);
    }
    all('[data-row="fit"] [role="radio"]')[2]?.click();
    await pause(400);
    $(row('fit'))?.scrollIntoView({ block: 'center' });
    await step('set-fits', [['set-fits-all', () => placed.join() === 'cover no-repeat,contain no-repeat,auto repeat,auto no-repeat']]);
    all('[data-row="fit"] [role="radio"]')[0]?.click();
    setPrefs({ backLight: { ...getPrefs().backDark, blur: 12, dim: 0.2, saturation: 0.4 }, backDark: { ...getPrefs().backDark, fit: 'cover', blur: 12, dim: 0.2, saturation: 0.4 } });
    // The filter is there from when the page has drawn the change until the copy takes its place, `REST_MS` later at the least.
    const live = await until(() => $('.wall > .on')!.style.filter.includes('blur(12px)'), 4000);
    const since = performance.now();
    await until(() => $('.wall > .on')!.style.filter === 'none', 4000);
    console.warn(`wallpaper: ms from the filter to the copy in its place: ${(performance.now() - since).toFixed(0)}`);
    await pause(400);
    await step('set-tuned', [['set-tuned-baked', () => live && $('.wall > .on')!.style.filter === 'none' && $('.wall > .on')!.style.backgroundImage.includes('blob:')]]);
    setPrefs({ backLight: { ...none, kind: 'own', id: hills ?? '' }, backDark: { ...none, kind: 'own', id: hills ?? '' } });

    // Dropped, and pasted.
    const blank = document.createElement('canvas');
    [blank.width, blank.height] = [640, 400];
    const context = blank.getContext('2d')!;
    context.fillStyle = '#5b7fb0';
    context.fillRect(0, 0, 640, 400);
    const file = new File([await new Promise<Blob>((done) => blank.toBlob((blob) => done(blob!), 'image/png'))], '拖入的图片.png', { type: 'image/png' });
    const carried = new DataTransfer();
    carried.items.add(file);
    const carry = (type: string): void => void $('.wallpapers')!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: carried }));
    $(row('background'))?.scrollIntoView({ block: 'start' });
    carry('dragover');
    await pause(300);
    await step('set-dropped', [['set-dropped-said', () => getComputedStyle($('.wall-drop')!).visibility === 'visible']]);
    carry('drop');
    await until(() => getPrefs().pictures.length === 2, 6000);
    // While the page has no quiet moment, as with an answer streaming in: the picture is not to wait for one.
    let busy = true;
    const work = (): void => {
      for (const end = performance.now() + 8; performance.now() < end; ) void 0;
      if (busy) requestAnimationFrame(work);
    };
    requestAnimationFrame(work);
    const from = performance.now();
    document.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: carried }));
    await until(() => getPrefs().pictures.length === 3, 6000);
    busy = false;
    console.warn(`wallpaper: ms from the paste to its being kept, the page busy: ${String(Math.round(performance.now() - from))}`);
    await step('set-pasted', [['set-pasted', () => getPrefs().pictures.length === 3 && getPrefs().backDark.id === getPrefs().pictures[0]]]);
    // A large picture is read for a moment: what is pressed meanwhile stays, another picture dropped after it too.
    const large = document.createElement('canvas');
    [large.width, large.height] = [5000, 4000];
    large.getContext('2d')!.fillRect(0, 0, 5000, 4000);
    const slow = new DataTransfer();
    slow.items.add(new File([await new Promise<Blob>((done) => large.toBlob((blob) => done(blob!), 'image/png'))], '大圖.png', { type: 'image/png' }));
    const drop = (dataTransfer: DataTransfer): void => void $('.wallpapers')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    drop(slow);
    all('.walls [role="radio"]')[0]?.click();
    await until(() => getPrefs().pictures.length === 4, 10_000);
    await pause(200);
    const pressedMeanwhile = getPrefs().pictures.length === 4 && getPrefs().backDark.kind === 'none';
    drop(slow);
    drop(carried);
    await until(() => getPrefs().pictures.length === 6, 10_000);
    await pause(200);
    const bytes = await bridge.call('settings.picture', getPrefs().backDark.id, false);
    const droppedLater = getPrefs().pictures.length === 6 && bytes instanceof Uint8Array && (await createImageBitmap(new Blob([bytes as BlobPart]))).width === 640;
    await step('set-overtaken', [['set-overtaken-pressed', () => pressedMeanwhile], ['set-overtaken-dropped', () => droppedLater]]);
    for (const _ of [1, 2, 3, 4, 5]) {
      click('.wall-x');
      await pause(100);
    }
    setPrefs({ backLight: { ...none, kind: 'own', id: hills ?? '' }, backDark: { ...none, kind: 'own', id: hills ?? '' } });
    const heic = bridge.platform === 'darwin' ? await own('photo.heic') : '-';
    await bridge.call('settings.choose', 'notes.txt');
    await until(() => present('.wallpapers .set-problem'), 4000);
    $('.wallpapers .set-problem')?.scrollIntoView({ block: 'center' });
    await step('set-not-a-picture', [['set-not-a-picture', () => present('.wallpapers .set-problem')], ['set-heic', () => heic !== undefined]]);

    // The hardest ones, measured behind every word of the window.
    const hard: { name: string; back: Backing }[] = [];
    for (const name of ['noise.png', 'white.png', 'black.png']) {
      const id = await own(name);
      if (id === undefined) failed('set-hard-dark', 'set-own-kept');
      else hard.push({ name, back: { ...none, kind: 'own', id, through: 1, veil: 0 } });
    }
    actions.activate(session);
    const hardDark = await readable(hard, 'dark');
    setPrefs({ backLight: hard[0]!.back, backDark: hard[0]!.back });
    await pause(500);
    await step('set-hard-dark', [[`噪點、全白、全黑，深色主題：每個字都不低於 4.5（${hardDark.said}）`, () => hardDark.good]]);
    await inTheme('light');
    const hardLight = await readable(hard, 'light');
    setPrefs({ backLight: hard[0]!.back, backDark: hard[0]!.back });
    actions.activate(BENCH);
    await pause(500);
    await step('set-hard-light', [[`噪點、全白、全黑，淺色主題：每個字都不低於 4.5（${hardLight.said}）`, () => hardLight.good]]);

    // How much shows through, on the hardest of them: from one end to the other every step changes the window, and the end is where it stops.
    await inTheme('dark');
    goTo('look');
    await until(() => present('[data-row="through"] .slider-track'), 3000);
    const root = document.documentElement.style;
    const papers: number[] = [];
    const track = '[data-row="through"] .slider-track';
    const share = (): number => Number($(track)?.getAttribute('aria-valuenow'));
    for (let n = 0; n < 24 && share() < 100; n += 1) key(track, 'ArrowRight');
    await pause(200);
    const most = [share(), getPrefs().backDark.through, Number.parseInt(text('[data-row="through"] .slider-value'), 10)] as const;
    for (let n = 0; n <= 10; n += 1) {
      papers.push(Number(root.getPropertyValue('--wall-window')) + Number(root.getPropertyValue('--wall-plate')));
      for (let step = 0; step < 2; step += 1) {
        key(track, 'ArrowLeft');
        await pause(40);
      }
      await pause(100);
    }
    await step('set-through', [['set-through-all', () => most[0] === 100 && most[1] === 1 && most[2] === 100 && papers.every((paper, n) => n === 0 || paper > papers[n - 1]!)]]);

    // One each for the two themes; a picture taken away; no transparency.
    setPrefs({ backApart: true, backLight: { ...none, kind: 'drawn', id: 'arc' }, backDark: { ...none, kind: 'own', id: hills ?? '' } });
    await pause(500);
    $(row('background'))?.scrollIntoView({ block: 'start' });
    all('.wallpapers > .segmented [role="radio"]')[0]?.click();
    unfold('调整壁纸');
    await until(() => present('.mini-window[data-side="light"]'), 3000);
    await pause(400);
    await step('set-apart', [['set-apart-other', () => present('.mini-window[data-side="light"]') && !present('.mini-window[data-side="dark"]') && $('.wall-pick [aria-checked="true"]')?.textContent === '弧']]);
    // The theme that follows the system: both of them, a half each; one pressed is the one being set.
    setPrefs({ theme: 'system' });
    await until(() => all('.mini-window').length === 2, 3000);
    await pause(400);
    await step('set-halves', [['set-halves-both', () => ['left', 'right'].every((half) => present(`.mini-window.${half} .mini-wall`))]]);
    setPrefs({ theme: 'dark' });
    await until(() => all('.mini-window').length === 1, 3000);
    while (present('.wall-x')) {
      click('.wall-x');
      await pause(60);
    }
    const taken = getPrefs().pictures.length === 0 && getPrefs().backDark.kind === 'none' && getPrefs().backLight.kind === 'drawn';
    setPrefs({ backApart: false, backLight: { ...none, kind: 'drawn', id: 'dusk' }, backDark: { ...none, kind: 'drawn', id: 'dusk' } });
    await until(() => wallState.get().shown, 4000);
    await step('set-wall-again', [['set-picture-removed', () => taken], ['set-wall-shown', () => present('.wall.there')]]);
    setPrefs({ backLight: none, backDark: none });

    // The sizes, under the lines they change; the window's own waits until the hand rests.
    for (let n = 0; n < 3; n += 1) {
      click('[data-row="text"] button:last-child');
      await pause(40);
    }
    click('[data-row="density"] button:last-child');
    await pause(200);
    $('.looks-type')?.scrollIntoView({ block: 'end' });
    await step('set-type', [['set-type-applied', () => getComputedStyle($('.set-sample .msg')!).fontSize === '16px' && getPrefs().density === 'relaxed' && $('[data-row="text"] button:last-child')?.getAttribute('aria-disabled') === 'true'], ['set-aligned', () => aligned('.is-settings')]]);
    click('[data-row="zoom"] button:last-child');
    await pause(100);
    const waited = getPrefs().zoom === 1 && text('[data-row="zoom"] output') === '110%';
    await until(() => getPrefs().zoom === 1.1, 3000);
    await pause(300);
    // The window closed before the hand rested: what was chosen is not lost with it.
    click('[data-row="zoom"] button');
    const resting = getPrefs().zoom === 1.1;
    window.dispatchEvent(new Event('beforeunload'));
    const closed = getPrefs().zoom === 1;
    await step('set-zoom', [['set-zoom-rests', () => waited && resting], ['set-zoom-closed', () => closed]]);
    setPrefs({ zoom: 1 });
    setPrefs({ textSize: 14, density: 'normal' });

    // Search: over the sections, its key leads there; Escape takes the words away, the window staying.
    const searching = lookFor();
    setField(SEARCH, '字');
    await pause(200);
    await step('set-search', [['set-search-found', () => all('.set-hits .set-row').length >= 2 && present('.set-hits .set-sample') && present('.set-lead') && present('mark.matched')]]);
    setField(SEARCH, 'qqq');
    await pause(150);
    await step('set-search-none', [['set-search-none', () => present('.set-none')]]);
    key(SEARCH, 'Escape');
    await pause(150);
    if (!searching || $<HTMLInputElement>(SEARCH)?.value !== '' || !present('.is-settings') || !present('[data-section="look"]')) failed('set-search-none', 'set-search-keys');

    goTo('general');
    await pause(300);
    await step('set-notices', [['set-notices', () => all('[data-row^="tell"] .switch').length === 2]]);
    await until(() => present('[data-row="login"] .switch'), 3000);
    await pause(300);
    click('[data-row="login"] .switch');
    await until(() => $('[data-row="login"] .switch')?.getAttribute('aria-checked') === 'true', 3000);
    await step('set-background', [['set-stay-there', () => present('[data-row="stay"] .switch')], ...(bridge.platform === 'darwin' ? [['set-login-stays', () => getPrefs().stay && $('[data-row="login"] .switch')?.getAttribute('aria-checked') === 'true'] as const] : [])]);
    click('[data-row="stay"] .switch');
    // The computer kept awake: on mains power unless told otherwise, and what is chosen is what the service then has.
    const awake = (): string => text('[data-row="awake"] [role="radio"][aria-checked="true"]');
    const awakeFirst = awake();
    all('[data-row="awake"] [role="radio"]').at(-1)?.click();
    await until(() => awake() === '始终', 3000);
    $('[data-row="awake"]')?.scrollIntoView({ block: 'center' });
    const background = await actions.ask({ kind: 'background-settings' });
    await step('set-awake', [['set-awake-mains', () => awakeFirst === '接通电源时'], ['set-awake-kept', () => awake() === '始终' && 'background' in background && background.background.awake === 'always']]);
    all('[data-row="awake"] [role="radio"]')[1]?.click();
    await until(() => awake() === '接通电源时', 3000);

    // The connections there are, by the service they are of; one more is added on a page of its own.
    goTo('models');
    await until(() => present('.conn'), 3000);
    // Not while the page is still coming in.
    await pause(400);
    const roomy = $('.conns')!.getBoundingClientRect().top;
    say('测试');
    await until(() => present('.service-stands .dot.ok'), 6000);
    await step('set-models', [['set-model-tried', () => /\d/.test(text('.service-stands .is-ok'))], ['set-model-still', () => $('.conns')!.getBoundingClientRect().top === roomy], ['set-aligned', () => aligned('.is-settings')]]);
    const apart = !present('.connect');
    await addModel();
    await until(() => present('.every .service'), 6000);
    await until(() => text('[data-way="here"]').includes('正在运行'), 6000);
    await step('set-model-add', [['set-model-list', () => apart && !present('.conn') && all('.every .service').length > 20 && text('.page-name h3') === '添加模型' && document.activeElement?.matches('.services input') === true], ['set-model-around', () => text('[data-way="here"]').includes('2 个模型')], ['set-aligned', () => aligned('.is-settings')]]);
    press('Escape');
    if (!(await until(() => present('.conn'), 3000))) failed('set-model-add', 'set-model-back');
    click('.conn-line');
    await pause(200);
    await step('set-model-open', [['set-model-open-shown', () => present('.conn-more')], ['set-nothing-native', () => drawnBySystem() === 0], ['set-aligned', () => aligned('.is-settings')]]);

    // From nothing: the last one taken away, then the first one connected, the clicks counted.
    say('移除');
    await until(() => !present('.conn'), 4000);
    await until(() => present('.panel [data-way="services"]'), 6000);
    click('.panel [data-way="services"]');
    await until(() => present('.panel .services .set-search input'), 6000);
    await step('set-first', [['set-first-search', () => document.activeElement?.matches('.services .set-search input') === true], ['set-first-removed', () => present('.set-gone')], ['set-first-one-list', () => { const sheet = document.querySelector('.welcome .w-sheet'); return sheet === null || getComputedStyle(sheet).visibility === 'hidden'; }]]);
    // Out of the search first.
    press('Escape');
    // The form of one left for another's before the first answered: the one in front stays, with what is typed in it.
    await byHand('https://slow.example.com/v1', 'late-model');
    say('测试并接入');
    await pause(200);
    click('.panel .connect > header button');
    await byHand('https://typed.example.com/v1', 'half');
    await until(() => getState().settings?.models['late-model'] !== undefined, 6000);
    await pause(300);
    await step('set-first-left', [['set-first-typed', () => typedAddress() === 'https://typed.example.com/v1'], ['set-left-said', () => text('.notices').includes('已接入 late-model')]]);
    say('查看模型', '.notices');
    if (!(await until(() => present('.panel [data-connection="late-model"]'), 3000))) failed('set-first-left', 'set-left-shown');
    await changeConnections({ remove: 'late-model' });
    // Then out of the window.
    await until(() => present('.panel [data-way="services"]'), 3000);
    press('Escape');
    await until(() => !present('.panel.is-settings'), 3000);
    let clicks = 0;
    const count = (): void => void (clicks += 1);
    document.addEventListener('click', count, true);
    // The workbench has the services on its own page while there is no model.
    if (!(await until(() => present('.welcome .service-group .service'), 6000))) failed('set-first', 'button-missing');
    click('.welcome [data-way="services"]');
    await until(() => present('.welcome [data-service="example-cloud"]'), 6000);
    click('.welcome [data-service="example-cloud"]');
    await until(() => present('input[name="key"]'), 3000);
    await step('set-service', [['set-service-ready', () => document.activeElement?.matches('input[name="key"]') === true && text('.model-list [aria-checked="true"]').includes('Large 2026')]]);
    // A key that is wrong first; that try is not of the count.
    document.removeEventListener('click', count, true);
    setField('input[name="key"]', 'sk-bad-0000');
    await pause(100);
    say('测试并接入');
    await until(() => present('.set-finish .set-problem'), 6000);
    $('.set-finish')?.scrollIntoView({ block: 'end' });
    await step('set-bad-key', [['set-bad-key-said', () => text('.set-finish .set-problem').includes('密钥无效')]]);
    setField('input[name="key"]', 'sk-selftest-0001');
    await pause(100);
    document.addEventListener('click', count, true);
    say('测试并接入');
    await until(() => Object.keys(getState().settings?.models ?? {}).length === 1, 8000);
    document.removeEventListener('click', count, true);
    await step('set-connected', [[`從工作台到接好：點擊 ${String(clicks)} 次，不超過 3 次（密鑰另外粘貼一次）`, () => clicks > 0 && clicks <= 3], ['set-key-gone', () => !document.body.innerHTML.includes('sk-selftest-0001')]]);

    // More of the same service: its key is here already, two are checked at once.
    openSettings('models');
    await until(() => all('.conn').length === 1, 3000);
    await addModel();
    await until(() => present('[data-service="example-cloud"]'), 6000);
    if (present('.set-aside [data-page]')) failed('set-connected', 'set-key-page-there');
    click('[data-service="example-cloud"]');
    await until(() => present('[data-key="saved"]'), 3000);
    const boxes = (): string[] => all('.model-list [role="checkbox"][aria-checked="true"]').map((one) => text(`#${(one.id ||= `pick-${String(Math.random()).slice(2)}`)} .set-name .ell`));
    const ready = !present('input[name="key"]') && text('[data-key="saved"]').includes('sk-····0001') && text('.model-list button:disabled').includes('已接入') && document.activeElement?.matches('.model-list button[aria-checked="true"]') === true;
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches('.model-list button')) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    if (document.activeElement instanceof HTMLElement) document.activeElement.click();
    await pause(150);
    const three = boxes();
    await step('set-more', [['set-more-ready', () => ready && three.length === 3 && present('.set-finish .btn.primary')]]);
    click('[data-key="saved"] .choose');
    await until(() => present('.choices'), 2000);
    all('.choices [role="option"]').at(-1)?.click();
    await until(() => present('input[name="key"]'), 2000);
    await pause(100);
    const asked = document.activeElement?.matches('input[name="key"]') === true;
    click('[data-key="saved"] .choose');
    await until(() => present('.choices'), 2000);
    all('.choices [role="option"]')[0]?.click();
    await until(() => !present('input[name="key"]'), 2000);
    say('测试并接入（2）');
    await until(() => all('.conn').length === 3 && !present('.service-stands .dot.running'), 8000);
    const shared = Object.values(getState().settings?.models ?? {});
    await step('set-more-done', [['set-more-key', () => asked], ['set-more-one', () => all('.service-of').length === 1 && all('.service-stands .dot').length === 1], ['set-more-kept', () => shared.length === 3 && shared.every((one) => one.hasKey && one.keyMask === 'sk-····0001' && one.keyWith?.length === 2)]]);
    // How hard each thinks: its own levels, the usual one marked; none to choose for one that does not think.
    const nameOf = (model: string): string => Object.entries(getState().settings?.models ?? {}).find(([, one]) => one.model === model)?.[0] ?? '';
    const levelsIn = async (model: string): Promise<string> => {
      click('.conn.open .conn-name');
      await until(() => !present('.conn-more'), 2000);
      click(`[data-connection="${nameOf(model)}"] .conn-name`);
      await until(() => present('.conn-more'), 2000);
      await pause(250);
      const names = all('.conn-more .depth-names span').map((one) => `${one.textContent ?? ''}${one.classList.contains('on') ? '*' : ''}`).join(' ');
      return names === '' ? (all('.conn-more output').at(-1)?.textContent ?? '') : names;
    };
    const few = await levelsIn('medium-2026');
    const none_ = await levelsIn('small-2026');
    const six = await levelsIn('large-2026');
    await step('set-levels', [['set-levels-own', () => six === '关 低 中* 高 极高 最高'], ['set-levels-few', () => few === '低 高* 最高'], ['set-levels-none', () => none_.includes('此模型不思考')]]);
    // A name the service made of another, one no one knows, and one with every level there is: put in here, taken out again.
    const conn = { protocol: 'openai', baseUrl: 'http://gateway.test/v1' };
    await changeConnections({ put: 'tuned', settings: { ...conn, model: '[k]large-2026-1214-tuned' }, add: true });
    await changeConnections({ put: 'unheard', settings: { ...conn, model: 'unheard-of' }, add: true });
    await changeConnections({ put: 'every', settings: { ...conn, model: 'every-level', ways: { efforts: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] } }, add: true });
    await until(() => present('[data-connection="every"]'), 4000);
    const under = (): string => all('.conn-more small').map((one) => one.textContent ?? '').join(' ');
    const every = await levelsIn('every-level');
    await step('set-levels-every', [['set-levels-seven', () => every === '关 最低 低 中* 高 极高 最高'], ['set-levels-seven-room', () => all('.conn-more .depth-names span').every((one, at, row) => one.getBoundingClientRect().height < 20 && (at === 0 || one.getBoundingClientRect().left >= row[at - 1]!.getBoundingClientRect().right))]]);
    const unheard = await levelsIn('unheard-of');
    const unheardSaid = under();
    const unheardOwn = document.querySelector('.conn-more .depth-follow')?.getAttribute('aria-pressed') === 'true';
    const tuned = await levelsIn('[k]large-2026-1214-tuned');
    await step('set-levels-like', [['set-levels-tuned', () => tuned === '关 低 中* 高 极高 最高' && under().includes('按「large-2026」的强度提供')], ['set-levels-unheard', () => unheard === '关 低 中 高' && unheardOwn && unheardSaid.includes('由服务决定是否接受')]]);
    for (const name of ['tuned', 'unheard', 'every']) await changeConnections({ remove: name });
    await until(() => !present('[data-connection="every"]'), 4000);
    press('Escape');
    await until(() => !present('.is-settings'), 3000);
    // In a session of its own: the choices are its input's.
    await actions.newSession(bridge.selftestProject);
    const its = getState().active;
    const usual = getState().settings?.default ?? '';
    // Choosing a model closes its menu.
    const reopened = async (): Promise<void> => {
      await until(() => !present('.pop.model'), 2000);
      click('.capsule .pick.model');
      await until(() => present('.pop.model'), 3000);
      await pause(400);
    };
    await actions.choose('model', nameOf('large-2026'), its);
    await actions.choose('thinking', 'max', its);
    click('.capsule .pick.model');
    await until(() => present('.pop.model .depth-field[role="slider"]'), 3000);
    await pause(500);
    const levelsBack = await comesBack('.pop.model .depth-field canvas');
    await step('menu-levels', [['menu-levels-back', () => levelsBack], ['menu-levels-six', () => all('.pop.model .depth-names span').length === 6 && text('.pop.model .depth-names .on') === '最高'], ['menu-levels-pill', () => text('.capsule .pick.model').includes('最高')], ['menu-one-name', () => nameOf('large-2026') !== 'large-2026' && [text('.capsule .pick.model .name'), text('.pop.model [aria-checked="true"] .t > span')].every((one) => one === nameOf('large-2026'))], ['menu-levels-under', () => {
      const [edge, field, name] = ['.depth-edge', '.depth-field', '.depth-names .on'].map((one) => document.querySelector(`.pop.model ${one}`)) as [Element, Element, Element];
      const box = name.getBoundingClientRect();
      return Math.abs(new DOMMatrix(getComputedStyle(edge).transform).e + field.getBoundingClientRect().left - (box.left + box.width / 2)) < 1;
    }], ['menu-levels-room', () => all('.pop.model .depth-names span').every((one, at, row) => one.getBoundingClientRect().height < 20 && (at === 0 || one.getBoundingClientRect().left - row[at - 1]!.getBoundingClientRect().right >= 4))]]);
    await actions.choose('thinking', 'medium', its);
    await actions.choose('model', nameOf('medium-2026'), its);
    await reopened();
    await step('menu-levels-near', [['menu-levels-said', () => text('.pop.model .pop-note').includes('最接近的「高」') && text('.pop.model .depth-names .on') === '高']]);
    await actions.choose('model', nameOf('small-2026'), its);
    await reopened();
    await step('menu-levels-none', [['menu-levels-gone', () => !present('.pop.model .depth-field[role="slider"]') && !text('.capsule .pick.model').includes('思考')]]);
    await actions.choose('thinking', null, its);
    await actions.choose('model', usual, its);
    actions.setPop(undefined);
    // The default taken away with others left: said in the input, and sending opens the choice; nothing is lost of what is typed.
    await changeConnections({ remove: usual });
    await until(() => text('.capsule .pick.model') !== '' && getState().settings?.models[usual] === undefined, 3000);
    setField('.capsule textarea', '看一下这个项目');
    await pause(100);
    click('.capsule .round.go');
    await until(() => present('.pop.model'), 3000);
    await step('model-gone', [['model-gone-said', () => getState().settings?.default === '' && text('.pop.model').includes('已移除')], ['model-gone-asked', () => present('.pop.model') && !running() && getState().active === its], ['model-gone-kept', () => $<HTMLTextAreaElement>('.capsule textarea')?.value === '看一下这个项目']]);
    setField('.capsule textarea', '');
    actions.setPop(undefined);
    await changeConnections({ restore: usual });
    actions.close(its);
    actions.activate(BENCH);
    openSettings('models');
    await until(() => present('.conn'), 3000);
    await addModel();
    // Where the keys of a well-known service are given out.
    await until(() => present('[data-service="first"]'), 6000);
    click('[data-service="first"]');
    await until(() => present('input[name="key"]'), 3000);
    await step('set-key-page', [['set-key-page-there', () => present('.set-aside [data-page^="https://"]')]]);
    click('.page-name [data-act="back"]');
    await until(() => present('[data-way="here"]'), 3000);

    // The sponsor: said to be one, its address filled in, its models listed once there is a key.
    await until(() => present('.sponsor img'), 3000);
    $('.sponsor')?.scrollIntoView({ block: 'center' });
    await step('set-sponsor', [['set-sponsor-said', () => text('.sponsor .tag') === '赞助商'], ['set-sponsor-drawn', () => ($('.sponsor img') as HTMLImageElement | null)?.naturalWidth === 288]]);
    click('[data-way="sponsor"]');
    await until(() => present('.connect input[name="key"]'), 3000);
    await step('set-sponsor-form', [['set-sponsor-filled', () => ($('.connect form .set-field input') as HTMLInputElement | null)?.value === 'https://todapi.work/v1'], ['set-sponsor-focus', () => document.activeElement?.matches('input[name="key"]') === true], ['set-sponsor-key-page', () => present('[data-page="https://todapi.work/keys"]')]]);
    setField('.connect input[name="key"]', 'sk-made-up-0001');
    await until(() => present('.model-list'), 6000);
    await step('set-sponsor-listed', [['set-sponsor-models', () => all('.model-list [role="checkbox"]').length === 4]]);
    click('.page-name [data-act="back"]');
    await until(() => present('[data-way="here"]'), 3000);

    // One on this computer, one at an address of its own; another for the background.
    click('[data-way="here"]');
    await until(() => present('.model-list'), 6000);
    await step('set-here', [['set-here-found', () => all('.model-list [role="checkbox"]').length === 2]]);
    say('测试并接入');
    // Its row comes a moment before its form goes; the next one is asked for after that.
    await until(() => all('.conn').length === 4 && !present('.connect'), 6000);
    // An address typed where a service is looked for, and Enter; without one, a line of its own.
    await addModel();
    await until(() => present('[data-way="address"]'), 3000);
    click('[data-way="address"]');
    await until(() => present('.connect form'), 3000);
    const empty = $<HTMLInputElement>('.connect form .set-field input')?.value === '' && document.activeElement?.matches('.connect form .set-field input') === true;
    press('Escape');
    await until(() => present('.services input'), 3000);
    setField('.services input', 'gateway.example.com/v1');
    await until(() => text('[data-way="address"]').includes('https://gateway.example.com/v1'), 2000);
    key('.services input', 'Enter');
    await until(() => present('.connect form'), 3000);
    if (!empty || $<HTMLInputElement>('.connect form .set-field input')?.value !== 'https://gateway.example.com/v1' || document.activeElement?.matches('input[name="key"]') !== true) failed('set-address', 'set-address-pasted');
    say('读取列表');
    await until(() => present('.model-list'), 6000);
    $('.connect')?.scrollIntoView({ block: 'start' });
    await step('set-address', [['set-address-listed', () => all('.model-list [role="checkbox"]').length >= 5]]);
    click('.model-list button');
    await pause(100);
    say('测试并接入');
    await until(() => all('.conn').length === 5, 6000);
    await pause(1700);
    click('[data-word="background"]');
    await until(() => present('.choices'), 2000);
    await step('set-choice', [['set-choice-open', () => all('.choices [role="option"]').length === 6], ['set-choice-says', () => /新会话用 .+，思考强度.+；后台工作用 .*同一个模型.*；模型无法使用时.*不更换.*。/.test(text('.sentence-says'))]]);
    all('.choices [role="option"]')[2]?.click();
    await until(() => getState().settings?.background !== undefined, 3000);
    const names = Object.keys(getState().settings?.models ?? {});
    const cloud = names.find((name) => getState().settings!.models[name]!.hasKey) ?? '';
    // A key the service no longer takes: said once, for all that go by it, and one press from the field for another.
    const keyField = '.service-of input[type="password"]';
    say('更换密钥');
    await until(() => document.activeElement?.matches(keyField) === true, 2000);
    setField(keyField, 'sk-bad-0000');
    await pause(100);
    say('更换');
    await until(() => present('.service-stands .dot.bad'), 6000);
    await step('set-row-bad', [['set-row-bad-said', () => all('.dot.bad').length === 1 && text('.service-stands .is-bad').includes('密钥无效')], ['set-aligned', () => aligned('.is-settings')]]);
    say('更换密钥');
    await pause(150);
    if (document.activeElement?.matches(keyField) !== true) failed('set-row-bad', 'set-row-bad-key');
    setField(keyField, 'sk-selftest-0123456789');
    await pause(100);
    key(keyField, 'Enter');
    await until(() => present('.service-stands .dot.ok') && !present('.dot.bad, .dot.running') && !present(keyField), 6000);
    const [, ...others] = [cloud, ...(getState().settings?.models[cloud]?.keyWith ?? [])];
    await step('set-key-shared', [['set-key-shared', () => others.length === 2 && others.every((name) => getState().settings?.models[name]?.keyMask === 'sk-····6789') && all('.service-stands').some((one) => one.textContent?.includes('sk-····6789') === true)]]);
    click(`[data-connection="${cloud}"] .conn-line`);
    say('更换密钥');
    await until(() => present('.conn-more') && present(keyField), 2000);
    // One field is kept as another is being written in: what is typed there, and the keys, stay.
    const windowWas = getState().settings?.models[cloud]?.window;
    const sizeField = '.conn-more input[inputmode="numeric"]';
    const enterSize = async (words: string, size: number | undefined): Promise<void> => {
      $(sizeField)?.focus();
      setField(sizeField, words);
      await pause(50);
      $(sizeField)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await until(() => getState().settings?.models[cloud]?.window === size, 3000);
      await pause(150);
    };
    setField(keyField, 'sk-half');
    await enterSize('123k', 123_000);
    await step('set-key-kept', [['set-key-typed', () => $<HTMLInputElement>(keyField)?.value === 'sk-half'], ['set-size-focus', () => document.activeElement === $(sizeField)]]);
    // Another model of the same key put before it: the block is the one it was, with what is typed in it, and the keys stay on the button.
    const order = (): string[] => Object.keys(getState().settings?.models ?? {});
    const second = others[0] ?? '';
    click(`[data-connection="${second}"] .conn-line`);
    await until(() => present(`[data-connection="${second}"] .conn-order`), 2000);
    const up = `[data-connection="${second}"] .conn-order [aria-label="上移"]`;
    for (let n = 0; n < 8 && order().indexOf(second) > order().indexOf(cloud); n += 1) {
      const at = order().indexOf(second);
      $(up)?.focus();
      click(up);
      await until(() => order().indexOf(second) < at, 3000);
      await pause(50);
    }
    await step('set-moved', [['set-moved-typed', () => order().indexOf(second) < order().indexOf(cloud) && $<HTMLInputElement>(keyField)?.value === 'sk-half'], ['set-moved-focus', () => document.activeElement?.matches(`[data-connection="${second}"] .conn-order button`) === true]]);
    await changeConnections({ order: names });
    click(`[data-connection="${cloud}"] .conn-line`);
    await until(() => present(`[data-connection="${cloud}"] .conn-more`), 2000);
    // Out of the field first, not out of the window.
    key(keyField, 'Escape');
    await until(() => !present(keyField), 2000);
    if (!present('.is-settings') || document.activeElement?.matches('[data-act="edit-key"]') !== true) failed('set-key-kept', 'set-key-left');
    await enterSize(windowWas === undefined ? '' : String(windowWas), windowWas);
    // Another address while the one before it is still being tried: its late answer says nothing of this one.
    const house = names.find((name) => getState().settings!.models[name]!.baseUrl?.includes('gateway.example.com') === true) ?? '';
    const addressField = `[data-connection="${house}"] .conn-more input[spellcheck="false"]`;
    click(`[data-connection="${house}"] .conn-line`);
    await until(() => present(addressField), 2000);
    const enterAddress = async (to: string): Promise<void> => {
      setField(addressField, to);
      await pause(50);
      key(addressField, 'Enter');
      await until(() => getState().settings?.models[house]?.baseUrl === to, 3000);
    };
    const stood = (): string => $(`[data-connection="${house}"]`)?.closest('.service-of')?.querySelector('.service-stands')?.textContent ?? '';
    await enterAddress('https://slow.nowhere.example.com/v1');
    await until(() => stood().includes('正在测试'), 2000);
    await enterAddress('https://gateway.example.com/v1');
    await until(() => stood().includes('连接正常'), 4000);
    const answered = stood();
    await pause(2600);
    const middle = (one: string): number => {
      const { top, height } = $(`[data-connection="${house}"] .conn-more ${one}`)?.getBoundingClientRect() ?? { top: Number.NaN, height: 0 };
      return top + height / 2;
    };
    await step('set-late', [['set-late-line', () => Math.abs(middle('.depth-follow') - middle('.set-field:has(.depth-follow) > .set-label')) < 0.6], ['set-late-kept', () => answered.includes('连接正常') && stood() === answered && !present('.dot.bad')]]);
    // Not to be read as a number, where none was set: said, not passed over.
    const houseSize = `[data-connection="${house}"] .conn-more input[inputmode="numeric"]`;
    const unset = getState().settings?.models[house]?.window === undefined;
    setField(houseSize, 'abc');
    await pause(50);
    key(houseSize, 'Enter');
    await until(() => text(`[data-connection="${house}"] .conn-more`).includes('填写 token 数'), 1500);
    await step('set-size-wrong', [['set-size-said', () => unset && text(`[data-connection="${house}"] .conn-more`).includes('填写 token 数')], ['set-size-level', () => new Set(all(`[data-connection="${house}"] .conn-two input`).map((one) => one.getBoundingClientRect().top)).size === 1]]);
    setField(houseSize, '');

    // The page left before a service has answered: kept or not, nobody is led back, and what came of it is said.
    goTo('connect');
    await byHand('https://slow.example.com/v1', 'late-model');
    say('测试并接入');
    await pause(200);
    goTo('look');
    const stored = await until(() => getState().settings?.models['late-model'] !== undefined, 6000);
    await pause(300);
    await step('set-left', [['set-left-kept', () => stored && present('[data-row="theme"]') && !present('.conns')], ['set-left-said', () => text('.notices').includes('已接入 late-model')]]);
    say('查看模型', '.notices');
    if (!(await until(() => present('.panel [data-connection="late-model"]'), 3000))) failed('set-left', 'set-left-shown');
    await changeConnections({ remove: 'late-model' });
    goTo('connect');
    await byHand('https://slow.nowhere.example.com/v1', 'late-model');
    say('测试并接入');
    await pause(200);
    goTo('look');
    await until(() => present('.notices [role="alert"]'), 6000);
    await step('set-left-failed', [['set-left-not-kept', () => present('[data-row="theme"]') && getState().settings?.models['late-model'] === undefined && text('.notices [role="alert"]').includes('未能接入 late-model')]]);
    click('.notices [role="alert"] [aria-label="关闭"]');
    goTo('models');
    await until(() => present('.conns'), 3000);
    // Its place among the others, then another for new sessions.
    const was = getState().settings?.default ?? '';
    const next = names.find((name) => name !== was && name !== getState().settings?.background) ?? '';
    if (present(`[data-connection="${next}"] [aria-expanded="false"]`)) click(`[data-connection="${next}"] .conn-line`);
    await until(() => present(`[data-connection="${next}"] .conn-more`), 2000);
    const place = Object.keys(getState().settings?.models ?? {}).indexOf(next);
    click(`.conn-order [aria-label="${place === 0 ? '下移' : '上移'}"]`);
    if (!(await until(() => Object.keys(getState().settings?.models ?? {}).indexOf(next) === (place === 0 ? 1 : place - 1), 3000))) failed('set-key-kept', 'set-order');
    say('用于新会话');
    await until(() => getState().settings?.default !== was, 3000);
    await inTheme('light');
    await step('set-light', [['set-background-kept', () => text('.conns').includes('后台')], ['set-default-moved', () => getState().settings?.default !== was && all('.conn-uses').filter((one) => one.textContent?.includes('新会话') === true).length === 1 && text(`[data-connection="${next}"] .conn-uses`).includes('新会话')], ['set-key-gone', () => all('.service-stands').some((one) => one.textContent?.includes('sk-····6789') === true) && !document.body.innerHTML.includes('0123456789')]]);
    // The four of them by a search, each with its control beside its name.
    lookFor();
    const given = (...ids: readonly string[]): boolean => ids.every((id) => present(`.set-hits ${row(id)} .set-control :is(button, [role="slider"])`));
    setField(SEARCH, '思考强度');
    // A model whose thinking is not to be set says so there.
    const thinking = await until(() => given('usualThinking') || Object.values(FIXED).some(({ note }) => text(`.set-hits ${row('usualThinking')} small`) === note), 2000);
    setField(SEARCH, '模型');
    await until(() => given('fallbackModel'), 2000);
    await step('set-search-models', [['set-search-four', () => thinking && given('defaultModel', 'backgroundModel', 'fallbackModel')]]);
    key(SEARCH, 'Escape');
    await pause(150);
    // The default taken away while there are others: none is chosen for the person; one chosen then has nothing to go back to.
    goTo('models');
    await until(() => present(`[data-connection="${next}"]`), 3000);
    if (!present(`[data-connection="${next}"] .conn-more`)) click(`[data-connection="${next}"] .conn-line`);
    await until(() => present(`[data-connection="${next}"] .conn-more`), 2000);
    [...($(`[data-connection="${next}"]`)?.querySelectorAll<HTMLElement>('button') ?? [])].find((one) => one.textContent === '移除')?.click();
    await until(() => getState().settings?.default === '' && text('[data-word="usual"]') === '未选择', 4000);
    const unchosen = text('[data-word="usual"]') === '未选择';
    click('[data-word="usual"]');
    await until(() => present('.choices [role="option"]'), 2000);
    all('.choices [role="option"]')[0]?.click();
    await until(() => getState().settings?.default !== '', 3000);
    await pause(150);
    await step('set-default-chosen', [['set-default-no-way-back', () => unchosen && getState().settings?.default !== '' && text('[data-word="usual"]') === getState().settings?.default && !present('[data-act="take-back"]') && !present('.sentence-problem')]]);
    all('.set-gone button').find((one) => one.textContent === '撤销')?.click();
    await until(() => getState().settings?.models[next] !== undefined, 4000);
    await changeConnections({ default: next });
    await until(() => getState().settings?.default === next, 3000);
    goTo('look');
    await step('set-light-look');
    await inTheme('dark');

    // The person's own instructions, the file itself: saved when typing rests, never over what another program wrote.
    goTo('memory');
    const sheet = '[data-row="personal"]';
    const head = (): string => text(`${sheet} .personal-head`);
    const written = (): Promise<boolean> => until(() => head().includes('已保存'), 5000);
    const instructions = async (save?: { readonly text: string; readonly was?: string }): Promise<{ readonly text?: string; readonly hash?: string }> => {
      const answer = await actions.ask({ kind: 'own-instructions', ...(save === undefined ? {} : { save }) });
      return ('personal' in answer ? answer.personal.file : undefined) ?? {};
    };
    await until(() => present(`${sheet} textarea`), 3000);
    await step('set-personal', [['set-personal-none', () => head().includes('.agents') && head().includes('尚未创建') && !present(`${sheet} [data-act="show-own"]`)]]);
    setField(`${sheet} textarea`, '回答使用简体中文。\n提交说明使用英文。\n先说结论。');
    await written();
    const begun = await instructions();
    await step('set-personal-saved', [['set-personal-kept', () => begun.text === '回答使用简体中文。\n提交说明使用英文。\n先说结论。\n']]);
    await instructions({ text: '回答使用简体中文。\n提交说明使用英文。\n先说结论，再说依据。', was: begun.hash ?? '' });
    setField(`${sheet} textarea`, '回答使用简体中文，用词中性。\n提交说明使用英文。\n先说结论。');
    await until(() => present(`${sheet} [data-act="both"]`), 5000);
    const theirs = await instructions();
    await step('set-personal-moved', [['set-personal-stands', () => theirs.text === '回答使用简体中文。\n提交说明使用英文。\n先说结论，再说依据。\n'], ['set-personal-ways', () => ['both', 'mine', 'theirs', 'compare'].every((act) => present(`${sheet} [data-act="${act}"]`))]]);
    click(`${sheet} [data-act="both"]`);
    await written();
    const merged = await instructions();
    await step('set-personal-both', [['set-personal-merged', () => merged.text === '回答使用简体中文，用词中性。\n提交说明使用英文。\n先说结论，再说依据。\n' && !present(`${sheet} .fs-clash`)]]);

    // Memory and growth: each switch is the service's own setting, asked again after it is turned.
    const upkeep = (): HTMLElement[] => all('[data-row="keep"] .switch, [data-row="lookBack"] .switch, [data-row="grow"] .switch');
    const stands = async (): Promise<string> => {
      const [notes, growing] = [await actions.ask({ kind: 'memory-settings' }), await actions.ask({ kind: 'growth' })];
      return `${'memorySettings' in notes ? `${String(notes.memorySettings.keep)} ${String(notes.memorySettings.look)}` : '?'} ${'growth' in growing ? growing.growth.drafting.state : '?'}`;
    };
    await until(() => upkeep().length === 3, 3000);
    // Another area may have left one off: all begin on.
    for (const at of [0, 1, 2]) {
      if (upkeep()[at]?.getAttribute('aria-checked') !== 'true') upkeep()[at]?.click();
      await until(() => upkeep()[at]?.getAttribute('aria-checked') === 'true', 3000);
    }
    const wasOn = await stands();
    for (const at of [0, 1, 2]) {
      upkeep()[at]?.click();
      await until(() => upkeep()[at]?.getAttribute('aria-checked') === 'false', 3000);
    }
    const off = await stands();
    $(row('grow'))?.scrollIntoView({ block: 'end' });
    await step('set-growing', [['set-growing-both', () => upkeep().length === 3], ['set-growing-off', () => wasOn === 'true true going' && off === 'false false paused'], ['set-growing-sent', () => ['keep', 'lookBack', 'grow'].every((id) => /^开启后发送给 .+（.+）：/.test(text(`${row(id)} .sent`)))]]);
    for (const at of [0, 1, 2]) {
      upkeep()[at]?.click();
      await until(() => upkeep()[at]?.getAttribute('aria-checked') === 'true', 3000);
    }

    // Rules.
    goTo('permissions');
    await until(() => present('.set-body .segmented'), 3000);
    say('添加规则');
    await pause(100);
    all('.set-form .segmented')[0]?.querySelectorAll<HTMLElement>('[role="radio"]')[1]?.click();
    setField('.set-form input', 'git status && rm -rf .');
    await pause(100);
    say('添加');
    await until(() => present('.set-form .set-field.wrong'), 3000);
    await step('set-rule-refused', [['set-rule-refused-said', () => text('.set-form .set-field.wrong').includes('只能允许单条命令')]]);
    setField('.set-form input', 'git status');
    await pause(100);
    say('添加');
    await until(() => all('.set-rules li').length === 1, 3000);
    say('添加规则');
    await pause(100);
    setField('.set-form input', 'git push --force');
    await pause(100);
    say('添加');
    await until(() => all('.set-rules li').length === 2, 3000);
    $('.sectioned-page')!.scrollTop = 0;
    await step('set-permissions', [['set-rules-two', () => all('.set-rules').length === 2 && text('.set-rules li').includes('git status')]]);
    // Pressed twice in a row, it takes away the one that was pressed.
    const away = all('.set-rules .btn').find((one) => one.textContent === '移除');
    away?.click();
    away?.click();
    await until(() => present('.set-gone'), 3000);
    await pause(300);
    await step('set-rules', [['set-rules-one', () => all('.set-rules li').length === 1 && text('.set-rules li').includes('git push')]]);
    say('撤销');
    await until(() => all('.set-rules li').length === 2, 3000);
    await step('set-rule-undone', [['set-rule-undone', () => all('.set-rules li').length === 2 && text('.set-rules li').includes('git status')]]);

    // This computer, the version and the data, and what comes from the earlier app.
    goTo('computer');
    await until(() => present('.set-facts li'), 5000);
    $('.set-facts')?.scrollIntoView({ block: 'end' });
    await step('set-computer', [['set-computer-facts', () => all('.set-facts li').length === 7 && present('[data-fact="browser"]')]]);
    goTo('keys');
    await pause(300);
    await step('set-keys', [['set-keys-there', () => text('.set-keys kbd').startsWith(bridge.platform === 'darwin' ? '⌘' : 'Ctrl+') && present('.page-name [data-act="back"]')]]);
    click('.page-name [data-act="back"]');
    await until(() => present('[data-act="keys"]'), 3000);
    goTo('data');
    await until(() => /\d/.test(text('.set-total')), 6000);
    unfold('占用明细');
    await until(() => present('.set-room ul') && !text('.set-room').includes('…'), 6000);
    await step('set-about', [['set-about-order', () => text('[data-row="home"] .path') !== '']]);
    say('导出…');
    await until(() => present('[data-row="copy"] .set-stands.ok'), 8000);
    say('清除');
    await until(() => present('[data-row="caches"] .set-stands.ok'), 6000);
    $(row('copy'))?.scrollIntoView({ block: 'end' });
    await step('set-data', [['set-data-sizes', () => /\d (?:KB|MB|B)/.test(text('.set-total'))], ['set-exported', () => text('[data-row="copy"]').includes('sccode-')]]);
    goTo('about');
    await until(() => present('[data-row="report"]'), 3000);
    unfold('查看内容');
    await until(() => present('.set-report') && !text('.set-report').startsWith('…'), 5000);
    $(row('report'))?.scrollIntoView({ block: 'start' });
    await step('set-report', [['set-report-private', () => !text('.set-report').includes(bridge.about.home ?? ' ') && !/\/Users\/|\\Users\\|\/home\//.test(text('.set-report'))], ['set-no-licences', () => $('.set-body, .is-settings')?.textContent?.includes('MIT') !== true]]);
    // What the earlier app was set up with: seen before it comes, each kind by itself, never a key. The settings lead to it.
    goTo('data');
    await until(() => present('[data-row="import"] button'), 3000);
    click('[data-row="import"] button');
    await until(() => present('.is-sessions [data-source="scream-code"]'), 5000);
    click('.is-sessions [data-source="scream-code"]');
    const kind = (name: string): string => `.bring-kind[data-kind="${name}"]`;
    await until(() => ['sessions', 'connections', 'services', 'schedules'].every((one) => present(kind(one))), 8000);
    const had = getState().settings;
    await step('set-setup', [
      ['set-setup-kinds', () => ['connections', 'services', 'schedules'].every((one) => $(`${kind(one)} [role="checkbox"]`)?.getAttribute('aria-checked') === 'true') && text(kind('connections')).includes('2 / 2')],
    ]);
    click(`${kind('connections')} [data-act="one-by-one"]`);
    await until(() => present('.bring-list .imp.cannot'), 3000);
    const listed = text('.bring-list');
    await step('set-setup-list', [
      ['set-setup-why', () => text('.bring-list .imp.cannot').includes('不支持此接口') || text('.bring-list .imp.cannot').includes('配置不完整')],
      ['set-setup-no-key', () => listed.includes('含密钥') && listed.includes('relay.example') && !/sk-selftest|tok-selftest/.test(document.body.innerHTML)],
    ]);
    click('[data-act="chosen"]');
    await until(() => present(kind('sessions')), 3000);
    click(`${kind('sessions')} [data-act="one-by-one"]`);
    await until(() => all('.bring-list [role="checkbox"]').length >= 3, 3000);
    // Of the four, three by hand, one of them from a folder that is gone: none, then those.
    if ($('[data-act="all"]')?.getAttribute('aria-checked') !== 'true') click('[data-act="all"]');
    await pause(100);
    click('[data-act="all"]');
    await pause(100);
    for (const at of [1, 2, 4]) all('.bring-list [role="checkbox"]')[at]?.click();
    await pause(150);
    await step('set-import', [['set-import-some', () => $('[data-act="all"]')?.getAttribute('aria-checked') === 'mixed' && text('.page-foot').includes('3 / 4')]]);
    click('[data-act="chosen"]');
    await until(() => present('[data-act="bring"]'), 3000);
    click('[data-act="bring"]');
    await until(() => present('[data-act="done"]'), 20_000);
    const models = getState().settings?.models ?? {};
    const came = Object.keys(models).filter((name) => had?.models[name] === undefined);
    const brief = await actions.ask({ kind: 'schedules' });
    const arrived = 'schedules' in brief ? brief.schedules.filter((one) => ['工作日早上跑测试', '每周汇总改动'].includes(one.name ?? '')) : [];
    await step('set-setup-done', [
      ['set-setup-there', () => ['sessions', 'connections', 'services', 'schedules'].every((one) => present(`[data-act="view-${one}"]`)) && text('[data-act="view-sessions"] .st') === '2' && all('.bring-lost').length === 1],
      ['set-setup-models', () => came.length === 2 && came.every((name) => models[name]?.hasKey === true) && Object.keys(had?.models ?? {}).every((name) => models[name] !== undefined) && getState().settings?.default === had?.default],
      ['set-setup-masked', () => !/sk-selftest|tok-selftest/.test(JSON.stringify(getState().settings) + document.body.innerHTML)],
      ['set-setup-paused', () => arrived.length === 2 && arrived.every((one) => one.paused !== undefined && one.next === undefined)],
    ]);
    click('.bring-lost [data-act="where"]');
    await until(() => present('[data-act="done"]') && !present('.bring-lost'), 10_000);
    await step('set-import-lost', [['set-import-found', () => text('[data-act="view-sessions"] .st') === '3' && !present('.bring-lost')]]);
    // Gone on with: what came is marked, and is not chosen again.
    click('[data-act="done"]');
    await until(() => present('.is-sessions [data-source="scream-code"]'), 3000);
    click('.is-sessions [data-source="scream-code"]');
    await until(() => present(`${kind('sessions')} [data-act="one-by-one"]`), 3000);
    const again = text(kind('connections'));
    click(`${kind('sessions')} [data-act="one-by-one"]`);
    await until(() => all('.bring-list .dot.ok').length === 3, 5000);
    // Not opened yet: under the day each was had on, not the day it came.
    const came3 = getState().summaries.filter((one) => ['给接口加限流', '排查内存上涨', '迁移到新的构建脚本'].includes(one.title) && one.from !== undefined && 'imported' in one.from);
    await step('set-imported', [
      ['set-imported-two', () => all('.bring-list .dot.ok').length === 3 && again.includes('已存在')],
      ['set-imported-day', () => came3.length === 3 && came3.every((one) => one.from !== undefined && 'at' in one.from && one.updated === one.from.at)],
    ]);
    openSettings();
    await until(() => present('.is-settings'), 3000);
    // As it was before, for the walks that follow.
    for (const name of came) await actions.ask({ kind: 'connections', change: { remove: name } }).then((answer) => 'settings' in answer && setSettings(answer.settings));
    for (const name of ['tracker', 'docs']) await actions.ask({ kind: 'service-remove', name });
    for (const one of arrived) await actions.ask({ kind: 'remove-schedule', schedule: one.id });

    // Other widths, and the other language.
    await bridge.call('settings.size', 1600, 1000);
    goTo('look');
    actions.activate(session);
    setPrefs({ backLight: drawn[0]!.back, backDark: drawn[0]!.back });
    await until(() => wallState.get().shown, 4000);
    await pause(400);
    await step('set-wall-wide', [['set-wall-shown', () => present('.wall.there')], ['set-wall-even', () => (({ backgroundImage, backgroundColor }) => backgroundImage === 'none' && backgroundColor === 'rgba(0, 0, 0, 0)')(getComputedStyle(document.querySelector('.page')!))]]);
    // What floats over it, in a window as wide as most: the small window, the input, then the window docked.
    await bridge.call('settings.size', 1180, 860);
    toggleSmallWindow('files');
    await until(() => present('.panel.is-files .panel-body'), 4000);
    await pause(500);
    // How much of what is behind it a ground covers: the fourth number of its colour, all of it where there is none.
    const paper = (of: string, layer?: string): number => Number(getComputedStyle(document.querySelector(of)!, layer).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1);
    const clear: readonly [string, () => boolean] = ['set-wall-clear', () => present('.wall.there') && paper('.panel') === 0 && paper('.capsule', '::before') < 0.6 && paper('.page-main', '::before') > 0.4 && paper('.page-main', '::before') < 1];
    await step('set-wall-panel', [clear]);
    const tools = (): string => `${String(document.querySelector<HTMLElement>('.tools')?.offsetHeight)} ${getComputedStyle(document.querySelector('.tool')!).flexDirection}`;
    const beside = tools();
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .panel-body'), 4000);
    await pause(500);
    await step('set-wall-docked', [['set-tools-kept', () => tools() === beside]]);
    click('.side-dock [data-act="undock"]');
    await until(() => present('.panel') && !present('.side-dock'), 4000);
    await inTheme('light');
    setPrefs({ backLight: { ...none, kind: 'drawn', id: 'dusk' }, backDark: { ...none, kind: 'drawn', id: 'dusk' } });
    await pause(400);
    await step('set-wall-panel-light', [clear]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await bridge.call('settings.size', 1600, 1000);
    await pause(400);
    await step('set-wall-wide-light', [['set-wall-shown', () => present('.wall.there')]]);
    await inTheme('dark');

    // Every frame while a hand is on a slider, another wallpaper is chosen, or the window's edge is dragged.
    await bridge.call('settings.size', 1180, 860);
    const both = (change: Partial<Backing>): void => {
      const next = { ...getPrefs().backDark, ...change };
      setPrefs({ backLight: next, backDark: next });
    };
    both({ kind: 'drawn', id: 'aurora' });
    await until(() => wallState.get().shown, 4000);
    // With the small window beside the sliders, as while a hand is on them.
    openSettings('look');
    await until(() => present('.mini .mini-wall'), 4000);
    await pause(600);
    await knowFastest();
    const measured: Record<string, Measured> = {};
    for (const [name, change] of [['薄纱', (at: number) => ({ veil: at * 0.7 })], ['通透度', (at: number) => ({ through: 1 - at * 0.6 })], ['虚化', (at: number) => ({ blur: Math.round(at * 24) })], ['饱和度', (at: number) => ({ saturation: Math.round(at * 150) / 100 })]] as const) {
      measured[name] = await moving(70, (at) => both(change(at)));
      both({ ...none, kind: 'drawn', id: 'aurora' });
      await pause(500);
    }
    for (const id of DRAWN) {
      both({ id });
      await pause(320);
    }
    let turn = 0;
    measured['換壁紙'] = await moving(60, (at) => {
      if (Math.floor(at * 6) === turn) return;
      turn = Math.floor(at * 6);
      both({ id: DRAWN[turn % DRAWN.length]! });
    });
    const opened = $('.wall')!.getBoundingClientRect().width;
    const sizing = watched();
    for (let wide = 1180; wide >= 880; wide -= 60) await bridge.call('settings.size', wide, 860);
    measured['縮放窗口'] = sizing();
    await keepNumbers('wallpaper', measured);
    await bridge.call('settings.size', 1180, 860);
    await pause(400);
    await step('set-wall-smooth', [...Object.entries(measured).map(([name, frames]) => limit(`${saidOf(name, frames)}（扣除後不超過 16 毫秒，沒有超過 50 毫秒的停頓）`, saidOf(name, frames), () => smooth(frames))), ['遮罩一直鋪滿窗口', () => opened === innerWidth && $('.wall')!.getBoundingClientRect().width === innerWidth]]);

    setPrefs({ backLight: none, backDark: none });
    actions.activate(BENCH);
    await pause(400);
    click('.is-settings .panel-head [data-act="full"]');
    await pause(500);
    await step('set-full', [['set-full-fits', () => all('.set-control > :is(.segmented, .slider)').every((one) => one.offsetWidth <= 320) && $('.set-body')!.offsetWidth <= 680]]);
    click('.is-settings .panel-head [data-act="full"]');
    await bridge.call('settings.size', 480, 760);
    await pause(400);
    const fits = (within: readonly string[] = ['.sectioned-page', '.sections']): boolean => {
      const wider = within.flatMap((held) => {
        const its = $(held)!;
        if (its.scrollWidth <= its.clientWidth) return [];
        const right = its.getBoundingClientRect().left + its.clientLeft + its.clientWidth;
        return [`${held} ${String(its.scrollWidth)} in ${String(its.clientWidth)}: ${[...its.querySelectorAll<HTMLElement>('*')].filter((one) => one.getBoundingClientRect().right > right + 0.5).map((one) => `${one.tagName.toLowerCase()}.${one.className}`).slice(0, 8).join(', ')}`];
      });
      if (wider.length > 0) console.warn(`wider than its place: ${wider.join('; ')}`);
      return wider.length === 0 && $('.panel.is-settings')!.getBoundingClientRect().right <= innerWidth;
    };
    await step('set-narrow', [['set-aligned', () => aligned('.is-settings')], ['set-narrow-fits', () => fits()], ['set-nothing-through', () => all('.chat, .overview').every((one) => getComputedStyle(one).visibility === 'hidden')]]);
    goTo('models');
    await until(() => present('.conn'), 3000);
    click('.conn-line');
    await until(() => present('.conn-more'), 2000);
    await pause(300);
    await step('set-narrow-models', [['set-narrow-fits', () => fits()], ['set-aligned', () => aligned('.is-settings')]]);
    goTo('connect');
    await until(() => present('.service-group .service'), 6000);
    await step('set-narrow-connect', [['set-narrow-fits', () => fits()], ['set-search-even', () => Math.abs($('.services > .set-search')!.getBoundingClientRect().left - $('.page-name h3')!.getBoundingClientRect().left) <= 1], ['set-aligned', () => aligned('.is-settings')]]);
    // More sections than the row is wide: the one in front is in sight.
    setPrefs({ language: 'en' });
    goTo('about');
    await pause(300);
    await step('set-narrow-english', [['set-narrow-fits', () => fits(['.sectioned-page'])], ['set-narrow-tab', () => {
      const [row, tab] = ['.sections', '.sections [aria-selected="true"]'].map((one) => $(one)!.getBoundingClientRect()) as [DOMRect, DOMRect];
      return tab.left >= row.left && tab.right <= row.right;
    }]]);
    await bridge.call('settings.size', 1000, 860);
    goTo('look');
    await step('set-english', [['set-english-fits', () => fits() && text('.sections').includes('Appearance')], ['set-aligned', () => aligned('.is-settings')]]);
    goTo('models');
    await until(() => present('.conn'), 3000);
    await step('set-english-models', [['set-english-fits', fits], ['set-aligned', () => aligned('.is-settings')]]);
    goTo('connect');
    await until(() => present('.service-group .service'), 6000);
    await step('set-english-connect', [['set-english-fits', fits], ['set-aligned', () => aligned('.is-settings')]]);
    goTo('about');
    await pause(300);
    await step('set-english-about', [['set-english-fits', fits]]);
    setPrefs({ language: 'zh', theme: before.theme });
    goTo('look');
    press('Escape');
    await until(() => !present('.is-settings'), 3000);

    // A session begun now is told the person's own instructions and its project's: its usage names both files, and leads back to the first.
    await actions.newSession(bridge.selftestProject.replace(/[^\\/]+$/, 'beside/api'));
    await actions.send('side: check');
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 60_000);
    toggleSmallWindow('budget');
    await until(() => all(`${row('instructed')} button`).length === 2, 5000);
    $(row('instructed'))?.scrollIntoView({ block: 'center' });
    await step('set-personal-read', [['set-personal-listed', () => /[\\/]\.agents[\\/]AGENTS\.md AGENTS\.md$/.test(all(`${row('instructed')} button`).map((one) => one.textContent).join(' '))]]);
    click(`${row('instructed')} button`);
    await until(() => present(`.is-settings ${sheet} textarea`), 5000);
    setField(`${sheet} textarea`, '');
    await written();
    const emptied = await instructions();
    await step('set-personal-emptied', [['set-personal-empty', () => emptied.text === '' && !head().includes('尚未创建')]]);
    // Into a file whose last line has no end, as it is typed: a line is begun, typing rests and is saved, and goes on in that line.
    const field = (): HTMLTextAreaElement => $<HTMLTextAreaElement>(`${sheet} textarea`)!;
    const put = async (words: string): Promise<void> => {
      document.execCommand('insertText', false, words);
      await pause(100);
      await written();
    };
    field().focus();
    await put('先说结论。');
    const open = (await instructions()).text;
    await put('\n');
    await pause(200);
    const [rested, caret] = [field().value, field().selectionStart];
    await put('再说依据。');
    const went = await instructions();
    await step('set-personal-line', [['set-personal-begun', () => open === '先说结论。' && rested === '先说结论。\n' && caret === rested.length], ['set-personal-went', () => field().value === '先说结论。\n再说依据。' && went.text === '先说结论。\n再说依据。\n']]);
    await instructions({ text: '', was: went.hash ?? '' });
    press('Escape');
    await until(() => !present('.is-settings'), 3000);
    actions.activate(session);
    // Other areas after this one ask for approval of the same commands.
    const kept = await actions.ask({ kind: 'rules' });
    for (const _ of 'rules' in kept ? kept.rules : []) await actions.ask({ kind: 'rules', remove: 0 });
    await pause(200);
  },
};
