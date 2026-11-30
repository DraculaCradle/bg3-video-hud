# 战术工作台 · Demo v0.2.13

面向 Foundry VTT 14.370、dnd5e 6.1.1／6.1.2 和 D&D 2024 的简体中文独立模组。桌面布局按 1280×720 至 1920×1080 CSS 视口验证。

## 安装

在 Foundry 的「附加模组 → 安装模组」中，将以下地址粘贴到「清单 URL」。

```text
https://raw.githubusercontent.com/DraculaCradle/bg3-video-hud/refs/heads/demo/player-workspace/player-workspace-demo/module.json
```

### 手动安装

下载 [v0.2.13 安装包](https://github.com/DraculaCradle/bg3-video-hud/blob/demo/player-workspace/player-workspace-demo/artifacts/player-workspace-demo-v0.2.13.zip)，解压，将其中的 `player-workspace-demo` 目录放入 Foundry User Data 的 `Data/modules/`。确认 `Data/modules/player-workspace-demo/module.json` 存在，在已备份的测试世界中启用「战术工作台 · Demo」。若测试世界同时启用 BG3 Video HUD，工作台让出界面，原生人物卡与地图可以照常使用。

## 操作

- 有参战者时，地图顶部的透明战斗 HUD 显示先攻顺序与当前轮次。点击骰子投掷先攻，点击可见头像定位地图。有修改权限时可在头像下方编辑先攻，按 Enter 或移开焦点提交，按 Escape 取消。标记战败后，原生骷髅覆盖头像中心，地图同步显示战败覆盖图。有权限的用户可点击头像上的骷髅恢复。GM 的「结束战斗」打开 Foundry 原生确认。
- 点击头像直接打开 Foundry 原生人物卡。人物卡的版式由 dnd5e 系统管理。
- 无边框行动栏停靠在可用地图区域的左下角，只显示当前分类的一排能力。动作、附赠动作和反应用菱形、三角和空心圆区分。多页时可点击箭头，或在能力上用 Page Up／Page Down 翻页。分类按钮支持左右方向键和 Home／End。选中分类显示全称与羊皮纸下划线。
- 组队 HUD 默认位于工具栏下方。拖动底部「GM 主持人」状态行移动位置，或聚焦该行后用方向键微调，按 Home 回到默认位置。位置按世界与玩家保存在本机浏览器。小窗口会自动避让工具栏、侧栏、行动栏和工作台弹窗，队伍过长时在列表内滚动，空间不足时仅保留可拖动的状态行。
- 组队 HUD 展示可查看的队员、生命值、AC、状态、余量和按环位排列的法术位。未设置可查看的主队伍时，显示已分配角色、当前选中角色及场景中可控制的可见玩家角色。点击有控制权的队员可切换到其场景 Token。行动栏右侧的短休、长休走 dnd5e 原生休息流程。
- 行动栏并排显示角色名和 HP。生命条下方显示护甲、动作、附赠动作、反应和移动距离。分组和搜索按钮相邻。悬停或用键盘聚焦法术可查看环位、施法时间、射程、学派和可见描述。右键或 Shift+F10 打开详情。
- 行动栏右侧的「法术库」始终显示角色法术。分组旁的「搜索 → 更多操作」可打开当前分类能力库和设置默认分类，搜索栏的地球图标可搜索全部分类。法术库用胶囊筛选环位、已准备、仪式、专注和收藏。「更多筛选」可选未准备、来源、施法时间和学派，和胶囊条件一起生效。收藏与默认分类按用户和角色保存。
- 「资源」分类展示可使用的有限资源能力及可读的剩余次数。点击能力走原生使用流程或再充能选项。「更多操作」可打开法术位与资源池总览，以及按原生活动汇总的战斗记录。
- 画布左上从下拉菜单切换场景。长名称在导航条内省略，在下拉列表中完整显示。楼层分段器用羊皮纸笔刷标记当前楼层，层叠图标循环切换。切换调用 Foundry 的场景接口。
- 模组随包提供 Cinzel、Inter 和 Noto Serif SC 常用简体字子集，以及 Lucide 线框图标。罕用字由设备的字体补齐，许可文件随包提供。
- 右侧面板展开时贴右边缘，收起后页签栏右侧留出 12 px。聊天标题栏提供人物卡、弹出窗口和原生管理按钮。消息模式、D20 至 D4 快捷骰、格式工具和发送按钮位于底部，消息和掷骰由 Foundry 原生聊天处理。720p 和 1080p 下输入正文区高 128 px。
- 画布四周有黑色渐变，组队 HUD、行动栏与顶部战斗 HUD 使用透明底。受控且有权限的 Token 优先。Alt+W 可关闭工作台及主题，恢复原生配色、玩家列表和快捷栏。
- 在「更多操作 → 编辑收藏与攻击附加」标记能力和触发时机。攻击附加面板显示可见的攻击和目标供核对。未启用 DAS 时，可经 GM 确认后调用原生活动。
- 检定使用原生掷骰窗口，资源池的再充能沿用原生方法。擒抱／推撞优先使用角色持有的 2024 原生徒手打击活动，其余通用动作提供对应的 GM 裁定提示。

## 可选 DAS 自动化

在备份测试世界启用 **DAS · Core**（模块 ID `dnd5e-combat`）。需要偷袭、狡诈打击、战技或神圣斩的物品级自动化时，在 DAS 中选择完整档位。DAS 和 Midi-QOL 应二选一。 [DAS Core v0.296.0](https://github.com/Darshyne/dnd5e-combat/releases/tag/v0.296.0)

- 行动栏显示 DAS 的动作、附赠动作、反应和剩余移动。「更多操作 → 法术位与有限资源」显示剩余攻击次数和移动额度。能力受限时，悬浮卡用简短的玩家文案说明常见原因，更多信息可在详情和原生使用窗口查看。
- DAS 识别的偷袭、狡诈打击、命中或未命中战技、反击和神圣斩，在实际攻击的 DAS 窗口中处理。攻击附加面板可跳到原生攻击记录。「指挥官强袭」由工作台调用对应原生活动，DAS 接手攻击替换和目标选择。
- 已有 DAS 基础活动的角色可直接从通用动作发起对应活动。DAS 判定当前法术可作仪式时，工作台打开原生活动，由 DAS 处理施放与消耗。自定义附加能力可经 GM 确认，使用 DAS 提供的原生模式。
- 战斗大师 15 级 Relentless 的免费优势骰替代仍由 GM 裁定。DAS 的 Beta 规则覆盖取决于世界配置和实际物品数据。

## 验证

```sh
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:browser
npm run package
```

可用 `PW_CHROMIUM=/path/to/chromium` 指定已有的 Chromium。浏览器测试默认运行 dnd5e 6.1.2 夹具，设置 `PW_DND5E_VERSION=6.1.1` 可运行 6.1.1 夹具。浏览器脚本默认把截图和布局测量写入 `artifacts/`，可用 `PW_ARTIFACT_DIR` 覆盖。安装包仅含运行文件与安装说明。验收与已知限制见 [测试报告](https://github.com/DraculaCradle/bg3-video-hud/blob/demo/player-workspace/player-workspace-demo/TEST_REPORT.md)。
