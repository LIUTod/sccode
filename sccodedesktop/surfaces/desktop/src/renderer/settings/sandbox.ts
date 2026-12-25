/** What it takes for the system to shut commands in, where it does not: said on the page of this computer. */

import type { ComputerView } from '@sccode/session/protocol';

import { t } from '../i18n.ts';

/**
 * bwrap's own profile, as Ubuntu 24.04 brings it but does not turn it on: one program is let, and the restriction stays
 * for the others. One command: the first may ask, and would take the next line for the answer.
 */
const LET_BWRAP = `sudo apt install apparmor-profiles && \\
sudo cp /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/ && \\
sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict`;

/** `run`: what to enter in a terminal for it. */
export function howSandbox(platform: string, needs: ComputerView['sandbox']['needs']): { readonly how: string; readonly run?: string } {
  if (platform === 'win32') return { how: t('Windows 暂不支持沙箱。权限为「默认」时，每次运行命令前请求批准。') };
  if (platform !== 'linux') return { how: t('macOS 自带沙箱组件。重新启动 sccode 后仍未开启时，附上系统信息反馈。') };
  if (needs === 'bwrap') return { how: t('本机缺少沙箱组件：用系统的软件包管理器安装 bubblewrap，然后重新启动 sccode。') };
  if (needs === undefined) return { how: t('bubblewrap 已安装，但沙箱未能启动，原因见详情。') };
  return {
    how: t('bubblewrap 已安装，但系统限制它使用用户命名空间。以下命令（Ubuntu 24.04）启用系统为它提供的 AppArmor 配置，其他程序的限制不变；完成后重新启动 sccode。启用后，部分 Flatpak 应用可能无法保存文件。'),
    run: LET_BWRAP,
  };
}
