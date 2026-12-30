# 个人版维护手册

## 唯一事实源

- 公开仓库：https://github.com/xunhuang071-source/craft-agents-personal（2026-11-11 经用户批准公开；其他私有仓库不在授权范围内）
- main：主程序、维护规则、组件锁定与版本日志。
- engine：独立 Antigravity Pi 适配器；由 main/personal-release.json 锁定准确提交。
- Release：正式程序 ZIP、SHA256SUMS、release-manifest.json、文件清单与安全审查报告。
- 版本规则：wallee-v1.0.0；修复升补丁位，兼容新功能升次版本，不兼容变化单独说明。标签发布后不覆盖或移动。

## wallee-v1.31.0 · 2026-12-30

[正式组件锁](baselines/wallee-v1.31.0.json) 对应 RC1 原包。重建使用 `626c0a25` 源码、`wallee-v1.30.0` 组件锁和 `magpie` 差异审计范围。更新主进程与标准 Pi 程序包，保留界面、预加载脚本和网络拦截器。回退版本为 wallee-v1.30.0。回退时保留配置目录下的 `runtime`，旧版无法列出新版在本机创建的会话。

[构建与验证](REVIEW-1.31.md)

## wallee-v1.30.0 · 2026-12-29

[正式组件锁](baselines/wallee-v1.30.0.json) 对应 RC1 原包。重建使用 `0a8f311e` 源码、`wallee-v1.29.0-rc.1` 组件锁和 `magpie` 差异审计范围。更新主进程、界面和负责注册润色与取消请求的 bootstrap-preload.cjs。标准 Pi 程序包、浏览器预加载脚本和网络拦截器沿用上一版。回退版本为 wallee-v1.29.0。

[构建与验证](REVIEW-1.30.md)

## wallee-v1.29.0 · 2026-12-29

[正式组件锁](baselines/wallee-v1.29.0.json) 对应 RC1 原包。重建使用 `03333c98` 源码、`wallee-v1.28.0` 组件锁和 `magpie` 差异审计范围。更新主进程、界面和标准 Pi 程序包。Pi SDK 保持 1.11.0，预加载脚本及网络拦截器保持原样。回退版本为 wallee-v1.28.0。

[构建与验证](REVIEW-1.29.md)

## wallee-v1.28.0 · 2026-12-29

[正式组件锁](baselines/wallee-v1.28.0.json) 对应 RC2 原包。重建使用源码 `fa3eed3d`、v1.26.0 正式锁和 `magpie` 差异审计范围。回退版本为 v1.26.0。

[构建与验证](REVIEW-1.28.md)

## wallee-v1.26.0 · 2026-12-28

[正式组件锁](baselines/wallee-v1.26.0.json) 对应 RC1 原包。重建使用源码 `5199bfb5`、v1.25.0 正式锁和 `magpie` 差异审计范围。回退版本为 v1.25.0。

[构建与验证](REVIEW-1.26.md)

## wallee-v1.25.0 · 2026-12-28

从[正式组件锁](baselines/wallee-v1.25.0.json)开始后续开发。重建当前正式包请使用 02bc0f3e 与 v1.23.1 RC2 组件锁。

[构建与验证](REVIEW-1.25.md)

## wallee-v1.23.0（2026-12-28）

[正式组件锁](baselines/wallee-v1.23.0.json) 对应已安装的 RC3 原包。按 v1.22.0 → RC1 → RC2 → RC3 使用各版本的提交和基线锁。保留历史标签和安装包。详见[构建与验证记录](REVIEW-1.23.md)。

## wallee-v1.22.0（2026-12-27）

[组件锁](baselines/wallee-v1.22.0.json) 对应 RC6 原包。核对[候选记录](REVIEW-1.22.md)后，按 v1.21.1 → RC1 → RC3 → RC5 → RC6 的顺序使用各自提交和基线。安装包只改归档名，应用清单保留 RC6 标识。回退基线为 v1.21.1。

## wallee-v1.21.1（2026-12-26）

[正式组件锁](baselines/wallee-v1.21.1.json) 对应 [RC2](candidates/wallee-v1.21.1-rc.2.json) 原包。构建时以 v1.21.0 应用及其组件锁为基线，仅更新渲染器。附件中的文件清单保留 RC2 标识。回退时使用 v1.21.0 正式包。[RC1](candidates/wallee-v1.21.1-rc.1.json) 仅供历史对照。

## wallee-v1.21.0（2026-12-25）

[正式组件锁](baselines/wallee-v1.21.0.json) 对应已安装的 RC5 原始 ZIP。以 1.20.0 RC4 为基础，按 [RC4 锁](candidates/wallee-v1.21.0-rc.4.json) 构建主程序和界面。再以 RC4 应用和该锁作为构建脚本的基线与第四个参数，生成[仅更新界面的 RC5](candidates/wallee-v1.21.0-rc.5.json)。发布附件的文件清单保留候选标识，差异报告对比 RC4 与 RC5。此前预发布版保留，上一正式版为 1.19.0。

## Notion 与子会话协作 1.19.0

[1.19.0 组件锁](baselines/wallee-v1.19.0.json) 与 [1.18.0 中间基线](baselines/wallee-v1.18.0.json) 记录实际构建提交。1.18.0 使用 1.17.1 与 personal-build-group-replies-candidate.mjs 构建。1.19.0 需要单独安装锁定的 Notion 客户端依赖，见[构建与离线基准](NOTION-ON-DEMAND.md)。默认仅对 Notion 启用 Pi 按需搜索。已验收应用不重新签名。

## 快门访达定位 1.17.1

[正式组件锁](baselines/wallee-v1.17.1.json) 与已安装的 rc.1 对应。使用 1.17.0 基线和 scripts/personal-build-shutter-candidate.mjs。隔离测试脚本 personal-shutter-ui-test.py 支持 --finder 校验实际选中文件。

## 快门 1.17.0

[组件锁](baselines/wallee-v1.17.0.json) 对应已安装的 rc.2。构建脚本 scripts/personal-build-shutter-candidate.mjs 使用 1.16.0 基线。组件差异校验使用 personal-audit-candidate.py 的 shutter 范围。隔离桌面测试入口为 scripts/personal-shutter-ui-test.py。回退时保留工作区的 shutter 目录。

## 聊天咒语管理 1.16.0

[正式组件锁](baselines/wallee-v1.16.0.json) 对应已安装的 rc.2 原始 ZIP。基于 1.15.1 使用 `scripts/personal-build-browser-selection-candidate.mjs` 仅重建界面。8 项草稿测试通过。隔离应用验证了新增、置顶上限、取消调用、空列表及 30 条咒语滚动。旧数据按原位置分配编号，保存时写入置顶状态和稳定编号。旧版仅接受长度为三的列表，降级前请保留提示词副本。

## 圈选和追问 1.15.1

[正式组件锁](baselines/wallee-v1.15.1.json)。1.15.0 仅保留为中间基线。公开可获取的上一版为 1.14.0。

## 圈选和追问 1.15.0

[验收记录](NOTION-FOLLOW-UP-REVIEW.md) 和 [中间组件锁](baselines/wallee-v1.15.0.json) 用于后续校验。保留原有预加载脚本和主进程。

## 上游升级和新特性评估

1. 核对当前内置版本至目标版本的累计更新，并查 Craft 的实际调用路径。记录随依赖生效的改进、需要接入的能力和 Craft 已提供的功能。判断是否能改善日常任务。
2. 依赖升级继续做普通回归。新特性在候选中单独对照，事先约定任务、指标和门槛。使用同一模型和资料，比较现版、新版沿用现有方式和启用特性的结果。覆盖任务正确性、实际耗时和用量，以及特性涉及的权限、来源启停和会话兼容性。
3. 达到约定门槛后再改变默认行为。否则沿用现有默认方式，记录用例、数据、限制以及复测入口。各项门槛按本次任务确定。

Pi 1.9.0 候选沿用直调默认。Codemode 和原生工具搜索可单独试用，实测数据和复测入口见 [Pi 1.9.0 候选验收](PI-SDK-1.9-REVIEW.md)。

## 现有本机工作区

主程序使用 ~/.craft-agent/development/craft-agents-personal 独立仓库。先核实 origin 与 personal-release.json 中的个人仓库一致，再检查当前分支和工作区状态。旧开发工作树另有共享 Git 目录，保留未提交改动。

## 从公开仓库重新准备

```sh
gh repo clone xunhuang071-source/craft-agents-personal
cd craft-agents-personal
git worktree add ../craft-agents-personal-engine origin/engine
```

在两棵源码树分别使用 **Bun 1.3.9** 执行 `bun install --frozen-lockfile --ignore-scripts`，不运行依赖安装脚本、不自动下载新版本 Electron。main 的 esbuild 锁定 0.25.12。

从指定 Release 下载 `personal-release.json` 所列的冻结基础包及 SHA256SUMS；验证完整包的 SHA256 后解压。基础包保存冻结的 UI、旧 Pi、preload、外部 SDK、Electron 和运行资源，不包含用户数据。不要改用纯净官方 0.14.1 包替代这些个人资源。

## 阅读字号与手势（2026-11-11，正式版 1.4.1）

用户批准局部 renderer 例外，使用 `scripts/personal-build-reading-candidate.mjs VERIFIED_BASE_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION`，以已校验 1.4.0 为输入，只构建 renderer。用户已安装验收 1.4.1-rc.1 并批准正式公开发布为 1.4.1；该版本为当前冻结基线，晋升不重建程序。`personal-audit-candidate.py --scope diagram-reading` 要求其他程序资源原字节保持一致。[本次修改与测试](READING-GESTURES-REVIEW.md)

## 数据源能力（2026-11-11，正式版 1.5.0）

用户批准 scopes 和源关闭工具同步。使用 `scripts/personal-build-source-sync-candidate.mjs VERIFIED_1_4_1_APP NEW_OUTPUT_DIR VERSION`，定向构建 main 和标准 Pi，并更新 sources.md；source-sync 全文件审计禁止其余资源漂移。依赖锁不变，Pi 仍为 1.4.0。分支修复明确排除，关闭动作通过公开活动工具 API 避免会话重建。候选 1.5.0-rc.1 已由用户安装验收，随后批准按原字节晋升公开正式版 1.5.0；以该正式版作为后续冻结基线。[说明](SOURCE-SYNC-REVIEW.md)

## 规则扫描与 OpenAI 工具约束

2026-11-17 用户批准从官方 v0.15.10 定点移植两项修复。用户已安装候选 wallee-v1.5.1-rc.1，并批准按原字节晋升公开正式版 wallee-v1.5.1。使用 `scripts/personal-build-context-openai-candidate.mjs VERIFIED_1_5_0_APP NEW_OUTPUT_DIR VERSION`，不可变输入锁为 `docs/personal/baselines/wallee-v1.5.0.json`。仅重建 main 与 interceptor，使用 `context-openai` 范围全文件审计。Pi、界面、preload、sources 指南和工作台保持原字节。详见 [本次验收说明](CONTEXT-OPENAI-REVIEW.md)。本次晋升只更新元数据，不重建、重新签名或再次安装。

## OAuth 登录与 Pi 自动压缩

wallee-v1.5.2 沿用已安装的 wallee-v1.5.2-rc.2 原字节。OAuth 界面与预加载程序来自 rc.1，主程序和 Pi 子进程来自 rc.2。

- `scripts/personal-build-oauth-card-candidate.mjs` 使用 `docs/personal/baselines/wallee-v1.5.1.json` 验证基础应用，只构建 OAuth 界面和预加载程序。
- `scripts/personal-build-pi-compaction-candidate.mjs` 的第四个参数传入 `docs/personal/baselines/wallee-v1.5.2-rc.1.json`，以已校验的 OAuth 候选为输入，只构建主程序和 Pi 子进程。
- 正式版核验使用 `docs/personal/baselines/wallee-v1.5.2.json`。用户已安装该程序，晋升只更新发布记录。

## Pi 图片与消息调度

wallee-v1.5.4 沿用已安装的 wallee-v1.5.4-rc.1 原字节。先以 wallee-v1.5.2 为基线，通过 `scripts/personal-build-pi-images-candidate.mjs` 构建图片候选。再将该候选及其组件锁传给 `scripts/personal-build-session-messages-candidate.mjs`，只更新主程序。两个候选的组件锁保存在 `docs/personal/baselines/`。

## Pi 1.7.0

wallee-v1.6.0 以 wallee-v1.5.4 为基线，用 `scripts/personal-build-pi-upgrade-candidate.mjs` 构建。用户安装候选并确认会话正常后，正式版沿用候选 ZIP 原字节。正式组件锁为 `docs/personal/baselines/wallee-v1.6.0.json`。

## 辅助模型（2026-12-16，正式版 1.14.0）

已安装候选版与正式包的签名和完整清单匹配。使用 [组件锁](baselines/wallee-v1.14.0.json) 校验正式版。[复测记录](AUXILIARY-REVIEW.md) 列出源码提交与测试条件。保留旧凭证类型仅供首次启动清理。后续构建必须保留全局辅助模型设置与显式请求的失败语义。

## Antigravity 回复流与上下文（2026-12-15，正式版 1.13.0）

以 `wallee-v1.12.0` 为基线重建主进程和界面。用户安装的应用与 `wallee-v1.13.0-rc.1` 文件清单逐项匹配，正式版沿用候选 ZIP 原字节。正式组件锁见 [wallee-v1.13.0.json](baselines/wallee-v1.13.0.json)。

```sh
node scripts/personal-build-antigravity-candidate.mjs VERIFIED_1_12_0_APP NEW_OUTPUT_DIRECTORY wallee-v1.13.0-rc.1 docs/personal/baselines/wallee-v1.12.0.json both
python3 scripts/personal-antigravity-ui-test.py CANDIDATE_APP RESULT_JSON --candidate
```

本地模拟覆盖正文与工具显示、停止确认及超时、原会话续接、压缩记录和过期用量。真实连接的只读对照使用合成资料。需要复测时使用 `scripts/personal-benchmark-antigravity.ts`，并沿用已授权的本地连接。

## 批注工作台界面与草稿交接（2026-12-14，正式版 1.12.0）

正式版采用 `wallee-v1.12.0-rc.3` 的 ZIP 原字节。已安装应用的完整文件清单与 rc.3 一致。正式组件锁见 [wallee-v1.12.0.json](baselines/wallee-v1.12.0.json)。[rc.2 组件锁](baselines/wallee-v1.12.0-rc.2.json)记录界面和批注交接构建，[rc.3 组件锁](baselines/wallee-v1.12.0-rc.3.json)记录最后的控件样式修订。

候选以 `wallee-v1.11.0` 为冻结基线。工作台模块为 `0.2.0`，沿用反馈格式版本 2。构建覆盖主进程、聊天界面、浏览器页面预加载脚本、工作台资源和随包指南。用 `visual-review-workbench` 范围审计全文件变化。

```sh
npm --prefix extensions/visual-review ci --ignore-scripts --omit=optional
node scripts/personal-build-visual-review.mjs VERIFIED_1_11_0_APP NEW_OUTPUT_DIRECTORY NEW_CANDIDATE_VERSION
node scripts/personal-visual-review-workbench-e2e.mjs CANDIDATE_APP
```

验收脚本使用临时工作区、合成图片、合成 HTML 和本机模拟模型。它检查批注定位、本机草稿和局部截图，并通过聊天发送按钮验证附件。候选交付供本机验收。

控件样式修订以已校验的 `wallee-v1.12.0-rc.2` 候选目录为输入。构建更新工作台 `index.html` 和资源清单，使用 `visual-review-style` 范围核对全文件差异。

```sh
node scripts/personal-build-visual-review-style.mjs VERIFIED_RC2_DIRECTORY NEW_OUTPUT_DIRECTORY wallee-v1.12.0-rc.3
node scripts/personal-visual-review-workbench-e2e.mjs CANDIDATE_APP --control-styles
```

## 最小构建

以下命令是 wallee-v1.6.0 开发时保留的历史示例。复现该历史版本时，在对应不可变标签中运行该版本的构建脚本。

```sh
npm --prefix extensions/visual-review ci --ignore-scripts --omit=optional
node scripts/personal-build-visual-review.mjs '/path/to/verified-wallee-v1.5.0/Craft Agents.app' "$PWD/native-artifacts/new-review-candidate" 'wallee-v1.6.0-rc.1'
```

第三个参数必须是新的候选号，示例不代表已批准 1.6.0 的功能或发布。历史版本可在对应不可变标签下复现原有构建脚本。

下列旧构建命令用于需要独立 Antigravity 引擎的历史版本。

以下脚本按组件锁定向编译，不编译 renderer、preload 或 interceptor。旧稳定版只重建主进程和独立适配器；2026-10-30 获批的 Pi SDK 1.4 候选额外从主树构建常规 Pi。两份 Pi 分别记录期望哈希；不得用冻结 bundle 替代新版本源码。命令从 main 树根目录执行：

```sh
node scripts/personal-build.mjs \
  --engine-root ../craft-agents-personal-engine \
  --bun /path/to/verified-base/Craft\ Agents.app/Contents/Resources/app/vendor/bun/bun \
  --verify-current
```

输出到忽略的 `.personal-build/`。初始 wallee-v1.0.0 已验证两份输出与当前安装文件字节一致。整个 app 的重签名与压缩元数据不保证逐字节重现；代码与冻结资源必须对应。

如需生成新的完整候选，先更新版本/引擎锁定/期望输出，再使用：

```sh
CRAFT_BASELINE_APP='/path/to/verified-base/Craft Agents.app' \
CRAFT_PERSONAL_ENGINE='../craft-agents-personal-engine' \
CRAFT_RELEASE_OUT="$PWD/native-artifacts/candidate" \
bash scripts/build-native-antigravity-release.sh
```

脚本仅组装并 ad-hoc 签名候选，不安装、不启动、不读账户，不允许覆盖现存候选。冻结资源核对失败必须停止。首次基础包无需从源码重造官方 UI/SDK。Pi SDK 升级时通过 piSdkUpgrade.baselineLock 指定不可变输入锁，输入应用完整校验后再用当前锁校验输出；--scope pi-sdk 审计只放行 main、两份 Pi 和签名，不放行 renderer。详见 [Pi 1.4 验证记录](PI-SDK-1.4-REVIEW.md)。

禁止使用通用 `electron:build` / `electron:dist`，它们会重建冻结组件。旧 `.env` 或用户 token 不是当前个人版的构建输入；已验证构建期 OAuth defines 为空。用户授权仅在运行时本机保存。

## 安装包归档

使用 `bash scripts/personal-package.sh '/path/to/Craft Agents.app' '/path/to/new-release.zip'`。脚本只打包已校验的程序，保留代码、执行权限和符号链接，不保存 Finder/资源叉等扩展元数据。正式发布前，在本机非 iCloud 的开发临时目录解压，再用 personal-app-inventory.py 验证签名与全文件清单一致。不要因解压到同步盘产生元数据问题而改动正在使用的应用。

## 右侧浏览器与视觉批注（2026-11-29，正式版 1.7.0）

使用 `scripts/personal-build-browser-dock-candidate.mjs` 和已校验的 `wallee-v1.6.0` 基础应用构建验收候选。正式版使用 `wallee-v1.7.0-rc.14` 的 ZIP 原字节。正式组件锁见 [wallee-v1.7.0.json](baselines/wallee-v1.7.0.json)。应用内上游版本和 Pi 版本分别保持 0.14.1 和 1.7.0。

## 浏览器性能（2026-11-30，正式版 1.7.1）

`wallee-v1.7.1` 使用已安装的 `wallee-v1.7.1-rc.2` 原始 ZIP。构建候选时，使用 `scripts/personal-build-browser-performance-candidate.mjs VERIFIED_1_7_0_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION`。组件锁为 [wallee-v1.7.1.json](baselines/wallee-v1.7.1.json)。候选仅重建主程序和界面，Pi、预加载脚本和视觉批注工作台沿用 1.7.0 的文件。用 `scripts/personal-browser-performance-bench.mjs` 在隔离配置中重跑本地性能对照。

## 浏览器选区与聊天咒语（2026-12-08，正式版 1.8.0）

`wallee-v1.8.0` 使用已安装的 `wallee-v1.8.0-rc.4` 原始 ZIP。候选采用 `scripts/personal-build-browser-selection-candidate.mjs VERIFIED_BASE_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION [BASELINE_LOCK]`，仅构建界面。历史构建使用 [rc.2 组件锁](baselines/wallee-v1.8.0-rc.2.json) 和 [rc.3 组件锁](baselines/wallee-v1.8.0-rc.3.json)。对照 1.7.1 的全文件审计确认变化范围为界面及签名。后续构建以 [1.8.0 正式组件锁](baselines/wallee-v1.8.0.json) 核对当前稳定程序。

## 会话分组与删除确认（2026-12-09，正式版 1.9.0）

`wallee-v1.9.0` 使用已安装的 `wallee-v1.9.0-rc.4` 原始 ZIP。自 1.8.0 起的程序变更范围为主程序与界面。最终候选以 [rc.2 组件锁](baselines/wallee-v1.9.0-rc.2.json) 验证输入，只重建界面来修正拖出后的定位。构建入口为 `scripts/personal-build-session-groups-candidate.mjs VERIFIED_BASE_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION [RENDERER_ONLY_BASE_LOCK]`。第四个参数用于历史界面修正版，省略时以 1.8.0 为完整构建基线。当前正式冻结基线见 [1.9.0 组件锁](baselines/wallee-v1.9.0.json)。

## Antigravity 本机连接与 MCP 工具发现（2026-12-10，正式版 1.10.0）

`wallee-v1.10.0` 使用已安装验收的 `wallee-v1.10.0-rc.5` 原始 ZIP。正式组件锁见 [wallee-v1.10.0.json](baselines/wallee-v1.10.0.json)。安装文件、签名和应用内部版本沿用候选。候选的源码提交由正式 Release 清单记录。

接入开发以 `wallee-v1.9.0` 为基线。`rc.4` 恢复了本机 Antigravity 在模型选择器中的入口，主程序可从其归档提交逐字节重建。`rc.5` 以 [rc.4 组件锁](baselines/wallee-v1.10.0-rc.4.json) 验证输入，只重建主程序。候选构建命令为 `node scripts/personal-build-antigravity-candidate.mjs VERIFIED_RC4_APP NEW_OUTPUT_DIR wallee-v1.10.0-rc.5 docs/personal/baselines/wallee-v1.10.0-rc.4.json main`。历史候选锁为 [wallee-v1.10.0-rc.5.json](baselines/wallee-v1.10.0-rc.5.json)。

本机 Antigravity 依赖用户自行安装的 `agy` 1.5.15 或更高版本。Craft Agents 提供已启用的 MCP 工具，工具发现和权限检查在会话中运行。等待时间、模型输入量和复测步骤见 [Antigravity 验收记录](ANTIGRAVITY-ACP-REVIEW.md)。

## Pi 1.9.0 与 MCP 授权续跑（2026-12-14，正式版 1.11.0）

正式包使用已安装验收的 `wallee-v1.11.0-rc.2` ZIP 原字节。先以已校验的 `wallee-v1.10.0` 应用构建 Pi 1.9.0 的 rc.1，再以该候选和 [rc.1 组件锁](baselines/wallee-v1.11.0-rc.1.json) 构建授权修复。使用 `scripts/personal-build-pi-upgrade-candidate.mjs BASE_APP NEW_OUTPUT_DIR VERSION BASELINE_LOCK`。第二步只重建主程序和 Pi 子进程。正式组件锁见 [wallee-v1.11.0.json](baselines/wallee-v1.11.0.json)。

授权修复通过模拟 MCP 授权和本机模型夹具验证。覆盖原轮次继续完成、授权后续跑一次、完成结果落盘、刷新失败后重试、以及两次失败后原对话仍可用。回退直接换用前一正式版的应用包，沿用现有用户配置。

## 每次改动与发布

1. 读取 AGENTS.md、组件锁定和日志；先给用户改动计划。
2. 获批准后在功能分支修改源码与测试；不要只改已安装的 main.cjs。
3. 用临时 profile 运行相关测试；需要外部账户的测试另行批准。本地 mock 子进程测试可自动运行。
4. 如改引擎，先提交其源码，再在 main 锁定新的 engineCommit。正常未改引擎时沿用原提交。
5. 编译到开发目录，记录期望输出；组装候选，核对冻结资源与签名。
6. 提交 main，创建新不可变标签，发布清单固定 main/engine 提交、工具版本、安装包与文件哈希。使用 GitHub 隐私邮箱和 Craft Agent co-author。
7. 本地扫描暂存源码和最终 app。误报须逐项说明并绑定文件哈希；不得用整个 tests/bundles 路径豁免真实密钥检查。
8. 确认目标仍为本仓库、Actions 仍禁用，且用户批准该次发布，再仅推送必要分支/标签并上传代码 Release。当前仓库已获准公开；不得据此公开其他仓库或用户资料。禁止 push --all、mirror、force。
9. 用户自行退出应用、拖入覆盖、打开验收。程序回退只换代码；涉及数据格式迁移时先单独报批。
10. 远端包确认完整后清理重复安装包、临时编译与测试产物；不清理真实账户/对话、唯一源码或其他日期的历史资料。

## 内置批注工作台（2026-11-11，已正式发布为 1.4.0）

用户批准随个人版一起打包，并手动安装验收 wallee-v1.4.0-rc.1，随后批准晋升 wallee-v1.4.0 和公开分享。正式晋升不重新构建、签名或安装程序。后续开发使用本次正式基线。原候选采用 `scripts/personal-build-visual-review.mjs BASE_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION`，输入为已校验 wallee-v1.3.0 应用。只重建主进程并新增版本化工作台资源及指南，不运行通用 Electron 构建。先按 `extensions/visual-review/package-lock.json` 安装模块依赖，再执行构建与隔离测试；使用 `personal-audit-candidate.py --scope visual-review` 核对全文件变化。源码与方法见 [VISUAL-REVIEW-REVIEW.md](VISUAL-REVIEW-REVIEW.md)。候选不得自动覆盖正在使用的程序；安装和正式发布仍由用户决定。

## 上游与技能

官方仓库仅作为参考来源。用户没要求，不主动追版本；不自动合并或推送官方仓库。不恢复 app-update.yml。继承的自动化模板保存在 docs/upstream-workflows，不放在活动的 .github/workflows 目录；Actions 保持禁用，普通发布不要求扩大 workflow 授权。

技能 craft-fork-sync 是此文档的入口，历史 PLAYBOOK 仅供查旧方法。项目版本记录只写本仓库，不写 Notion，不将个人数据放进 Git。


## 文件链接与 Finder 定点更新（2026-11-11 已批准例外）

用户批准修复本地链接识别，并让普通文件链接点击后在 Finder 中定位；2026-11-11 手动安装 rc.2 并验证历史对话后，授权晋升正式版 wallee-v1.2.0。初次修复只重建 renderer 和 main，修复前组件锁为 `docs/personal/baselines/wallee-v1.2.0-rc.1.json`。正式晋升不再重建任何程序组件。

后续构建默认使用 `docs/personal/baselines/wallee-v1.2.0.json` 与正式 Release 基础包；需要复现历史输入时，可显式指定 `--baseline-lock docs/personal/baselines/wallee-v1.2.0-rc.1.json --base-app /path/to/verified-rc.1/Craft\ Agents.app`。两份 Pi 与其余运行组件按相应基线核对。

从主树根目录执行：

```sh
node scripts/personal-build-finder-candidate.mjs --record-lock
node scripts/personal-build-finder-candidate.mjs --out "$PWD/native-artifacts/new-finder-candidate"
```

脚本使用临时 HOME/config 和构建环境变量白名单；验证基础应用、定向构建 main 并重建两份 Pi 作原哈希核对，然后构建 renderer。候选只复制新的 main/renderer，保留基础应用其余资源，重新签名并做 `finder-links` 范围的全文件审计。不会安装、启动候选或读取用户 profile。清单绑定已提交的产品源码后再交付安装包。2026-11-11 的正式发布已获用户授权；未来版本仍按每次改动与发布的流程确认。

真实浏览器点击测试复用本机夹具服务：

```sh
# 终端一，只监听本机
/path/to/verified/bun node_modules/vite/bin/vite.js --config scripts/personal-ui-tests/vite.config.ts
# 终端二，使用生产 Markdown 组件，系统 shell 回调只记录不执行
python3 scripts/personal-ui-tests/run-finder-links.py
```

完整验收范围与安装步骤见 [FINDER-LINKS-REVIEW.md](FINDER-LINKS-REVIEW.md)。

## 图表定点更新（2026-10-29 已批准例外）

本次定点更新已由用户手动安装并验收，正式版本为 wallee-v1.1.0。原 Pi/preload/interceptor 未改变；以后继续冻结新的 renderer 基线，不自动安装或发布。

本次原始构建基线锁保存在 `docs/personal/baselines/wallee-v1.0.0.json`；正式验收基线另存 `docs/personal/baselines/wallee-v1.1.0.json`。构建脚本默认使用后者校验当前正式程序，历史重建可用 `--baseline-lock` 指定前者并提供匹配的 `--base-app`。根目录 personal-release.json 是当前版本锁；--record-lock 只记录组件，不重置版本号。

从仓库根目录操作：

```sh
# 仅在审查过 renderer/校验改动并取得批准后记录新的 main/renderer 哈希。
node scripts/personal-build-diagram-candidate.mjs --record-lock

# 完成回归并提交源码和锁后，输出到从未使用的新目录。
node scripts/personal-build-diagram-candidate.mjs --out "$PWD/native-artifacts/new-candidate"
```

脚本验证原程序、固定工具版本和引擎提交，只构建 main 与 renderer；重新构建的 managed Pi 仅作原哈希核对，不替换冻结代码。构建时明确清空生成目录中的旧 renderer chunks；新候选排除基础包旧 renderer，再复制新 renderer/main，保留其余基线文件，签名并生成全文件清单和候选清单。随后 personal-audit-candidate.py 比对全部文件，确认主可执行文件仅嵌入签名变化，并扫描应用文本资源；误报按文件哈希和匹配值摘要逐项绑定，不豁免整个 bundle 目录。不启动、不安装、不读 profile。

测试服务器只监听本机：

```sh
# Bun 路径采用已校验基础程序中的 vendor/bun/bun（1.3.9）。
/path/to/bun node_modules/vite/bin/vite.js --config scripts/personal-ui-tests/vite.config.ts
python3 scripts/personal-ui-tests/run-e2e.py
```

真实 Pi 代理回归需显式指定 `CRAFT_PI_TEST_BUNDLE` 后运行 `scripts/personal-ui-tests/mermaid-proxy.test.ts`，分别测试原 Pi 与 Antigravity；仅本地模拟端点与临时目录，不使用真实授权。

打包时要如实区分“单一活动绘图引擎”和冻结 Pi 中不可达的上游静态残留。后者清理属于额外引擎重建，不得借小改静默扩大范围。验收细节见 [PELE-REVIEW.md](PELE-REVIEW.md)。


## wallee-v1.1.0 正式晋升记录

2026-10-29 用户手动安装候选并确认满意，随后批准正式版本管理与私有 Release 发布。晋升仅更新源码记录、版本锁、标签和代码包，不重建、不重新签名、不替换正在使用的程序。正式包必须与该安装版的主程序、renderer、Pi、preload、interceptor 哈希相同。

`frozenBaseAsset` 指向当前正式包，供后续普通后端维护使用；`rendererUpdate.baselineAsset` 保留原 1.0.0 构建来源。两个历史基线锁均保留，不覆盖旧版标签和资产。发行包只包含代码、校验清单和已脱离真实 profile 的验证摘要。

## wallee-v1.2.0 正式晋升记录

2026-11-11 用户手动安装 rc.2，并确认历史对话中的产出物链接能够弹出 Finder，随后批准同步私有 GitHub 仓库和正式版本管理。

晋升保持已安装程序与候选 ZIP 的全部字节不变，只更新版本锁、验收记录、发布资产名和不可变标签。主程序源码在 main，引擎固定为 8c433bd85c3a2438042d413b830c347be85cc854 并同步 engine。前述 Pi 1.4 本地升级随本次正式包一起归档，其原有测试限制保留。

`frozenBaseAsset` 指向 wallee-v1.2.0 正式包，`docs/personal/baselines/wallee-v1.2.0.json` 为新稳定锁；rc.1、rc.2 与 1.1.0 锁均保留。安装包与 SHA256SUMS、版本/源码清单、完整应用文件清单和安全验证摘要一并存入私有 Release。仓库保持 private，Actions 关闭，不覆盖旧版本，不重新安装用户当前程序。
