# Forma 早期的 Liquid Glass 研究

本文记录上一版探索。当前[工作台](workspace.md)使用实色工具栏和中性色画布，保留明暗外观、焦点提示、减少动态效果和对比度适配。

目标是让人一眼区分操作区和交付内容，在明暗背景之间切换时仍能读清批注、正文和原型。以下为 Web 设计建议与验收项，浏览器效果为近似实现。

| Apple 原则与官方依据 | 在 Forma 中如何落地 |
| --- | --- |
| [HIG · Materials](https://developer.apple.com/design/human-interface-guidelines/materials) 将动态材质用于控件和导航。[WWDC25 · Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/?time=631) 提醒避免玻璃叠玻璃 | 将玻璃保留给顶栏、悬浮工具组和导航。侧栏、检查器多加一层不透明底色，内部选中项使用简单填色。需求文档、原型内容、批注正文与输入区域保持稳定底色 |
| [WWDC25 · Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) 建议默认使用 Regular。Clear 适合富媒体背景、允许压暗背景且前景足够醒目的场景 | 默认采用清晰、偏实的表面。阅读或审阅文献时避免压暗正文。仅在全屏演示的图片上考虑使用透明度更高的控件，先检查最浅和最深背景 |
| [HIG · Color](https://developer.apple.com/design/human-interface-guidelines/color) 建议使用语义色、适应外观变化，按需强调重要操作 | 分开定义界面背景、正文、次要文字、边线、焦点与强调色，在浅色、深色和高对比度下分别核对。每个操作组突出一个动作，例如“确认交付”。状态配文字或图标，避免只靠色相。界面主题切换时保留项目原型本身的配色 |
| [HIG · Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) 建议按钮拥有足够的命中区域。[HIG · Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) 建议按任务组织工具 | 触屏常用按钮参照 44 × 44 pt 命中区设计，在浏览器按实际设备验证。选择、绘制、批注分组，窄屏次要操作移入菜单。悬浮组避开选中图层、输入光标和弹出键盘 |
| [HIG · Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) 和 [Apple 对比度评估](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/sufficient-contrast-evaluation-criteria) 强调实际背景下的可读性和辅助设置 | 普通正文以 4.5∶1 为最低对比度目标。在高对比度或减少透明度模式改用实色加清晰边线，减少动态效果时禁用弹性缩放与自动平滑滚动。不支持背景模糊时也要能完整操作 |

**验收路线**　在浅色、深色与高对比度下依次打开白底文献页、深色封面、密集列表和批注抽屉。滚动画布穿过悬浮工具组，确认按钮文字和焦点始终可辨。用键盘完成切页、批注与保存，再用手机复测输入法弹出后的发送和关闭操作。单独测试减少透明度、减少动态效果与两者同时开启的场景。
