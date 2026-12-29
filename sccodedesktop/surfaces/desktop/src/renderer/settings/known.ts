/**
 * The names people know model services by. The public catalogue has each under one name in English; a person looks for
 * it by its name at home, by its maker, or by the model they have heard of. From here come the few shown first
 * (`USUAL`), the title and the short note a row has, and the words a search knows besides the catalogue's own. The one
 * place in the window where services are named; one that is not here is found and shown as the catalogue has it.
 */

import { getPrefs } from '../prefs.ts';

interface Known {
  /** Which services of the catalogue: its main one first; the others are its plans and its other addresses. */
  readonly ids: readonly string[];
  /** The family people know it by, said under its title: the same in every language, or in Chinese and in English. */
  readonly family?: string | readonly [string, string];
  /** What else is typed for it: other names, the maker, its models; Chinese ones in Latin letters too. */
  readonly also: string;
  /** Its title in Chinese, by the name the catalogue has it under (which is also how a connection keeps it). */
  readonly titles?: Readonly<Record<string, string>>;
}

export const KNOWN: readonly Known[] = [
  { ids: ['deepseek'], family: ['深度求索', 'DeepSeek'], also: '深度求索 shendu qiusuo' },
  {
    ids: ['alibaba-cn', 'alibaba', 'alibaba-coding-plan-cn', 'alibaba-token-plan-cn', 'alibaba-coding-plan', 'alibaba-token-plan'],
    family: ['通义千问', 'Qwen'],
    also: '通义千问 千问 阿里巴巴 阿里云 百炼 灵积 qwen tongyi qianwen bailian aliyun dashscope model studio',
    titles: { 'Alibaba (China)': '阿里云百炼', Alibaba: '阿里云百炼（国际）', 'Alibaba Coding Plan (China)': '阿里云百炼 Coding Plan', 'Alibaba Token Plan (China)': '阿里云百炼 Token Plan', 'Alibaba Coding Plan': '阿里云百炼 Coding Plan（国际）', 'Alibaba Token Plan': '阿里云百炼 Token Plan（国际）' },
  },
  {
    ids: ['zhipuai', 'zhipuai-coding-plan', 'zai', 'zai-coding-plan'],
    family: 'GLM',
    also: '智谱清言 智谱 glm chatglm bigmodel zhipu zai z.ai',
    titles: { 'Zhipu AI': '智谱', 'Zhipu AI Coding Plan': '智谱 Coding Plan', 'Z.AI': '智谱 Z.AI（国际）', 'Z.AI Coding Plan': '智谱 Z.AI Coding Plan（国际）' },
  },
  {
    ids: ['moonshotai-cn', 'moonshotai', 'kimi-code-plan-cn', 'kimi-code-plan-global'],
    family: ['Kimi', 'Kimi'],
    also: '月之暗面 kimi moonshot yuezhianmian',
    titles: { 'Moonshot AI (China)': '月之暗面', 'Moonshot AI': '月之暗面（国际）' },
  },
  {
    ids: ['volcengine', 'volcengine-coding-plan', 'byteplus'],
    family: ['豆包', 'Doubao'],
    also: '豆包 火山引擎 火山方舟 方舟 字节跳动 doubao huoshan bytedance volcano ark seed',
    titles: { 'Volcengine Ark': '火山方舟', 'Volcengine Ark Coding Plan': '火山方舟 Coding Plan' },
  },
  { ids: ['minimax-cn', 'minimax', 'minimax-cn-coding-plan', 'minimax-coding-plan'], family: ['海螺', 'MiniMax'], also: '海螺 稀宇科技 hailuo xiyu', titles: { 'MiniMax (minimax.cn)': 'MiniMax', 'MiniMax (minimax.io)': 'MiniMax（国际）', 'MiniMax Token Plan (minimax.cn)': 'MiniMax Token Plan', 'MiniMax Token Plan (minimax.io)': 'MiniMax Token Plan（国际）' } },
  { ids: ['siliconflow-cn', 'siliconflow'], family: ['多家开源模型', 'Open models'], also: '硅基流动 硅基 guiji liudong', titles: { 'SiliconFlow (China)': '硅基流动', SiliconFlow: '硅基流动（国际）' } },
  {
    ids: ['tencent-tokenhub', 'tencent-token-plan', 'tencent-coding-plan', 'tencent-token-plan-intl'],
    also: '腾讯云 腾讯 混元 元宝 hunyuan tengxun',
    titles: { 'Tencent TokenHub': '腾讯云 TokenHub', 'Tencent Token Plan': '腾讯云 Token Plan', 'Tencent Coding Plan (China)': '腾讯云 Coding Plan', 'Tencent Token Plan (International)': '腾讯云 Token Plan（国际）' },
  },
  {
    ids: ['stepfun', 'stepfun-ai', 'stepfun-step-plan', 'stepfun-ai-step-plan'],
    also: '阶跃星辰 阶跃 jieyue',
    titles: { 'StepFun (China)': '阶跃星辰', 'StepFun (Global)': '阶跃星辰（国际）', 'StepFun Step Plan (China)': '阶跃星辰 Step Plan', 'StepFun Step Plan (Global)': '阶跃星辰 Step Plan（国际）' },
  },
  {
    ids: ['xiaomi', 'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp', 'xiaomi-token-plan-ams'],
    also: '小米 mimo xiaomi',
    titles: { Xiaomi: '小米 MiMo', 'Xiaomi Token Plan (China)': '小米 MiMo Token Plan', 'Xiaomi Token Plan (Singapore)': '小米 MiMo Token Plan（新加坡）', 'Xiaomi Token Plan (Europe)': '小米 MiMo Token Plan（欧洲）' },
  },
  { ids: ['modelscope'], also: '魔搭社区 魔搭 moda', titles: { ModelScope: '魔搭社区' } },
  { ids: ['huawei-maas'], also: '华为云 华为 盘古 huawei pangu modelarts', titles: { 'Huawei Cloud MAAS': '华为云 MaaS' } },
  { ids: ['sensenova'], also: '商汤科技 日日新 shangtang sensetime', titles: { 'SenseNova (China)': '商汤日日新' } },
  { ids: ['longcat'], also: '美团 龙猫 meituan' },
  { ids: ['bailing'], also: '蚂蚁集团 百灵大模型 bailing ling ant', titles: { Bailing: '蚂蚁百灵' } },
  { ids: ['qiniu-ai'], also: '七牛云 qiniu', titles: { Qiniu: '七牛云' } },
  { ids: ['moark'], also: '模力方舟 gitee 码云' },
  { ids: ['kuae-cloud-coding-plan'], also: '摩尔线程 夸娥' },
  { ids: ['scnet-token-plan'], also: '国家超算互联网 超算' },
  { ids: ['anthropic'], family: 'Claude', also: 'claude opus sonnet haiku' },
  { ids: ['openai'], family: 'GPT', also: 'gpt chatgpt codex' },
  { ids: ['google'], family: 'Gemini', also: 'gemini google ai studio 谷歌' },
  { ids: ['xai'], family: 'Grok', also: 'xai x.ai grok' },
  { ids: ['openrouter'], family: ['多家模型', 'Many makers'], also: '' },
  { ids: ['meta'], also: 'llama' },
  { ids: ['nvidia'], also: 'nim 英伟达' },
  { ids: ['nova'], also: 'amazon 亚马逊' },
  { ids: ['github-copilot'], also: 'copilot 微软 microsoft' },
];

/** The few shown first, by the interface's language: those of where it is spoken before the others, at the address that serves there. */
const USUAL: Readonly<Record<'zh' | 'en', readonly string[]>> = {
  zh: ['deepseek', 'alibaba-cn', 'moonshotai-cn', 'zhipuai', 'volcengine', 'minimax-cn', 'siliconflow-cn', 'anthropic', 'openai', 'google', 'xai', 'openrouter'],
  en: ['anthropic', 'openai', 'google', 'xai', 'openrouter', 'deepseek', 'alibaba', 'moonshotai', 'zai', 'minimax'],
};

const language = (): 'zh' | 'en' => (getPrefs().language === 'en' ? 'en' : 'zh');
const byId = new Map(KNOWN.flatMap((one) => one.ids.map((id) => [id, one] as const)));
const byName = new Map(KNOWN.flatMap((one) => Object.entries(one.titles ?? {})));

export const usualIds = (): readonly string[] => USUAL[language()];
/** Which of several found stands first: the usual ones in their order, then those known here, a maker's main one before its plans. */
export function placeOf(id: string): number {
  const usual = usualIds().indexOf(id);
  return usual >= 0 ? usual : 100 + (byId.get(id)?.ids.indexOf(id) ?? 100);
}
/** Said with a service's name, and no name of any. */
export const BESIDES: readonly string[] = ['大模型', '模型', '开放平台', '平台', '官方', '官网', '密钥', '接口', '服务商', '服务'];
/** What a service is called here: its title in Chinese where it has one, else the catalogue's name for it. */
export const titleOf = (name: string): string => (language() === 'zh' ? (byName.get(name) ?? name) : name);
/** What people know it by, for its row; nothing when that would only say its title again. */
export function familyOf(id: string, name: string): string | undefined {
  const family = byId.get(id)?.family;
  const said = typeof family === 'string' ? family : family?.[language() === 'zh' ? 0 : 1];
  return said === undefined || titleOf(name).includes(said) ? undefined : said;
}
/** Every name it can be found by, in small letters. */
export const namesOf = (id: string, name: string): string => `${name} ${id} ${byName.get(name) ?? ''} ${byId.get(id)?.also ?? ''}`.toLowerCase();

/** The plans with a key of their own that the makers sell where the language is spoken. */
const PLANS: Readonly<Record<'zh' | 'en', readonly string[]>> = {
  zh: ['zhipuai-coding-plan', 'kimi-code-plan-cn', 'alibaba-coding-plan-cn', 'alibaba-token-plan-cn', 'volcengine-coding-plan', 'minimax-cn-coding-plan', 'tencent-coding-plan', 'tencent-token-plan', 'xiaomi-token-plan-cn', 'stepfun-step-plan'],
  en: ['zai-coding-plan', 'kimi-code-plan-global', 'alibaba-coding-plan', 'alibaba-token-plan', 'minimax-coding-plan', 'tencent-token-plan-intl', 'xiaomi-token-plan-sgp', 'xiaomi-token-plan-ams', 'stepfun-ai-step-plan'],
};
/** Such a plan's name in its own group: without what the group says, or where it is sold. */
export const planTitle = (name: string): string => titleOf(name).replace(/\uff08[^\uff09]*\uff09$/, '');
export const planIds = (): readonly string[] => PLANS[language()];
