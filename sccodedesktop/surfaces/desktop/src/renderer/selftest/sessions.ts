/** The self-test's part of one area: the workbench, the sessions and what is looked for, projects, schedules, usage (`selftest-seed/sessions.mjs`). */

import { bench, refreshReport } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { openers } from '../openers.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { getPrefs, NO_BACKING, setPrefs } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState, setSettings } from '../store.ts';
import { openTasks } from '../taskview.ts';
import { goTo, leave, openSessions } from '../sessionsview.ts';
import { folderName } from '../workbench.tsx';
import { aligned } from './aligned.ts';
import { pause, present, running, setField, sizeTo, slashed, until, type AreaWalk } from './kit.ts';
import { fits, plain, seen } from './sight.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((one) => one.textContent ?? '').join('\n');

/** Words that begin no column of the workbench: the unit after its number, the daily average, which stands over its mark, and a time, which ends where its column does. */
const PLACED = ['“token”', '“日均 ', '“Daily average ', '“Yesterday ', '“昨天 '];

export const walk: AreaWalk = {
  titles: {
    'sessions-alongside': '輸入框上方：同一項目裡另一個會話正在運行',
    'alongside-said': '說出它的標題',
    'alongside-file': '兩邊都改過的文件寫出來',
    'alongside-opens': '點它過去；到了那邊，不再說它自己',
    'sessions-open-link': '回答裡的文件名，右鍵：在哪裡打開',
    'open-link-ways': '先是「文件」窗口，再是編輯器、系統、終端、文件夾、路徑',
    'open-link-command': '按著命令鍵點：在編輯器裡打開，帶行號，路徑是單獨一個參數',
    'sessions-open-step': '步驟裡的文件：展開後有打開的按鈕',
    'open-step': '按鈕寫著用哪個編輯器打開，行裡的名字右鍵有同樣的菜單',
    'open-step-stays': '從菜單裡選了一個，那一行仍然展開著',
    'sessions-open-file': '文件窗口：換一個編輯器打開',
    'open-file-remembered': '選過的那個下次直接用，按鈕上換成它的名字',
    'open-file-refused': '項目外的、沒有的文件，和不認得的編輯器，都不打開',
    'sessions-open-change': '改動窗口：在編輯器裡打開',
    'open-change-line': '帶著正在看的那一處的行號',
    'sessions-bench': '工作台：等人的、在做的各一張卡，下面是項目、今天、最近結束的', 'bench-stands': '項目名字旁邊是它最急的一個狀態', 'bench-in-line': '沒有差一點點沒對上的', 'sessions-bench-wide': '寬窗口：項目、今天、結束的和接下來的，各一欄', 'bench-three': '三欄，頂上對齊，之間有空', 'sessions-bench-wide-en': '寬窗口，淺色，英文', 'sessions-bench-en': '1000 寬，淺色，英文',
    'bench-waiting': '等人的幾件都在：批准、沒獲准的、受阻的目標',
    'bench-doing': '在做的說出待辦幾分之幾、正在做哪一步',
    'bench-ended': '最近結束：失敗的原因、錯過的，最多五行', 'bench-projects': '每個項目一行，只展開一個，最多四個會話',
    'sessions-bench-project': '展開另一個項目', 'bench-one-open': '同時只展開一個',
    'bench-seen': '在前面做完、看著它結束的會話不算離開期間的',
    'bench-next': '接下來的定時任務，最近的在前',
    'bench-once': '同一個會話不在兩組裡', 'bench-count': '按鈕欄上的數和待處理的一樣多',
    'sessions-bench-end': '矮窗口：滾到底',
    'bench-end': '最後一行下面還有空，沒有被遮住',
    'sessions-bench-read': '全部標為已讀',
    'bench-read': '錯過的收起，沒獲准的仍在待處理',
    'sessions-bench-held': '指著的時候列表不動，做完的留在原處',
    'bench-held': '完成的那一張還在原來的位置',
    'sessions-at-turn': '從工作台打開：停在那一輪',
    'at-turn': '會話停在沒獲准的那一輪，那一行亮一下',
    'at-turn-settled': '去看過之後，它不再是待處理',
    'sessions-tabs': '開著二十幾個標籤',
    'tabs-over': '放不下的在兩端之外，那一端淡出',
    'tabs-in-sight': '在前面的標籤整個在視野裡',
    'tabs-add': '新會話的按鈕一直在窗口裡',
    'tabs-one-stop': '整排標籤一個 Tab 停點',
    'tabs-told-apart': '同名的標籤旁邊寫項目或開始時間，沒有兩個一樣',
    'sessions-tab-card': '指著一個標籤半秒：全名、項目、狀態',
    'tab-card': '卡片寫著全名、項目的完整路徑和開始時間',
    'tab-card-moves': '移到旁邊的標籤，卡片跟過去',
    'tab-card-gone': '按任意鍵就收起',
    'sessions-tabs-keys': 'Home，再按十二次右方向鍵',
    'tabs-home': 'Home 到第一個',
    'tabs-home-sight': 'Home 之後第一個標籤整個在視野裡',
    'tabs-home-near': '離得遠時先到近處，只滑最後一小段',
    'tabs-home-focus': 'Home 之後焦點在第一個標籤上',
    'tabs-arrows': '方向鍵一個一個切換，焦點留在標籤上',
    'sessions-tabs-wheel': '滾輪：標籤橫著走',
    'tabs-wheel': '滾了滾輪的距離',
    'sessions-tabs-enter': '在標籤上回車',
    'tabs-enter': '焦點到輸入框',
    'sessions-window': '「会话」：⌘K 打開；左邊是分類和項目，右邊按時間，每個會話兩行',
    'window-second': '左欄七個，第二個是「会话」',
    'window-field': '打開時焦點在輸入框',
    'window-places': '左邊：全部、待處理、運行中、未讀、定時，再是項目；當前的一個有標記',
    'window-head': '標題旁邊是「从其他平台导入」和「新建会话」',
    'window-lines': '第二行寫著會話現在怎樣；行尾是時間和項目',
    'window-waits': '行數和左邊的數一樣，每行有點、有等什麼',
    'window-groups': '有置頂、今天、昨天、近 7 天，今天的只寫時刻',
    'window-few': '同屏的分組不多於五個',
    'window-once': '每個會話只出現一次',
    'window-drawn': '只畫看得見的行',
    'sessions-waiting': '待處理：每行寫著等什麼',
    'sessions-row': '指著一行：時間的位置換成歸檔和更多',
    'row-same': '標題和項目名沒有移動，行高不變',
    'sessions-look': '看一眼：清單旁邊是這個會話最後說的，沒有打開它',
    'look-shown': '標題、最後一問一答都在；會話沒有打開，清單和地點還在原處',
    'look-aligned': '沒有差一點點沒對上的',
    'look-pressed': '開著時按另一行：換成那一個，窗口不關',
    'sessions-look-keys': '用鍵：→ 打開，↑↓ 換一個，← 收起',
    'look-moved': '收起後焦點在那一行；→ 再打開，↑ 換成上一個',
    'look-keys': '← 收起，焦點還在清單裡；Esc 先收起，窗口不關',
    'sessions-look-files': '改過文件的一輪：文件和行數',
    'look-files': '文件名和增減行數都在',
    'sessions-look-480': '480 寬：佔清單的位置',
    'look-covers': '有打开会话和收起，焦點在裡面；Esc 回到清單那一行',
    'sessions-look-700': '700 寬：看一眼蓋著清單時，按左邊的分類',
    'look-uncovers': '← 收起、⌘K 到搜索框、按左邊的分類（正在看的那一個也算）都回到清單，並換成那一類',
    'sessions-look-full': '放大：不用按就展開',
    'look-full': '三欄都在；沒有收起，也沒有眼睛鍵',
    'sessions-look-opened': '放大時按一行，再按一次',
    'look-opened': '先換成那一個，再打開它',
    'sessions-look-en': '看一眼，英文',
    'look-fits': '沒有超出窗口',
    'sessions-row-menu': '右鍵：打開的方式；改它自己的；收起和刪除，分三段',
    'row-menu': '八項兩條分隔線，第一項有焦點',
    'sessions-by-project': '一個項目的會話；改名之後；左邊沒有移動',
    'by-project-renamed': '改了名：標籤頁和列表都換',
    'by-project-only': '不再寫項目名，輸入框寫著在這個項目裡找',
    'by-project-archived': '歸檔的都在這裡，數目和左邊一樣',
    'by-project-still': '左邊和輸入框的位置和之前一樣',
    'sessions-archived': '已歸檔',
    'sessions-deleted': '刪一個：不問，直接刪，有「撤銷」；左邊的「已删除」裡有它',
    'deleted-at-once': '沒有確認卡片，列表裡少一個',
    'deleted-said': '說刪了哪個，帶「撤銷」',
    'deleted-place': '「已删除」一個，寫著何時清除，能恢復',
    'sessions-delete-undone': '按「撤銷」',
    'delete-undone': '回到列表',
    'sessions-delete-running': '刪一個正在運行的：問一次，說會停止什麼',
    'running-asked': '說先停止正在執行的這一輪，按鈕寫「停止并删除」',
    'running-focus': '停在「取消」，這時還沒有刪',
    'sessions-deleted-running': '停止並刪除之後：標籤也關了，窗口還在，有「撤銷」',
    'running-gone': '列表和標籤裡都沒有了',
    'sessions-filtered': '只看失敗的：每行都是失敗，左邊沒有移動',
    'filtered-all-bad': '列出來的個數和篩選上的數一樣',
    'filtered-still': '左邊和輸入框的位置和之前一樣',
    'sessions-filter-none': '沒有符合的：一句話，一個按鈕',
    'filter-none': '按鈕回到全部',
    'sessions-search': '輸入之後：同一個位置列出會話、對話內容、筆記等',
    'search-groups': '幾組都有，按固定順序，第一項選中',
    'search-marks': '找的字加粗',
    'search-still': '左邊和輸入框沒有移動',
    'sessions-search-runs': '定時任務跑過多次：搜到也只佔一行',
    'search-runs-one': '「夜间测试」一行，寫著次數',
    'sessions-search-functions': '搜功能：選中直接執行',
    'search-open': '往下選、回車：打開那個會話，窗口關上',
    'search-stands': '再打開，剛才的詞還在；Esc 先清空，再關上，焦點回到原處',
    'search-window': '「任务」小窗也在：它也叫定時任務',
    'sessions-search-done': '執行之後',
    'search-function': '定時變成輸入框裡的標記',
    'sessions-480': '480 寬，淺色：左邊的一欄收成一個選擇器',
    'narrow-fits': '沒有橫向溢出，按鈕都在窗口裡',
    'sessions-400': '400 寬，正在搜索',
    'sessions-wall': '底圖上',
    'sessions-english': '英文',
    'english-fits': '沒有切掉的字，沒有橫向溢出',
    'english-named': '每個按鈕都有英文的名字',
    'sessions-from-project': '從「项目」打開：只列那個項目的',
    'from-project': '右端寫著「仅 …」，按一下回到全部項目',
    'sessions-projects': '項目：當前的在前，其他的按最近使用排，不在的寫明',
    'projects-plain': '每塊有名字，一個主按鈕',
    'projects-now': '當前項目一塊：能做的一直看得見；主按鈕是「打开文件夹」',
    'projects-listed': '五個項目都在，當前的在第一塊',
    'projects-missing': '不在的那個寫著文件夾不存在，能重新選擇',
    'sessions-projects-400': '400 寬，淺色',
    'sessions-projects-en': '英文',
    'projects-in': '沒有超出窗口',
    'sessions-projects-menu': '項目的菜單',
    'projects-ways': '編輯器、終端、複製路徑都在',
    'sessions-projects-open': '項目的一行：一鍵在編輯器裡打開；窄窗口，淺色',
    'projects-in-editor': '打開的是那個項目的文件夾',
    'projects-one-press': '一鍵用的是上次選的編輯器',
    'sessions-title-menu': '標題裡項目名的右鍵菜單',
    'title-ways': '終端和訪達都在',
    'title-terminal': '終端打開的是當前項目的文件夾',
    'projects-pinned': '置頂後在其他項目裡排在最前',
    'projects-removed': '移除後不在列表，會話還在',
    'sessions-tasks': '定時任務：需要處理的在前，然後是已啟用、已停用',
    'tasks-listed': '四個任務；左邊的「目标」寫著有幾個',
    'sessions-goals': '目標：沒做完的，各能暫停或繼續',
    'goals-listed': '每一個都有一個動作',
    'sessions-task': '一個任務：什麼時候、下次、做什麼、最近的運行',
    'task-runs': '運行記錄帶結果、用時、用量',
    'sessions-task-form': '按句子裡的運行時間：在原處選',
    'task-said': '六種頻率都在，寫著下一次',
    'sessions-task-week': '改成每週的兩天，選時區的列表打開',
    'task-week': '讀成每周二、周四；時區能搜索',
    'sessions-task-new': '新建：沒填的地方說出來',
    'task-wrong': '沒寫要做什麼，寫明請填',
    'sessions-task-made': '建好之後就是它的頁面',
    'task-made': '新的任務在，寫著工作日 09:30',
    'sessions-usage-rail': '左側欄的用量：三十格，一天一格，指著一格說那天的',
    'rail-used-days': '三十格，用過的天深淺分檔，今天在最後，下面是今天的數',
    'rail-used-clear': '在「技能」和「設置」之間，兩邊都不碰到',
    'rail-used-tip': '旁邊寫著那天的用量和日期',
    'sessions-usage-low': '矮窗口：只留今天的數',
    'rail-used-low': '格子收起，按鈕都還在',
    'sessions-usage-folded': '點「用量」圖標：格子收起，只留圖標',
    'rail-used-folded': '格子不佔地方，指著圖標說今天的用量',
    'rail-used-stays': '圖標不動，焦點還在它上面',
    'sessions-usage-folded-keys': '收起以後用方向鍵往上',
    'rail-used-passed': '跳過收起的格子，到「技能」',
    'sessions-usage-unfolded': '再點一下：格子回來',
    'rail-used-back': '三十格都在，兩邊都不碰到',
    'sessions-rail-models': '左側欄的「模型」：直接到設置的模型頁', 'rail-models': '在模型頁，只亮「模型」', 'sessions-rail-models-shut': '再按一次關上', 'rail-models-general': '在模型頁按「設置」到通用，只亮「設置」', 'rail-models-back': '來回連點，以最後一下為準', 'rail-models-shut': '關上了，亮回工作台',
    'sessions-usage-rail-open': '從側欄打開用量窗口', 'rail-used-opens': '點它打開用量窗口',
    'sessions-usage': '用量：30 天，一行數，每天的柱子，用在哪裡',
    'usage-days': '三十格，用過的天有柱子，今天是強調色',
    'usage-numbers': '合計、日均、今天和日均比',
    'usage-plain': '每塊有名字，一眼看得完',
    'usage-cut': '特別多的一天截短、寫著數字；別的天最高的過半',
    'sessions-usage-left': '餘額：說得出的服務，一個賬戶一格',
    'usage-left': '兩個賬戶、兩種貨幣各寫各的，同一個賬戶的兩個連接只寫一次，寫著哪一家、幾點',
    'sessions-usage-day': '按下一天：下面換成那天的會話',
    'usage-day': '那天是最深的一根，標題寫著日期、token 和輪數', 'usage-day-went': '會話能打開；後台工作在最後一行；加起來是全部', 'usage-day-figures': '上面的數仍是 30 天的',
    'sessions-usage-day-by': '那天按項目',
    'usage-day-by': '沒有歸到項目的後台工作另一行',
    'sessions-usage-day-back': '再按一次：回到 30 天',
    'usage-day-back': '沒有選中的天，標題是「近 30 天」',
    'sessions-usage-day-keys': '方向鍵走到那一天，回車',
    'usage-day-keys': '和按下它一樣；再按回車，回到 30 天',
    'sessions-usage-by': '用在哪裡：換成按項目',
    'usage-shares': '一次一種；幾個項目，都帶百分比',
    'sessions-usage-made': '按會話；展開構成',
    'usage-sessions': '會話能打開',
    'usage-made': '構成和緩存佔比寫著',
    'sessions-usage-rest': '按「显示前 20 个」',
    'usage-rest': '都列出來，後台工作仍在最後',
    'sessions-usage-to-project': '按一個項目',
    'usage-to-project': '到「會話」窗口的那個項目',
    'sessions-usage-to-session': '按一個會話',
    'usage-to-session': '打開它',
    'sessions-usage-table': '同樣的天數，表格',
    'usage-table': '每個用過的天一行，今天在最上面',
    'usage-table-day': '按一行，和按那根柱子一樣',
    'sessions-usage-400': '400 寬，淺色，表格',
    'sessions-usage-480': '480 寬，淺色',
    'sessions-usage-480-en': '480 寬，英文',
    'usage-in': '沒有超出窗口',
    'usage-line': '沒有差一點點沒對上的',
    'usage-ends': '日期、刻度和數字不越過頁的左右兩條線；每格的字寫得全',
    'sessions-usage-en': '全寬，英文',
    'sessions-usage-day-failed': '那一天讀不到',
    'usage-day-failed': '寫著怎麼了、按什麼，不拿別的天的數頂替；重試後出來',
    'sessions-usage-failed': '讀不到：原來的還在，寫著怎麼了、按什麼',
    'usage-failed': '「重试」；九十天的柱子沒有丟',
    'sessions-usage-none': '這幾天沒有用量',
    'usage-none': '一句話，一個按鈕；沒報用量的請求另寫',
    'sessions-usage-today': '只看今天：沒有每天的柱子，有今天的會話',
    'usage-today': '一塊，按會話',
    'sessions-usage-90': '90 天：指著一天，說出那天的數',
    'usage-point': '方向鍵停在一天上，提示寫著 token 和輪數',
    'sessions-namesakes': '四個項目兩個名字，所在的文件夾不同',
    'sessions-namesakes-480': '同名的項目，480 寬，英文',
    'sessions-namesakes-380': '同名的項目，380 寬，英文',
    'sessions-namesakes-chosen': '380 寬：四個都選過一次',
    'sessions-namesakes-new': '同名的項目，新會話的頁',
    'namesakes-column': '左欄四行看到的字各不相同，名字也看得到',
    'namesakes-rows': '每行的項目名看到的字各不相同，名字也看得到',
    'namesakes-whole': '指著時是完整的路徑',
    'namesakes-chosen': '範圍按鈕上看到的字各不相同，名字也看得到',
    'window-in-line': '沒有差一點點沒對上的',
    'sessions-project-menu': '名字很長的項目：標題欄的菜單',
    'project-menu-whole': '沒有一行伸出菜單；名字讓位，後面的「新建会话」還在',
    'project-menu-note': '右邊的字（分支名）很長時用省略號，左邊的名字還在',
  },
  async run({ step }) {
    // One that ends in front of the person: of a time away that takes it in, it is nothing new. Its turn makes this file,
    // whatever the walks before left of it.
    await bridge.call('changes.test-remove', bridge.selftestProject, 'docs/build.md');
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const watched = getState().active;
    await actions.choose('mode', 'trust');
    await actions.send('note the build: 记录构建步骤');
    await until(() => getState().summaries.find((one) => one.id === watched)?.last?.state === 'done', 12_000);
    await opening(step);
    // One at work with a list, one held on a key; then the workbench, as it is found in the morning. The first has twelve
    // seconds to go, so nothing comes between that does not need it.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    await actions.choose('mode', 'trust');
    await actions.send('build it slowly: 把构建改为增量');
    await until(running, 5000);
    const slow = getState().active;
    await actions.newSession(bridge.selftestProject);
    await actions.send('publish it: 发布 0.4.0');
    await until(() => getState().questions.length > 0, 8000);
    // Over the input: another at work in this project; back in the one that changed the same file, that file.
    const other = (): HTMLElement | null => document.querySelector('.alongside');
    const said = await until(() => other()?.dataset['session'] === slow && /正在此项目中运行/.test(other()?.textContent ?? ''), 5000);
    await actions.open(watched);
    await until(() => /build\.md/.test(words('.alongside')), 8000);
    await pause(250);
    await step('sessions-alongside', [
      ['alongside-said', () => said],
      ['alongside-file', () => /^「[^」]+」正在此项目中运行，两个会话都修改过 docs\/build\.md$/.test(words('.alongside'))],
    ]);
    other()?.click();
    const went = await until(() => getState().active === slow, 3000);
    await pause(100);
    const own = other()?.dataset['session'] !== slow;
    await refreshReport(new Date(Date.now() - 14 * 3_600_000).toISOString());
    actions.activate(BENCH);
    closeSmallWindow();
    const works = `.st-card[data-node="${slow}"]`;
    await until(() => present('[data-sec="ended"]') && present(`${works} .dot.running`), 8000);
    await until(() => /1\/4/.test(words(works)) && /sleep 12/.test(words(works)), 5000);
    await step('sessions-bench', [
      ['alongside-opens', () => went && own],
      // Other areas may have left some of their own here: these are looked for by what they are.
      ['bench-waiting', () => waits('发布 0.4.0') && waits('同步文档') && waits('把所有构建告警清掉')],
      ['bench-doing', () => /1\/4/.test(words(works)) && /sleep 12/.test(words(works))],
      ['bench-ended', () => present('[data-sec="ended"] .dot.missed') && /403/.test(words('[data-sec="ended"]')) && all('[data-sec="ended"] li').length <= 5],
      ['bench-projects', () => all('.b-proj').length >= 2 && all('.b-in').length === 1 && all('.b-in > li[data-of]').length <= 4],
      ['bench-seen', () => getState().summaries.some((one) => one.id === watched && one.last?.state === 'done') && !bench.get().report.some((one) => one.id === watched)],
      ['bench-next', () => soonest().length >= 3 && all('[data-sec="next"] li .grow > span:first-child').map((one) => one.textContent).join('\n') === soonest().join('\n') && soonest().includes('夜间测试')],
      ['bench-once', () => ((of) => of('ended').length > 0 && ((once) => new Set(once).size === once.length)([...all('.st-card[data-node]').map((one) => one.dataset['node']!), ...of('ended'), ...of('projects')]))((sec: string) => all(`[data-sec="${sec}"] li[data-of]`).map((one) => one.dataset['of']!))],
      ['bench-count', () => words('.rail-btn.home .count') === String(all('.st-card[data-state="waiting"]').length)],
      ['bench-stands', () => document.querySelector(`.b-proj:has(li[data-of="${watched}"]) .b-name .dot, .b-proj .b-name .dot.waiting`) !== null],
      ['bench-in-line', () => aligned('.bench', PLACED)],
    ]);
    // Wide: what is to be done, the projects, and what was and comes, each in a column of its own.
    const size = [window.innerWidth, window.innerHeight] as const;
    const tops = (): readonly DOMRect[] => ['projects', 'today', 'ended'].flatMap((name) => all(`.bench [data-sec="${name}"]`)).map((one) => one.getBoundingClientRect());
    const across = (): boolean => tops().length === 3 && new Set(tops().map((one) => one.top)).size === 1 && tops().every((one, n) => n === 0 || one.left >= tops()[n - 1]!.right + 24);
    await sizeTo(1440, 900);
    await step('sessions-bench-wide', [['bench-three', across], ['bench-in-line', () => aligned('.bench', PLACED)]]);
    setPrefs({ theme: 'light', language: 'en' });
    await step('sessions-bench-wide-en', [['bench-three', across], ['bench-in-line', () => aligned('.bench', PLACED)]]);
    await sizeTo(...size);
    await step('sessions-bench-en', [['bench-in-line', () => aligned('.bench', PLACED)]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    // Every word is drawn anew.
    await pause(300);
    // Another project opened takes the place of the first; pressed again, none is open.
    const names = all('.b-name');
    names[1]?.click();
    await pause(300);
    const swapped = names[0]?.getAttribute('aria-expanded') === 'false' && names[1]?.getAttribute('aria-expanded') === 'true' && all('.b-in').length === 1;
    await step('sessions-bench-project', [['bench-one-open', () => swapped]]);
    names[0]?.click();
    // However long it is, its end is in the page, with room under it: at this size, and in a low window.
    const was = [window.innerWidth, window.innerHeight] as const;
    const page = (): HTMLElement | null => document.querySelector('.overview');
    const clear = (): boolean => {
      const last = Math.max(...all('.bench .sec').map((one) => one.getBoundingClientRect().bottom));
      return last <= (document.querySelector('.page')?.getBoundingClientRect().bottom ?? 0) - 24;
    };
    await sizeTo(760, 560);
    page()?.scrollTo({ top: 1e6, behavior: 'instant' });
    await step('sessions-bench-end', [['bench-end', () => (page()?.scrollTop ?? 0) > 0 && clear()]]);
    await sizeTo(...was);
    page()?.scrollTo({ top: 0, behavior: 'instant' });
    // Read is not decided: what was refused still waits.
    const { report, missed } = bench.get();
    click('[data-act="away-read"]');
    await until(() => !present('[data-act="away-read"]'), 3000);
    await step('sessions-bench-read', [['bench-read', () => !present('[data-act="away-read"]') && !present('[data-sec="ended"] .dot.missed') && waits('同步文档')]]);
    bench.set({ report, missed });
    const stood = (): string => all('.st-nodes > .st-card').map((one) => one.dataset['node']).join();
    const places = stood();
    await until(() => present(`${works}[data-slim]`), 25_000);
    await step('sessions-bench-held', [['bench-held', () => stood() === places && present(`${works}[data-slim]`)]]);
    const waiting = (): HTMLElement | undefined => all('.st-card[data-state="waiting"]').find((one) => one.textContent?.includes('同步文档'));
    if (waiting()?.dataset['open'] === undefined) waiting()?.querySelector<HTMLElement>('.st-name')?.click();
    await until(() => waiting()?.querySelector('[data-act="open"]') != null, 2000);
    waiting()?.querySelector<HTMLElement>('[data-act="open"]')?.click();
    const there = await until(() => present('.msg[data-turn].arrived'), 5000);
    await pause(200);
    await step('sessions-at-turn', [['at-turn', () => there], ['at-turn-settled', () => !bench.get().owed.some((one) => one.session === getState().active)]]);
    await many(step);
    await listing(step);
    await searching(step);
    await looking(step);
    await widths(step);
    await projects(step);
    await tasks(step);
    await usage(step);
    await namesakes(step);
  },
};

/** Projects of one name, in what little room a list has for it: read where they are drawn, no two are alike, and something of the name itself is there. */
async function namesakes(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const its = ['north/customer-portal', 'south/customer-portal', 'customer-one/src', 'customer-two/src'].map((name) => `${bridge.selftestProject}/../${name}`);
  for (const folder of its) {
    await actions.newSession(folder);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active]?.project.endsWith(folder.split('/').at(-1)!) === true, 5000);
    await actions.send('还在吗');
    await until(running, 5000);
    await until(() => !running(), 15_000);
  }
  const paths = getState().tabs.slice(-4).map((id) => getState().sessions[id]?.project ?? '');
  const apart = (names: readonly string[], room: string): boolean => {
    const good = names.length === 4 && new Set(names).size === 4 && names.every((name) => /^(cu|s)/.test(name));
    if (!good) console.warn(`not told apart, ${room}: ${JSON.stringify(names)}`);
    return good;
  };
  const inColumn = (): boolean => apart(paths.map((path) => ((one) => (one === undefined ? '' : seen(one.querySelector('.ell, .named')!)))(place(path))), 'the column');
  const inRows = (): boolean => apart(paths.map((path) => ((one) => (one === undefined ? '' : seen(one)))(all('.hist-row .proj').find((one) => one.title === path))), 'the rows');
  const toldBy = (): boolean => paths.every((path) => all('.hist-row .proj').some((one) => one.title === path));
  openSessions();
  await until(() => present('.is-sessions .place-row') && all('.hist-row .proj').length > 4, 5000);
  goTo({ filter: 'all' });
  await pause(300);
  await step('sessions-namesakes', [['namesakes-column', inColumn], ['namesakes-rows', inRows], ['namesakes-whole', toldBy], ['window-in-line', () => aligned('.panel')]]);
  setPrefs({ theme: 'light', language: 'en' });
  for (const width of [480, 380]) {
    await sizeTo(width);
    await step(`sessions-namesakes-${String(width)}`, [['namesakes-rows', inRows], ['window-in-line', () => aligned('.panel')]]);
  }
  setPrefs({ theme: 'dark', language: 'zh' });
  // Every word is drawn anew.
  await pause(300);
  const chosen: string[] = [];
  for (const path of paths) {
    goTo({ project: path });
    await until(() => document.querySelector<HTMLElement>('.ses-head > .choose')?.title.endsWith(path) === true, 3000);
    await pause(100);
    chosen.push(seen(document.querySelector('.ses-head > .choose')!));
  }
  await step('sessions-namesakes-chosen', [['namesakes-chosen', () => apart(chosen, 'the choice')], ['window-in-line', () => aligned('.panel')]]);
  goTo({ filter: 'all' });
  actions.closePanel();
  await sizeTo();
  await actions.newSession(paths[0]!);
  await until(() => present('.n-head [data-word="project"]'), 5000);
  click('.n-head [data-word="project"]');
  await until(() => present('.n-list'), 3000);
  click('.n-list ~ [data-act="project-all"]');
  await pause(200);
  const inNew = (): boolean => apart(paths.map((path) => ((one) => (one === null ? '' : seen(one)))(document.querySelector(`.n-list [data-project="${CSS.escape(path)}"] .n-name`))), 'a new session');
  await step('sessions-namesakes-new', [['namesakes-rows', inNew], ['window-in-line', () => aligned('.n-names')]]);
  await actions.newSession(`${bridge.selftestProject}/../a-portal-for-the-customers-of-every-region-we-work-in`);
  await until(() => /every-region/.test(words('.where [data-tool="projects"]')), 5000);
  click('.where [data-tool="projects"]');
  await until(() => present('.floating.menu'), 3000);
  await pause(200);
  const items = all('.floating.menu .menu-item');
  const whole = items.length > 3 && items.every((one) => one.scrollWidth <= one.clientWidth) && /新建会话/.test(seen(items[0]!));
  // As a long branch's name stands there.
  const noted = items.find((one) => one.dataset['item']?.startsWith('go:') === true && one.querySelector('.menu-key') !== null);
  const note = noted?.querySelector<HTMLElement>('.menu-key');
  if (note != null) note.textContent = 'feature/a-name-that-says-all-of-what-is-done-on-this-branch-and-why';
  const cut = noted !== undefined && note != null && noted.scrollWidth <= noted.clientWidth && note.scrollWidth > note.clientWidth && noted.querySelector('.named')!.clientWidth > 40;
  await step('sessions-project-menu', [['project-menu-whole', () => whole], ['project-menu-note', () => cut]]);
  press('Escape');
}

/** A file of the project, opened outside of this window from each place that names one. Nothing is started here: what would have been is looked at. */
async function opening(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const before = getPrefs().openWith;
  const items = (): string[] => all('.floating.menu [role="menuitem"]').map((one) => one.dataset['item'] ?? '');
  const launched = async (press: () => void): Promise<string> => {
    openers.set({ launch: undefined });
    press();
    await until(() => openers.get().launch !== undefined, 3000);
    return slashed((openers.get().launch ?? []).slice(1).join(' | '));
  };
  const project = bridge.selftestProject ?? '';
  const at = (text: string): boolean => text.startsWith('-g | ') && text.endsWith(`${folderName(project)}/docs/build.md:1`);
  await until(() => present('.msg .flink'), 5000);
  const link = document.querySelector<HTMLElement>('.msg .flink');
  const where = link?.getBoundingClientRect();
  const command = await launched(() => link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin' })));
  link?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: (where?.left ?? 0) + 20, clientY: (where?.bottom ?? 0) + 2 }));
  await until(() => present('.floating.menu'), 3000);
  await pause(200);
  await step('sessions-open-link', [
    ['open-link-ways', () => items().join(' ') === 'open-here open-vscode open-zed open-system open-terminal open-folder open-copy'],
    ['open-link-command', () => at(command) && !present('.panel')],
  ]);
  press('Escape');
  await until(() => !present('.floating.menu'), 2000);
  click('.stretch-line');
  await until(() => present('.step-open [data-act="open-in"]'), 3000);
  await pause(300);
  document.querySelector('.stretch-line .object')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const named = await until(() => items().includes('open-zed'), 2000);
  const chosen = await launched(() => click('[data-item="open-vscode"]'));
  await pause(400);
  await step('sessions-open-step', [['open-step', () => named && words('.step-open [data-act="open-in"]') === '在 VS Code 中打开'], ['open-step-stays', () => chosen.endsWith('/docs/build.md') && document.querySelector('.stretch-line')?.getAttribute('aria-expanded') === 'true']]);
  click('.stretch-line');
  link?.click();
  await until(() => present('.view-acts [data-act="open-ways"]'), 5000);
  click('.view-acts [data-act="open-ways"]');
  await until(() => present('.floating.menu'), 3000);
  await launched(() => click('[data-item="open-zed"]'));
  await until(() => words('.view-acts [data-act="open-in"]') === '在 Zed 中打开', 3000);
  const again = await launched(() => click('.view-acts [data-act="open-in"]'));
  const refused = async (path: string, id = 'vscode'): Promise<boolean> => bridge.call('sessions.open-with', project, path, id).then(() => false, () => true);
  const closed = (await Promise.all([refused('../elsewhere.md'), refused('/etc/hosts'), refused('docs/none.md'), refused('docs/build.md', 'unknown')])).every(Boolean);
  await step('sessions-open-file', [['open-file-remembered', () => words('.view-acts [data-act="open-in"]') === '在 Zed 中打开' && again.endsWith('/docs/build.md:1') && !again.startsWith('-g | ')], ['open-file-refused', () => closed]]);
  closeSmallWindow();
  await until(() => present('.changes-card .cc-row'), 5000);
  click('.changes-card .cc-row');
  await until(() => present('.file-head [data-act="file-more"]') && present('.stepper .time'), 5000);
  await pause(600);
  click('.file-head [data-act="file-more"]');
  await until(() => present('.floating.menu'), 3000);
  const change = await launched(() => click('[data-item="open-zed"]'));
  await step('sessions-open-change', [['open-change-line', () => change.endsWith('/docs/build.md:1')]]);
  closeSmallWindow();
  setPrefs({ openWith: before });
  await pause(400);
}

/** A card of what waits, by its name. */
const waits = (title: string): boolean => all('.st-card[data-state="waiting"]').some((one) => (one.textContent ?? '').includes(title) && one.querySelector('.dot.waiting') !== null);
/** The names of the four schedules that run next, the soonest first. */
const soonest = (): string[] =>
  bench
    .get()
    .schedules.filter((one) => one.next !== undefined)
    .sort((a, b) => (a.next! < b.next! ? -1 : 1))
    .slice(0, 4)
    .map((one) => one.name ?? one.task.split('\n')[0]!);

/** More tabs than fit: the one in front is always wholly in sight; the wheel and the keys go along the row. */
async function many(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const before = getState().active;
  const opened: string[] = [];
  for (const { id } of getState().summaries.filter((one) => !getState().tabs.includes(one.id)).slice(0, 24)) {
    await actions.open(id);
    opened.push(id);
  }
  const strip = document.querySelector<HTMLElement>('.tab-list')!;
  const inSight = (): boolean => {
    const row = strip.getBoundingClientRect();
    const on = document.querySelector('.tab.on')?.getBoundingClientRect();
    return on !== undefined && on.left >= row.left - 0.5 && on.right <= row.right + 0.5;
  };
  const tabs = (): HTMLElement[] => all('.tab-list .tab');
  await pause(500);
  await step('sessions-tabs', [
    ['tabs-over', () => strip.scrollWidth > strip.clientWidth * 1.5 && strip.hasAttribute('data-before')],
    ['tabs-in-sight', inSight],
    ['tabs-add', () => (document.querySelector('.tab-add')?.getBoundingClientRect().right ?? 1e6) <= window.innerWidth],
    ['tabs-one-stop', () => tabs().filter((one) => one.tabIndex === 0).length === 1],
    ['tabs-told-apart', () => ((said) => new Set(said).size === said.length && tabs().some((one) => one.querySelector('.beside') !== null))(tabs().map((one) => `${one.querySelector('.name')?.textContent ?? ''} · ${one.querySelector('.beside')?.textContent ?? ''}`))],
  ]);
  const seen = tabs().filter((one) => one.getBoundingClientRect().left > strip.getBoundingClientRect().left + 30).slice(0, 2);
  const over = (tab: HTMLElement | undefined): void => void tab?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  const card = (): string => (present('.tab-card') ? words('.tab-card') : '');
  const saysOf = (tab: HTMLElement | undefined): boolean => {
    const id = tab?.dataset['session'] ?? '';
    // A session nothing was said in yet has a tab, and is not in the list.
    const project = (getState().sessions[id] ?? getState().summaries.find((summary) => summary.id === id))?.project;
    return project !== undefined && card().includes(project) && card().includes(tab?.querySelector('.name')?.textContent ?? '-') && /开始|更新/.test(card());
  };
  over(seen[0]);
  await until(() => present('.tab-card'), 3000);
  await pause(200);
  await step('sessions-tab-card', [['tab-card', () => saysOf(seen[0])]]);
  over(seen[1]);
  await pause(120);
  const moved = saysOf(seen[1]);
  press('Shift');
  await pause(120);
  const shut = !present('.tab-card');
  tabs().at(-1)?.focus();
  press('Home');
  // The row slides over the last stretch only: a tab two thousand pixels away is in sight as soon as one beside it.
  const near = strip.scrollLeft <= 420;
  const sight = await until(inSight, 2000);
  const home = getState().active === getState().tabs[0];
  const focused = document.activeElement === tabs()[0];
  for (let at = 0; at < 12; at += 1) press('ArrowRight');
  await until(inSight, 2000);
  await step('sessions-tabs-keys', [
    ['tab-card-moves', () => moved],
    ['tab-card-gone', () => shut],
    ['tabs-home', () => home],
    ['tabs-home-sight', () => sight],
    ['tabs-home-near', () => near],
    ['tabs-home-focus', () => focused],
    ['tabs-arrows', () => getState().active === getState().tabs[12] && document.activeElement === tabs()[12]],
    ['tabs-in-sight', inSight],
  ]);
  const at = strip.scrollLeft;
  strip.dispatchEvent(new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true }));
  await pause(300);
  await step('sessions-tabs-wheel', [['tabs-wheel', () => strip.scrollLeft > at + 200]]);
  press('Enter');
  await step('sessions-tabs-enter', [['tabs-enter', () => document.activeElement?.matches('.capsule textarea') === true]]);
  for (const id of opened) actions.close(id);
  actions.activate(before);
}

const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const LIST = '.is-sessions .ses-list';
const FIELD = '.is-sessions .ses-find input';
const row = (title: string): HTMLElement | undefined => all('.hist-row').find((one) => one.querySelector('.title .ell')?.textContent === title);
const heads = (): string => all(`${LIST} .day`).map((one) => one.textContent ?? '').join('\n');
const press = (key: string, target: Element | null = document.activeElement): void => void target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const commandK = (): void => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true, bubbles: true, cancelable: true }));
const place = (one: string): HTMLElement | undefined => all('.is-sessions .place').find((button) => button.dataset['place'] === one);
const countAt = (one: string): string => place(one)?.querySelector('.num')?.textContent ?? '0';
/** Where the field and the places stand: they stay there, whatever is listed. */
const places = (): string => all('.is-sessions .ses-find, .is-sessions .ses-choose, .is-sessions .place[data-place]').slice(0, 6).map((one) => ((at) => `${String(Math.round(at.left))},${String(Math.round(at.top))},${String(Math.round(at.width))}`)(one.getBoundingClientRect())).join(' ');
/** Down the list until it is drawn: only the rows in sight are. */
async function downTo(there: () => boolean): Promise<boolean> {
  const list = document.querySelector<HTMLElement>(LIST);
  for (let down = 0; !there() && list !== null && down < list.scrollHeight; down += 200) {
    list.scrollTop = down;
    await pause(40);
  }
  return there();
}
async function menuOf(on: HTMLElement | undefined): Promise<void> {
  const at = on?.getBoundingClientRect();
  on?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: (at?.left ?? 0) + 200, clientY: (at?.top ?? 0) + 18 }));
  await until(() => present('.floating.menu'), 3000);
  await pause(200);
}

async function listing(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  actions.activate(BENCH);
  await until(() => bench.get().owed.length > 0, 5000);
  // Left at what other apps have, as when a session brought in is opened from there: the key gives the field all the same.
  openSessions({ page: {} });
  await until(() => present('.is-sessions') && !present(FIELD), 3000);
  leave();
  await until(() => !present('.is-sessions'), 3000);
  commandK();
  const focused = await until(() => document.activeElement?.matches(FIELD) === true, 3000);
  // What another area looked for and opened something from stands for some minutes.
  setField(FIELD, '');
  await until(() => all('.hist-row').length > 5, 5000);
  await pause(400);
  // Gone through once, for the groups there are and that no session stands in two of them.
  const list = document.querySelector<HTMLElement>(LIST)!;
  const [days, seen] = [[heads()], new Set<string>()];
  let [twice, most] = [false, 0];
  for (let at = 0; at < list.scrollHeight; at += 300) {
    list.scrollTop = at;
    await pause(40);
    days.push(heads());
    const inSight = (one: HTMLElement): boolean => ((its, box) => its.bottom > box.top && its.top < box.bottom)(one.getBoundingClientRect(), list.getBoundingClientRect());
    most = Math.max(most, all(`${LIST} .day`).filter(inSight).length);
    const now = all('.hist-row.can .title').map((one) => one.dataset['row'] ?? '');
    twice ||= new Set(now).size !== now.length;
    now.forEach((one) => seen.add(one));
  }
  list.scrollTo({ top: 0 });
  await pause(200);
  const [still, today] = [places(), getState().summaries.filter((one) => one.archived === undefined).length];
  const line = (one: HTMLElement): string => one.querySelector('small')?.textContent ?? '';
  await step('sessions-window', [
    ['window-second', () => all('.rail [data-rail]').map((one) => one.dataset['rail']).join() === 'bench,sessions,tasks,memory,skills,usage-fold,models,settings'],
    ['window-field', () => focused],
    ['window-places', () => all('.places > .place').map((one) => one.dataset['place']).join().startsWith('all,waiting,running,unread,schedule') && all('.place-row .place').length >= 3 && place('all')?.ariaCurrent === 'true'],
    ['window-groups', () => ['置顶', '今天', '昨天', '近 7 天'].every((one) => days.some((said) => said.includes(one)))],
    ['window-few', () => most <= 5],
    ['window-once', () => !twice && seen.size > 10],
    ['window-drawn', () => all('.hist-row').length < today],
    ['window-head', () => words('.is-sessions .panel-head [data-act="import"]') === '从其他平台导入' && words('.is-sessions .panel-head [data-act="new"]') === '新建会话'],
    ['window-lines', () => all('.hist-row.can').filter((one) => line(one) !== '').length >= 3 && all('.hist-row.can .end').every((one) => (one.querySelector('.time')?.textContent ?? '') !== '' && one.querySelector('.proj') !== null)],
  ]);
  place('waiting')?.click();
  await pause(300);
  await step('sessions-waiting', [
    ['window-waits', () => all('.hist-row').length > 0 && String(all('.hist-row').length) === countAt('waiting') && all('.hist-row').every((one) => one.querySelector('.dot:is(.waiting, .hold)') !== null && line(one) !== '')],
    ['filtered-still', () => places() === still],
  ]);
  place('all')?.click();
  await until(() => all('.hist-row').length > 5, 3000);

  // Under the pointer, what is done to a row comes in the place of its time.
  const paging = '给列表加分页';
  await downTo(() => row(paging) !== undefined);
  const parts = (): string => [...row(paging)!.querySelectorAll('.title, .end')].map((one) => ((at) => `${String(at.left)},${String(at.width)}`)(one.getBoundingClientRect())).join(' ');
  const [was, tall] = [parts(), row(paging)!.offsetHeight];
  row(paging)!.classList.add('hot');
  await pause(200);
  const same = was === parts() && row(paging)!.offsetHeight === tall && getComputedStyle(row(paging)!.querySelector('.more-acts')!).opacity === '1' && getComputedStyle(row(paging)!.querySelector('.end > .time')!).opacity === '0';
  await step('sessions-row', [['row-same', () => same]]);
  row(paging)!.classList.remove('hot');
  await menuOf(row(paging));
  await step('sessions-row-menu', [['row-menu', () => all('.menu-item').map((one) => one.dataset['item']).join() === 'open,fork,rename,pin,export,copy,archive,delete' && all('.floating.menu [role="separator"], .floating.menu hr').length === 2 && document.activeElement?.classList.contains('menu-item') === true]]);
  click('[data-item="rename"]');
  await until(() => present('.rename'));
  setField('.rename', '列表分页和导出');
  press('Enter', document.querySelector('.rename'));
  await until(() => row('列表分页和导出') !== undefined, 3000);
  // A task that ran twice is one row; what can be done to a run is done to it under its task.
  await downTo(() => row('同步文档')?.querySelector('.times') != null);
  row('同步文档')?.querySelector<HTMLElement>('[aria-expanded="false"]')?.click();
  await until(() => row('同步文档')?.querySelector('[aria-expanded="true"]') != null, 3000);
  // Its runs come in under it, which may be further down than what is drawn.
  await downTo(() => present('.hist-row.run'));
  await menuOf(all('.hist-row.run')[0]);
  const away = (): number => getState().summaries.filter((one) => one.archived !== undefined).length;
  const [awayBefore] = [away()];
  click('[data-item="archive"]');
  await until(() => away() > awayBefore, 5000);
  await pause(300);
  place(bridge.selftestProject)?.click();
  await pause(400);
  await step('sessions-by-project', [
    ['by-project-renamed', () => getState().summaries.some((one) => one.title === '列表分页和导出' && one.titleBy === 'person')],
    ['by-project-only', () => all('.hist-row.can').length > 3 && !present('.hist-row .proj') && document.querySelector<HTMLInputElement>(FIELD)?.placeholder.startsWith('在 project') === true],
    ['by-project-still', () => places() === still],
  ]);
  place('archived')?.click();
  await pause(300);
  await step('sessions-archived', [['by-project-archived', () => away() === awayBefore + 1 && String(away()) === countAt('archived') && all('.hist-row').length === away()]]);
  place('all')?.click();
  await until(() => all('.hist-row').length > 5, 3000);

  // One is deleted at once; what brings it back is in the line that says so, and in the list.
  const before = getState().summaries.length;
  const gone = getState().summaries.find((one) => one.title === '升级测试框架' && !one.running)!;
  setField(FIELD, '升级测试');
  await until(() => row('升级测试框架') !== undefined, 3000);
  await menuOf(row('升级测试框架'));
  click('[data-item="delete"]');
  await pause(50);
  const unasked = !present('.floating.confirm');
  await until(() => getState().summaries.length === before - 1, 3000);
  const said = document.querySelector('.notices .banner')?.textContent ?? '';
  setField(FIELD, '');
  await until(() => place('deleted') !== undefined, 3000);
  place('deleted')?.click();
  await until(() => present('.hist-row.off'), 3000);
  await pause(200);
  await step('sessions-deleted', [
    ['deleted-at-once', () => unasked && getState().summaries.length === before - 1],
    ['deleted-said', () => /已删除/.test(said) && said.includes('撤销')],
    ['deleted-place', () => countAt('deleted') === '1' && all('.hist-row.off').length === 1 && /清除/.test(all('.hist-row.off small')[0]?.textContent ?? '') && all('.hist-row.off .btn')[0]?.textContent === '恢复'],
  ]);
  click('.notices .banner .link');
  await until(() => getState().summaries.length === before && !present('.hist-row.off'), 3000);
  await step('sessions-delete-undone', [['delete-undone', () => getState().summaries.length === before && gone !== undefined && !present('.hist-row.off')]]);
  place('all')?.click();

  // One at work: what stops is said, and only a yes stops it.
  await actions.newSession(bridge.selftestProject);
  await actions.choose('mode', 'trust');
  await actions.send('build it slowly: 再构建一次');
  await until(running, 5000);
  const busy = getState().active;
  actions.togglePanel('sessions');
  const its = (): HTMLElement | undefined => all('.hist-row.can').find((one) => one.querySelector(`[data-row="${busy}"]`) !== null);
  await until(() => its()?.querySelector('.dot.running') != null, 5000);
  await menuOf(its());
  click('[data-item="delete"]');
  await until(() => present('.floating.confirm'), 3000);
  await pause(200);
  const question = document.querySelector('.floating.confirm')?.textContent ?? '';
  await step('sessions-delete-running', [
    ['running-asked', () => /会话正在运行，删除前先停止：当前一轮/.test(question) && question.includes('停止并删除')],
    ['running-focus', () => document.activeElement?.getAttribute('data-act') === 'no' && getState().summaries.some((one) => one.id === busy)],
  ]);
  click('.floating.confirm [data-act="yes"]');
  const ended = await until(() => !getState().summaries.some((one) => one.id === busy) && !getState().tabs.includes(busy), 10_000);
  await pause(300);
  await step('sessions-deleted-running', [['running-gone', () => ended && present('.is-sessions') && document.querySelector('.notices .banner')?.textContent?.includes('撤销') === true]]);
  if (getState().active !== BENCH) {
    closeSmallWindow();
    actions.activate(BENCH);
    // Asked of the store: the window that closes is still drawn for the moment it takes to go.
    if (getState().panels[BENCH]?.tool !== 'sessions') actions.togglePanel('sessions');
    await until(() => all('.hist-row').length > 5, 3000);
  }

  place('failed')?.click();
  await pause(300);
  await step('sessions-filtered', [
    ['filtered-all-bad', () => all('.hist-row.can').length > 0 && all('.hist-row.can > .slot .dot.bad').length === all('.hist-row.can').length && String(all('.hist-row.can').length) === countAt('failed')],
    ['filtered-still', () => places() === still],
  ]);
  const none = ['running', 'unread', 'waiting'].find((one) => countAt(one) === '0');
  if (none !== undefined) place(none)?.click();
  await pause(200);
  const empty = all('.is-sessions .page-none p').length === 1 && all('.is-sessions .page-none button').length === 1;
  await step('sessions-filter-none', [['filter-none', () => none === undefined || (empty && places() === still)]]);
  click('.is-sessions .page-none button');
  place('all')?.click();
  await until(() => all('.hist-row').length > 5, 3000);
}

async function searching(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const still = places();
  const groups = (): string[] => all(`${LIST} .day`).map((one) => one.firstChild?.textContent ?? '');
  const order = ['会话', '对话内容', 'Agent 笔记', '项目', '功能', '设置项'];
  setField(FIELD, '分页');
  await until(() => all('.hist-row.two').length >= 1 && !present('.ses-list[aria-busy="true"]'), 5000);
  await pause(300);
  const input = document.querySelector<HTMLElement>(FIELD);
  const now = (): HTMLElement | null => document.getElementById(input?.getAttribute('aria-activedescendant') ?? '');
  await step('sessions-search', [
    ['search-groups', () => groups().length >= 2 && groups().join() === order.filter((one) => groups().includes(one)).join() && now()?.getAttribute('aria-selected') === 'true' && all('.windowed > [role="row"]')[1] === now()],
    ['search-marks', () => all('.hist-row b').some((one) => one.textContent === '分页')],
    ['search-still', () => places() === still],
  ]);
  press('ArrowDown', input);
  await pause(60);
  const wanted = now()?.querySelector<HTMLElement>('[data-row]')?.dataset['row'] ?? '';
  press('Enter', input);
  const opened = await until(() => !present('.is-sessions') && getState().active !== BENCH && wanted.includes(getState().active), 5000);
  const inFront = document.activeElement;
  commandK();
  await until(() => present(FIELD), 3000);
  const stood = document.querySelector<HTMLInputElement>(FIELD)?.value;
  press('Escape');
  await pause(100);
  const cleared = document.querySelector<HTMLInputElement>(FIELD)?.value;
  press('Escape');
  const back = await until(() => !present('.is-sessions') && document.activeElement === inFront, 3000);

  openSessions({ query: '夜间' });
  await until(() => row('夜间测试') !== undefined && !present('.ses-list[aria-busy="true"]'), 5000);
  await step('sessions-search-runs', [['search-runs-one', () => all('.hist-row').filter((one) => one.querySelector('.title .ell')?.textContent === '夜间测试' && one.dataset['hit'] === undefined).length === 1 && /次/.test(row('夜间测试')?.querySelector('.times')?.textContent ?? '')]]);
  openSessions({ query: '定时' });
  const schedule = (): HTMLElement | undefined => all('[data-hit="f:schedule"]')[0];
  await until(() => !present('.ses-list[aria-busy="true"]'), 5000);
  await downTo(() => schedule() !== undefined);
  await step('sessions-search-functions', [['search-open', () => opened], ['search-stands', () => stood === '分页' && cleared === '' && back], ['search-window', () => present('[data-hit="w:tasks"]')]]);
  schedule()?.querySelector<HTMLElement>('.title')?.click();
  await until(() => present('.chip-fn'), 3000);
  await step('sessions-search-done', [['search-function', () => present('.chip-fn') && !present('.is-sessions')]]);
  document.querySelector<HTMLElement>('.chip-fn button')?.click();
}

/** What the one gone to came to last, beside the list. */
async function looking(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const LOOK = '.is-sessions .ses-look';
  const pressed = (on: Element | null | undefined, detail = 1): void => {
    on?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    on?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  };
  /** A key pressed with the pointer takes the focus as well. */
  const taken = (on: HTMLElement | null | undefined): void => {
    on?.focus();
    on?.click();
  };
  const title = (one: Element | null | undefined): HTMLElement | null => one?.querySelector<HTMLElement>('.title[data-row]') ?? null;
  const said = (): string => words(`${LOOK} h3`);
  const seen = (): boolean => document.querySelector(LOOK)?.checkVisibility() === true;
  const inside = (): boolean => ((box, look) => look !== undefined && look.left >= box.left && look.right <= box.right + 0.5 && Math.abs(look.bottom - box.bottom) < 3 && look.height > box.height - 60 && [...document.querySelectorAll(`${LOOK} :is(h3, p, li, button)`)].every((one) => one.scrollWidth <= one.clientWidth + 1 || one.matches('li')))(document.querySelector('.is-sessions')!.getBoundingClientRect(), document.querySelector(LOOK)?.getBoundingClientRect());
  actions.activate(BENCH);
  openSessions();
  await until(() => all('.hist-row').length > 5, 5000);
  // One that answered, and is not open.
  const answered = (id: string): boolean => getState().summaries.find((each) => each.id === id)?.last !== undefined;
  const quiet = (): HTMLElement[] => all('.hist-row.can').filter((one) => (one.querySelector('small')?.textContent ?? '') !== '' && answered(title(one)?.dataset['row'] ?? '') && getState().sessions[title(one)?.dataset['row'] ?? ''] === undefined);
  await downTo(() => quiet().length >= 2);
  const [first, second] = quiet();
  const [one, other] = [title(first)?.dataset['row'] ?? '', title(second)?.dataset['row'] ?? ''];
  const [oneName, otherName] = [first, second].map((each) => each?.querySelector('.title .ell')?.textContent ?? '');
  taken(first?.querySelector<HTMLElement>('[data-act="look"]'));
  await until(() => seen() && said() === oneName && present(`${LOOK} .look-said`), 5000);
  await pause(300);
  await step('sessions-look', [
    ['look-shown', () => said() === oneName && words(`${LOOK} .look-said`) !== '' && getState().sessions[one] === undefined && present('.is-sessions .places') && all('.hist-row').length > 3],
    // Each by itself: the one is scrolled, the other is not.
    ['look-aligned', () => aligned('.ses-list') && aligned(LOOK)],
    ['look-fits', inside],
  ]);
  pressed(title(all('.hist-row.can').find((each) => title(each)?.dataset['row'] === other)));
  const went = await until(() => said() === otherName, 3000);
  const stays = present('.is-sessions') && getState().sessions[other] === undefined;
  taken(document.querySelector<HTMLElement>(`${LOOK} [data-act="look-away"]`));
  await until(() => !present(LOOK) && document.activeElement?.getAttribute('data-row') === other, 2000);
  // By the keys alone.
  const back = document.activeElement?.getAttribute('data-row') === other;
  press('ArrowRight');
  await until(() => said() === otherName, 3000);
  press('ArrowUp');
  const moved = await until(() => said() !== otherName && said() !== '', 3000);
  await step('sessions-look-keys', [['look-pressed', () => went && stays], ['look-moved', () => back && moved]]);
  press('ArrowLeft');
  await until(() => !present(LOOK), 2000);
  const kept = document.activeElement?.closest('.is-sessions .ses-list') !== null;
  press('ArrowRight');
  await until(seen, 2000);
  press('Escape');
  const away = await until(() => !present(LOOK), 2000);
  const open = present('.is-sessions');

  // One whose last turn changed files.
  const files = await (async (): Promise<string | undefined> => {
    for (const { id } of getState().summaries.filter((each) => each.archived === undefined && !each.running && each.last !== undefined && each.titleBy !== 'schedule').slice(0, 40)) {
      const answer = await actions.ask({ kind: 'went', session: id });
      if ('went' in answer && (answer.went?.files?.first.length ?? 0) > 0) return id;
    }
    return undefined;
  })();
  document.querySelector<HTMLElement>(LIST)?.scrollTo({ top: 0 });
  await downTo(() => present(`${LIST} [data-row="${files ?? ''}"]`));
  taken(document.querySelector(`${LIST} [data-row="${files ?? ''}"]`)?.closest('.hist-row')?.querySelector<HTMLElement>('[data-act="look"]'));
  await until(() => present(`${LOOK} .look-files`), 4000);
  setPrefs({ theme: 'light' });
  await pause(300);
  await step('sessions-look-files', [['look-keys', () => kept && away && open], ['look-files', () => files !== undefined && /\+\d+−\d+/.test(words(`${LOOK} .look-files li`)) && all(`${LOOK} .look-path > span`).every((each) => each.scrollWidth <= each.clientWidth + 1)], ['look-fits', inside]]);
  await sizeTo(480);
  await pause(300);
  const covers = seen() && document.querySelector('.is-sessions .ses-list')?.checkVisibility({ visibilityProperty: true }) === false;
  await step('sessions-look-480', [['look-fits', inside]]);
  press('Escape', document.querySelector(`${LOOK} footer .btn`));
  await until(() => !present(LOOK) && document.activeElement?.getAttribute('data-row') === files, 2000);
  const row = document.activeElement?.getAttribute('data-row') === files && present('.is-sessions');
  press('ArrowRight');
  await until(seen, 2000);
  const inIt = document.activeElement?.closest(LOOK) !== null;
  // Back to the list by the key that shuts it, by the window's own key, and by the places, seen beside it where there is a little more room.
  const listed = (): boolean => !present(LOOK) && document.querySelector('.is-sessions .ses-list')?.checkVisibility({ visibilityProperty: true }) === true;
  press('ArrowLeft');
  const byKey = await until(() => listed() && document.activeElement?.getAttribute('data-row') === files, 2000);
  press('ArrowRight');
  await until(seen, 2000);
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
  const toWords = await until(() => listed() && document.activeElement?.matches('.is-sessions .ses-find input') === true, 2000);
  await sizeTo(700);
  taken(document.querySelector(`${LIST} [data-row="${files ?? ''}"]`)?.closest('.hist-row')?.querySelector<HTMLElement>('[data-act="look"]'));
  await until(seen, 2000);
  taken(document.querySelector<HTMLElement>('.is-sessions .place[data-place="all"]'));
  const byOwn = await until(listed, 2000);
  taken(document.querySelector(`${LIST} [data-row="${files ?? ''}"]`)?.closest('.hist-row')?.querySelector<HTMLElement>('[data-act="look"]'));
  await until(seen, 2000);
  taken(document.querySelector<HTMLElement>('.is-sessions .place[data-place="unread"]'));
  const byPlace = (await until(listed, 2000)) && document.querySelector('.is-sessions .place[aria-current="true"]')?.getAttribute('data-place') === 'unread';
  await step('sessions-look-700', [['look-uncovers', () => byKey && toWords && byOwn && byPlace]]);
  taken(document.querySelector<HTMLElement>('.is-sessions .place[data-place="all"]'));
  setPrefs({ theme: 'dark' });
  await sizeTo(1440, 900);
  actions.toggleFull();
  await until(seen, 3000);
  await pause(400);
  await step('sessions-look-full', [
    ['look-covers', () => covers && row && inIt],
    ['look-full', () => seen() && !present(`${LOOK} [data-act="look-away"]`) && present('.is-sessions .places') && all('.hist-row [data-act="look"]').every((each) => !each.checkVisibility())],
    ['look-fits', inside],
  ]);
  setPrefs({ language: 'en' });
  await until(() => all('.hist-row').length > 5, 5000);
  await pause(400);
  await step('sessions-look-en', [['look-fits', inside]]);
  setPrefs({ language: 'zh' });
  await until(() => document.documentElement.lang !== 'en', 3000);
  await sizeTo();
  // Shown first, then opened by a second press.
  const third = all('.hist-row.can').map(title).find((each) => each?.dataset['row'] !== undefined && document.querySelector<HTMLElement>(LOOK)?.dataset['of'] !== each.dataset['row']);
  pressed(third);
  await pause(300);
  const only = present('.is-sessions');
  pressed(third, 2);
  await until(() => !present('.is-sessions'), 3000);
  await step('sessions-look-opened', [['look-opened', () => only && getState().active === third?.dataset['row']]]);
  if (getState().panels[getState().active]?.full === true) actions.toggleFull();
}

/** The window at its narrowest, on light, over a picture and in English. */
async function widths(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const before = getPrefs();
  const inside = (): boolean => {
    const window = document.querySelector('.is-sessions')!.getBoundingClientRect();
    const list = document.querySelector(LIST)!;
    return list.scrollWidth <= list.clientWidth && all('.is-sessions .ses-head button, .is-sessions .panel-head button, .hist-row .end').filter((one) => one.getClientRects().length > 0).every((one) => ((at) => at.left >= window.left && at.right <= window.right + 0.5)(one.getBoundingClientRect()));
  };
  openSessions();
  await until(() => all('.hist-row').length > 5, 5000);
  setPrefs({ theme: 'light' });
  await sizeTo(480);
  await pause(300);
  await step('sessions-480', [['narrow-fits', inside]]);
  await sizeTo(400);
  setField(FIELD, '分页');
  await until(() => all('.hist-row.two').length >= 1, 5000);
  await pause(200);
  await step('sessions-400', [['narrow-fits', inside]]);
  setField(FIELD, '');
  await sizeTo();
  const dusk = { ...NO_BACKING, kind: 'drawn', id: 'dusk' } as const;
  setPrefs({ theme: 'dark', backDark: dusk });
  await until(() => wallState.get().shown, 4000);
  await pause(300);
  await step('sessions-wall');
  setPrefs({ theme: before.theme, backDark: before.backDark, language: 'en' });
  await until(() => all('.hist-row').length > 5, 8000);
  await pause(400);
  await step('sessions-english', [
    ['english-fits', () => inside() && all('.is-sessions .place, .is-sessions .head-acts button, .hist-row .time').every((one) => one.scrollWidth <= one.clientWidth || one.getClientRects().length === 0)],
    ['english-named', () => all('.is-sessions :is(.panel-head, .ses-head) button, .hist-row .more-acts button').every((one) => ((one.getAttribute('aria-label') ?? one.textContent) ?? '') !== '' && !/[\u4e00-\u9fff]/.test(one.getAttribute('aria-label') ?? ''))],
  ]);
  setPrefs({ language: 'zh' });
  await until(() => document.documentElement.lang !== 'en', 3000);
  const project = getState().projectViews.find((one) => folderName(one.path) === 'api')?.path ?? '';
  openSessions({ project });
  await until(() => place(project)?.ariaCurrent === 'true', 3000);
  await pause(300);
  const only = getState().summaries.filter((one) => one.project !== project).some((one) => present(`[data-row="${one.id}"]`));
  await step('sessions-from-project', [['from-project', () => project !== '' && !only && all('.hist-row').length > 0 && place('all')?.ariaCurrent !== 'true']]);
  place('all')?.click();
  closeSmallWindow();
  await until(() => !present('.is-sessions'), 3000);
}

async function projects(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const names = (): string[] => all('.project-row b').map((one) => one.textContent ?? '');
  const menuOf = async (name: string): Promise<void> => {
    all('.project-row').find((one) => one.querySelector('b')?.textContent === name)?.querySelector<HTMLElement>('.more')?.click();
    await until(() => present('.floating.menu'), 3000);
    await pause(200);
  };
  // From a session, not the workbench: the project in front is that one's.
  const one = getState().summaries.find((it) => it.project !== '' && folderName(it.project) === 'project' && it.archived === undefined && it.titleBy !== 'schedule');
  if (getState().active === BENCH && one !== undefined) await actions.open(one.id);
  await pause(200);
  const manage = async (): Promise<void> => {
    click('.titlebar [data-tool="projects"]');
    await until(() => present('.floating.menu'), 3000);
    click('.floating.menu [data-item="projects"]');
    await until(() => names().length > 0, 3000);
  };
  await manage();
  click('.projects.others + .show-all');
  await pause(300);
  await step('sessions-projects', [
    ['projects-plain', () => plain('projects', 18) && document.querySelector<HTMLElement>('.page-top')!.offsetHeight < 60],
    ['projects-now', () => all('.panel .part')[0]?.querySelector('h4')?.textContent === '当前项目' && all('.projects.now li').length === 1 && present('.projects.now .more') && words('[data-act="open-folder"]') === '打开文件夹'],
    // Others may have worked in projects of their own before this.
    ['projects-listed', () => ['project', 'api', 'docs-site', '移动端 App', 'old-site'].every((name) => names().includes(name)) && document.querySelector('.projects [aria-current] b')?.textContent === folderName(getState().sessions[getState().active]?.project ?? '')],
    ['projects-missing', () => all('.projects .missing').some((one) => /文件夹不存在：.*old-site/.test(one.textContent ?? '') && one.querySelector('[data-act="found"]')?.textContent === '重新选择')],
  ]);
  await menuOf('docs-site');
  // Any project's own folder, in the person's editor or terminal: the one kept is the one a single press uses.
  const started = async (press: () => void): Promise<string> => {
    openers.set({ launch: undefined });
    press();
    await until(() => openers.get().launch !== undefined, 3000);
    return slashed((openers.get().launch ?? []).slice(1).join(' '));
  };
  const listed = all('.floating.menu [data-item^="open-"]').map((one) => one.textContent ?? '');
  await step('sessions-projects-menu', [['projects-ways', () => ['在 VS Code 中打开', '在 Zed 中打开', '在 Terminal 中打开', '复制路径'].every((way) => listed.includes(way))]]);
  const inEditor = await started(() => click('[data-item="open-zed"]'));
  const rowOf = (name: string): HTMLElement | undefined => all('.project-row').find((one) => one.querySelector('b')?.textContent === name);
  const inOne = await started(() => rowOf('api')?.querySelector<HTMLElement>('[data-act="open-folder-in"]')?.click());
  setPrefs({ theme: 'light' });
  await sizeTo(480);
  rowOf('api')?.querySelector<HTMLElement>('[data-act="open-folder-in"]')?.focus();
  await pause(200);
  await step('sessions-projects-open', [
    ['projects-in-editor', () => inEditor.endsWith('/docs-site') && inOne.endsWith('/api')],
    ['projects-one-press', () => rowOf('api')?.querySelector('[data-act="open-folder-in"]')?.getAttribute('title') === '在 Zed 中打开'],
  ]);
  await sizeTo(400);
  await step('sessions-projects-400', [['projects-in', () => fits()]]);
  setPrefs({ theme: 'dark', openWith: '', language: 'en' });
  await sizeTo();
  await step('sessions-projects-en', [['projects-in', () => fits()]]);
  setPrefs({ language: 'zh' });
  // The project in front, from its name in the title.
  actions.closePanel();
  await pause(200);
  document.querySelector('.titlebar [data-tool="projects"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await until(() => present('.floating.menu'), 3000);
  await pause(200);
  await step('sessions-title-menu', [['title-ways', () => present('.floating.menu [data-item="open-terminal"]') && present('.floating.menu [data-item="folder"]')]]);
  const front = getState().sessions[getState().active]?.project ?? '';
  const inTerminal = await started(() => click('[data-item="open-terminal"]'));
  await manage();
  await menuOf('docs-site');
  click('[data-item="pin"]');
  const firstOther = (): string | null | undefined => document.querySelector('.projects.others .project-row b')?.textContent;
  await until(() => firstOther() === 'docs-site', 3000);
  const pinned = firstOther() === 'docs-site';
  const before = getState().summaries.length;
  rowOf('old-site')?.querySelector<HTMLElement>('[data-act="remove"]')?.click();
  await until(() => !names().includes('old-site'), 3000);
  await step('sessions-projects-kept', [['title-terminal', () => front !== '' && inTerminal.endsWith(slashed(front))], ['projects-pinned', () => pinned], ['projects-removed', () => !names().includes('old-site') && getState().summaries.length === before]]);
  actions.closePanel();
}

async function tasks(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  actions.activate(BENCH);
  await pause(200);
  openTasks({ page: 'list' });
  await until(() => all('[data-schedule]').length >= 4, 5000);
  await step('sessions-tasks', [['tasks-listed', () => all('[data-schedule]').length >= 4 && all('[data-goal]').length >= 1]]);
  click('[data-goal]');
  await until(() => present('.task-facts'), 3000);
  await step('sessions-goals', [['goals-listed', () => /暂停|继续/.test(words('.task-acts'))]]);
  all('[data-schedule]').find((one) => (one.textContent ?? '').includes('夜间测试'))?.click();
  await until(() => present('.runs .run'), 5000);
  await step('sessions-task', [['task-runs', () => all('.runs .run').length >= 2 && /夜间测试/.test(words('.page-name h3'))]]);
  const says = (): string => words('.sentence-says');
  const word = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-word="when"]');
  const kind = (name: string): void => all('.task-when [role="radio"]').find((one) => one.textContent === name)?.click();
  // A new one, what it runs on said word by word: some days of the week, in another zone; then the working days.
  openTasks({ page: 'form' });
  await until(() => present('.task-form textarea') && /新建任务/.test(words('.page-name h3')), 3000);
  click('[data-act="save"]');
  await until(() => present('.set-field.wrong'), 2000);
  await step('sessions-task-new', [['task-wrong', () => /填写任务内容/.test(words('.set-field.wrong small'))]]);
  setField('.task-form textarea', '检查依赖有没有已知漏洞，列出需要升级的');
  word()?.click();
  await until(() => present('.task-when'), 3000);
  await step('sessions-task-form', [['task-said', () => /下一次：/.test(words('.task-next-times')) && all('.task-when [role="radio"]').length === 6]]);
  kind('每周');
  await until(() => all('.week-days button').length === 7, 2000);
  for (const day of all('.week-days button').map((button) => button.textContent ?? '')) {
    const button = all('.week-days button').find((one) => one.textContent === day);
    if ((button?.getAttribute('aria-pressed') === 'true') === ['周二', '周四'].includes(day)) continue;
    button?.click();
    await pause(60);
  }
  await until(() => /周二、周四/.test(says()), 3000);
  const week = /周二、周四/.test(says());
  click('.task-when .choose[aria-label^="时区"]');
  await until(() => all('.choices .choice').length > 100, 5000);
  setField('.choices .search', 'tokyo');
  await until(() => all('.choices .choice').length === 1, 3000);
  await step('sessions-task-week', [['task-week', () => week && all('.choices .choice').length === 1]]);
  press('Escape', document.querySelector('.choices .search'));
  await until(() => !present('.choices'), 2000);
  kind('工作日');
  await pause(150);
  setField('.task-when [inputmode="numeric"]', '09:30');
  await until(() => /工作日 09:30/.test(says()) && /下一次：/.test(words('.task-next-times')), 5000);
  press('Escape', document.querySelector('.task-when [inputmode="numeric"]'));
  await until(() => !present('.task-when'), 2000);
  click('[data-act="save"]');
  await until(() => present('.task-acts [data-act="run"]'), 5000);
  await step('sessions-task-made', [['task-made', () => /工作日 09:30/.test(says()) && /检查依赖/.test(words('.page-name h3'))]]);
  openTasks({ page: 'list' });
  actions.closePanel();
}

/** What is left where a service says so: two accounts, one of them with two connections. */
async function left(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  const had = getState().settings!;
  const { ask } = actions;
  const keyed = (keyMask: string, service: string) => ({ protocol: 'openai', model: 'm', baseUrl: 'https://service.example/v1', service, hasKey: true, keyMask });
  const money: Readonly<Record<string, { readonly currency: string; readonly amount: number }>> = { here: { currency: 'CNY', amount: 31.2 }, again: { currency: 'CNY', amount: 31.2 }, there: { currency: 'USD', amount: 12.5 } };
  actions.ask = (request) => (request.kind === 'balance' ? Promise.resolve({ id: 0, ok: true, balance: { money: money[request.name] === undefined ? [] : [money[request.name]!] } }) : ask(request));
  setSettings({ ...had, models: { ...had.models, here: keyed('sk-····0001', 'Example'), again: keyed('sk-····0001', 'Example'), there: keyed('sk-····0002', 'Other') } });
  await until(() => all('[data-reading="balance"]').length === 2, 3000);
  await step('sessions-usage-left', [['usage-left', () => /^余额¥31\.20Example · \d\d:\d\d\n余额\$12\.50Other · \d\d:\d\d$/.test(words('[data-reading="balance"]'))]]);
  actions.ask = ask;
  setSettings(had);
}

async function usage(step: Parameters<AreaWalk['run']>[0]['step']): Promise<void> {
  actions.activate(BENCH);
  await until(() => all('.rail-used i').length === 30, 5000);
  const place = (selector: string): DOMRect => document.querySelector(selector)!.getBoundingClientRect();
  const clear = (): boolean => place('.rail-used').top >= place('[data-rail="skills"]').bottom && place('.rail-used').bottom <= place('[data-rail="usage-fold"]').top && place('[data-rail="usage-fold"]').bottom <= place('[data-rail="models"]').top && place('[data-rail="models"]').bottom <= place('[data-rail="settings"]').top && place('[data-rail="settings"]').bottom <= innerHeight;
  const point = (kind: string, at: number): void => void all('.rail-used i').at(at)?.dispatchEvent(new PointerEvent(kind, { bubbles: true }));
  point('pointerover', -2);
  await until(() => present('.rail-used .use-tip'), 1000);
  await step('sessions-usage-rail', [
    ['rail-used-days', () => new Set(all('.rail-used i').map((one) => one.dataset['ink'])).size > 2 && all('.rail-used i').at(-1)?.className === 'now' && /\d.*今天/.test(words('.rail-used'))],
    ['rail-used-clear', clear],
    ['rail-used-tip', () => /(token|没有用量)\d\d-\d\d 周/.test(words('.rail-used .use-tip')) && place('.rail-used .use-tip').left >= place('.rail').right],
  ]);
  document.querySelector('.rail-used')?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
  await sizeTo(1000, 520);
  await step('sessions-usage-low', [['rail-used-low', () => !present('.rail-used') && place('[data-rail="usage-fold"]').top >= place('[data-rail="skills"]').bottom && place('[data-rail="settings"]').bottom <= innerHeight]]);
  await sizeTo();
  const key = (name: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`.rail [data-rail="${name}"]`)!;
  const lit = (): string => all('.rail .rail-btn.on').map((one) => one.dataset['rail']).join();
  const at = (): string => document.querySelector<HTMLElement>('.is-settings [role="tab"][aria-selected="true"]')?.dataset['section'] ?? '';
  key('models').click();
  await until(() => at() === 'models', 2000);
  const first = lit() === 'models';
  await pause(400);
  await step('sessions-rail-models', [['rail-models', () => first && at() === 'models' && lit() === 'models']]);
  key('settings').click();
  await until(() => at() === 'general', 2000);
  const general = at() === 'general' && lit() === 'settings';
  // To and fro in quick succession: the last press holds.
  for (const name of ['models', 'settings', 'models', 'settings', 'models']) key(name).click();
  await until(() => at() === 'models', 2000);
  const tapped = at() === 'models' && lit() === 'models';
  key('models').click();
  await until(() => !present('.is-settings'), 2000);
  await step('sessions-rail-models-shut', [['rail-models-general', () => general], ['rail-models-back', () => tapped], ['rail-models-shut', () => !present('.is-settings') && lit() === 'bench']]);
  const fold = document.querySelector<HTMLButtonElement>('[data-rail="usage-fold"]')!;
  const stood = fold.getBoundingClientRect().top;
  fold.focus();
  fold.click();
  await pause(400);
  await step('sessions-usage-folded', [
    ['rail-used-folded', () => !document.querySelector('.rail-used')!.checkVisibility({ visibilityProperty: true }) && place('.rail-fold').height === 0 && fold.ariaExpanded === 'false' && /\d.* token/.test(fold.querySelector('.tip')?.textContent ?? '')],
    ['rail-used-stays', () => fold.getBoundingClientRect().top === stood && document.activeElement === fold],
  ]);
  press('ArrowUp');
  await step('sessions-usage-folded-keys', [['rail-used-passed', () => document.activeElement?.matches('[data-rail="skills"]') === true]]);
  fold.click();
  await until(() => present('.rail-used .plot'), 1000);
  await pause(300);
  await step('sessions-usage-unfolded', [['rail-used-back', () => all('.rail-used i').length === 30 && fold.ariaExpanded === 'true' && clear()]]);
  click('.rail-used');
  await step('sessions-usage-rail-open', [['rail-used-opens', () => present('.use-bars') || present('.is-usage')]]);
  actions.closePanel();
  await pause(200);
  click('.rail-used');
  await until(() => present('.use-bars i'), 5000);
  await pause(500);
  const radio = (group: string, name: string): void => all(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`).find((one) => one.textContent === name)?.click();
  const line = (id: string): string => words(`[data-reading="${id}"]`);
  await step('sessions-usage', [
    ['usage-days', () => all('.use-bars > span').length === 30 && all('.use-bars i').length >= 5 && present('.use-bars i.now')],
    ['usage-numbers', () => /近 30 天的 token/.test(line('total')) && /有用量的 \d+ 天/.test(line('mean')) && /今天/.test(line('today'))],
    ['usage-plain', () => plain('usage')],
    ['usage-cut', () => all('.use-bars i.cut').length >= 1 && all('.use-said').length === all('.use-bars i.cut').length && all('.use-said').every((one) => /\d/.test(one.textContent ?? '')) && Math.max(...all('.use-bars i:not(.cut)').map((one) => one.offsetHeight)) >= place('.use-bars').height / 2],
  ]);
  const inLine: readonly [string, () => boolean] = ['usage-line', () => aligned('.panel')];
  /** Where the words end: a label's own box can be wider. */
  const wordsOf = (one: Element): DOMRect => {
    const range = document.createRange();
    range.selectNodeContents(one);
    return range.getBoundingClientRect();
  };
  const ends: readonly [string, () => boolean] = ['usage-ends', () => all('.use-days figcaption span, .use-said').every((one) => wordsOf(one).right <= place('.use-bars').right + 0.5) && all('.use-scale span').every((one) => wordsOf(one).left >= place('.use-days').left - 0.5) && all('.reading small, .reading b').every((one) => one.scrollWidth <= one.clientWidth + 1)];
  await left(step);
  // One day looked at: pressed, by its keys, and gone back from; the figures above stay those of all the days.
  const bar = (): HTMLElement => all('.use-bars > span').at(-4)!;
  const looked = (): Promise<boolean> => until(() => present('.use-day small') && !present('.use-went.stale'), 3000);
  const back = (): Promise<boolean> => until(() => !present('.use-day small'), 3000);
  const all30 = line('total');
  bar().click();
  await looked();
  await step('sessions-usage-day', [
    ['usage-day', () => bar().matches('.seen') && all('.use-bars .seen').length === 1 && /^\d\d-\d\d 周.*\d.* · \d+ 轮$/.test(words('.use-day'))],
    ['usage-day-went', () => all('[data-by="session"] button.split').length >= 1 && /后台工作.*记录 Agent 笔记/.test(words('[data-by="session"] li:last-child')) && Math.abs(all('.use-shares .pct').reduce((sum, one) => sum + Number.parseInt(one.textContent ?? '', 10), 0) - 100) <= 2],
    ['usage-day-figures', () => line('total') === all30],
    inLine,
  ]);
  radio('用量分布', '项目');
  await until(() => present('[data-by="project"]'), 2000);
  await step('sessions-usage-day-by', [['usage-day-by', () => /未归入项目.*后台工作/.test(words('[data-by="project"] li:last-child'))]]);
  radio('用量分布', '会话');
  bar().click();
  const gone = await back();
  await step('sessions-usage-day-back', [['usage-day-back', () => gone && !present('.use-bars .seen') && all('.is-usage .part h4').at(-1)?.textContent === '近 30 天']]);
  document.querySelector<HTMLElement>('.use-bars')!.focus();
  // A pointer that happens to rest on the chart may take the day over: the keys go on from there.
  const days = all('.use-bars > span');
  for (let n = 0; n < 60 && !bar().matches('.on'); n += 1) {
    const at = days.findIndex((day) => day.matches('.on'));
    press(at >= 0 && at < days.indexOf(bar()) ? 'ArrowRight' : 'ArrowLeft');
    await pause(50);
  }
  press('Enter');
  const byKeys = await looked();
  const same = bar().matches('.seen');
  await step('sessions-usage-day-keys', [['usage-day-keys', () => byKeys && same]]);
  press('Enter');
  await back();
  const shares = async (by: string, name: string): Promise<boolean> => {
    radio('用量分布', name);
    return until(() => all(`.is-usage [data-by="${by}"] li`).length >= 2 && all('.is-usage .use-shares').length === 1, 3000);
  };
  const models = await shares('model', '模型');
  const projects = await shares('project', '项目');
  await step('sessions-usage-by', [['usage-shares', () => models && projects && all('.is-usage [data-by="project"] li').length >= 3 && all('.is-usage [data-by="project"] .pct').every((one) => /%$/.test(one.textContent ?? ''))]]);
  const sessions = await shares('session', '会话');
  click('.is-usage .part-more > button');
  await until(() => present('.use-made'), 2000);
  document.querySelector('.use-made')?.scrollIntoView({ block: 'end' });
  await step('sessions-usage-made', [['usage-sessions', () => sessions && all('.is-usage [data-by="session"] button.split').length >= 3], ['usage-made', () => all('.use-made li').length >= 3 && /缓存占读取量的 \d+%/.test(words('.is-usage .part-more > button'))]]);
  click('.split.rest');
  await until(() => all('[data-by="session"] li').length > 7, 2000);
  await step('sessions-usage-rest', [['usage-rest', () => all('[data-by="session"] button.split:not(.rest)').length > 5 && !present('.split.rest') && words('[data-by="session"] li:last-child').startsWith('后台工作')]]);
  const drawn = all('.use-bars i').length;
  radio('显示为', '表格');
  await until(() => present('.use-table'), 3000);
  document.querySelectorAll<HTMLElement>('.use-table tbody button')[1]?.click();
  await looked();
  await step('sessions-usage-table', [
    ['usage-table', () => all('.use-table tbody tr').length === drawn && all('.use-table tbody th')[0]?.textContent === '今天'],
    ['usage-table-day', () => all('.use-table .seen').length === 1 && words('.use-day').startsWith(words('.use-table .seen th'))],
    inLine,
  ]);
  setPrefs({ theme: 'light' });
  await sizeTo(400);
  await step('sessions-usage-400', [['usage-in', () => fits()]]);
  radio('显示为', '图表');
  await sizeTo(480);
  await step('sessions-usage-480', [['usage-in', () => fits()], inLine]);
  setPrefs({ theme: 'dark', language: 'en' });
  await pause(300);
  await step('sessions-usage-480-en', [['usage-in', () => fits()], inLine, ends]);
  await sizeTo();
  await step('sessions-usage-en', [['usage-in', () => fits()], inLine, ends]);
  setPrefs({ language: 'zh' });
  await until(() => /近 30 天的 token/.test(line('total')), 3000);
  radio('时间范围', '今天');
  await until(() => !present('.use-days') && /今天的 token/.test(line('total')), 5000);
  await step('sessions-usage-today', [['usage-today', () => all('.is-usage .part').length === 1 && all('[data-by="session"] li').length >= 1]]);
  radio('时间范围', '90 天');
  await until(() => all('.use-bars > span').length === 90, 5000);
  press('ArrowLeft', document.querySelector('.use-bars'));
  press('ArrowLeft', document.querySelector('.use-bars'));
  await until(() => present('.use-tip'), 2000);
  await pause(400);
  await step('sessions-usage-90', [['usage-point', () => /token/.test(words('.use-tip span')) && /轮/.test(words('.use-tip small'))]]);
  // Days that cannot be read: what stood there stays, and what to press is said; then days with nothing in them.
  const { ask } = actions;
  actions.ask = (request) => (request.kind === 'usage' ? Promise.resolve({ id: 0, ok: false, error: 'EACCES: permission denied' }) : ask(request));
  bar().click();
  await until(() => present('.part .use-failed'), 3000);
  await step('sessions-usage-day-failed', [['usage-day-failed', () => /无法读取用量/.test(words('.part .use-failed')) && !present('.use-shares')]]);
  actions.ask = ask;
  click('.part .use-failed .link');
  await looked();
  bar().click();
  await back();
  actions.ask = (request) => (request.kind === 'usage' ? Promise.resolve({ id: 0, ok: false, error: 'EACCES: permission denied' }) : ask(request));
  radio('时间范围', '7 天');
  await until(() => present('.use-failed'), 3000);
  await step('sessions-usage-failed', [['usage-failed', () => /无法读取用量/.test(words('.use-failed')) && all('.use-bars > span').length === 90]]);
  actions.ask = async (request) => {
    const answer = await ask(request);
    return request.kind === 'usage' && 'usage' in answer ? { ...answer, usage: { ...answer.usage, total: { ...answer.usage.total, tokens: 0 }, unsaid: 3 } } : answer;
  };
  click('.use-failed .link');
  await until(() => present('.usage .page-none'), 3000);
  await step('sessions-usage-none', [['usage-none', () => /近 7 天没有用量/.test(words('.usage .page-none')) && /有 3 次请求，服务未返回用量/.test(words('.usage .page-none')) && all('.panel-body .btn.primary').length === 1]]);
  actions.ask = ask;
  radio('时间范围', '30 天');
  await until(() => all('.use-bars > span').length === 30, 5000);
  // A row leads to what it names: a project to its sessions, a session to itself.
  radio('用量分布', '项目');
  await until(() => present('[data-by="project"] button.split'), 2000);
  const project = document.querySelector('[data-by="project"] button.split .ell')?.textContent ?? '';
  click('[data-by="project"] button.split');
  await until(() => present(FIELD), 3000);
  await step('sessions-usage-to-project', [['usage-to-project', () => project !== '' && document.querySelector<HTMLInputElement>(FIELD)?.placeholder.startsWith(`在 ${project}`) === true]]);
  actions.closePanel();
  await pause(200);
  click('.rail-used');
  await until(() => present('[data-by="project"]'), 5000);
  radio('用量分布', '会话');
  await until(() => present('[data-by="session"] button.split'), 2000);
  const session = document.querySelector('[data-by="session"] button.split .ell')?.textContent ?? '';
  click('[data-by="session"] button.split');
  await until(() => getState().active !== BENCH, 5000);
  await step('sessions-usage-to-session', [['usage-to-session', () => session !== '' && getState().summaries.find((one) => one.id === getState().active)?.title === session && !present('.is-usage')]]);
  actions.activate(BENCH);
  toggleSmallWindow('usage');
  await until(() => present('.use-shares'), 5000);
  radio('用量分布', '项目');
  actions.closePanel();
}
