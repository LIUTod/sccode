<p align="center">
  <a href="https://scream.chat">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg" />
      <img src="assets/logo-dark.svg" height="60" alt="sccode" />
    </picture>
  </a>
</p>

<p align="center"><b>每个人自己的编程 Agent。</b><br/>一千个人，一千个 sccode。<br/>装在你自己的电脑上，7×24 小时能干活。</p>

<p align="center"><b>完全本地 · 企业级安全 · 无遥测</b><br/>sccode 没有服务器，不用注册账号；会话、笔记、密钥都存在本机，模型请求直接发往你选的服务。<br/>改文件、跑命令按你定的权限走，macOS 和 Linux 支持系统沙箱；不收集任何使用数据。</p>

<p align="center">
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.7/SCCODE-V1.0.7-MAC.dmg"><picture><source media="(prefers-color-scheme: light)" srcset="assets/readme/download-macos-light.svg" /><img src="assets/readme/download-macos-dark.svg" alt="macOS 下载" height="44" /></picture></a>
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.7/SCCODE-V1.0.7-WINDOWS.exe"><picture><source media="(prefers-color-scheme: light)" srcset="assets/readme/download-windows-light.svg" /><img src="assets/readme/download-windows-dark.svg" alt="Windows 下载" height="44" /></picture></a>
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.7/SCCODE-V1.0.7-LINUX.deb"><picture><source media="(prefers-color-scheme: light)" srcset="assets/readme/download-linux-light.svg" /><img src="assets/readme/download-linux-dark.svg" alt="Linux 下载" height="44" /></picture></a>
  <a href="#命令行"><picture><source media="(prefers-color-scheme: light)" srcset="assets/readme/download-cli-light.svg" /><img src="assets/readme/download-cli-dark.svg" alt="命令行安装" height="44" /></picture></a>
</p>

<p align="center">
  桌面版 <a href="https://github.com/LIUTod/sccode/releases/tag/v1.0.7"><b>v1.0.7</b></a> ·
  <a href="README.md">English</a> · 简体中文 ·
  <a href="https://scream.chat">scream.chat</a><br/>
  <sub>特别版: <a href="https://github.com/LIUTod/sccode/releases/tag/v0.22.4">v0.22.4</a></sub>
</p>

<p align="center">
  <img src="assets/readme/hero-zh.webp" width="920" alt="sccode 的工作台：四个会话同时进行，其中两个等待处理" />
</p>

<table>
<tr>
<td width="150" align="center"><a href="https://todapi.work"><img src="assets/sponsor-todapi.png" alt="todapi" width="130" /></a></td>
<td><b>赞助商 · <a href="https://todapi.work">todapi</a></b>：DeepSeek、Kimi、MiniMax 等模型<b>低至 1 折起</b>，一个网关、一个 Key 覆盖多个模型，充值即用。感谢 todapi 对本项目的赞助。</td>
</tr>
</table>

## 它怎么干活

几件事可以同时开工，都在工作台上：哪个做到哪一步、用了多少、谁在等你回话，一眼看完。最上面一排仪表，写着上下文还剩多少、出字多快、电脑和服务器占用多少。要补一句，在工作台底下直接发给它，不用切过去。

### <img src="assets/readme/icon-talk.svg" width="20" height="20" alt="" />&nbsp; 你在的时候

说一句要做什么，它自己翻代码、动手改、跑测试。要推送了，先停下来问你。改得不满意，整轮退回去。中间想起别的，用“单独问”，不打断它。

<p align="center">
  <img src="assets/readme/talk-zh.webp" width="920" alt="中间是对话，右侧浏览器里是 Agent 刚做好的网页" />
</p>

### <img src="assets/readme/icon-away.svg" width="20" height="20" alt="" />&nbsp; 你不在的时候

给个目标，需要时设上限，或者定个时间，打开“关闭窗口后继续运行”，关了窗口它接着干。断电或崩溃，重新打开就从断的地方接上。回来看一眼工作台或状态栏的小窗，等你回话的都在上面，当场就能回。

<p align="center">
  <img src="assets/readme/away-zh.webp" width="920" alt="一个有目标的会话，和状态栏的小窗：两件事等待处理，两件正在进行" />
</p>

### <img src="assets/readme/icon-members.svg" width="20" height="20" alt="" />&nbsp; 活大的时候

它会叫人。几个成员分头干，谁干到哪一步都看得见。干到一半能补一句，拿不准的可以带着问题回来问。要返工，再把人叫回来，之前做过什么它还记得。

<p align="center">
  <img src="assets/readme/crew-zh.webp" width="920" alt="三个成员同时检查接口、文档和测试" />
</p>

### <img src="assets/readme/icon-servers.svg" width="20" height="20" alt="" />&nbsp; 管服务器的时候

服务器上什么都不用装，有 SSH 就行。CPU、内存、磁盘、哪个服务停了，和本机并排摆在工作台上，超了会通知。项目在服务器上的，直接打开那边的文件夹，它就在那边改、在那边测。重启服务、动别处的文件先问你；删数据，每次都问。

<p align="center">
  <img src="assets/readme/servers-zh.webp" width="920" alt="一台服务器的页面：占用、最近 24 小时、服务和容器" />
</p>

### <img src="assets/readme/icon-grows.svg" width="20" height="20" alt="" />&nbsp; 用久了

说过一次“用 pnpm”，它会记下来。插着电、你又不在的时候，它会回看以前的会话，把老是出错的步骤写成技能，再把做过的任务重做一遍，变差了就不要。记住了什么、学会了什么、从哪来的、用过几次，都在“进化清单”上，不想要的剪掉。

<p align="center">
  <img src="assets/readme/memory-zh.webp" width="920" alt="进化清单：记住的和学会的，每一条写着从哪来、有没有用" />
</p>

### 看着顺眼

内置八张壁纸，也可以用你自己的图。整个窗口都透出来，字是深是浅跟着图走，遮罩多厚你来调。这一页的截图，换上去的是一张冬夜小镇。

<sub>图中壁纸：VulcanSphere 的 <a href="https://commons.wikimedia.org/wiki/File:It%27s_Dark,_It%27s_Cold,_It%27s_Winter_Canal_Town_(Seedream_4.5).webp">Winter Canal Town</a>（<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>）。图片经裁切，叠加了界面，不随应用附带。</sub>

## 一双手，一个家，一道锁

模型几个月就换一代，今天教它的规矩，下一代多半嫌碍事。所以 sccode 不教模型干活，只给它三样它自己没有的东西。

<table>
<tr>
<td width="33%" valign="top"><img src="assets/readme/icon-computer.svg" width="20" height="20" alt="" /><br/><b>一双手</b><br/>命令、Python、文件、终端、浏览器、Git，一台真电脑交给它用。要做什么，自己写代码去做。</td>
<td width="33%" valign="top"><img src="assets/readme/icon-home.svg" width="20" height="20" alt="" /><br/><b>一个家</b><br/>聊过的、记住的、学会的，都是你电脑上的文件，能看能改能拷走。换了模型，它照样认得你。</td>
<td width="33%" valign="top"><img src="assets/readme/icon-line.svg" width="20" height="20" alt="" /><br/><b>一道锁</b><br/>推送、成片删除，先问你。命令、脚本、成员都过这一道。哪些要问，你说了算。</td>
</tr>
</table>

<p align="center">
  <img src="assets/readme/asks-zh.webp" width="920" alt="批准卡片：推送到远端之前先询问" />
</p>

刚装好的 sccode 人人一样，几乎是空的。用上几个月，写游戏的、跑数据的、管服务器的，手里已经是三个不同的 sccode。

技能（SKILL.md）和 MCP 服务都能接，Blender 和 Godot 有现成的预设。不会配也没关系，跟它说一声，它自己接、自己测；哪一段没连上，页面上看得见，它也看得见。

其他 Agent 里的会话也能搬过来。模型服务自己选。

## 下载

| | 安装包 | 运行环境 |
| --- | --- | --- |
| <img src="assets/readme/icon-macos.svg" width="20" height="20" alt="" />&nbsp; **macOS** | [`SCCODE-V1.0.7-MAC.dmg`](https://github.com/LIUTod/sccode/releases/download/v1.0.7/SCCODE-V1.0.7-MAC.dmg) | Apple 芯片 |
| <img src="assets/readme/icon-windows.svg" width="20" height="20" alt="" />&nbsp; **Windows** | [`SCCODE-V1.0.7-WINDOWS.exe`](https://github.com/LIUTod/sccode/releases/download/v1.0.7/SCCODE-V1.0.7-WINDOWS.exe) | Windows 10 / 11, x64 |
| <img src="assets/readme/icon-linux.svg" width="20" height="20" alt="" />&nbsp; **Linux** | [`SCCODE-V1.0.7-LINUX.deb`](https://github.com/LIUTod/sccode/releases/download/v1.0.7/SCCODE-V1.0.7-LINUX.deb) | Debian / Ubuntu, x64 |
| <img src="assets/readme/icon-cli.svg" width="20" height="20" alt="" />&nbsp; **命令行** | [`npm install -g scream-code`](sccodecli/README.zh.md) | macOS、Windows、Linux，需要 Node.js 22.19 或更高版本 |

macOS 用这一行命令安装，打开时不会被系统拦下：

```bash
curl -fsSL https://github.com/LIUTod/sccode/releases/latest/download/install-mac.sh | bash
```

装过旧版桌面端的，在应用里直接更新，原来的模型连接、MCP 服务、定时任务和会话到“设置 → 导入”里搬过来。更新内容见 [v1.0.7](https://github.com/LIUTod/sccode/releases/tag/v1.0.7)。

> [!NOTE]
> 安装包暂未经平台厂商签名，第一次打开时系统会拦一次，文件没有损坏。
> - **macOS**（从 `.dmg` 安装的）：提示无法打开、可“移到废纸篓”时，点**完成**，再到“系统设置 → 隐私与安全性”点**仍要打开**。
> - **Windows**：弹出 SmartScreen 时，点**更多信息 → 仍要运行**。
>
> 桌面版不需要另装 Node.js；建议安装 [Git](https://git-scm.com/downloads)。

## 命令行

喜欢待在终端里的，用这个版本。它单独更新，用法和全部命令见[命令行说明](sccodecli/README.zh.md)。

```bash
npm install -g scream-code
scream
```

## 源码

桌面版在 [`sccodedesktop`](sccodedesktop)，命令行版在 [`sccodecli`](sccodecli)。桌面版的检查在 macOS、Windows、Linux 上运行：类型、九千多项测试，再打开真实窗口逐步走一遍。

## 写在最后

我是一名独立开发者，既是 sccode 的开发者，也是它的使用者。我深度用过多种 harness，包括自己的旧版 scream-code。用到最后我觉得，也许做减法，才是更好的选择。

欢迎[提交你的想法](https://github.com/LIUTod/sccode/issues)，一起共建 sccode。

---

<p align="center">
  <a href="https://scream.chat">scream.chat</a> · <a href="LICENSE">MIT License</a> · Made with ❤️ by <a href="https://github.com/LIUTod">LIUTod</a>
</p>
