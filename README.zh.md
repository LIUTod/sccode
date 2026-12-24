<p align="center">
  <a href="https://scream.chat">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dots-dark.svg" />
      <img width="420" alt="sccode" src="assets/logo-dots-light.svg" />
    </picture>
  </a>
</p>

<p align="center"><b>每个人自己的编程 Agent。</b><br/>同一个 sccode，到了每个人手里，长成不同的样子。<br/>装在你自己的电脑上，7×24 小时；会话、笔记和密钥留在本机。</p>

<p align="center">
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-MAC.dmg"><img src="assets/readme/download-macos.svg" alt="macOS 下载" height="44" /></a>
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-WINDOWS.exe"><img src="assets/readme/download-windows.svg" alt="Windows 下载" height="44" /></a>
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-LINUX.deb"><img src="assets/readme/download-linux.svg" alt="Linux 下载" height="44" /></a>
  <a href="#命令行"><img src="assets/readme/download-cli.svg" alt="命令行安装" height="44" /></a>
</p>

<p align="center">
  桌面版 <a href="https://github.com/LIUTod/sccode/releases/tag/v1.0.0"><b>v1.0.0</b></a> ·
  <a href="README.md">English</a> · 简体中文 ·
  <a href="https://scream.chat">scream.chat</a><br/>
  <sub>特别版: <a href="https://github.com/LIUTod/sccode/releases/tag/v0.22.4">v0.22.4</a></sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/readme/hero-zh-light.webp" />
    <img src="assets/readme/hero-zh.webp" width="920" alt="sccode 桌面版：中间是对话，右侧浏览器里是 Agent 刚做好的网页" />
  </picture>
</p>

<table>
<tr>
<td width="150" align="center"><a href="https://todapi.work"><img src="assets/sponsor-todapi.png" alt="todapi" width="130" /></a></td>
<td><b>赞助商 · <a href="https://todapi.work">todapi</a></b>：DeepSeek、Kimi、MiniMax 等模型<b>低至 1 折起</b>，一个网关、一个 Key 覆盖多个模型，充值即用。感谢 todapi 对本项目的赞助。</td>
</tr>
</table>

## 和它一起做事

<table>
<tr><td nowrap><b>你在时</b></td><td>说一件事，它在你的项目里读代码、修改、运行测试，做完或需要你时才停。随时可以插话、停下，或接手它的终端和浏览器。</td></tr>
<tr><td nowrap><b>你不在时</b></td><td>给它一个目标和预算，或定好时间。打开“关闭窗口后继续运行”，关了窗口也在后台做；断电、崩溃后从记录接上。回来时，工作台列出离开期间做了什么、哪些在等你。</td></tr>
<tr><td nowrap><b>活大时</b></td><td>分头做：按任务派出成员，写明各自要做什么，每个在做什么都看得见。做完的成员记得做过的事，可以叫回来接着改。</td></tr>
<tr><td nowrap><b>用久了</b></td><td>越来越像你：说过的偏好、做过的决定记成笔记，每条写明出处。同样的纠正再次出现，它改自己的做事方式：先试用 30 轮，结果变差就退回。</td></tr>
</table>

## 设计

模型会一代比一代强。sccode 不替模型做判断，只做模型自己带不来的三样，其余交给模型：

<table>
<tr><td nowrap><b>能放手用的电脑</b></td><td>命令、Python、文件、终端、浏览器、Git。Agent 用代码做事，不靠一张越写越长的工具清单。</td></tr>
<tr><td nowrap><b>记得你的家</b></td><td>会话、笔记、做事方式、技能，都是你电脑上的文件：看得见，改得了，带得走。换了模型，它们还在。</td></tr>
<tr><td nowrap><b>你掌握的线</b></td><td>每一步看得见，要紧的先问你，每一轮的改动退得回。命令、脚本和成员过的是同一道锁，要问哪些由你定。</td></tr>
</table>

出厂时它几乎是空的，对所有人都一样。之后怎么长，来自你说过的话、你的纠正和你做的事：写游戏的、做数据的、管服务器的，各有各的 sccode。

还有：技能（SKILL.md）、MCP 服务，以及从其他 Agent 导入会话。模型服务自己选；没有账号，没有遥测。

## 下载

| | 安装包 | 运行环境 |
| --- | --- | --- |
| **macOS** | [`SCCODE-V1.0.0-MAC.dmg`](https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-MAC.dmg) | Apple 芯片 |
| **Windows** | [`SCCODE-V1.0.0-WINDOWS.exe`](https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-WINDOWS.exe) | Windows 10 / 11, x64 |
| **Linux** | [`SCCODE-V1.0.0-LINUX.deb`](https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-LINUX.deb) | Debian / Ubuntu, x64 |
| **命令行** | [`npm install -g scream-code`](sccodecli/README.zh.md) | macOS、Windows、Linux，需要 Node.js 22.19 或更高版本 |

macOS 用这一行命令安装，打开时不会被系统拦下：

```bash
curl -fsSL https://github.com/LIUTod/sccode/releases/latest/download/install-mac.sh | bash
```

已安装旧版桌面端的，可在应用内更新；旧版的模型连接、MCP 服务、定时任务和会话在“设置 → 导入”中带入。更新内容见 [v1.0.0](https://github.com/LIUTod/sccode/releases/tag/v1.0.0)。

> [!NOTE]
> 安装包暂未经平台厂商签名，第一次打开时系统会拦一次，文件没有损坏。
> - **macOS**（从 `.dmg` 安装的）：提示无法打开、可“移到废纸篓”时，点**完成**，再到“系统设置 → 隐私与安全性”点**仍要打开**。
> - **Windows**：弹出 SmartScreen 时，点**更多信息 → 仍要运行**。
>
> 桌面版不需要另装 Node.js；建议安装 [Git](https://git-scm.com/downloads)。

## 命令行

在终端里使用的版本，单独更新，用法和全部命令见[命令行说明](sccodecli/README.zh.md)。

```bash
npm install -g scream-code
scream
```

## 源码

桌面版在 [`sccodedesktop`](sccodedesktop)，命令行版在 [`sccodecli`](sccodecli)。桌面版的检查在 macOS、Windows、Linux 上运行：类型、四千多项测试，再打开真实窗口逐步走一遍。

---

<p align="center">
  <a href="https://scream.chat">scream.chat</a> · <a href="LICENSE">MIT License</a> · Made with ❤️ by <a href="https://github.com/LIUTod">LIUTod</a>
</p>
