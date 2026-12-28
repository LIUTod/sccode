/**
 * Every setting by name: which section it is in, what it is called, what it does, and the other words someone may look
 * for it by. The sections draw their rows from here and the search looks through here, so the two cannot differ.
 */

import { EN, phrase, t } from '../i18n.ts';
import { bridge } from '../bridge.ts';
import type { IconName } from '../icons.tsx';
import type { PageId, SectionId } from './nav.ts';

export interface Section {
  readonly id: SectionId;
  readonly name: string;
  readonly icon: IconName;
}
/** In the order they stand in at the left of the window. */
export const SECTIONS: readonly Section[] = [
  { id: 'general', name: phrase('通用'), icon: 'sliders' },
  { id: 'look', name: phrase('外观'), icon: 'look' },
  { id: 'models', name: phrase('模型|tool'), icon: 'chip' },
  { id: 'permissions', name: phrase('权限|section'), icon: 'shield' },
  { id: 'memory', name: phrase('记忆'), icon: 'book' },
  { id: 'data', name: phrase('数据'), icon: 'disk' },
  { id: 'about', name: phrase('关于'), icon: 'info' },
];
/** Pages opened from a line of a section: what each is called, and whose it is. */
export const PAGES: Readonly<Record<Exclude<PageId, SectionId>, { readonly name: string; readonly of: SectionId }>> = {
  keys: { name: phrase('快捷键'), of: 'general' },
  computer: { name: phrase('本机环境'), of: 'about' },
  connect: { name: phrase('添加模型'), of: 'models' },
};
/** A page's name and the section it belongs to. */
export function pageOf(id: PageId): { readonly name: string; readonly section: Section; readonly own: boolean } {
  const own = PAGES[id as keyof typeof PAGES];
  const section = SECTIONS.find((one) => one.id === (own?.of ?? id))!;
  return { name: own?.name ?? section.name, section, own: own !== undefined };
}

export interface Entry {
  readonly section: SectionId;
  readonly name: string;
  readonly note?: string;
  /** Other words for it, not shown. */
  readonly words?: string;
  /** Only there with what it goes with: a search does not find it. */
  readonly within?: true;
  /** On this system only; on every one but this. */
  readonly only?: string;
  readonly never?: string;
}

export const ENTRIES = {
  theme: { section: 'look', name: phrase('主题'), words: phrase('深色 浅色 夜间 跟随系统 壁纸') },
  accent: { section: 'look', name: phrase('强调色'), note: phrase('用于运行状态、链接和焦点'), words: phrase('颜色 蓝 紫 青 粉 石墨') },
  background: { section: 'look', name: phrase('壁纸'), note: phrase('支持拖入、粘贴或选择图片'), words: phrase('背景 图片 皮肤') },
  apart: { section: 'look', name: phrase('两种主题分别设置'), note: phrase('浅色和深色主题各用一张壁纸'), words: phrase('壁纸 背景') },
  tone: { section: 'look', name: phrase('明暗'), note: phrase('文字和底色的明暗，内置壁纸随之切换'), words: phrase('壁纸 浅色 深色 跟随系统 跟随图片') },
  fit: { section: 'look', name: phrase('显示方式'), words: phrase('壁纸 铺法 铺满 适应 平铺 居中') },
  place: { section: 'look', name: phrase('位置'), note: phrase('拖动预览，选择图片显示的部分'), within: true },
  enlarge: { section: 'look', name: phrase('放大'), within: true },
  through: { section: 'look', name: phrase('壁纸可见度'), note: phrase('界面透出壁纸的程度'), words: phrase('壁纸透明度 通透度 背景') },
  shadow: { section: 'look', name: phrase('文字阴影'), note: phrase('加在文字周围，提高文字对比度'), words: phrase('壁纸 字体 阴影 描边') },
  veil: { section: 'look', name: phrase('底色遮罩'), note: phrase('叠加在壁纸上，提高文字对比度'), words: phrase('壁纸 对比度 薄纱') },
  blur: { section: 'look', name: phrase('模糊'), words: phrase('壁纸 虚化') },
  dim: { section: 'look', name: phrase('变暗'), words: phrase('壁纸 亮度 压暗') },
  saturation: { section: 'look', name: phrase('饱和度'), words: phrase('壁纸 颜色') },
  zoom: { section: 'look', name: phrase('界面大小'), note: phrase('同时缩放文字和控件'), words: phrase('缩放 字号') },
  text: { section: 'look', name: phrase('对话字号'), note: phrase('对话正文的字号，不改变界面大小'), words: phrase('字体 文字大小') },
  code: { section: 'look', name: phrase('代码字号'), note: phrase('代码块和行内代码'), words: phrase('字体 文字大小') },
  density: { section: 'look', name: phrase('对话间距'), note: phrase('段落、消息和行之间的距离'), words: phrase('行高 紧凑 宽松') },
  still: { section: 'look', name: phrase('减少动态效果'), note: phrase('界面切换时不使用移动和缩放'), words: phrase('动画 无障碍') },
  systemBar: { section: 'look', name: phrase('使用系统标题栏'), note: phrase('标题栏和窗口按钮由系统绘制'), words: phrase('窗口 边框'), only: 'linux' },
  connections: { section: 'models', name: phrase('已接入的模型'), words: phrase('密钥 服务 地址 测试 顺序 移除') },
  connect: { section: 'models', name: phrase('添加模型'), words: phrase('接入 密钥 服务商 目录 本机模型 兼容接口') },
  defaultModel: { section: 'models', name: phrase('默认模型'), note: phrase('用于新会话') },
  usualThinking: { section: 'models', name: phrase('思考强度'), note: phrase('用于新会话'), words: phrase('默认 推理 深度') },
  backgroundModel: { section: 'models', name: phrase('后台模型'), note: phrase('用于整理 Agent 笔记等后台工作'), words: phrase('小模型 整理') },
  fallbackModel: { section: 'models', name: phrase('备用模型'), note: phrase('当前模型持续无法使用时，本轮由备用模型继续'), words: phrase('后备 故障 繁忙 切换模型') },
  mode: { section: 'permissions', name: phrase('权限模式'), words: phrase('新会话 默认 批准 自动 完全放行') },
  rules: { section: 'permissions', name: phrase('规则'), note: phrase('不再请求批准的操作和始终禁止的操作'), words: phrase('允许 禁止 命令 文件夹 网站') },
  personal: { section: 'memory', name: phrase('个人说明'), note: phrase('全部项目的会话都会读取'), words: phrase('偏好 习惯 指令 规则 提示词 AGENTS.md') },
  keep: { section: 'memory', name: phrase('自动记录 Agent 笔记'), note: phrase('会话结束后提取可复用的内容'), words: phrase('记忆 Agent 笔记') },
  lookBack: { section: 'memory', name: phrase('自动查找以前的会话'), note: phrase('新会话开始时附上相关的以前会话，查找使用 token'), words: phrase('记忆 历史 以前') },
  grow: { section: 'memory', name: phrase('自动改进工作方式'), note: phrase('试用新的工作方式和 Agent 编写的技能；撤销、停止、更正增多时自动恢复原样'), words: phrase('成长 工作方式 试用') },
  tellKey: { section: 'general', name: phrase('待处理'), note: phrase('请求批准、提出问题或网页要求人工验证时通知'), words: phrase('提醒 系统通知 待批准 待回答 人工验证') },
  tellDone: { section: 'general', name: phrase('一轮完成'), note: phrase('已完成、失败或预算用完时通知'), words: phrase('提醒 系统通知 结束') },
  import: { section: 'data', name: phrase('从其他平台导入'), words: phrase('导入 会话 Agent 笔记 技能 迁移') },
  stay: { section: 'general', name: phrase('关闭窗口后继续运行'), note: phrase('会话和定时任务在后台继续'), words: phrase('常驻 后台 退出 服务') },
  login: { section: 'general', name: phrase('登录后自动启动'), note: phrase('登录系统后在后台启动，不打开窗口'), words: phrase('开机 自启动 常驻 后台') },
  awake: { section: 'general', name: phrase('运行任务时不休眠'), note: phrase('合上屏幕或手动睡眠仍然生效'), words: phrase('睡眠 休眠 电源 电池 后台') },
  tray:
    bridge.platform === 'darwin'
      ? { section: 'general', name: phrase('在菜单栏显示图标'), note: phrase('点击图标打开小窗，右键打开菜单'), words: phrase('托盘 状态栏') }
      : { section: 'general', name: phrase('关闭窗口后保留在托盘'), note: phrase('任务继续运行，可从托盘图标打开窗口'), words: phrase('托盘 状态栏') },
  trayCount: { section: 'general', name: bridge.platform === 'darwin' ? phrase('图标旁显示待处理数') : phrase('图标上显示待处理数'), note: phrase('关闭时，有待处理项以圆点表示'), words: phrase('托盘 状态栏') },
  trayWork: { section: 'general', name: phrase('显示进行中'), words: phrase('托盘 状态栏 小窗'), never: 'linux' },
  trayNext: { section: 'general', name: phrase('显示接下来'), words: phrase('托盘 状态栏 小窗') },
  trayAsk: { section: 'general', name: phrase('显示输入框'), note: phrase('不打开主窗口开始新会话'), words: phrase('托盘 状态栏 小窗'), never: 'linux' },
  trayUsed: { section: 'general', name: phrase('显示今天的用量'), words: phrase('托盘 状态栏 小窗'), never: 'linux' },
  computer: { section: 'about', name: phrase('本机环境'), words: phrase('沙箱 代理 命令行 浏览器') },
  version: { section: 'about', name: phrase('版本') },
  update: { section: 'about', name: phrase('检查更新'), words: phrase('升级 新版本') },
  autoUpdate: { section: 'about', name: phrase('自动下载更新'), note: phrase('有新版本时在后台下载，不会自动重启'), words: phrase('升级 新版本') },
  remindUpdate: { section: 'about', name: phrase('更新提醒'), note: phrase('有新版本时在左侧显示「更新」按钮'), words: phrase('升级 新版本') },
  channel: { section: 'about', name: phrase('更新通道'), note: phrase('预览版更早收到新功能，可能不稳定'), words: phrase('升级 稳定 预览') },
  language: { section: 'general', name: phrase('界面语言'), note: phrase('不影响模型回复使用的语言'), words: phrase('中文 英文 语言') },
  send: { section: 'general', name: phrase('发送消息'), note: phrase('另一组按键用于换行'), words: phrase('回车 快捷键 换行') },
  keys: { section: 'general', name: phrase('快捷键'), words: phrase('键盘') },
  home: { section: 'data', name: phrase('数据位置'), note: phrase('会话、Agent 笔记、技能和设置的存放位置'), words: phrase('文件夹 数据目录') },
  room: { section: 'data', name: phrase('占用空间'), words: phrase('磁盘 大小') },
  caches: { section: 'data', name: phrase('清除缓存'), note: phrase('模型目录、过往日志和页面缓存，需要时重新生成'), words: phrase('磁盘 清理') },
  copy: { section: 'data', name: phrase('导出全部数据'), note: phrase('会话、Agent 笔记、技能和设置，不含密钥和浏览器登录状态'), words: phrase('备份 迁移') },
  report: { section: 'about', name: phrase('系统信息'), note: phrase('用于反馈问题；不含姓名、路径、项目和密钥'), words: phrase('复制 诊断 反馈') },
} as const satisfies Readonly<Record<string, Entry>>;

export type EntryId = keyof typeof ENTRIES;
export const entryOf = (id: EntryId): Entry => ENTRIES[id];
/** Where it is opened: a page of its own, or its section. */
export const placeOf = (id: EntryId): PageId => (id in PAGES ? (id as PageId) : entryOf(id).section);
export const isHere = (id: EntryId): boolean => [undefined, bridge.platform].includes(entryOf(id).only) && entryOf(id).never !== bridge.platform;

/** Whether every one of the words is in a setting's own name, in the window's language. */
export const isNamed = (id: EntryId, words: readonly string[]): boolean => words.every((word) => t(entryOf(id).name).toLowerCase().includes(word));
export const wordsIn = (query: string): string[] => query.toLowerCase().split(/\s+/).filter((word) => word !== '');

/** The entries a search finds: every word of it in the name, the note, the section or the other words, in either language. Those named so come first. */
export const found = (query: string, hidden: readonly EntryId[] = []): EntryId[] => foundBy(wordsIn(query), hidden);
export function foundBy(words: readonly string[], hidden: readonly EntryId[] = []): EntryId[] {
  if (words.length === 0) return [];
  const all = Object.keys(ENTRIES) as EntryId[];
  const texts = (entry: Entry): string => {
    const section = SECTIONS.find((one) => one.id === entry.section)!;
    return [entry.name, entry.note, entry.words, section.name].flatMap((text) => (text === undefined ? [] : [text, EN[text] ?? ''])).join('\n').toLowerCase();
  };
  const hits = all.filter((id) => isHere(id) && entryOf(id).within !== true && !hidden.includes(id) && words.every((word) => texts(entryOf(id)).includes(word)));
  return hits.sort((a, b) => Number(isNamed(b, words)) - Number(isNamed(a, words)));
}
