/** English of the phrases of one area: changing the project's files. */

export const words: Readonly<Record<string, string>> = {
  // windows/files.tsx, sidedock.tsx
  未保存: 'Not saved',
  包含未保存的文件: 'Contains unsaved files',
  // windows/onefile.tsx
  编辑: 'Edit',
  '编辑（双击或 Enter）': 'Edit (double-click or Enter)',
  结束编辑: 'Stop editing',
  '结束编辑（Esc）': 'Stop editing (Esc)',
  保存: 'Save',
  '已保存。': 'Saved.',
  有未保存的修改: 'Unsaved changes',
  放弃修改: 'Discard changes',
  已放弃修改: 'Changes discarded',
  恢复: 'Restore',
  '{save} 保存，Tab 缩进，Esc 结束编辑。': '{save} saves, Tab indents, Esc stops editing.',
  '未保存：{error}': 'Not saved: {error}',
  '未保存：该文件的编码（{encoding}）不包含字符 {letters}': 'Not saved: the file’s encoding ({encoding}) has no {letters}',
  '该文件的编码无法原样写回，不能在此编辑。': 'The file’s encoding cannot be written back unchanged, so it cannot be edited here. ',
  '该文件有 {n} 行，不能在此编辑。': 'The file has {n} lines, too many to edit here. ',
  '该文件有一行长达 {n} 个字符，不能在此编辑。': 'The file has a line of {n} characters, too long to edit here. ',
  '密钥文件等受保护的文件不显示。名称后的点表示本会话修改过，绿色为新建，空心为文件夹中有改动，空心蓝点为未保存。':
    'Protected files, such as those with API keys, are not shown. A dot after a name: changed in this session; green: created; hollow: the folder contains changes; hollow blue: not saved.',
  '磁盘上的版本与你的修改': 'The version on disk and your changes',
  '该文件已从磁盘上删除，你的修改尚未保存。': 'The file was deleted from disk. Your changes are not saved.',
  '该文件在磁盘上已不是可编辑的文本，你的修改尚未保存。': 'The file on disk is no longer editable text. Your changes are not saved.',
  '该文件在磁盘上已被修改。− 为磁盘上的版本，+ 为你的修改。': 'The file changed on disk. − is the version on disk, + is yours.',
  '该文件在磁盘上已被修改，你的修改尚未保存。': 'The file changed on disk. Your changes are not saved.',
  合并两边的修改: 'Merge both',
  两处修改没有重叠: 'The two changes do not overlap',
  '两处修改没有重叠，合并后仍需保存': 'The two changes do not overlap; the result still has to be saved',
  覆盖磁盘上的版本: 'Overwrite the version on disk',
  使用磁盘上的版本: 'Use the version on disk',
  重新创建: 'Recreate',
  查看差异: 'Compare',
  返回编辑: 'Back to editing',
  在文件中查找: 'Find in file',
  // filepaper.tsx
  '{path} 的内容，按 Enter 编辑': 'Contents of {path}; press Enter to edit',
  '编辑 {path}': 'Edit {path}',
};
