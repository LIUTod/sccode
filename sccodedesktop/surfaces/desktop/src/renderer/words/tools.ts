/** English of the phrases of one area: the context, the budget and the members of a session. */

export const words: Readonly<Record<string, string>> = {
  // windows/context.tsx
  '已过 {n}%，下一步前压缩': 'Past {n}%; compacts before the next step',
  '约 {n}%': 'about {n}%',
  '{kind}：约 {n} token，占已用量 {percent}%': '{kind}: about {n} tokens, {percent}% of what is used',
  每轮之后的占用: 'After each turn',
  '第 {n} 轮之后 {percent}%': 'After turn {n}: {percent}%',
  '第 {n} 轮之后已压缩': 'After turn {n}: compacted',
  '第 {n} 轮压缩为摘要': 'Condensed into a summary in turn {n}',
  '摘要': 'Summary',
  // windows/budget.tsx
  设上限: 'Set a limit',
  更改: 'Change',
  '输出速度：最近 5 次，从开始回复算起': 'Output speed: last 5 replies, from when they begin',
  // ---------- turning back
  '轮数': 'Turns',
  现在: 'Now',
  回到这里: 'Back to here',
  回退位置: 'Where to go back to',
  '向上拖动，或按 ↑，选择回退位置': 'Drag up or press ↑ to choose where to go back to',
  '第 {n} 轮之后': 'After turn {n}',
  对话开头: 'Start of the conversation',
  '第 {turns} 轮：无文件改动': 'Turns {turns}: no file changes',
  逐轮显示: 'Show each turn',
  还原: 'Restore',
  '还原 {n}': 'Restore {n}',
  '删除 {n}': 'Delete {n}',
  '保留 {n}': 'Keep {n}',
  // members.tsx, membercolumns.tsx
  '与本会话共用。停止本会话时，成员一并停止。': 'Shared with this session. Stopping this session stops its members too.',
  在标签中打开: 'Open in a tab',
  '收起 {name}': 'Put {name} away',
  过程: 'Process',
  '未能打开会话：{error}': 'Could not open the session: {error}',
};
