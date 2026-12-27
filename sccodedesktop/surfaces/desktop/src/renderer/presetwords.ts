/**
 * The servers known beforehand, in the person's words: what each is for, what can be asked of it, and what is to be
 * known before it is let in. The record of one (`session/presets.ts`) says the rest; one that has no words here is
 * named by its program alone.
 */

import { phrase, t } from './i18n.ts';
import type { IconName } from './icons.tsx';
import type { PresetView } from './servicechain.ts';

interface PresetWords {
  readonly glyph: IconName;
  readonly what: string;
  readonly text: string;
  readonly examples: readonly string[];
  readonly note: string;
}

const WORDS: Readonly<Record<string, PresetWords>> = {
  blender: {
    glyph: 'donut',
    what: phrase('建模、材质、动画和渲染'),
    text: phrase('连接本机的 Blender。Agent 可以读取和修改打开的文件，运行 Blender 的 Python 接口，并查看渲染结果。'),
    examples: [phrase('做一间低多边形的小屋，傍晚光线，渲染一张图'), phrase('把选中的物体减到 5000 个面，保留轮廓'), phrase('检查场景中没有材质的物体并列出来')],
    note: phrase('Agent 编写的代码在 Blender 中直接运行，不受 sccode 沙箱限制，可以修改或删除文件。运行前按权限请求批准。'),
  },
  godot: {
    glyph: 'pad',
    what: phrase('场景、脚本、运行和调试游戏'),
    text: phrase('连接打开的 Godot 编辑器。Agent 可以搭建场景，编写 GDScript，运行游戏，并读取画面和日志。'),
    examples: [phrase('新建一个 2D 平台跳跃游戏，方向键移动，空格跳跃'), phrase('运行游戏，修复日志中的报错'), phrase('为主角加上受伤闪烁和击退')],
    note: phrase('Agent 编写的脚本在 Godot 中直接运行，不受 sccode 沙箱限制，可以修改或删除文件。运行前按权限请求批准。该服务自带的使用统计已关闭。'),
  },
};

export const glyphOf = (id: string): IconName => WORDS[id]?.glyph ?? 'box';
export const whatOf = (preset: PresetView): string => (WORDS[preset.id] === undefined ? t('连接本机的 {program}', { program: preset.program.name }) : t(WORDS[preset.id]!.what));
export const textOf = (preset: PresetView): string | undefined => (WORDS[preset.id] === undefined ? undefined : t(WORDS[preset.id]!.text));
export const examplesOf = (id: string): readonly string[] => (WORDS[id]?.examples ?? []).map((one) => t(one));
export const noteOf = (preset: PresetView): string => (WORDS[preset.id] === undefined ? t('Agent 在 {program} 中的操作不受 sccode 沙箱限制，运行前按权限请求批准。', { program: preset.program.name }) : t(WORDS[preset.id]!.note));

/** Where its server is brought from, by the line that starts it. */
export function broughtFrom(line: string): string | undefined {
  const git = /git\+(?:https?|ssh):\/\/(?:[^@/\s]*@)?([^/\s]+)/.exec(line)?.[1];
  return git ?? (/(?:^|\s)[\w.-]+==[\w.]+/.test(line) ? 'PyPI' : undefined);
}
