/** English of the instruments over the workbench (`gauges.tsx`). */

export const words: Readonly<Record<string, string>> = {
  仪表: 'Instruments',
  速度: 'Speed',
  内存: 'Memory',
  'sccode 占用 {cpu} · {memory}': 'sccode: {cpu} · {memory}',
  未连接网络: 'No network',
  经系统代理: 'Through the system proxy',
  未使用系统代理: 'No system proxy',
  '达到 {handoff}% 时自动压缩': 'Compacted automatically at {handoff}%',
  '已压缩，下一步后更新': 'Compacted; updated after the next step',
  '最近几次的输出速度，从开始回复算起': 'Output speed of the latest replies, from when they begin',
  '各会话最近几次的输出速度相加，从开始回复算起': 'Output speeds of the sessions’ latest replies added up, from when they begin',
  '最近一次；柱形为最近 {n} 次': 'The latest one; the bars are the last {n}',
  '最近一次；柱形为该模型最近几次': 'The latest one; the bars are that model’s last ones',
  '最近 {n} 次': 'last {n}',
  '本会话读取的内容中，来自缓存的比例': 'How much of what this session read came from the cache',
  '本会话|cache': 'this session',
  '占用最高的 {n} 个会话': 'The {n} fullest sessions',
  '各模型开始回复用时': 'Time to reply by model',
};
