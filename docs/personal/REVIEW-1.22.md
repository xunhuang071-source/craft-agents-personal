# v1.22.0 候选版本记录

2026 年 12 月 26 日发布的 v1.21.1 增加会话阅读位置恢复与双击回底。后续六次候选构建归入 v1.22.0。日期按北京时间记录。版本号链接指向组件锁，提交链接指向源码。

| 版本 | 日期 | 源码 | 构建基线 | 主要变化 | ZIP SHA-256 前 12 位 |
|---|---|---|---|---|---|
| [RC1](candidates/wallee-v1.22.0-rc.1.json) | 12 月 26 日 | [e0478aa](https://github.com/xunhuang071-source/craft-agents-personal/commit/e0478aa1b875ff5eb95d8d3f796d7ca79d2d6203) | v1.21.1 | 提及模型或对话只传递对象信息，取消自动派遣与强制回执。 | `603e82fc3925` |
| [RC2](candidates/wallee-v1.22.0-rc.2.json) | 12 月 26 日 | [5948790](https://github.com/xunhuang071-source/craft-agents-personal/commit/5948790c6cab08a9a11af6e07b7d2951ac1c7771) | RC1 | 页边显示批注，输入框只显示批注总数。 | `e0ba6556112e` |
| [RC3](candidates/wallee-v1.22.0-rc.3.json) | 12 月 26 日 | [7edcbe8](https://github.com/xunhuang071-source/craft-agents-personal/commit/7edcbe886024c51bd8327963379ae1d9546a4d68) | RC1 | 内嵌和居中 Markdown 共享批注，发送时核对源文件位置。 | `9ea8129543ed` |
| [RC4](candidates/wallee-v1.22.0-rc.4.json) | 12 月 26 日 | [2b2dee0](https://github.com/xunhuang071-source/craft-agents-personal/commit/2b2dee04d00ca7c9b6da16888405c7e07f340fe2) | RC3 | 页边仅显示意见，底部浮层恢复原生标签和滚动。 | `925664bf2955` |
| [RC5](candidates/wallee-v1.22.0-rc.5.json) | 12 月 26 日 | [bd59e41](https://github.com/xunhuang071-source/craft-agents-personal/commit/bd59e410d463de8d795ed32d5fcb31ddfa8fe8d8) | RC3 | 原文用同色底纹突出选区，移除额外描边。 | `ed86bc4ab80f` |
| [RC6](candidates/wallee-v1.22.0-rc.6.json) | 12 月 27 日 | [8a5b450](https://github.com/xunhuang071-source/craft-agents-personal/commit/8a5b4509b41620e455f5836a4a76ea4f54110350) | RC5 | 图片预览支持矩形批注、编号总览和按需读取高清局部图。 | `45f9c369f948` |

[完整构建记录](candidates/wallee-v1.22.0-history.json) 包含每份 ZIP 的完整校验值、源码提交和构建时的工作树状态。

RC2 构建时工作树含未提交改动，表中提交仅代表当时的 HEAD。RC2 只作历史记录。RC3 在干净工作树上重新构建主进程和界面，包含 RC2 的功能。RC4 与 RC5 均以 RC3 为基线。RC6 以 RC5 为基线，仅更新渲染器。RC6 的主进程来自 RC3，Pi SDK 保持 1.11.0。

## 验证与回退

候选安装包与已安装程序的文件清单一致。界面测试覆盖明暗主题、缩放平移、跨会话隔离、图片版本变化、单图 30 条批注与混合编号。局部图通过像素比对，文件存储通过独立回读测试。测试未验证所有模型是否会主动读取局部图。附件差异报告比较 RC5 与 RC6。

回退时先发送待保留的草稿，退出应用，从 [v1.21.1 发布页](https://github.com/xunhuang071-source/craft-agents-personal/releases/tag/wallee-v1.21.1) 下载并核对该版校验文件，替换应用。旧版恢复原有提及行为。保留工作区与用户数据。
