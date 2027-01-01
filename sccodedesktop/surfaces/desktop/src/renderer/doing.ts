/** The words for what an agent does on a page: the list of steps, the tab, what stands beside its pointer. Pure. */

import type { StepView } from '@sccode/session/requests/browser';

import { hostOf, partsOf } from './address.ts';
import { t } from './i18n.ts';

/** What the agent does on a page, in the words of the window. `name` follows `what` as it is. */
export function doingOf(step: StepView): { readonly what: string; readonly name?: string; readonly ref?: string } {
  const what: Readonly<Record<StepView['what'], string>> = {
    open: t('打开'),
    read: t('读取页面'),
    errors: t('查看错误'),
    wait: t('等待|page'),
    click: t('点击|page'),
    hover: t('指向'),
    drag: t('拖动'),
    scroll: t('滚动'),
    type: t('输入|page'),
    choose: t('选择'),
    press: t('按键'),
    back: t('后退'),
    forward: t('前进'),
    reload: t('重新加载'),
    size: t('调整页面尺寸'),
    save: t('保存文件'),
    picture: t('截图'),
    script: t('运行脚本'),
    show: t('显示页面'),
    close: t('关闭页面'),
    dialog: t('回应对话框'),
    files: t('上传文件'),
    held: t('手动操作中'),
  };
  const address = step.what === 'open' || (step.what === 'save' && /^https?:/.test(step.name ?? ''));
  const name = step.what === 'type' ? step.text : address && step.name !== undefined ? hostOf(step.name) + partsOf(step.name).after : step.name === undefined || step.name === '' ? undefined : t('「{name}」', { name: step.name });
  // What was typed and where a page was opened are their own words; the rest is the name of a thing on the page.
  const apart = step.what === 'type' || address ? ' ' : '';
  return { what: what[step.what], ...(name === undefined || name === '' ? {} : { name: `${apart}${name}` }), ...(step.ref === undefined ? {} : { ref: step.ref }) };
}
