# wallee-v1.14.0-rc.1 辅助模型候选版

2026-12-16，以 wallee-v1.13.0 为基线。正式版为 wallee-v1.14.0。复建时使用产品源码提交 `347d75c66dbd1a5f05edc0eb33809df9459a3a56` 和已验证的 v1.13.0 基础应用。正式包沿用已安装候选程序，重新封装时去除扩展元数据。

311 项通过，标准 Pi 跳过 2 项旧托管引擎用例。独立复测这两项时基线和候选版均失败。Electron 和 server-core 类型检查通过。Pi 独立检查使用相同的共享源码参数，基线和候选均为 55 条既有诊断。

在设置的 AI 页选择辅助模型和思考强度。默认跟随当前会话模型。生成标题、工具结果摘要和未指定模型的子任务读取最新设置。辅助连接不可用时，默认请求尝试当前主模型一次。手动测试和显式指定模型的子任务不切换目标。跨连接时，所需正文会发往所选服务。Antigravity 不参加独立调用。

首次启动仅清理决策层配置、专用凭证和 decisions.jsonl、decisions.prev.jsonl。保留其他连接、历史会话和通用日志。退回旧版本不能恢复已清理的数据。旧 Guarded 会话按 Ask 处理。自动化保留决策层关闭时的执行方式。

## 本机复测

在仓库根目录使用基线应用内的 Bun 与原有依赖。运行以下命令，安装路径为示例。

```sh
node scripts/personal-build-auxiliary-candidate.mjs '/Applications/Craft Agents.app' .personal-build/recheck wallee-v1.14.0-rc.1
bun scripts/personal-auxiliary-migration-test.ts
python3 scripts/personal-auxiliary-ui-test.py '.personal-build/recheck/Craft Agents.app' .personal-build/recheck-ui.json
```

独立用户目录、合成数据、回环地址模型服务。核查菜单选择和持久化、测试失败不回退、标题、子任务、超长结果、默认失败回退、指定失败、实时修改与目录查询。线上模型账号另行验证。
