/**
 * Finding by itself: when a session begins, the earlier ones of its project that are
 * clearly about the same thing, by the words of what the person first said. The model forgets to look; what it makes
 * of them is its own judgement, so it is only told where they are. A loose match costs more than none: it is read,
 * paid for, and leads away. So the words any request has count for nothing, and what is left must mostly be there.
 */

import { parts, pieces, type Piece, type Search } from '@sccode/home/store';

import type { Earlier } from './found.ts';

/** At most this many sessions, each at the turn most alike. */
export const MOST_EARLIER = 3;
/** Of the weight of what a request is about (a rare word weighs more), a turn must hold this much. */
const SHARE = 0.5;
/** A long request says more than its subject. The other way round then: this much of what the earlier session began with is in it. */
const HELD = 0.6;
const HELD_COMMON = 6;
/** What they have in common must come to two words: a character of Chinese is 1, a word of letters 2, a name in code 4. */
const COMMON = 4;
/** One less alike than this, beside the most alike, is left out. */
const BESIDE = 0.6;
/** A request is known by its beginning. */
const WORDS = 40;

/**
 * Characters that only join others in Chinese: the words on either side of them are not one. Those that are also part
 * of words that name something (会话, 内容 … ) join only where they are not.
 */
const JOINTS =
  /[的了吗嗎呢吧啊呀嘛么麼是把被將将和與与及或也就都很太你我他她它们們这這那哪谁誰另又再还還在让讓没沒着給给從从每不裡]|会(?![话話议議员員计計])|會(?![話議員計])|(?<![重需主])要(?![求素点點])|到(?![期达達])|[对對](?![话話象齐齊比应應])|(?<![功智性])能(?![力源])|(?<![使应應常通])用(?![户戶例法途])|下(?![载載拉])|里(?!程)|[个個](?![人性])|[条條](?![件目])|有(?![效限序])|[请請](?!求)|[为為](?!空)|得/gu;
/** Words that any request to an agent may have, whatever it is about (Chinese; taken out before the joints). */
const COMMON_ZH =
  /一下|一直|一些|一个|一個|一样|一樣|看看|帮忙|幫忙|麻烦|麻煩|谢谢|謝謝|怎么|怎麼|什么|什麼|为什么|為什麼|如何|多长时间|多長時間|多久|多少|哪里|哪裡|这个|這個|那个|那個|可以|能不能|是不是|有没有|有沒有|需要|现在|現在|然后|然後|还有|還有|还是|還是|如果|但是|因为|因為|所以|就是|不要|没有|沒有|已经|已經|应该|應該|继续|繼續|开始|開始|重新|直接|自动|自動|所有|全部|整个|整個|自己|东西|東西|时候|時候|地方|情况|情況|问题|問題|原因|项目|項目|工程|代码|代碼|程序|文件|文件夹|文件夾|功能|修改|修复|修復|修好|修正|改成|改为|改為|换成|換成|添加|增加|加上|删除|刪除|去掉|实现|實現|检查|檢查|查查|查一下|处理|處理|优化|優化|更新|调整|調整|完成|运行|運行|执行|執行|测试|測試|报错|報錯|错误|錯誤|失败|失敗|正常|不对|不對|昨天|今天|上次|之前|刚才|剛才|线上|線上|本地|老是|偶尔|偶爾/gu;
/** The same in English. */
const COMMON_EN: ReadonlySet<string> = new Set(
  (
    'the a an and or but if then than so as of to in on at for from with without by into onto over under up out off about is are was were be been being am it its this that these those there here i you we they he she me my your our us them their his her ' +
    'please can could would should will shall may might must do does did done doing not no yes ok how what why when where which who whom whose whatever just also only still even again now today yesterday back too very much many more most less some any all every each other another same new old last next first ' +
    'make makes made making get gets got getting use uses used using add adds added adding fix fixes fixed fixing check checks look looks looking see seen show find finds found run runs running ran change changes changed changing update updates updated write writes wrote read reads move moves moved put set sets let lets try tries tried need needs want wants help work works working keep go goes went going take give tell know think start stop continue finish finished create remove delete rename replace improve ' +
    'file files folder code project repo repository app program script function functions thing things way bit lot test tests testing bug bugs issue issues error errors problem problems fail fails failed failing broken break breaks wrong right good bad better nice thanks thank hello hey hi don doesn didn isn aren wasn won can cannot ll ve re long short big small large many time times one two three'
  ).split(' '),
);

const HAN = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}]/u;

/** What a request is about: its pieces (`pieces.ts`) but for the words any request has, each with where it stands. */
function subject(text: string): Piece[] {
  const kept = text
    .slice(0, 2000)
    .replace(COMMON_ZH, (one) => ' '.repeat(one.length))
    .replace(JOINTS, ' ');
  const found: Piece[] = [];
  const seen = new Set<string>();
  for (const piece of pieces(kept)) {
    // A word of one or two letters says too little, and so does a figure, unless it is long enough to name something.
    const says = HAN.test(piece.text) || (piece.text.length >= 3 && !COMMON_EN.has(piece.text) && (!/^\d+$/.test(piece.text) || piece.text.length > 4));
    if (piece.last === true || !says) continue;
    if (!seen.has(piece.text) && seen.size >= WORDS) break;
    seen.add(piece.text);
    found.push(piece);
  }
  return found;
}
export const topic = (text: string): string[] => [...new Set(subject(text).map((piece) => piece.text))];

/** The earlier sessions that are clearly about what these words are about, the most alike first; none when none is. */
export function earlier(search: Search, text: string, where: { readonly project: string | readonly string[]; readonly session: string }): Earlier[] {
  const about = subject(text);
  if (about.length === 0) return [];
  const { hits, weights } = search.like([...new Set(about.map((piece) => piece.text))], { project: where.project, except: where.session, limit: 30 });
  const best = new Map<string, { readonly hit: Earlier; readonly share: number }>();
  for (const hit of hits) {
    if (best.has(hit.session)) continue;
    /** The characters of the request that what they share covers, and what its words of letters come to. */
    const covered = new Set<number>();
    const words = new Map<string, number>();
    for (const piece of about) {
      if (!hit.shared.has(piece.text)) continue;
      if (HAN.test(piece.text)) for (let at = piece.from; at < piece.to; at += 1) covered.add(at);
      else words.set(piece.text, parts(text.slice(piece.from, piece.to)).length > 0 ? 4 : 2);
    }
    const common = covered.size + [...words.values()].reduce((sum, one) => sum + one, 0);
    let held = 0;
    let whole = 0;
    const counted = new Set<string>();
    for (const piece of about) {
      if (counted.has(piece.text)) continue;
      // Two characters where one word ends and the next begins (`录超` in 登录超时), both words shared: nothing is missing.
      if (!hit.shared.has(piece.text) && HAN.test(piece.text) && covered.has(piece.from) && covered.has(piece.to - 1)) continue;
      counted.add(piece.text);
      const weight = weights.get(piece.text) ?? 0;
      whole += weight;
      if (hit.shared.has(piece.text)) held += weight;
    }
    const share = whole === 0 ? 0 : held / whole;
    const began = topic(hit.began);
    const inside = began.filter((word) => weights.has(word)).length / Math.max(1, began.length);
    if (!((common >= COMMON && share >= SHARE) || (common >= HELD_COMMON && inside >= HELD))) continue;
    best.set(hit.session, { share: Math.max(share, inside), hit: { session: hit.session, turn: hit.turn, day: hit.at.slice(0, 10), who: hit.who === 'person' ? 'person' : 'agent', text: hit.snippet.text } });
  }
  const all = [...best.values()].sort((a, b) => b.share - a.share);
  const top = all[0]?.share ?? 0;
  return all.filter((one) => one.share >= top * BESIDE).slice(0, MOST_EARLIER).map((one) => one.hit);
}
