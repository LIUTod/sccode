/** English of the phrases of one area: the context, the budget and the members of a session. */

export const words: Readonly<Record<string, string>> = {
  // windows/context.tsx
  '已过 {n}%，下一次请求前压缩': 'Past {n}%; compacts before the next request',
  '约 {n}%': 'about {n}%',
  '{kind}：约 {n} token，占已用量 {percent}%': '{kind}: about {n} tokens, {percent}% of what is used',
  每轮之后的占用: 'After each turn',
  '第 {n} 轮之后 {percent}%': 'After turn {n}: {percent}%',
  '第 {n} 轮之后已压缩': 'After turn {n}: compacted',
  '第 {n} 轮生成了交接摘要': 'A handoff summary was written in turn {n}',
  交接: 'Handoff',
  // windows/budget.tsx
  设上限: 'Set a limit',
  更改: 'Change',
  '输出速度：最近 5 次请求，不含首字等待': 'Output speed: last 5 requests, excluding the wait for the first token',
};
