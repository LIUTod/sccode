/** What it takes for the system to shut commands in, as the page of this computer says it. */

import { describe, expect, it } from 'vitest';

import { howSandbox } from './sandbox.ts';

describe('how the sandbox comes to work', () => {
  it('on Linux: installed when it is missing; let by the system when it is there and not let; else only that it did not start', () => {
    expect(howSandbox('linux', 'bwrap')).toEqual({ how: '本机缺少沙箱组件：用系统的软件包管理器安装 bubblewrap，然后重新启动 sccode。' });
    const profile = howSandbox('linux', 'profile');
    expect(profile.how).toMatch(/^沙箱组件 bubblewrap 已安装，但受系统限制/);
    expect(profile.run).toContain('/etc/apparmor.d/bwrap-userns-restrict');
    // One program is let, and the system's protection stays on.
    expect(profile.run).not.toMatch(/sysctl|teardown|disable/);
    expect(howSandbox('linux', undefined)).toEqual({ how: 'bubblewrap 已安装，但沙箱未能启动，原因见详情。' });
  });

  it('elsewhere there is nothing to install', () => {
    expect([howSandbox('darwin', undefined).run, howSandbox('win32', undefined).run]).toEqual([undefined, undefined]);
  });
});
