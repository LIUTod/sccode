/** English of the phrases of one area: a goal, written in the input and while it is worked on. */

export const words: Readonly<Record<string, string>> = {
  最多: 'Up to',
  '轮|unit': '{n|turn|turns}',
  '分钟|unit': '{n|minute|minutes}',
  至少设定一项预算: 'At least one budget is needed',
  '预算为大于 0 的整数': 'A budget is a whole number above zero',
  需要批准时暂停: 'Pauses for approval',
  '目标停止后恢复「默认」': 'Back to “Default” after the goal',
  '要完成的任务，逐轮执行直至完成': 'Task to complete; runs turn by turn until done',
  '要完成的任务，当前一轮结束后开始': 'Task to complete; starts when the current turn ends',
  '开始（{keys}）': 'Start ({keys})',
  '保存（{keys}）': 'Save ({keys})',
  仅本目标: 'this goal only',
  目标的各轮: 'Turns of the goal',
  没有文字回复: 'No words in reply',
  token: 'Tokens',
};
