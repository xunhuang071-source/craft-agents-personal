# v1.23.0 构建与验证记录

日期按北京时间记录。版本链接指向组件锁，提交链接指向源码。

| 版本 | 日期 | 源码 | 基线 | 主要变化 |
|---|---|---|---|---|
| [RC1](candidates/wallee-v1.23.0-rc.1.json) | 12 月 27 日 | [1c2be3f](https://github.com/xunhuang071-source/craft-agents-personal/commit/1c2be3f83aa705b78c10ead99771c09ff809c838) | v1.22.0 | 顶部五点图标切换原生专注模式，保留快捷键和状态记忆。 |
| [RC2](candidates/wallee-v1.23.0-rc.2.json) | 12 月 28 日 | [ef73ab1](https://github.com/xunhuang071-source/craft-agents-personal/commit/ef73ab1308f02f9f27d57d62458654266f545a4b) | RC1 | 修复从留白开始划选和连续重选时追问缺失的问题，减少长文延迟。 |
| [RC3](candidates/wallee-v1.23.0-rc.3.json) | 12 月 28 日 | [efa231b](https://github.com/xunhuang071-source/craft-agents-personal/commit/efa231b3f1082f716d2b9b637bbc606ff2372d38) | RC2 | 隔离后台进度更新，复用历史回答，加快会话切换。 |

[完整构建记录](candidates/wallee-v1.23.0-history.json) 包含三份 ZIP 的 SHA-256。三次构建均来自干净工作树，只更新渲染器。主进程和 Pi 与 v1.22.0 保持一致。正式 ZIP 与 RC3 逐字节一致，应用文件清单保留 RC3 标识，差异报告比较 RC2 与 RC3。

## 性能对照

Chrome 隔离测试页加载真实对话组件和 500 轮模拟历史，每轮含 6 次工具调用。当前会话每秒更新 10 次工具状态，共 25 次。滚动组额外触发 18 次上滚。随后在工具持续更新时输入 20 次按键并切换到已加载的短会话。按键延迟从按键事件计至第二次动画帧回调，切换时间计至目标文字进入页面。P95 为第 95 百分位。

| 指标 | RC2 | RC3 最终复测 |
|---|---:|---:|
| 工具更新时旧回答渲染次数 | 225 | 0 |
| 工具更新时按键延迟 P95 | 71 毫秒 | 33 毫秒 |
| 工具更新并滚动时帧间隔 P95 | 83 毫秒 | 33 毫秒 |
| 已加载会话切换 | 146 毫秒 | 30 毫秒 |

以上为单次对照，滚动未达到持续 60 帧。另用真实事件处理器模拟 3 个后台会话，共 180 条普通进度事件。全局列表通知从 180 次降到 0 次，逐一切回时各同步一次。正文、工具结果及同步后的元数据一致。四会话与多面板测试使用独立状态容器，未测真实多窗口长期 CPU 和 GPU 占用。

417 项自动化测试和 8 组界面回归通过。测试环境模拟了 PDF 加载依赖。回退时先保存待发送内容，退出应用后使用 [v1.22.0 正式包](https://github.com/xunhuang071-source/craft-agents-personal/releases/tag/wallee-v1.22.0) 替换应用。
