/**
 * How services that speak OpenAI's chat API have thinking turned on and off: the API names efforts and no more, and
 * each service added a word of its own. Told from the address, else from whose model it is: a gateway passes the
 * model's own word through.
 */

export type ThinkingSwitch =
  /** `thinking: { type: 'enabled' | 'disabled' }` */
  | 'thinking'
  /** `enable_thinking: true | false` */
  | 'enable_thinking'
  /** `reasoning: { effort } | { enabled }`, for every model alike */
  | 'reasoning'
  /** Nothing but `reasoning_effort`. */
  | 'effort';

const BY_ADDRESS: readonly (readonly [RegExp, ThinkingSwitch])[] = [
  [/openrouter\.ai/, 'reasoning'],
  [/api\.openai\.com|openai\.azure\.com|api\.x\.ai|groq\.com/, 'effort'],
  [/deepseek\.com|bigmodel\.cn|api\.z\.ai|moonshot\.|volces\.com|xiaomimimo\.com/, 'thinking'],
  [/aliyuncs\.com|siliconflow\.|modelscope\.cn/, 'enable_thinking'],
];
const BY_MODEL: readonly (readonly [RegExp, ThinkingSwitch])[] = [
  [/deepseek|glm|kimi|doubao|mimo/, 'thinking'],
  [/qwen|qwq/, 'enable_thinking'],
];

export function thinkingSwitch(baseUrl: string | undefined, model: string): ThinkingSwitch {
  const at = (baseUrl ?? '').toLowerCase();
  const name = model.toLowerCase();
  return BY_ADDRESS.find(([known]) => known.test(at))?.[1] ?? BY_MODEL.find(([known]) => known.test(name))?.[1] ?? 'effort';
}

/** What the request says beside its messages. `undefined` efforts: the service was asked for nothing it does not name. */
export function thinkingFields(way: ThinkingSwitch, asked: { readonly effort?: string | undefined; readonly on?: boolean | undefined }): Record<string, unknown> {
  const { effort, on } = asked;
  if (way === 'reasoning') return effort !== undefined ? { reasoning: { effort } } : on === undefined ? {} : { reasoning: { enabled: on } };
  return {
    ...(on === undefined || way === 'effort' ? {} : way === 'thinking' ? { thinking: { type: on ? 'enabled' : 'disabled' } } : { enable_thinking: on }),
    ...(effort === undefined ? {} : { reasoning_effort: effort }),
  };
}
