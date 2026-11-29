# 个人版桌面界面规范

个人版以已验收的 Craft Agents 0.14.1 界面为基准。新功能沿用同一窗口里的卡片、工具栏和主题组件。用户提供的圆角按钮截图用于确认控件的形态。

## 面板与卡片

- 同级面板使用已有背景、圆角、面板间距和轻阴影。圆角和间距取自 [panel-constants.ts](../../apps/electron/src/renderer/components/app-shell/panel-constants.ts)，阴影参照 [PanelSlot.tsx](../../apps/electron/src/renderer/components/app-shell/PanelSlot.tsx) 的 `shadow-middle` 和焦点状态。
- 浏览器与聊天区保持同级。原生网页内嵌在卡片内侧，外侧留出整条拖动区域。分隔线的顶部、中段和底部均需响应鼠标，键盘也能调整宽度。
- 空间不足时，先保留聊天正文和当前网页的可用空间。用户收起临时面板后，恢复原来的导航布局。

## 控件与交互

- 优先复用 `TopBarButton`、现有主题颜色与阴影。图标按钮使用紧凑的圆角形态，并提供中文、英文名称和清楚的悬停、焦点状态。
- 同一位置的按钮含义应稳定。折叠保留工作内容，展开一次点击即可恢复。关闭才结束面板或标签。弹出把当前页面移到独立窗口。
- 验收同时检查浅色和深色主题、普通和窄窗口、鼠标和键盘。对含原生网页的界面，使用打包后的 macOS 应用核对遮挡和命中区域。

## 参考资料

- [Craft Agents 0.14.1 面板常量](https://github.com/craft-ai-agents/craft-agents-oss/blob/v0.14.1/apps/electron/src/renderer/components/app-shell/panel-constants.ts)
- [Craft Agents 主题指南](../../apps/electron/resources/docs/themes.md)
- [Craft 官方文档样式指南](https://support.craft.do/en/write-and-edit/styling)用于理解文档和卡片的视觉关系。[Craft 品牌资产](https://www.craft.do/brand)用于核对标识相关要求。个人版组件规范以旧版桌面代码和已验收界面为依据。
