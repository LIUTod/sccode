/**
 * Whether an answer without a call ends the turn, as far as its form tells: it does, unless it holds nothing, a call
 * written as words, or words that stop at a step they announce. The model takes that step for one under way, and the
 * person is left waiting: what the model is told is only that nothing came of it. Whether the work is done stays the
 * model's to say: asked again, it goes on or ends. In doubt it is an end: advice to the person, or what the model said
 * it leaves alone, taken for a step of its own would have it do what no one asked for.
 */

import type { TurnLeft } from '@sccode/home/format';

import type { Answer } from './types.ts';

/** What an answer that is no end left undone, and what the model is told of it; undefined for one that is. */
export function noEnd({ said, written }: Pick<Answer, 'said' | 'written'>): { readonly left: TurnLeft; readonly told: string } | undefined {
  if (written === true) return { left: 'written', told: 'That answer held a tool call written as words: it reached no tool, and nothing of it was run. The turn goes on.' };
  const text = said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  if (text.trim() === '') return { left: 'empty', told: 'That answer came back empty: no words and no tool call. The turn goes on.' };
  if (announces(text)) return { left: 'named', told: 'That answer ended by naming a next step, with no tool call in it: nothing of that step was done. The turn goes on; it ends with an answer that is done, or that waits for the person.' };
  return undefined;
}

/** Whether words end at a step their writer is about to take: at a colon with nothing after it, or saying so of itself. */
export function announces(text: string): boolean {
  // Code at the end is what was to be shown, whatever its last line is.
  if (/(?:```|~~~)\s*$/u.test(text)) return false;
  const words = text.replace(/[\s*_`]+$/u, '');
  if (/[:：]$/u.test(words)) return true;
  if (/[?？]$/u.test(words)) return false;
  const sentences = words.split(/\n+|(?<=[。！!？?])(?=[^。！!？?])|(?<=\.)\s+/u);
  const last = sentences.pop() ?? '';
  const clauses = clausesOf(last);
  if (NOT_YET.test(clauses.join(', '))) return false;
  const at = clauses.findIndex((clause) => SAYS.some((one) => one.test(clause)) && !DONE.test(clause));
  if (at < 0) return false;
  // It goes on once the person has done what it asks of them: 请先告诉我用哪个，我再继续.
  const ahead = clauses.slice(0, at);
  if (ahead.some((clause) => ASKS.test(clause))) return false;
  return !AFTER.test(clauses[at]!) || !(ahead.some((clause) => THEIRS.test(clause)) || sentences.some((sentence) => clausesOf(sentence).some((clause) => ASKS.test(clause))));
}
/** What a sentence is made of, without what asks for no more than a moment. */
const clausesOf = (sentence: string): string[] =>
  sentence
    .split(/[，,；;、]/u)
    .map((clause) => clause.replace(/^[\s*_`>#\-–—]+/u, ''))
    .filter((clause) => !MOMENT.test(clause));

/** 请稍等, 给我一点时间, "give me a moment": no one is waited for. */
const MOMENT =
  /^(?:请|麻烦)?[你您]?(?:再|先|耐心)*(?:稍?等等?我?|稍候|多?给我)\s*(?:[一几两半\d]*\s*(?:个|点儿?|些)?\s*(?:下|时间|会儿?|片刻|分钟|秒钟?|小时)+)?[。！!….~～]*$|^(?:please )?(?:wait|hold on|hang on|bear with me|one moment|(?:just )?(?:give|allow) me|just)(?: just)?(?: for)?(?: (?:a few|a|one|some|another)(?: more)? (?:moment|minute|second|sec|bit|time|while)s?)?(?: please)?[.!…]*$/iu;

const WORK = '看|查|读|跑|改|写|测|试|装|找|搜|修|建(?!议)|加|删|补|运行|执行|确认|处理|实现|验证|更新|打开|创建|生成|分析|排查|核对|梳理|整理|启动|重启|定位|对比|动手|开始|继续|调整|重构|了解|熟悉|做';
const DOES = 'check|look|take a|run|start|begin|investigate|fix|update|read|search|open|try|inspect|review|test|write|create|add|implement|find|explore|examine|debug|verify|edit|change|install|build|make|fetch|analy[sz]e|rename|remove|move|refactor|set up|apply|trace|compare|continue|proceed|get|do';
/** What may stand before the step, up to so many characters: nothing that turns it into what it will not do. */
const before = (most: number, but = ''): string => `(?:(?!不|别|没${but})[^。]){0,${String(most)}}?`;
const SAYS: readonly RegExp[] = [
  // Of itself, with a word for "now": 我来看一下, 接下来我先跑测试, 让我检查. What "we" are to do may be a plan to agree on: 我们先做登录.
  new RegExp(`^(?:那么?|现在|接下来|下面|下一步|首先|然后|接着)?(?:我(?:现在|接下来|下面)?(?:就|会|将|要|准备)?(?:这就|马上|立刻|立即|现在|先|来|去|开始|接着|继续|再)+|我们(?:现在|接下来|下面|先|再)*(?:来|这就|马上)|让我)${before(16)}(?:${WORK})`, 'u'),
  // Without a word for itself, only what can be neither advice nor how things stand: 正在处理, 马上改, 这就去看; not 接下来重启, 正在运行的有三个.
  new RegExp(`^(?:正在|马上|这就|现在开始)(?:去|来)?${before(8, '|能|可|要|需|的')}(?:${WORK})(?!的|着|中|[:：])`, 'u'),
  new RegExp(`^(?:(?:ok(?:ay)?|sure|now|next|first|then|great|alright|so|and)\\s+)*(?:let me|let's|i'll|i’ll|i will|i'm going to|i’m going to|i am going to|i'm about to)\\s+(?:(?:now|first|then|next|just|also|quickly|start by|begin by|go ahead and)\\s+)*(?:${DOES})\\b`, 'iu'),
  /^(?:now |next )?(?:checking|running|reading|looking|searching|fixing|updating|testing|writing|building|installing|opening|creating|starting)\b.*(?:\bnow|…|\.\.\.)$/iu,
];
/** What the model looks into or settles for itself: "confirm the root cause", "pick the simplest fix". */
const OWN = '(?:root )?causes?|reasons?|bugs?|issues?|problems?|fix|hypothesis|theory|assumptions?|repro(?:duction)?|behaviou?r|simplest|smallest|easiest|safest';
/** Asked of the person: to tell, give, choose, allow or do something. Not 请求, 请注意 or "please note", which ask for nothing. */
const ASKS = new RegExp(
  [
    '^(?:(?:那么?|所以|不过|但是?|现在|先)\\s*)*(?:请(?!求|放心|看|稍|注意|留意|记住|参[考阅见]|见|知悉|忽略|允许我(?!们)|耐心|谅解|原谅)|麻烦(?!在|的|是|了)|劳驾|烦请|(?:请.{0,40})?(?:告诉|回复|答复|通知)我(?!们)|[跟和]我说|(?:发|传|贴|交)?给我(?!的|们)|发我|把.{1,30}(?:发|传|贴|交|告诉)(?:给)?我(?!们))',
    `^(?:(?:so|but|and|now|first)\\s+)*(?:please\\b(?! (?:hold|bear|note|see|ignore|allow me|excuse|forgive|remember|be (?:aware|patient|advised))\\b)|(?:tell|give|send|show) me\\b|(?:choose|pick|confirm|decide|specify|provide)\\b(?!.*\\b(?:${OWN})\\b))`,
  ].join('|'),
  'iu',
);
/** The person's too, where what comes after it is 我再: 选一个方案，我再开始. Not what the model sees to itself: 先确认原因，我再改. */
const THEIRS = /^(?:(?:那么?|所以|现在|首先|先)\s*)*(?:确认|选|挑|决定|指定|提供|填|登录|授权|允许|同意|批准)(?!.*(?:原因|根因|问题|测试|通过|复现|结果|影响|改动|代码|日志|接口|行为|逻辑|情况|没有|已|了|最))/u;
/** What follows on something before it: 我再继续, then I'll. */
const AFTER = /^(?:然后|之后)?我们?(?:就|才|会|将)*再|^(?:and )?then\b/iu;
/** Done, not about to be: 我先跑了一遍. */
const DONE = /已|刚|了(?!解)/u;
/** Advice, an offer, a condition, a wait, a goodbye, or what is left for another time: what comes next is someone else's. */
const NOT_YET = /如果|要是|的话|是否|要不要|需要的?时候|可以|建议|推荐|只需|即可|就行|先不|暂不|暂时不|不会|不再|不动|等|你|您|先到这|先这样|稍后|稍候|之后|以后|后续|下次|下一?个?版|完成后|结束后|\b(?:if|whether|unless|once|when|until|wait|you|your|know|anytime|later|after|afterwards|nothing|recommend|suggest|separate|future|follow-?up)\b/iu;
