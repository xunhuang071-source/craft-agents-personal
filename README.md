# Craft Agents · Wallee 社区版

基于 [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss) 的独立社区发行版。保留多会话 Agent 工作流，支持对话、Markdown 和图片原生批注及 HTML 审阅，并选择性维护模型接入、文件链接和图表体验。

本项目与 Craft Docs Ltd. 无隶属或官方背书关系。应用的名称、身份与数据路径沿用既有兼容约定，个人版版本号以本仓库 Release 为准；应用内部可能仍显示上游的 `0.14.1`。

## 本版更新

- **Magpie 模型同步**　新对话跟随 Magpie 默认模型，已有对话保留原选择。配置变化时刷新目录，打开菜单时按需更新，离线时保留上次有效清单。
- **原生协议**　按模型声明的接口依次优先使用 Responses、Messages 和 Chat Completions。同步上下文和输出上限，主对话与 `@模型` 分别记忆思考强度。
- **登录变更**　移除 Craft 内置的 ChatGPT 独立登录。使用该入口的用户请在升级前准备其他连接。原配置和凭据保留在本机，OpenAI API、Magpie 和 Antigravity 继续可用。

[构建与性能验证](docs/personal/REVIEW-1.26.md)

## 下载与安装

已安装 v1.26.0 RC1 的用户无需重复安装。

**当前正式版 [wallee-v1.26.0](https://github.com/xunhuang071-source/craft-agents-personal/releases/tag/wallee-v1.26.0)**

- [下载 macOS Apple Silicon 安装 ZIP](https://github.com/xunhuang071-source/craft-agents-personal/releases/download/wallee-v1.26.0/Craft-Agents-wallee-v1.26.0-mac-arm64.zip)
- [SHA256 校验文件](https://github.com/xunhuang071-source/craft-agents-personal/releases/download/wallee-v1.26.0/SHA256SUMS)
- [版本日志](docs/personal/CHANGELOG.md)

当前提供 macOS Apple Silicon 构建。退出旧版应用后，解压 ZIP，将 `Craft Agents.app` 拖入“应用程序”替换。程序采用本地 ad-hoc 签名，未进行 Apple 公证；请先核对下载校验值，并按 macOS 的安全提示处理首次打开。

首次使用需配置自己的模型连接、订阅或 API 凭据。发行包不包含维护者的账户、密钥、对话、图片、工作区或技能集合。

## 快门书摘

在回答中选中文字或点击回答下方的快门，可按会话保存 Markdown 笔记。在技能下方打开快门，浏览项目分组和摘录。笔记右上角的「在访达中显示」可定位对应的 Markdown 文件。

## 主要功能

### 对话提及与原生批注

- `@对话` 和 `@模型` 只标明引用对象。请在消息中说明希望对方做什么。模型按需查阅历史、联系其他会话或创建子会话。选择其他模型及思考强度不会切换当前会话的模型。
- 正文旁直接显示意见，空间不足时只显示编号。点击输入框的批注总数，可滚动查看、定位和编辑。悬停或选中时，原文底色加深。
- Markdown 支持内嵌和居中审阅。发送时检查源文件位置，重复短语按原始位置和上下文区分。无法唯一匹配时标记为「位置待确认」。
- 本地 PNG、JPEG 和 WebP 可在图片预览顶部点击「批注」后框选。拖动选区或四角调整位置和大小。退出批注模式后，编号和淡色选区仍可见。悬停编号查看意见。
- 每张被批注的图片默认随消息发送一张编号总览。高清局部图提前保存在本机会话目录，模型按需读取。精确修改范围以原图框选坐标为准。原图变化时暂停发送并保留意见。

未发送的图片和 Markdown 批注保存在窗口内存中。退出应用前请先发送需要保留的意见。HTML 和需要自由涂抹的图片仍可使用独立工作台。

### 阅读位置

双击输入框底栏中间空白处回到最新消息。切换会话时保留当前阅读位置。

### 圈选与追问

- 在 Notion 里重新圈选文字时，新选区替换没有批注的临时引用。已保存的批注连续编号，保留圈选时的原文。
- 在 Craft 对话和 Notion 里编辑追问时，点击空白处、重新圈选、切换会话或发送消息都会保存有效文字。按 Esc 取消本次编辑。
- 有批注时跳过临时引用。没有批注且只有一条临时引用时，随消息发送该引用。会话服务确认接收后清空本次追问，提交失败时保留草稿。

### 辅助模型

在「设置 → AI → 辅助模型」选择已连接的模型和思考强度。默认跟随当前会话模型。可以用「测试」验证指定模型，测试失败时不会换用其他模型。

- 会话标题、长工具结果摘要和子任务共用设置。修改后从下一次调用生效。跨连接调用会将相应内容发送到所选服务。
- 默认调用失败时静默尝试主模型。主智能体明确指定模型时，失败信息交还主智能体。Antigravity 保持原有接入方式。
- 已移除 Jev 决策层。首次启动会清除其专用配置、凭证和决策日志。旧 Guarded 会话按编辑前询问处理。回退到旧版本无法恢复已清理的数据。

### Antigravity 本机连接

安装 Antigravity CLI 1.5.15 或更高版本，在终端运行 `agy` 并登录。回到 Craft Agents 的「设置 → AI」，打开本机 Antigravity 设置并检测连接。新对话的模型选择器在「本地」分组显示可用模型。

Antigravity 的正文和工具进度逐步显示。模型菜单显示会话上下文用量。支持 `/compact` 的会话可以从聊天里发起压缩。停止后保留已收到的正文，下一条消息尝试恢复原会话。 [版本日志](docs/personal/CHANGELOG.md)

### 单层子对话

新派发的子对话默认折叠在主对话下。同项目会话可拖入、换组或拖出。拖出后，列表定位到这条独立会话。整组跟随主对话的任务状态。删除会话前，在行旁选择取消、归档或删除。

### 聊天咒语

点击魔法棒管理咒语，可将最多三条常用提示词置顶到输入框上方。其余咒语从魔法棒列表调用，点击右下角的齿轮即可编辑。点击名称即可插入，也可以在同一条草稿中组合使用。插入的内容显示为可编辑的咒语块，切回会话或重开应用后随草稿恢复。发送时按草稿顺序保存为普通段落。

### 右侧浏览器与视觉批注

在会话旁打开网页和本地 HTML，使用多标签、最近访问和地址栏建议。Notion 选区、网页批注与视觉工作台反馈可以加入当前会话的批注草稿。视觉工作台支持图标工具栏、触摸板缩放、适合宽度、适合视图和可编辑的编号批注。后台打开的普通网页按需加载。符合条件的闲置标签可释放网页占用的内存，切回后重新加载。 输入框上方可一键清除自动收集的浏览器选区，也可撤销。手动加入的批注保留在草稿里。

### 项目规则扫描与 OpenAI 工具调用

项目规则仅扫描 Git 祖先链和所选目录子树，默认下探六层、读取最多 4,000 个目录，并在目录读取之间检查 150 毫秒预算。深层或超出预算的规则可能不再自动列出，单次阻塞的磁盘读取无法由预算中断。两个 OpenAI API 注入工具名称和意图后保留原有 schema 约束，避免严格工具请求被拒绝。详见 [实现与验收](docs/personal/CONTEXT-OPENAI-REVIEW.md)。

### 数据源授权与工具同步

MCP OAuth 可通过源配置中的可选 `mcp.scopes` 请求服务支持的授权范围；未填写时保留默认行为，新增范围需对该源重新授权。关闭源后，下一次请求前更新活动工具列表，保留内置和会话工具；重新启用原工具不重建会话。生成或权限等待期间关闭源后的过期调用会被阻断。MCP 授权完成后，Craft Agents 会等待原对话结束当前轮次，再刷新工具并处理剩余工作。工具刷新失败时会自动重试一次。

### 图表阅读与预览手势

Mermaid 嵌入图默认以约 14px 标签等比显示，与正文协调；宽图保留横向滚动，展开预览使用原尺寸。图片与图表预览支持双指捏合缩放、双指滚动平移和鼠标拖动。图表文字仍可拖选，Alt/中键可在文字上拖动画布。

### 独立图片与 HTML 批注工作台

内置工作台 **0.2.0**，由应用按需启动，退出时回收。

- 图片：涂抹、擦除、矩形、点位、撤销重做、显示/隐藏选区。
- HTML 支持精确选中文字、点选元素，以及对图形进行涂抹、框选和点位批注。
- 草稿在本机保存，可重新打开继续编辑。
- 每条意见关联原文件 SHA-256、字符范围或原尺寸蒙版，支持 Agent 读取后修改并交付新版。
- 批注在选区旁编辑，点击列表中的批注可定位。底栏按选区、编辑和缩放分组，窄栏按整组换行。
- 右侧工作台可将批注和局部截图加入当前对话草稿，由用户点击发送。独立窗口可复制回传指令。

工作台无需额外安装 Node 或 npm。macOS 默认安装位置下，可以让 Agent 按以下方式打开文件：

```sh
'/Applications/Craft Agents.app/Contents/Resources/app/vendor/bun/bun' \
  '/Applications/Craft Agents.app/Contents/Resources/app/dist/resources/visual-review/open-review.cjs' \
  '/absolute/path/to/project/review' \
  '/absolute/path/to/image.png' \
  '/absolute/path/to/page.html'
```

命令返回各文件的 `links`，可在 Craft 内置浏览器打开。应用重启后重新运行命令获取链接。希望 Agent 默认提供入口时，可将此约定加入自己的工作区 AGENTS.md。

HTML 当前支持自包含静态文件：内联样式和 data 图片可用，业务脚本、外部网络资源不执行。页面预览视口为 900×680。完整使用和数据格式见 [工作台说明](extensions/visual-review/README.md) 与 [内置入口指南](extensions/visual-review/BUNDLED-GUIDE.md)。

### 个人发行版维护

- 内置 Pi 1.9.0 默认直接调用已启用的 MCP 工具。原生工具搜索和 Codemode 可按需启用。
- 文件链接兼容中文、空格、iCloud 路径和行号；普通文件可在 Finder 定位。
- Pele 图表渲染及展开批注修复。
- 官方自动更新关闭；采用明确版本、组件锁和手工升级，避免覆盖社区改动。

生图模型与外部技能按用户自己的连接配置使用。个人工作区的自定义 Codex 生图技能及 API 凭据不包含在本应用包中。

## 构建与版本管理

- `main`：当前社区版主程序、工作台、构建和维护记录。
- `engine` 保存历史版本的独立 Antigravity 引擎。1.10.0 通过本机 Antigravity CLI 连接。
- `extensions/visual-review/`：版本化工作台源码及独立依赖锁。
- `personal-release.json`：正式版组件锁、验收记录及模块版本。
- Release：代码安装包、完整应用文件清单、SHA256 和验证摘要。大文件不存入 Git/LFS。

本项目选择性维护固定基线，不直接合并官方整包升级。重建需取得已校验的基础应用，并遵循 [维护手册](docs/personal/MAINTENANCE.md)；不要使用通用 `electron:build` 重建被冻结组件。

工作台开发者可单独安装其锁定依赖并运行测试：

```sh
npm --prefix extensions/visual-review ci --ignore-scripts --omit=optional
node extensions/visual-review/build.mjs
node --test extensions/visual-review/tests/host.test.mjs
```

根仓库依赖使用 Bun 1.3.9，主构建 esbuild 0.25.12。[本次集成与验收](docs/personal/VISUAL-REVIEW-REVIEW.md)

## 历史、隐私与许可证

本仓库于 2026-11-11 从私有维护转为公开分享。公开前检查了个人改动历史、历史发布元数据及当前发行包；旧 Release 中的“保持私有”字段记录当时的维护策略，后续以本次公开决定为准，历史文件保持原样。[公开审查说明](docs/personal/PUBLICATION-REVIEW.md)

请勿提交真实配置、凭据、对话、附件或工作区资料。仓库公开不等于授权公开维护者的其他仓库。GitHub Actions 与官方自动更新仍保持关闭。

上游与本仓库代码按 [Apache License 2.0](LICENSE) 分发，请保留 [NOTICE](NOTICE) 及第三方许可。工作台使用 Fabric.js（MIT）与 pngjs（MIT），安装包附带相应声明；商标说明见 [TRADEMARK.md](TRADEMARK.md)。
