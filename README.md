# RPG 三栏人物卡 · 0.1.0

适用于 Foundry VTT 14.370 / 14.371 和 dnd5e 6.1.2 的独立 PC 人物卡。可与原生人物卡并存，无需安装战术工作台。

本版用于确认布局和切换流程。仅角色名称取自当前角色，其余数值、槽位、动作和背包均为占位。切换页签不会写入角色或物品数据。测试期间请用原版人物卡进行游戏。

## 在线安装

打开 Foundry 设置界面，进入「附加模组 → 安装模组」，在底部清单地址栏粘贴以下地址并安装。

```text
https://raw.githubusercontent.com/DraculaCradle/bg3-video-hud/rpg-character-sheet/module.json
```

进入世界后由 GM 启用「RPG Character Sheet · 三栏人物卡」。打开 PC，点击右上角菜单中的「表单配置」，选择「RPG 三栏人物卡」并保存。

此模组使用独立更新清单。若此前手动安装了同版本的本地测试包，请在关闭世界后用[在线版安装包](https://github.com/DraculaCradle/bg3-video-hud/releases/download/rpg-character-sheet-v0.1.0/rpg-character-sheet-0.1.0.zip)覆盖模组目录，确保清单包含后续更新地址。

## 手动安装

1. 从 Foundry 的用户数据目录进入 `Data/modules/`，新建 `rpg-character-sheet` 文件夹。
2. 将安装 ZIP 的内容解压到该文件夹。确认路径为 `Data/modules/rpg-character-sheet/module.json`，避免多套一层文件夹。
3. 重启 Foundry 服务，进入 D&D 5e 测试世界，由 GM 在「管理模组」启用「RPG Character Sheet · 三栏人物卡」。
4. 打开一名玩家角色，从右上角菜单进入「表单配置」，将当前角色的卡选择为「RPG 三栏人物卡」并保存。首次试用可保持世界默认卡不变。

## 游戏内验收

在 14.370 和 14.371 分别搭配 dnd5e 6.1.2 检查以下项目。

- 启用模组后，原版默认卡不变。只有 PC 的表单配置新增该选项，NPC、载具不变。
- 检查 1160 × 720 下的顶部状态栏、左栏六项属性、中栏 14 个槽位及下方悬浮条。右栏默认打开背包，每行 8 格。
- 依次点击技能与动作、背包、特性、法术书、特殊选项、背景与笔记。右栏独立切换，其他两栏保持原位。
- 同时打开两张人物卡，切换其中一张的页签，另一张不应受影响。检查长角色名不会挤压数值区。
- 用 GM 与拥有该角色的玩家分别检查打开、关闭和重开。检查系统原生卡与战术工作台的界面没有变化。
- 在右上角「表单配置」切回原来的方案。检查装备、生命值及物品数量未变。停用模组前请先切回原来的方案。

## 源码测试

仅开发者需要 Node.js、Chromium、zip 与 unzip。源码目录内运行 `npm ci` 和 `npm test`。浏览器默认使用 /usr/bin/chromium 或 Playwright 自带的 Chromium，也可用 CHROMIUM_PATH 指定。设定 CAPTURE_DIR 可保存背包和技能页截图。测试模拟 Foundry 的注册和事件分发，使用实际模块、模板和 CSS，不包含游戏服务。运行 `npm run pack` 生成安装包。
