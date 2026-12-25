/**
 * Where a service gives out its keys, by the host its models answer at. Only pages the service's own documentation
 * names, each opened and checked; one that is not here has only the link to its documentation.
 */

import { hostAt, type Reached } from '@sccode/session/keys';

interface Pages {
  readonly keys: string;
  /** Where the key of a subscription is, when that is another page than the one for use as you go. */
  readonly plan?: string;
}
const PAGES: Readonly<Record<string, Pages>> = {
  'api.anthropic.com': { keys: 'https://platform.claude.com/keys/api-keys' },
  'api.openai.com': { keys: 'https://platform.openai.com/api-keys' },
  'generativelanguage.googleapis.com': { keys: 'https://aistudio.google.com/api-keys' },
  'api.deepseek.com': { keys: 'https://platform.deepseek.com/api_keys' },
  'api.moonshot.cn': { keys: 'https://platform.kimi.com/console/api-keys' },
  'api.moonshot.ai': { keys: 'https://platform.kimi.ai/console/api-keys' },
  'open.bigmodel.cn': { keys: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys' },
  'api.z.ai': { keys: 'https://z.ai/manage-apikey/apikey-list' },
  'dashscope.aliyuncs.com': { keys: 'https://bailian.console.aliyun.com/cn-beijing/settings/api-key' },
  'dashscope-intl.aliyuncs.com': { keys: 'https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key' },
  'api.minimax.cn': { keys: 'https://platform.minimax.cn/user-center/basic-information/interface-key', plan: 'https://platform.minimax.cn/user-center/payment/token-plan' },
  'api.minimax.io': { keys: 'https://platform.minimax.io/user-center/basic-information/interface-key', plan: 'https://platform.minimax.io/user-center/payment/token-plan' },
  'api.siliconflow.cn': { keys: 'https://cloud.siliconflow.cn/account/ak' },
  'api.siliconflow.com': { keys: 'https://cloud.siliconflow.com/account/ak' },
  'openrouter.ai': { keys: 'https://openrouter.ai/settings/keys' },
  'api.stepfun.com': { keys: 'https://platform.stepfun.com/interface-key' },
  'api.stepfun.ai': { keys: 'https://platform.stepfun.ai/interface-key' },
  'ark.cn-beijing.volces.com': { keys: 'https://ark.volcengine.com/region:cn-beijing/apiKey' },
  'router.huggingface.co': { keys: 'https://huggingface.co/settings/tokens' },
  'api.fireworks.ai': { keys: 'https://app.fireworks.ai/settings/users/api-keys' },
  'ollama.com': { keys: 'https://ollama.com/settings/keys' },
  'api.novita.ai': { keys: 'https://novita.ai/settings/key-management' },
  'todapi.work': { keys: 'https://todapi.work/keys' },
  'api.todapi.lol': { keys: 'https://todapi.work/keys' },
  'api.longcat.chat': { keys: 'https://longcat.chat/platform/api_keys' },
};

export function keyPageFor(to: Reached): string | undefined {
  const pages = PAGES[hostAt(to) ?? ''];
  return pages === undefined ? undefined : / plan\b/i.test(to.service ?? '') ? (pages.plan ?? pages.keys) : pages.keys;
}
