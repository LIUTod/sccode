<p align="center">
  <a href="https://scream.chat">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dots-dark.svg" />
      <img width="420" alt="sccode" src="assets/logo-dots-light.svg" />
    </picture>
  </a>
</p>

<p align="center"><b>A coding agent of your own.</b><br/>The same sccode grows into a different one in each person’s hands.<br/>On your own computer, 24/7; sessions, notes and keys stay there.</p>

<p align="center">
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-MAC.dmg"><img src="assets/readme/download-macos.svg" alt="Download for macOS" height="44" /></a>
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-WINDOWS.exe"><img src="assets/readme/download-windows.svg" alt="Download for Windows" height="44" /></a>
  <a href="https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-LINUX.deb"><img src="assets/readme/download-linux.svg" alt="Download for Linux" height="44" /></a>
  <a href="#command-line"><img src="assets/readme/download-cli.svg" alt="Install the command line" height="44" /></a>
</p>

<p align="center">
  Desktop <a href="https://github.com/LIUTod/sccode/releases/tag/v1.0.0"><b>v1.0.0</b></a> ·
  English · <a href="README.zh.md">简体中文</a> ·
  <a href="https://scream.chat">scream.chat</a><br/>
  <sub>Special edition: <a href="https://github.com/LIUTod/sccode/releases/tag/v0.22.4">v0.22.4</a></sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/readme/hero-en-light.webp" />
    <img src="assets/readme/hero-en.webp" width="920" alt="sccode for the desktop: the conversation in the middle, the page the agent made in the browser on the right" />
  </picture>
</p>

<table>
<tr>
<td width="150" align="center"><a href="https://todapi.work"><img src="assets/sponsor-todapi.png" alt="todapi" width="130" /></a></td>
<td><b>Sponsor · <a href="https://todapi.work">todapi</a></b>: DeepSeek, Kimi, MiniMax and other models <b>from 10% of the list price</b>, one gateway and one key for many models, pay as you go. Thanks to todapi for sponsoring this project.</td>
</tr>
</table>

## Working with it

<table>
<tr><td nowrap><b>You are there</b></td><td>Say what you want. It reads the code in your project, changes it and runs the tests, and stops when it is done or needs you. Add a word, stop it, or take over its terminal and browser at any moment.</td></tr>
<tr><td nowrap><b>You are away</b></td><td>Give it a goal and a budget, or a time. With “Keep running when the window is closed” on, it works in the background after you close the window, and picks up from its record after a crash or a power cut. When you are back, the workbench lists what was done and what waits for you.</td></tr>
<tr><td nowrap><b>Large work</b></td><td>Shared out: it sends the members a task needs, tells each what to do, and you see what every one is doing. A finished member remembers its work and can be called back to change it.</td></tr>
<tr><td nowrap><b>Over time</b></td><td>More like you: preferences and decisions become notes, each with its source. When the same correction comes up again, it changes how it works: on trial for 30 turns, and taken back when results get worse.</td></tr>
</table>

## Design

Models get stronger with every generation. sccode does not make the model’s judgements for it. It does the three things a model cannot bring along, and leaves the rest to the model:

<table>
<tr><td nowrap><b>A computer to work on</b></td><td>Commands, Python, files, terminals, a browser, Git. The agent works in code, not from an ever longer list of tools.</td></tr>
<tr><td nowrap><b>A home that remembers</b></td><td>Sessions, notes, its way of working and skills are files on your computer: you can read them, change them and take them with you. Another model finds them still there.</td></tr>
<tr><td nowrap><b>A line that is yours</b></td><td>You see every step, what matters is asked first, and each turn’s changes can be undone. Commands, scripts and members pass the same lock; you decide what it asks about.</td></tr>
</table>

It starts out nearly empty, and the same for everyone. What it becomes comes from what you said, what you corrected and what you do: someone writing games, working with data or running servers each has an sccode of their own.

Also: skills (SKILL.md), MCP servers, and sessions brought in from other agents. You choose the model service; no account, no telemetry.

## Download

| | Installer | Runs on |
| --- | --- | --- |
| **macOS** | [`SCCODE-V1.0.0-MAC.dmg`](https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-MAC.dmg) | Apple silicon |
| **Windows** | [`SCCODE-V1.0.0-WINDOWS.exe`](https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-WINDOWS.exe) | Windows 10 / 11, x64 |
| **Linux** | [`SCCODE-V1.0.0-LINUX.deb`](https://github.com/LIUTod/sccode/releases/download/v1.0.0/SCCODE-V1.0.0-LINUX.deb) | Debian / Ubuntu, x64 |
| **Command line** | [`npm install -g scream-code`](sccodecli/README.md) | macOS, Windows, Linux; Node.js 22.19 or later |

On macOS, installed with this line, it opens without being stopped by the system:

```bash
curl -fsSL https://github.com/LIUTod/sccode/releases/latest/download/install-mac.sh | bash
```

An older desktop version updates from inside the app; its model connections, MCP servers, schedules and sessions can be brought in under Settings → Import. What is new: [v1.0.0](https://github.com/LIUTod/sccode/releases/tag/v1.0.0).

> [!NOTE]
> The installers are not signed by a platform vendor yet: the system stops the first start once. The file is not damaged.
> - **macOS** (installed from the `.dmg`): when it says the app was not opened and offers “Move to Trash”, choose **Done**, then System Settings → Privacy & Security → **Open Anyway**.
> - **Windows**: in SmartScreen, choose **More info → Run anyway**.
>
> The desktop app needs no Node.js; [Git](https://git-scm.com/downloads) is recommended.

## Command line

The edition for the terminal, updated on its own. How to use it, and every command: [command line](sccodecli/README.md).

```bash
npm install -g scream-code
scream
```

## Source

The desktop app is in [`sccodedesktop`](sccodedesktop), the command line in [`sccodecli`](sccodecli). The desktop app’s checks run on macOS, Windows and Linux: types, more than four thousand tests, and a walk through the real window.

---

<p align="center">
  <a href="https://scream.chat">scream.chat</a> · <a href="LICENSE">MIT License</a> · Made with ❤️ by <a href="https://github.com/LIUTod">LIUTod</a>
</p>
