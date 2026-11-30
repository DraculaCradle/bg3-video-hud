# 战术工作台 · Demo v0.2.4

面向 Foundry VTT 14.370、dnd5e 6.1.1／6.1.2 和 D&D 2024 的简体中文独立模组。桌面布局按 1280×720 至 1920×1080 CSS 视口验证。

## 安装

在 Foundry 的「附加模组 → 安装模组」中，将以下地址粘贴到「清单 URL」。

```text
https://raw.githubusercontent.com/DraculaCradle/bg3-video-hud/refs/heads/demo/player-workspace/player-workspace-demo/module.json
```

### 手动安装

下载 [v0.2.4 安装包](https://github.com/DraculaCradle/bg3-video-hud/blob/demo/player-workspace/player-workspace-demo/artifacts/player-workspace-demo-v0.2.4.zip)，解压，将其中的 `player-workspace-demo` 目录放入 Foundry User Data 的 `Data/modules/`。确认 `Data/modules/player-workspace-demo/module.json` 存在，在已备份的测试世界中启用「战术工作台 · Demo」。若测试世界同时启用 BG3 Video HUD，工作台让出界面，原生人物卡与地图可以照常使用。

## 操作

- 点击头像打开独立人物卡。页签包括战斗、特性、法术、库存、笔记。窗口可最小化、关闭，左下角可拖拽改尺寸。右上角的外链按钮打开原生人物卡。
- 行动栏只显示当前分类的一排能力。动作、附赠动作和反应用圆点、三角、菱形区分。多页时可点击箭头，或在能力上用 Page Up／Page Down 翻页。分类按钮支持左右方向键和 Home／End。选中分类显示中文全称，所有分类显示实际项目数。
- 行动栏分类右侧的按钮可切换到按行动消耗分组。鼠标悬停或用键盘聚焦可查看能力名称、行动类型和当前限制。用右键或 Shift+F10 查看命中、伤害、射程等可用数值和说明。
- 右侧工具可搜索当前分类、固定默认分类、展开能力库或打开更多操作。搜索栏的地球图标可搜索全部分类。法术库支持环位、准备、来源、施法时间、学派、仪式和专注联合筛选。收藏进入「常用」，可拖拽排序，也可在编辑面板用上移、下移按钮。收藏与默认分类按用户和角色保存。
- 「资源」分类展示可使用的有限资源能力及可读的剩余次数。点击能力走原生使用流程或再充能选项。「更多操作」可打开法术位与资源池总览，以及按原生活动汇总的战斗记录。
- 用侧栏原生工具切换场景或选取目标。受控且有权限的 Token 优先。Alt+W 临时显隐，收起后恢复原生快捷栏。
- 在「更多操作 → 编辑收藏与攻击附加」标记能力和触发时机。攻击附加面板显示可见的攻击和目标供核对。未启用 DAS 时，可经 GM 确认后调用原生活动。
- 检定使用原生掷骰窗口，资源池的再充能沿用原生方法。擒抱／推撞优先使用角色持有的 2024 原生徒手打击活动，其余通用动作提供对应的 GM 裁定提示。

## 可选 DAS 自动化

在备份测试世界启用 **DAS · Core**（模块 ID `dnd5e-combat`）。需要偷袭、狡诈打击、战技或神圣斩的物品级自动化时，在 DAS 中选择完整档位。DAS 和 Midi-QOL 应二选一。 [DAS Core v0.296.0](https://github.com/Darshyne/dnd5e-combat/releases/tag/v0.296.0)

- 行动栏显示 DAS 的动作、附赠动作、反应和剩余移动。人物卡显示剩余攻击次数。能力受限时，悬浮卡用简短的玩家文案说明常见原因，更多信息可在详情和原生使用窗口查看。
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
