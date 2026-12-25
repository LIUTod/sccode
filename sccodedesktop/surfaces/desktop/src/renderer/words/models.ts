/** English of the phrases of one area: the models in the settings, and adding one. */

export const words: Readonly<Record<string, string>> = {
  // settings/models.tsx
  '新会话用 {usual}，思考强度{thinking}；后台工作用 {background}；模型无法使用时{fallback}。': 'New sessions use {usual}, thinking {thinking}; background work uses {background}; while a model is unavailable, {fallback}.',
  '新会话用 {usual}；后台工作用 {background}；模型无法使用时{fallback}。': 'New sessions use {usual}; background work uses {background}; while a model is unavailable, {fallback}.',
  '新会话用 {usual}，思考强度{thinking}。': 'New sessions use {usual}, thinking {thinking}.',
  '新会话用 {usual}。': 'New sessions use {usual}.',
  '跟随模型设置|said': 'as set for the model',
  '同一个模型': 'the same model',
  '不更换': 'no other is used',
  '换用 {name}': '{name} is used',
  // settings/block.tsx
  '新会话|model': 'New sessions',
  '修改地址': 'Change address',
  '服务中的名称': 'Name at the service',
  '菜单中的位置': 'Place in the menu',
  '第 {n} 个，共 {all} 个': '{n} of {all}',
  '用于新会话|act': 'Use for new sessions',
  // settings/connect.tsx
  '接入 {n} 个模型': 'Connect {n} models',
  '已接入 {name}': 'Connected: {name}',
  '未能接入 {name}': 'Could not connect {name}',
  '密钥可用 · {seconds}，只保存在本机': 'The key works · {seconds}. It is kept on this computer only.',
  '搜索服务商或模型，或粘贴服务地址': 'Provider, model or address',
  '不需要密钥|line': 'No API key needed',
  '使用此地址': 'Use this address',
  '本机正在运行 {n} 个模型': '{n} {n|model|models} running on this computer',
};
