/** English of the phrases of one area: the folders a session works in beside its project. */

export const words: Readonly<Record<string, string>> = {
  // folders.tsx
  添加文件夹: 'Add a folder',
  '移除 {name}': 'Remove {name}',
  本会话的其他文件夹: 'Other folders of this session',
  '添加后，Agent 可像在项目内一样读写文件和运行命令。': 'Once added, the agent can read, write and run commands there as in the project.',
  'Agent 可像在项目内一样读写文件和运行命令，新会话沿用。': 'The agent can read, write and run commands there as in the project; new sessions use these folders too.',
  '不创建副本，直接修改原文件，改动可撤销。': 'No copy is made: the original files are changed, and changes can be undone.',
  '同时使用：{names}': 'Also in use: {names}',
  未能添加文件夹: 'Could not add the folder',
  未能移除文件夹: 'Could not remove the folder',
  '文件夹不存在。': 'The folder does not exist.',
  '不能添加整个磁盘。': 'A whole drive cannot be added.',
  '不能添加个人文件夹或其上级文件夹，可添加其中的文件夹。': 'The home folder and its parent folders cannot be added. Choose a folder inside it.',
  '此文件夹包含 sccode 的数据，不能添加。': 'This folder contains sccode’s data and cannot be added.',
  '此文件夹包含当前项目，不能添加。': 'This folder contains the project and cannot be added.',
  '此文件夹已在当前项目中。': 'This folder is already in the project.',
  '此文件夹已添加，或在已添加的文件夹中。': 'This folder, or one that contains it, has already been added.',
  // slash.ts, and the button's title
  '本会话同时在另一个文件夹中读写和执行命令': 'This session reads, writes and runs commands in another folder as well',
  // undoing.tsx
  '{turns}没有 {names} 的备份：其中命令修改的文件不会还原。': 'No backup of {names} for {turns}: files changed by commands there are not reverted.',
};
