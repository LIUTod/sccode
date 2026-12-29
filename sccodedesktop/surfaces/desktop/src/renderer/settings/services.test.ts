/** The services as a list to choose from, an address the person completes, a name for the connection. */

import { afterEach, describe, expect, it } from 'vitest';

import { readCatalog } from '../../../../../model/catalog.ts';
import { shippedCatalog } from '../../../../../model/shipped.ts';

import { addressIn, addressOf, arranged, atItsOwn, blanksIn, filled, keyFault, listed, nameFor, savedKeys, searched, servedAt, windowOf, windowsOf, wordsOf, type Provider } from './services.ts';
import { keyPageFor } from './keypages.ts';
import { familyOf, KNOWN, titleOf, usualIds } from './known.ts';
import { SPONSOR } from './sponsored.ts';
import { faultOf, troubleOf } from './trouble.ts';
import { setPrefs } from '../prefs.ts';

const model = (id: string, more: object = {}) => ({ id, thinking: false, pictures: false, ...more });
const provider = (name: string, more: object = {}): Provider => ({ id: name.toLowerCase(), name, protocol: 'openai', baseUrl: `https://${name.toLowerCase().replace(/\W/g, '')}.example/v1`, models: [model('m')], ...more }) as Provider;

describe('a model listed by its name alone', () => {
  it('reads as much as most services say; where they are even, the least; nothing where none says', () => {
    const with_ = (name: string, id: string, window?: number): Provider => provider(name, { models: [model(id, window === undefined ? {} : { window })] });
    const catalog = [with_('A', 'large-2026', 64_000), with_('B', 'maker/Large-2026', 1_000_000), with_('C', 'large-2026', 1_000_000), with_('D', 'small', 32_000), with_('E', 'small', 128_000), with_('F', 'bare')];
    expect([windowOf(catalog, 'large-2026'), windowOf(catalog, 'small'), windowOf(catalog, 'bare'), windowOf(catalog, 'large'), windowOf([], 'small')]).toEqual([1_000_000, 32_000, undefined, undefined, undefined]);
  });

  it('what its own address says of it comes before what others say; an address nothing is known of has only its own', () => {
    const catalog = [provider('A', { models: [model('large', { window: 1_000_000 }), model('small', { window: 32_000 })] })];
    const listed = { models: ['large', 'small', 'bare', 'constructor'], windows: { large: 262_144 } };
    expect([...windowsOf(listed, catalog)].sort()).toEqual([['large', 262_144], ['small', 32_000]]);
    expect([...windowsOf(listed)]).toEqual([['large', 262_144]]);
    expect([...windowsOf({ models: ['large'] })]).toEqual([]);
    expect([...windowsOf(undefined, catalog)]).toEqual([]);
  });
});

describe('choosing a service', () => {
  it('those used, the usual ones that are not among them, then all by name; servers on this computer are not among them', () => {
    const catalog = [provider('Beta'), provider('alpha'), provider('302.AI'), provider('OpenAI', { baseUrl: undefined }), provider('DeepSeek'), provider('Used'), provider('Here', { baseUrl: 'http://127.0.0.1:1234/v1' })];
    const { used, usual, all } = listed(catalog, ['Used', 'DeepSeek']);
    expect(used.map((one) => one.name)).toEqual(['DeepSeek', 'Used']);
    expect(usual.map((one) => one.name)).toEqual(['OpenAI']);
    expect(all.map((one) => one.name)).toEqual(['alpha', 'Beta', 'DeepSeek', 'OpenAI', 'Used', '302.AI']);
  });

  it('found by its name, then by a model of its', () => {
    const catalog = [provider('Router', { models: [model('large-2026'), model('small')] }), provider('Large Co'), provider('Maker', { baseUrl: undefined, models: [model('large-2026')] })];
    const hits = searched(catalog, 'large');
    expect(hits.map((hit) => [hit.provider.name, hit.models.map((one) => one.id)])).toEqual([['Large Co', []], ['Maker', ['large-2026']], ['Router', ['large-2026']]]);
    expect(searched(catalog, '  ')).toEqual([]);
    expect(searched(catalog, 'router large').map((hit) => hit.provider.name)).toEqual(['Router']);
  });

  it('models: the newest that can call tools first, those being taken away last', () => {
    expect(arranged([model('old', { released: '2025-01-01', tools: true }), model('gone', { released: '2026-09-09', deprecated: true }), model('talker', { released: '2026-12-01', tools: false }), model('new', { released: '2026-11-01', tools: true })]).map((one) => one.id)).toEqual(['new', 'old', 'talker', 'gone']);
  });

  it('an address with parts to fill in', () => {
    const address = 'https://api.example/${EXAMPLE_ACCOUNT_ID}/ai/${REGION}/v1';
    expect(blanksIn(address)).toEqual(['EXAMPLE_ACCOUNT_ID', 'REGION']);
    expect(filled(address, { EXAMPLE_ACCOUNT_ID: ' 12a ' })).toBe('https://api.example/12a/ai/${REGION}/v1');
    expect(blanksIn(undefined)).toEqual([]);
    expect(wordsOf('EXAMPLE_ACCOUNT_ID')).toBe('Example account ID');
  });

  it('a name the record can hold, not one there is', () => {
    expect(nameFor('Large 4.1 (latest)', 'Example', [])).toBe('Large 4.1');
    expect(nameFor('vendor/large-2026', 'Example', ['large-2026'])).toBe('large-2026 · Example');
    expect(nameFor('large-2026', 'Example', ['large-2026', 'large-2026 · Example'])).toBe('large-2026 · Example 2');
    expect(nameFor('2026', undefined, [])).toBe('model 2026');
  });

  it('what is wrong with a pasted key', () => {
    expect(keyFault(' sk-abc_123 \n')).toBeUndefined();
    expect(keyFault('sk-abc 123')).toBe('spaces');
    expect(keyFault('密钥：sk-abc')).toBe('letters');
  });

  it('an address as people paste it', () => {
    expect(addressOf('https://x.example/v1/chat/completions')).toBe('https://x.example/v1');
    expect(addressOf('x.example/v1/')).toBe('https://x.example/v1');
    expect(addressOf('localhost:8000/v1')).toBe('http://localhost:8000/v1');
    expect(addressOf('192.168.1.5:8000')).toBe('http://192.168.1.5:8000');
    // A computer of one's own network goes by a plain name: with http:// before it or a port after it, it is no word.
    expect(addressOf('http://gpu-box:8000/v1')).toBe('http://gpu-box:8000/v1');
    expect(addressOf('http://nas/v1')).toBe('http://nas/v1');
    expect(addressOf('gpu-box:8000/v1')).toBe('http://gpu-box:8000/v1');
    for (const bad of ['', 'word/v1', 'http://', 'not an address', 'ftp://x.example', 'word']) expect(addressOf(bad), bad).toBeUndefined();
  });

  it('an address typed where a service is looked for: told from a name when it can be nothing else, and the services that are there', () => {
    expect(addressIn('https://x.example/v1/chat/completions')).toEqual({ address: 'https://x.example/v1', sure: true });
    expect(addressIn('localhost:8000')).toEqual({ address: 'http://localhost:8000', sure: true });
    // A service may be called so.
    expect(addressIn('x.example')).toEqual({ address: 'https://x.example', sure: false });
    for (const name of ['large-4.6v', 'large-2026', 'maker/large-4.6', 'a service', 'localhost', '']) expect(addressIn(name), name).toBeUndefined();
    const catalog = [provider('Beta'), provider('Alpha'), provider('Plan', { baseUrl: 'https://alpha.example/plan/v1' }), provider('Own', { baseUrl: undefined }), provider('Blank', { baseUrl: 'https://${NAME}/v1' })];
    expect(servedAt(catalog, 'https://alpha.example/v2').map((hit) => hit.provider.name)).toEqual(['Alpha', 'Plan']);
    expect(servedAt(catalog, 'https://gamma.example')).toEqual([]);
  });

  it('a key goes out by itself only to a known service at its own address, not to one half typed', () => {
    expect(atItsOwn(SPONSOR, addressOf(SPONSOR.baseUrl))).toBe(true);
    for (const typed of ['https://todapi.wo', 'https://todapi.work.example/v1', 'http://todapi.work/v1', 'https://todapi.work/v', '']) expect(atItsOwn(SPONSOR, addressOf(typed)), typed).toBe(false);
    expect(atItsOwn(undefined, addressOf('https://x.example/v1'))).toBe(false);
  });
});

describe('the key of a service', () => {
  const at = (host: string, more: object = {}) => ({ protocol: 'openai', model: 'm', baseUrl: `https://${host}/v1`, hasKey: true, keyMask: 'sk-····0001', ...more });

  it('one already kept for it is offered once, by the connection that has it; none of another service, none where there is none', () => {
    const models = { a: at('x.example', { service: 'X', keyWith: ['b'] }), b: at('x.example', { keyWith: ['a'] }), second: at('x.example', { keyMask: 'sk-····0002' }), open: at('x.example', { hasKey: false }), other: at('y.example') };
    expect(savedKeys(models, { protocol: 'openai', baseUrl: 'https://x.example/v2' })).toEqual([
      { from: 'a', mask: 'sk-····0001', names: ['a', 'b'] },
      { from: 'second', mask: 'sk-····0002', names: ['second'] },
    ]);
    // The service of the catalogue may answer at more than one host.
    expect(savedKeys(models, { protocol: 'anthropic', baseUrl: 'https://z.example', service: 'X' }).map((one) => one.from)).toEqual(['a']);
    expect(savedKeys(models, { protocol: 'anthropic' })).toEqual([]);
  });

  it('what comes along with a pasted key is no fault; what is inside it is', () => {
    expect(keyFault(' "sk-0123" \n')).toBeUndefined();
    expect(keyFault('sk-01 23')).toBe('spaces');
    expect(keyFault('sk-密钥')).toBe('letters');
  });

  it('where keys are given out: by the host, a subscription\u2019s own page where it has one, nothing where it is not known', () => {
    expect(keyPageFor({ protocol: 'anthropic' })).toMatch(/^https:\/\/platform\.claude\.com\//);
    const [pay, plan] = ['Own', 'Own Token Plan (cn)'].map((service) => keyPageFor({ protocol: 'anthropic', baseUrl: 'https://api.minimax.cn/anthropic', service }));
    expect(pay).toContain('interface-key');
    expect(plan).toContain('token-plan');
    expect(keyPageFor({ protocol: 'openai', baseUrl: SPONSOR.baseUrl, service: SPONSOR.name })).toBe('https://todapi.work/keys');
    expect(keyPageFor({ protocol: 'openai', baseUrl: 'https://gateway.example/v1' })).toBeUndefined();
  });
});

describe('what is wrong is named: the key, the address, the model\u2019s name, or the network', () => {
  const said = (why: string, detail = '', online = true): string => troubleOf({ answered: false, why, detail } as never, 'https://x.example/v1', 'large-2027', online);
  it('a plan signed in to has no key, and nothing to be paid in: neither is spoken of', () => {
    for (const why of ['key', 'forbidden', 'credit', 'refused', 'other'] as const) {
      const failed = { answered: false, why, detail: '' } as never;
      expect(`${troubleOf(failed, 'https://api.openai.com/v1', 'large-2027', true, true)} ${faultOf(failed, true)}`).not.toMatch(/密钥|充值|余额|控制台|接口格式|地址/);
    }
  });
  it('each begins with it', () => {
    expect(said('key')).toMatch(/^密钥无效/);
    expect(said('model')).toMatch(/^模型名称有误：服务中没有 large-2027/);
    expect(said('address')).toMatch(/^服务地址有误：x\.example 有响应/);
    expect(said('unreachable', 'Connection error. (getaddrinfo ENOTFOUND x.example)')).toMatch(/^服务地址有误：找不到 x\.example/);
    expect(said('unreachable', 'Connection error. (connect ECONNREFUSED)')).toMatch(/^网络不通：无法连接 x\.example/);
    expect(said('unreachable', 'Connection error. (getaddrinfo ENOTFOUND x.example)', false)).toMatch(/^本机未连接网络/);
    expect(said('certificate')).toMatch(/^网络异常/);
    expect(said('proxy')).toMatch(/^网络不通：代理/);
    expect(said('proxy', "Connection error. (getaddrinfo ENOTFOUND x.example); the system's proxy is SOCKS (socks5://127.0.0.1:1080), which sccode cannot use")).toMatch(/^网络不通：系统设置的 SOCKS 代理暂不支持/);
  });
});

describe('services by the names people know them by, in the catalogue that comes with the program', () => {
  const catalog = readCatalog(shippedCatalog()?.catalog) as unknown as Provider[];
  const speak = (language: 'zh' | 'en'): void => setPrefs({ language });
  afterEach(() => speak('zh'));
  const found = (query: string): string[] => searched(catalog, query).map((hit) => hit.provider.id);

  it('the usual few are all in it, each once, those of where the language is spoken first', () => {
    const zh = listed(catalog, []).usual;
    expect(zh.map((one) => one.id)).toEqual([...usualIds()]);
    expect(zh.slice(0, 3).map((one) => titleOf(one.name))).toEqual(['DeepSeek', '阿里云百炼', '月之暗面']);
    speak('en');
    const en = listed(catalog, []).usual;
    expect(en.map((one) => one.id)).toEqual([...usualIds()]);
    expect(en[0]!.name).toBe('Anthropic');
    // Their names in English are the catalogue's own.
    expect(titleOf('Alibaba (China)')).toBe('Alibaba (China)');
  });

  it('in Chinese those with a Chinese name come first in the whole list, by their sound; then the others', () => {
    const titles = listed(catalog, []).all.map((one) => titleOf(one.name));
    const chinese = titles.filter((title) => /^\p{Script=Han}/u.test(title));
    expect(chinese.length).toBeGreaterThan(15);
    expect(titles.slice(0, chinese.length)).toEqual(chinese);
    expect(titles[0]).toMatch(/^阿里云百炼/);
    expect(titles[chinese.length]).toMatch(/^[Aa]/);
  });

  it.each([
    ['智谱', 'zhipuai'], ['智谱AI', 'zhipuai'], ['zhipu', 'zhipuai'], ['GLM', 'zhipuai'],
    ['通义', 'alibaba-cn'], ['通义千问', 'alibaba-cn'], ['千问', 'alibaba-cn'], ['阿里云百炼', 'alibaba-cn'], ['阿里通义', 'alibaba-cn'], ['百炼', 'alibaba-cn'], ['qwen', 'alibaba-cn'], ['dashscope', 'alibaba-cn'],
    ['豆包', 'volcengine'], ['豆包大模型', 'volcengine'], ['火山', 'volcengine'], ['火山引擎', 'volcengine'], ['字节', 'volcengine'], ['doubao', 'volcengine'],
    ['月之暗面', 'moonshotai-cn'], ['kimi', 'moonshotai-cn'], ['Kimi 开放平台', 'moonshotai-cn'], ['深度求索', 'deepseek'], ['deepseek', 'deepseek'], ['海螺', 'minimax-cn'], ['硅基流动', 'siliconflow-cn'],
    ['腾讯混元', 'tencent-tokenhub'], ['混元', 'tencent-tokenhub'], ['阶跃', 'stepfun'], ['小米', 'xiaomi'], ['魔搭', 'modelscope'], ['华为云', 'huawei-maas'], ['商汤', 'sensenova'],
    ['claude', 'anthropic'], ['gpt', 'openai'], ['chatgpt', 'openai'], ['gemini', 'google'], ['谷歌', 'google'], ['grok', 'xai'], ['openrouter', 'openrouter'],
  ])('%s finds %s first', (query, id) => {
    expect(found(query)[0]).toBe(id);
  });

  it('every name in the table is one the catalogue has now', () => {
    const [ids, names] = [new Set(catalog.map((one) => one.id)), new Set(catalog.map((one) => one.name))];
    expect(KNOWN.flatMap((one) => one.ids.filter((id) => !ids.has(id)))).toEqual([]);
    expect(KNOWN.flatMap((one) => Object.keys(one.titles ?? {}).filter((name) => !names.has(name)))).toEqual([]);
  });

  it('the maker and a model of its together; and words that are nowhere find nothing', () => {
    const hit = searched(catalog, '通义 coder')[0]!;
    expect(hit.provider.id).toBe('alibaba-cn');
    expect(hit.models.length).toBeGreaterThan(0);
    for (const nowhere of ['大模型平台密钥', '不存在的服务商', 'zzzz']) expect(found(nowhere), nowhere).toEqual([]);
  });

  it('each usual one says what it is known by, and never its own title again', () => {
    for (const one of listed(catalog, []).usual) expect(familyOf(one.id, one.name), one.id).not.toBe(titleOf(one.name));
    expect(familyOf('alibaba-cn', 'Alibaba (China)')).toBe('通义千问');
    expect(familyOf('nobody', 'Nobody')).toBeUndefined();
  });
});
