# 在手机上看画板和试用原型

评审时，手指从按钮上划过，用户可能只是想看旁边的画板。演示时，用户又需要轻点同一个按钮进入下一页。建议让双指始终控制视图，单指操作随场景变化。

## 其他工具怎么处理

| 场景 | 官方说明 |
| --- | --- |
| Miro 白板 | [手机端](https://help.miro.com/hc/en-us/articles/360017572834-Mobile-app)默认以浏览模式打开。滑动平移，捏合缩放，长按对象才能直接移动它。[平板端](https://help.miro.com/hc/en-us/articles/360017731633-Tablet-app)支持单指或双指平移，轻点选中对象。 |
| iPhone 无边记 | [在看板上拖动手指](https://support.apple.com/zh-cn/guide/iphone/iph13127a9ed/ios)可以四处浏览。张开或捏合手指调整大小，也可以从「显示选项」选择缩放百分比。 |
| Sketch 画布与演示 | [浏览文档](https://www.sketch.com/docs/getting-started/sketch-for-ios/viewing-documents-in-the-ios-app/)时，iPad 画布支持拖动平移和捏合缩放。iPhone 上横滑切换画板，滚动画板不会触发原型交互。[播放原型](https://www.sketch.com/docs/prototyping/previewing-prototypes/)时，轻点热区和链接以外的位置会显示提示，长按退出。 |
| Axure 原型预览 | [播放器](https://docs.axure.com/axure-rp/reference/prototype-player/)提供原始大小、适应宽度和完整显示三种比例。[手机预览指南](https://docs.axure.com/axure-rp/reference/viewing-sharing-prototypes/)建议按屏幕宽度显示。 |

## 给 Forma 的建议

- **看画板。** 轻点按钮查看跳转流向，用小手拖动浏览画布。手指已经拖动时，松手不再触发轻点。
- **看细节。** 双指间距决定缩放比例，两指中点决定平移。两指同时向右移动时，内容跟着向右。两指在同一处张开时，原先位于中点的文字应留在指间。
- **避免误操作。** 第二根手指落下时取消待触发的点击和未提交的拖动。先后抬起两指也不应打开链接、落下批注或移动图层。
- **试用原型。** 单指轻点保留给按钮，单指滑动保留给页面滚动。允许随时恢复适合屏幕的比例，方便看完细节后继续操作。

网页实现还要考虑浏览器接管手势的时机。[W3C Pointer Events 第 8 节](https://www.w3.org/TR/pointerevents3/#the-touch-action-css-property)说明，手势归属确定后，临时修改 `touch-action` 对本次操作无效。浏览器接管视口平移或缩放时会发出 [`pointercancel`](https://www.w3.org/TR/pointerevents3/#suppressing-a-pointer-event-stream)。建议只在需要自定义手势的区域预先指定行为，取消时清空触点和拖动状态，保留工具栏与侧栏原有的滚动操作。
