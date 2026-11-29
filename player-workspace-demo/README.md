# 战术工作台 · Demo v0.2

面向 Foundry VTT 14.370、dnd5e 6.1.1 和 D&D 2024 的简体中文独立模组。桌面布局按 1280×720 至 1920×1080 CSS 视口验证。

## 安装

下载 [v0.2.0 安装包](https://github.com/DraculaCradle/bg3-video-hud/blob/demo/player-workspace/player-workspace-demo/artifacts/player-workspace-demo-v0.2.0.zip)，解压，将其中的 `player-workspace-demo` 目录放入 Foundry User Data 的 `Data/modules/`。确认 `Data/modules/player-workspace-demo/module.json` 存在，在已备份的测试世界中启用「战术工作台 · Demo」。若测试世界同时启用 BG3 Video HUD，工作台让出界面，原生人物卡与地图可以照常使用。

## 操作

- 点击头像打开独立人物卡。页签包括战斗、特性、法术、库存、笔记。窗口可最小化、关闭，左下角可拖拽改尺寸。右上角的外链按钮打开原生人物卡。
- 行动栏只显示当前分类的一排能力。点击左右箭头翻页，也可在能力上用 Page Up／Page Down 翻页。分类按钮支持左右方向键和 Home／End。选中分类显示中文全称，所有分类显示实际项目数。
- 右侧工具可搜索当前分类、固定默认分类、展开能力库或打开更多操作。法术库支持环位、准备、来源、仪式和专注联合筛选。收藏进入「常用」，可拖拽排序，也可在编辑面板用上移、下移按钮。收藏与默认分类按用户和角色保存。
- 用侧栏原生工具切换场景或选取目标。受控且有权限的 Token 优先。Alt+W 临时显隐，收起后恢复原生快捷栏。
- 在「更多操作 → 编辑收藏与攻击附加」标记能力和触发时机。攻击附加面板显示可见的攻击和目标供核对，并可在确认后独立打开原生活动。共享资源、Relentless、同一 turn 的偷袭次数、狡诈打击和原攻击的伤害修正由 GM 或原生工作流处理。
- 检定使用原生掷骰窗口，资源池的再充能沿用原生方法。擒抱／推撞优先使用角色持有的 2024 原生徒手打击活动，其余通用动作提供对应的 GM 裁定提示。

## 验证

```sh
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:browser
npm run package
```

可用 `PW_CHROMIUM=/path/to/chromium` 指定已有的 Chromium。浏览器脚本默认把截图和布局测量写入 `artifacts/`，可用 `PW_ARTIFACT_DIR` 覆盖。安装包仅含运行文件与安装说明。验收与已知限制见 [测试报告](https://github.com/DraculaCradle/bg3-video-hud/blob/demo/player-workspace/player-workspace-demo/TEST_REPORT.md)。
