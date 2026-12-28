# v1.26.0 构建与验证

2026 年 12 月 28 日。基于 [v1.25.0](baselines/wallee-v1.25.0.json) 的 [RC1 源码](https://github.com/xunhuang071-source/craft-agents-personal/commit/5199bfb57454d1cb78de50a286f739581a59f97a) 构建。正式 ZIP 沿用已安装的 RC1 原始字节。应用清单保留 RC1 标识。[候选组件锁](candidates/wallee-v1.26.0-rc.1.json) · [构建记录](candidates/wallee-v1.26.0-history.json)

## 使用变化

- **Magpie 模型同步**　新对话跟随 Magpie 默认模型，已有对话保留原选择。配置变化时刷新目录，打开菜单时按需更新，离线时保留上次有效清单。
- **原生协议**　按模型声明的接口依次优先使用 Responses、Messages 和 Chat Completions。同步上下文和输出上限，主对话与 `@模型` 分别记忆思考强度。
- **登录变更**　移除 Craft 内置的 ChatGPT 独立登录。使用该入口的用户请在升级前准备其他连接。原配置和凭据保留在本机，OpenAI API、Magpie 和 Antigravity 继续可用。

该适配针对 Magpie 写入的本机 Craft 专属连接。未声明原生接口时沿用 Chat Completions。Pi SDK 1.11.0 根据剩余上下文限制请求输出预算。未增加自动降级或缓存保温请求。v1.25.0 的后台增量摘要仍会使用模型额度。

## 验证范围

- 在隔离工作区启动解压后的应用，核对模型目录更新、新旧会话默认值、旧登录过滤和模拟网关收到的请求。主对话使用 Responses、最高思考档和 128000 输出上限。
- 开发构件连接真实网关，四个独立 Pi 进程并行读取合成测试文件。三个协议均有覆盖，四个会话的后续回答均与文件一致。
- 两版打包 Pi 通过同一 Magpie 使用相同 GPT 模型、低思考强度和相同输出预算，各执行三次双轮合成问答。计时从提示发出到本轮结束。短问答对照中，三次双轮总耗时的中位数从 6.857 秒增至 8.629 秒。两组第二轮均命中缓存。样本有限，尚未验证真实长任务的提速幅度。
- 最终 Pi 包通过 163 项测试，覆盖并行压缩、空闲摘要、断点复用和历史回溯。界面相关 421 项测试通过。变更测试文件单独运行通过 214 项，跳过 1 项。各组有交叉。Electron 和 Pi 类型检查通过。
- 安装、解压和构建清单一致。签名、隐私和文件差异检查通过。

## 回退

保存待发送内容并退出应用，使用 [v1.25.0 正式包](https://github.com/xunhuang071-source/craft-agents-personal/releases/tag/wallee-v1.25.0) 替换应用。保留本地工作区与配置。

正式 ZIP 的 SHA-256 为 `1de4ed9bccf9c54bf0fd707d945fc541e2366cc23198e40f72ec07ab2592e7ff`。
