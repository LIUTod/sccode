# sccode 命令行

[English](README.md) · 简体中文 · [桌面版](../README.zh.md)

在终端里使用的版本，需要 Node.js 22.19 或更高版本。

```bash
npm install -g scream-code
scream                 # 终端界面
scream -C              # 接着当前目录上一次的会话
scream -p "修好 lint"  # 不进界面，跑一句就退出
```

首次启动进入模型配置向导（`/config`），之后用 `/model` 随时切换。要改文件或执行命令时会先请你审批。交给后台的工作关掉终端也会接着做；想让它在电脑重启后也自己起来，运行一次 `/service`。

<details>
<summary><b>全部斜杠命令</b>（输入 <code>/</code> 也能浏览）</summary>

| 指令 | 说明 |
|------|------|
| **模式与执行** | |
| `/auto` | 切换自动权限模式 |
| `/yes`（`/yolo`） | 切换自动批准模式 |
| `/ask` | 切换只读问答模式 |
| `/bot` | 无人值守模式：可逆操作自动执行，不可逆的拦下并进"待你处理" |
| `/goal [目标]`（`/goaloff`） | 查看/管理自动目标（目标驱动循环） |
| `/wolfpack`（`/wp`） | 切换群狼协作模式，自动批准 + 批量并发 |
| `/rlm` | RLM 模式：持久 Python 工作环境，`rlm()` 派生真实递归子代理 |
| `/rlm-max-depth [N]` | 查看/设置 RLM 递归深度上限（0 = 无限，默认无限） |
| `/script` | 脚本模式：在沙箱中运行 JavaScript 批量调用工具（默认开启） |
| `/plan` | 切换计划模式 |
| `/fusionplan`（`/fp`） | 融合计划模式（多子代理并行规划） |
| `/btw` | 不打断对话，快速插一个问题 |
| `/eval` | 运行端到端测试（Agent 健康度检查） |
| **常驻与后台** | |
| `/service` | 常驻服务：开启/关闭、状态、保持唤醒、每天 token 上限 |
| `/jobs`（`/cron`） | 后台任务、本会话提醒、待你处理：列表、新建、暂停、删除、开启每周自查 |
| `/tasks`（`/task`） | 浏览本会话里正在跑的后台命令和子代理 |
| `/line` | 飞书与微信通道：配置向导 |
| **会话** | |
| `/new`（`/clear`） | 在当前工作区开启新会话 |
| `/sessions`（`/resume`） | 浏览并恢复会话 |
| `/compact` | 压缩对话上下文 |
| `/fork` | 复制当前会话并新开分支 |
| `/title`（`/rename`） | 设置或显示会话标题 |
| `/revoke [N]` | 撤回最近 N 轮对话 |
| `/export-md`（`/export`） | 导出当前会话为 Markdown |
| `/export-debug-zip` | 导出当前会话为调试 ZIP 存档 |
| `/status` | 显示当前会话和运行时状态 |
| `/usage` | 显示 token 用量和上下文窗口 |
| `/budget` | 设置本会话的 token 上限 |
| **记忆与知识** | |
| `/memory`（`/memo`、`/mem`）`[查询]` | 浏览、搜索、注入记忆备忘录；`/memory history` 看改动历史 |
| `/knowledge`（`/know`）`[查询]` | 管理本地知识库（摄入/搜索/删除/统计） |
| **模型与配置** | |
| `/model [别名]` | 切换模型 |
| `/config`（`/login`） | 配置模型服务：快速选择 / 自定义 / 生图配置（`/config image`） |
| `/logout`（`/disconnect`） | 删除已配置的模型 |
| `/language`（`/lang`） | 切换界面语言 |
| `/theme` | 设置终端界面主题 |
| `/permission` | 选择权限模式 |
| `/grants` | 查看并撤销本会话的审批授权 |
| `/editor` | 设置外部编辑器 |
| `/settings` | 打开界面设置 |
| `/like` | 设置你的偏好（昵称、语气等） |
| `/init` | 分析代码库并生成 AGENTS.md |
| `/update` | 手动更新到最新版本 |
| `/version` | 显示版本信息 |
| **扩展** | |
| `/plugin`（`/skills`、`/plugins`） | 技能中心：激活、安装、卸载；最下面是"改动历史" |
| `/extension` | 代码扩展：激活或停用插件入口 |
| `/make-skill` | 把当前会话的做法沉淀成技能 |
| `/mcp` | 管理 MCP 服务器（安装/停用/卸载） |
| **界面与工具** | |
| `/search` | 搜索当前对话（等同 `Ctrl+Shift+F`），Esc 关闭 |
| `/trace` | 查看会话工作轨迹 |
| `/sidebar`（`/sb`） | 打开/关闭会话状态（`Ctrl+X`） |
| `/hl`（`/highlight`） | 开关用户消息底色（默认开启，一层随终端背景的淡底色） |
| `/blockrows`（`/rows`） | 调整活动块行数（折叠高度 / 每个编辑的改动行数 / 工具结果行数 / 思考行数） |
| `/codebg`（`/codeblock`） | 开关代码块背景色 |
| `/mermaid`（`/diagram`） | Mermaid 图的画法：制表符边框 / ASCII 边框 / 保留源码 |
| `/snaptimer`（`/timer`） | 开关每回合耗时标记 |
| `/copy`（`/yank`） | 复制上一条回复到剪贴板 |
| `/help`（`/h`、`/?`） | 显示可用命令和快捷键 |
| `/hotkeys`（`/keys`） | 查看键盘快捷键 |
| `/exit`（`/quit`、`/q`） | 退出 |

技能也能当命令用：`/skill:<名字>`。比如配好生图后，`/image` 或直接说"画一张"。

</details>

## 文档

[后台与常驻](docs/host.md) · [飞书 / 微信](docs/line.md) · [配置](docs/configuration.md) · [技能](docs/skills.md) · [插件](docs/plugins.md) · [MCP](docs/mcp.md) · [会话](docs/sessions.md) · [架构](docs/architecture.md)
