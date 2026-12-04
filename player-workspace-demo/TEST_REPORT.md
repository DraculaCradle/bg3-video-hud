# 战术工作台 v1.0.12 测试报告

## 运行结果

| 范围 | 环境 | 结果 |
| --- | --- | --- |
| 独立模组静态检查 | Node.js 24.22.3 | 通过 |
| 独立模组单元测试 | `npm test` | 30 通过 |
| 浏览器验收 | Chromium 156.0.8078.79，真实 CSS 与交互事件，本地 Foundry 与 DAS 夹具 | dnd5e 6.1.1 与 6.1.2 各测两档视口，每档 16 组，共 64 组通过 |
| Foundry 原生 CSS 交叉验证 | 官方公开演示 14.371 样式与 V14 结构的本地复现 | 853×480、1280×400、1280×720、1920×1080 各测 100% 与 80% UI 缩放，均通过 |
| Foundry 原生玩家右键菜单 | 14.371 公开客户端的 `ContextMenu` 与模拟玩家目录 | 在指针处打开菜单，回调使用当前用户的原生列表项 |
| 仓库离线回归 | Node、Python、Chromium 及 WebGL2 启动检查 | 153 项 Node、77 项 Python、140 项浏览器回归通过 |
| dnd5e 上游契约 | 6.1.1 与 6.1.2 发布源码 | 原生接口及聊天来源解析通过 |
| DAS 上游契约 | v0.296.0 源码，直接读取 7 个实际规则条目及 2 种仪式判定 | 通过 |
| 安装包 | ZIP 完整性检查、解压与运行文件比对 | 通过 |
| Foundry 14.370／dnd5e 6.1.1 与 6.1.2 多客户端实机 | GM 与两名玩家的备份测试世界 | 未运行。当前环境没有已确认、可安全使用的备份测试世界。仓库的 ModsTest 说明记录自动实机验收已停止 |

用例使用真实浏览器执行安装包同源的模组代码。模拟地图、角色、Token 与战斗数据用于复现交互。模拟方法记录调用、等待和取消，因此浏览器结果覆盖委派路径。实际施法、伤害、资源恢复与跨客户端同步仍需在备份世界验收。

## V7 人物卡与法术排序

- 浏览器夹具在特性、法术、所持物逐项切换原生收藏，核对连续点击、收藏取消、原有活动收藏、权限变化和重绘。验证动作类型多选、收藏组合、全部互斥及名称搜索。用 dnd5e 原生样式检查 800 和 980 px 卡片宽度的行内位置。
- 用 Foundry 14.371 和 dnd5e 6.1.2 的发布样式复现 46 px 角色名向 16 px 工作台标题的过渡。在 1280×720 和 1920×1080 确认第一帧的标题已是 16 px，卡内没有启动中的 CSS 过渡。打开与重开的 Chromium 夹具也核对窗口宽度、标题字号和显示后恢复的原生过渡设置。
- 首次打开与关闭后重开使用不同的初始和最终窗口宽度，检查原生渲染与定位完成前卡片未显示。用 Foundry 14.371 和 dnd5e 6.1.2 的原生样式复现死亡豁免收起时资源栏上移，复核修复后在 1280×720 和 1920×1080 下反复展开与收起时，按钮、资源栏和页签的位置一致。
- 人物卡夹具复现 dnd5e 原生工具行的 20 像素加值列。Chromium 测量混合中英文工具名称下的 +10、−12 和 +2，确认正负号与数字在一行内，且加值在列内右对齐。
- 人物卡夹具覆盖首次显示、关闭后重开和行动搜索放大镜的定位，并复核原生卡片实例和模组按钮。[Chromium 验证](https://github.com/DraculaCradle/bg3-video-hud/actions/runs/46589882749)
- 采用 Foundry 14.371 的公开核心 CSS 和 dnd5e 6.0.6、6.1.1、6.1.2 发布源码中的原生人物卡样式、代表性模板，在 1280×720 和 1920×1080 下复现人物卡。核对上方总览、淡化立绘、七个横向羊皮纸页签、红色细生命条与蓝色临时生命输入。确认负重、力量／体型／乘数、容器和搜索可见，并点击检查原生死亡豁免托盘、收起总览和法术页圆珠。启停主题或开启高对比度时恢复原生外观。 [所持物截图](artifacts/workspace-v7-actor-inventory.webp) · [法术截图](artifacts/workspace-v7-actor-spells.webp)
- 浏览器回归验证羊皮纸带上的页签同行、人物卡重复渲染时总览保持一份，以及查看权限撤销后移除法术位总览。
- 按设计稿在技能标题上方排列熟练加值与被动察觉。核对 dnd5e 原生数值、重绘时更新以及查看权限撤销后移除。
- 用原生「所持物」模板检查货币输入框在宽卡片中平分可用宽度，在窄卡片中自动换行。验证大额数字编辑和原生货币管理入口。
- 用原生人物卡模板分别在 800 和 980 px 卡片宽度检查右侧「豁免检定」。六项属性按 STR、DEX、CON、INT、WIS、CHA 的原生顺序排列，专注在末尾。浏览器验证每项 `roll` 参数、原生节点上的已有监听器及重绘后保留一份。检查短休、长休和经验值区域互不重叠，AC 单独显示，力竭集中在状态下方。 [详情截图](artifacts/workspace-v7-actor-details.webp)
- 用同一套原生模板核对紧凑死亡豁免条的展开和掷骰事件、左列的种族／背景／体形与技能／工具／特质顺序，以及右列的行动筛选。混合角色属性池、职业能力、消耗品、魔杖、武器型法杖和奇物活动次数，验证人物卡资源栏只显示角色与职业资源。通过行动入口验证魔杖仍可使用，职业余量随原生重绘更新。
- 核对人物卡的消耗资源与法术位同行，常用能力区域隐藏，种族、体形和背景以紧凑信息行呈现，种族仍可打开原生物品文档。用 20 项以上的能力验证滚动窗口可以到达列表末尾，并检查 DAS 嵌入的通用动作与角色本身的「灵巧动作」按来源区分。
- 检查身份信息区域使用无外框的透明样式。原生专注豁免仍有标题与分隔，位于「行动与施法」上方。验证图标和文字相邻且靠左、加值靠右，点击仍派发 `concentration`，重绘后只显示一次。
- 核对 Foundry V14 `DocumentSheetConfig` 的角色类型注册接口及每张卡片和类型默认值的选择方式。浏览器夹具验证原版和战术工作台卡片分别注册，沿用原默认项，原版卡片不加载战术工作台布局。实机切换尚待验证。
- 工作台选项保留原有注册 ID，实际创建 dnd5e 的原版人物卡实例，并通过 Foundry 的 `render` 事件应用工作台布局。用要求构造函数完全相等的模组夹具复现旧版本漏掉升级按钮，验证调整后按钮可见且调用夹具自己的处理函数。
- 用户已在前一版确认看到 Originate 自带的升级按钮。本版移除工作台自己添加的入口。保留原生人物卡实例，模拟 Actor Studio 与 Originate 添加升级按钮，验证按钮入口、点击委派及没有休息按钮时的挂载位置。[Actor Studio 源码](https://github.com/geoidesic/foundryvtt-actor-studio/blob/main/src/plugins/level-up/index.js) · [Originate 升级按钮说明](https://www.patreon.com/Reslinfvtt/posts/originate-update-156647583)
- 按 V7 测试版 1.0.1.7 的「行动与施法」核对技能、工具、豁免检定和行动与施法的 14 px 标题、12 px 主要文字、行首实线分隔和行内边距。检查工具长名称、加值、行动说明和筛选控件的排布。
- 检查「行动与施法」的中英文名称片段、空格分隔的多关键词和分类组合；测试无结果、清空、使用行动后保留搜索，以及搜索框按回车或失焦时不提交角色表单。
- 在底部「法术」分类逐页收集 120 和 200 个混合环级的条目，对比从 0 环到 9 环、同环按名称的完整顺序，包含跨页处的顺序。沿用现有搜索、筛选和键盘翻页回归。
- 人物卡的检查在 Chromium 夹具中进行。Actor Studio 和 Originate 的完整升级流程、背包内容及多人权限联动未在 Foundry 测试世界实机运行。

## UI 与视口

- 在 PixiJS 7.4.3 的 Chromium WebGL 画布中，以相同屏幕尺寸显示 50、100、200 像素每格的一格 PC Token，采样确认三组圆框常态均为 5 像素、选中时均为 7 像素，血条和资源条始终覆盖圆框。单元测试覆盖格子大小刷新、小于一格的 Token 及移动时复用绘图。
- 用 Foundry 公开演示的 PixiJS 7.4.3 在 Chromium WebGL 中采样重叠像素。1.0.9 的外环会覆盖两条资源条，1.0.10 中两条原生条都显示在外环上方，外环仍覆盖肖像和擦除重绘。隐藏条时露出外环，关闭圆形绘制后恢复原生肖像和两条原生条。单元测试核对擦除、侦测、外环和原生条的顺序。
- 组队 HUD 夹具验证离线角色置灰、重连、在线无角色用户名、分配角色后移除用户名行、主持人状态及只存在无角色用户的队伍。浏览器夹具另验证玩家视野变化、GM 与玩家对隐藏 Token 的可见性、Token 放置和删除，以及切换场景后名单刷新。单元测试覆盖主队伍顺序、角色无场景 Token、重复 Token、查看权限及角色分配。
- 在 PixiJS 7.4.3 的 Chromium WebGL 画布中采样非等比缩放肖像的圆内、圆外和边框像素，验证 PC 的加粗圆框、旋转后裁切、用户改色和关闭后恢复原生矩形。用 Token 夹具检查非 PC 原生外观、缩放补偿、选中边框、隐匿状态、第三方遮罩和清理流程。未在 Foundry 多人世界运行此项。
- 对比 V7 测试版 1.0.1.11，模拟 4 个 PC 与 100 个非 PC Token。加载时额外 Pixi 绘图对象由 208 降到 8。模拟 60 次纯位置刷新，圆框模块的尺寸读取和用户颜色查询各由 6,240 次降到 0。该对比记录操作次数，实际多人画布的帧率尚未测量。

交付截图及视口测量来自 dnd5e 6.1.2 的 Chromium 夹具。场景下拉、楼层分段器、顶部先攻条、底部行动栏及弹窗运行安装包同源的代码。地图工具、战斗追踪和聊天使用模拟的 Foundry 元素，加载同源的 `foundry-theme.css`。两个版本的回归输出均见模组测试日志。

| CSS 视口 | 合成数据 | 空收藏行动栏 | 法术行动栏（侧栏展开） | 法术分页（侧栏展开） |
| --- | --- | --- | --- | --- |
| 1280×720 | 法师，120 个法术 | 约 872×116 | 872×116 | 每页 8 个，共 15 页 |
| 1920×1080 | 牧师，200 个法术 | 约 887×116 | 1512×116 | 每页 18 个，共 12 页 |

- 两档视口验证手持武器、法术、特性、资源、通用动作、检定，以及物品、常用和攻击附加。模拟侧栏位置变化后，行动栏和能力库留在地图区域。Alt+W 可恢复顶部场景、左侧工具、聊天列表和输入框的原生样式，再次开启时重新应用主题。选中无权限 Token 时，行动栏退出，场景界面主题保留。
- 右栏展开时顶部、右侧、底部距视口各 16 px。收起时面板完全移出画布，46 px 宽的实色页签栏顶部和底部各留 16 px，右侧留 12 px。两档视口验证地图导航标题只显示 FVTT 和版本、长中英文混合场景名省略与完整下拉、44 px 等高楼层分段器及选中状态的羊皮纸笔刷。
- Token 悬停提示读取经过权限检查的角色生命与护甲。浏览器验证光标移出、关闭工作台或失去查看权限时提示清除，画布平移和生命值更新时提示跟随。Foundry 14.371 客户端源码中的 `hoverToken`、`canvasPan` 和 `clientCoordinatesFromCanvas` 用于核对接口。
- 验证组队 HUD、行动栏及顶部先攻条的背景透明，地图全局渐变允许交互，按 Alt+W 随主题关闭。当前行动者用边框和箭头区分，头像没有局部投影。战败骷髅居中覆盖头像，尚未掷先攻的战败者显示战败图标。无编辑权限的玩家只能查看标记。
- 验证聊天正文和标题加载 Noto Serif SC，骰点加载 Cinzel，时间和公式加载 Inter。图标采用 Lucide 线框资产，样式通过 CSS 应用到原生页签和工具。 [Cinzel](https://github.com/google/fonts/tree/main/ofl/cinzel) · [Noto Serif SC](https://github.com/google/fonts/tree/main/ofl/notoserifsc) · [Inter](https://github.com/google/fonts/tree/main/ofl/inter) · [Lucide](https://github.com/lucide-icons/lucide/tree/0.468.0)
- 按设计稿的 14 px 规格复现截图中的两列 17 个工具。测试覆盖按钮本身、内嵌图标和嵌套 SVG，工具分组重绘后重新应用，保留 DAS 队列计数。关闭主题时恢复 Foundry 自带图标。
- 把 V14 场景导航外壳设为与视口等高，旧版会隐藏已有队伍。新版按可见导航条目、楼层控件和展开按钮避让。验证导航展开及收起都不会挤掉队伍。另覆盖没有主队伍、没有分配角色且选中隐藏 Token 的 GM。
- V5 先攻条测试准备阶段显示轮次 0、进入探索和结束战斗时隐藏、头像定位、原生掷骰、回车与失焦编辑、Escape 取消、当前行动者在重排后保留高亮、骷髅战败标记及其恢复，且调用原生地图覆盖图开关。验证 GM 的结束战斗取消和确认路径，以及顶部切换回合时底部按钮暂停。玩家看不到隐藏参战者或无权限血量，编辑和战败标记遵循 Combatant 修改权限，回退回合和结束战斗由 GM 控制。
- 验证先攻条前进及后退时的横移动画，跨轮后计数与原生战斗同步。竖线标记原生先攻顺序的首位，窄窗及长名单下当前行动者保持在头像区域中央。开启系统的「减少动态效果」时，切换直接定位到新行动者。
- 验证右栏页签栏与战斗面板等高、紧贴且不互相遮挡。未掷先攻的原生按钮显示骰子，已掷结果保留数值编辑，无权限的条目不生成按钮。用键盘验证原生先攻入口收到点击。
- 行动栏可用时距画布左侧 16 px。空收藏按分类栏收紧。项目较多时在可用地图范围内扩展，1920×1080 下可以一排显示 11 个通用动作并隐藏分页。模拟工具组移到底部时，行动栏自动右移。浮动聊天编辑器出现时，行动栏与其保留至少 12 px 间距。能力库仍避让左侧工具组。
- 场景下拉支持方向键、回车和 Escape，遵循 Foundry 导航可见性。切到短名场景后，下拉仍按列表中最长的一行定宽。窄窗口下名称单行省略，悬停可看全名，菜单避开右侧栏。GM 可通过单独的按钮调用原生 `Scene.activate()`，点击地图名称仍使用 `Scene.view()`。验证激活标记更新，以及权限撤销后旧按钮无法激活场景。单层场景隐藏楼层分段器，多层场景可直接选层或循环切换。Alt+W 可恢复原生导航。
- 在两列共 29 个工具按钮的夹具中，1280×720 和 1920×1080 会完整展开。把同一页面缩至 400 px 高时，超出的列才出现滚动条，滚动后仍可点击末项。恢复高度后全部按钮重新可见。组队 HUD 自动避让。
- 复现 V14 左侧原生菜单高度拉满，以及 GM 未分配角色、未建立主队伍的单 Token 场景。验证地图工具组从顶部开始排列，队伍 HUD 正常显示，保持拖拽与权限校验。
- 验证聊天消息在标题栏下独立滚动。测试将高层级消息移到标题区域，确认列表裁切生效。展开与收起时，消息模式均横排，空输入提示「发言或输入 /r 1d20+7 …」均放在距上边缘和左边缘各 8 px 的位置。收起时浮动消息使用不透明底色和四边边框。853 px 窄视口的浮动模式自动换为两行。展开时保留六颗快捷骰并遵循 Foundry 对管理控件的可见性。1280×720、1920×1080 下展开的输入正文区高 128 px。发送走原生编辑器 Enter 路径，快捷骰发给原生 `ChatLog.processMessage`，两者沿用选中的消息模式。
- 使用带 Originate 创建按钮的角色目录夹具验证，两个原生按钮同排，额外按钮横跨第二行并位于搜索框上方，点击仍触发原绑定。另用公开 Foundry CSS 核对布局。Originate 实机联动待验证。
- 对照 Gemini HTML 检查 40×40 px 能力图标、26 px 工具按钮和 48 px 双环角色头像。角色名与 HP 同行，护甲、行动状态和移动距离在血条下方。人物摘要底部移除两个额外按钮。分组与搜索相邻。默认分类、当前分类能力库、收藏管理和战斗记录由「搜索 → 更多操作」进入，测试保存后重载及各面板的原生委派。
- 验证「法术库」从通用动作、按行动消耗分组及行动栏已有搜索时打开，仍只显示角色法术，原行动栏状态保持。检定等条目通过「更多操作 → 当前分类能力库」访问。
- 对照 v3 交接包检查左下行动栏、左侧工具、右侧设置页与纵排组队 HUD。验证组队 HUD 替代原生玩家列表，关闭主题后恢复原生位置和样式。短休、长休分别验证一次原生方法调用。
- 依 Gemini 源码将左上角移动、选取、目标、测距等图标改为 Lucide 线框。浏览器验证图标 14×14 px、目标工具仍调用原生入口、选中后显示羊皮纸底。切换聊天、场景、战斗和设置页签时，右栏公共外框保持同色、同高的 1 px 底边与 12 px 右下圆角。
- 组队栏默认宽 248 px，窄空位可缩至 224 px。头像 42 px，AC 徽标位于头像右下角。验证两处头像边框取玩家颜色，队友受伤时血条仍显示受伤样式。右键状态行会把点击位置交给当前用户的原生玩家列表项。切换两个 PC 与一个 NPC Token 时，已显示的 PC 顺序固定。显式队伍和场景回退均过滤 NPC。验证 10 人时局部滚动和屏幕避让，以及状态行指针拖动、刷新保留、方向键移动、Home 复位、视口缩放和弹窗避让。另在 853×480 和 540×420 CSS 视口检查侧栏避让。单元测试覆盖狭小区域折为状态行和地图区域完全覆盖。
- 契约位在九环同时存在且宽度不足时移到资源区下一行。组队数据验证九环和契约位、临时生命、状态剩余时间及观察者权限。可观察的队员可查看，控制角色需要所有权和当前可见的场景 Token。
- 对照 Gemini 组队源码与三张队员卡。法师的九环余量为 4／3／2／3／2／2／1／0／1，六环前有分隔，零位变暗。战士的卓越骰为 3/4，对应三亮一暗。牧师的四环余量为 3／2／1／0，旁边显示「神力 1/2」。测试在同一页保留一个排在前面的普通资源，用角色和物品更新事件将一环、卓越骰与引导神力分别更新为 3、2/4 和 0/2。
- 组队 HUD 优先使用已拥有且可读的资源物品。识别 `combat-superiority`、`superiority-dice` 及通用、牧师、圣武士的引导神力标识。旧角色资源表以键或名称兜底，同一类原生资源有值时过滤旧表镜像。资源消耗与恢复仍由系统处理。 [战技消耗的资源标识](https://github.com/Darshyne/dnd5e-combat/blob/v0.296.0/module/scripts/content/fighter.mjs) · [D&D5e 6.1.2 牧师引导神力](https://github.com/foundryvtt/dnd5e/blob/release-6.1.2/packs/_source/classes24/cleric/class-features/channel-divinity.yml) · [D&D5e 6.1.2 圣武士引导神力](https://github.com/foundryvtt/dnd5e/blob/release-6.1.2/packs/_source/classes24/paladin/class-features/channel-divinity.yml)
- 夹具模拟宿主将按钮高度限制为 28 CSS px 的规则。两档视口验证能力图标和名称均在按钮内，行动栏保持单排。短休、长休、法术库与结束回合采用原稿的 11.5 px Noto Serif SC，两行贴近能力栏下沿。验证「结束回合」等文本位于按钮点击区内，包含 853 px 的窄视口。逐页遍历 120／200 个条目，方向键、Home／End、Page Up／Page Down 生效。长名称在悬浮与列表中完整显示。
- 用火枪、手弩和长弓分别验证圆形弹药徽标中的 20、0 和 16。测量徽标圆心与图标底边中心重合，并与近战武器比较名称的起始高度。长弓计数包含两叠兼容箭矢，空库存以红色标记。点击火枪检查原生使用委派，再通过模拟物品更新和删除验证火枪从 20 变为 19、长弓从 16 变为 13。核对 6.1.1 和 6.1.2 均提供 `WeaponData.ammunitionOptions`，其匹配依据为弹药子类。 [D&D5e 6.1.2 武器数据](https://github.com/foundryvtt/dnd5e/blob/release-6.1.2/module/data/item/weapon.mjs)
- 用贴近反馈的四法术夹具检查能力库。四行全部可见，长列表仅滚动列表区域。另在相当于 150% 缩放的 853×480 和 1280×720 CSS 视口验证主要控件仍可见。两档截图无控制台或资源加载错误。
- 人物摘要为两行，单排能力使用小形状区分行动类型，常用工具竖排。用 `Innate Sorcery` 复现受限时的中文提示。右键和 Shift+F10 打开详情。断言提示与详情过滤 DAS 诊断文本和仅 GM 可见的段落。
- 按交接包采用黑曜半透明底色、羊皮纸高亮、双环头像、单色能力图标、法术环位角标和专注标记。保留 D&D5e 原生图标素材，标题采用系统衬线字体。
- 资源分类直接展示可用能力。用 `Preserve Life` 验证共享 `Channel Divinity` 余额从 2/3 更新至 1/3，点击次数和更新由原生接口与文档事件处理。用魔宠的吐息验证资源分类保留再充能入口。
- 点击头像验证调用当前角色的 `sheet.render({ force: true })`。能力库验证环位胶囊、已准备、仪式、专注、收藏和进阶条件组合。法术悬浮卡验证施法时间、射程、学派和可见描述，隐藏 GM 便笺。列表「施放」一次点击委派一次原生调用。
- 验证行动消耗分组、全局搜索和「更多操作」中的资源总览与战斗记录。资源总览保留 DAS 剩余攻击次数、移动额度和契约槽。战斗记录按原生消息分组并保留可见性限制。 [Roliando 战斗指南](https://roliando.com/en/guides/vtt-combate)
- 攻击附加确认前可以取消。验证攻击 ID、可见目标、偷袭与神圣斩的行动成本、原生徒手活动、GM 裁定提示、资源再充能。双击只进入一次待决原生调用，取消后可重新尝试。
- 验证正常 HP 为 0 且临时 HP 超过最大 HP、普通和契约槽、未准备与槽位不足说明、工具与死亡豁免、优势／劣势委派、收藏拖拽与重载持久化、Token 切换、无权限角色回退及结束回合权限。

## DAS 接入

- 核对 `api.ui.budget`、`movement`、`multiattackLeft`、`cell`、`targeting`、`awaiting`、`ritual`，以及 `content.of`、`vanilla.use` 与 `basics.take` 的公开形状。完整档位之外的能力提示使用 DAS 自带目录。 [DAS v0.296.0 API](https://github.com/Darshyne/dnd5e-combat/blob/fea3013556ffa4331716a2f63a43ac18aef72b9b/docs/reference/API.md)
- 浏览器在两档分辨率验证预算和移动更新、指挥官强袭仅调用一项已拥有的原生活动、偷袭及神圣斩引导到 DAS 攻击流程、未准备仪式委派、目标与选择等待期间的重复点击拦截、取消后重试，以及辅助档与 Midi-QOL 共存时的回退。
- 对照 DAS 上游实际数据表核验偷袭、狡诈打击、神圣斩、绊摔攻击、精准攻击、反击和指挥官强袭；另执行 DAS 本身的仪式纯函数，核对备战状态与战斗中的判定。DAS 清单将 Foundry 标为 14.370、dnd5e 标为 6.1.0，联合运行 6.1.1 和 6.1.2 的实机结果仍待验证。 [DAS v0.296.0 清单](https://github.com/Darshyne/dnd5e-combat/blob/fea3013556ffa4331716a2f63a43ac18aef72b9b/module/module.json)

## 交付文件

- [1280×720 透明先攻条和原生骷髅覆盖](artifacts/workspace-initiative-1280x720.png)
- [1920×1080 透明先攻条和原生骷髅覆盖](artifacts/workspace-initiative-1920x1080.png)
- [先攻条居中与轮次分隔线近照](artifacts/workspace-initiative-carousel.png)
- [1280×720 行动栏 Chromium 截图](artifacts/workspace-1280x720.png)
- [1280×720 长场景名下拉、等高楼层分段器和展开的聊天框](artifacts/workspace-scene-picker-1280x720.png)
- [短场景名下拉与 GM 的激活按钮](artifacts/workspace-scene-activation-1280x720.png)
- [1280×720 右侧面板收起和带底框的浮动消息](artifacts/workspace-sidebar-collapsed-1280x720.png)
- [展开的聊天框三边等宽留白](artifacts/workspace-chat-expanded-1280x720.png)
- [Token 悬停显示名称、生命值与护甲](artifacts/workspace-token-hover-1280x720.png)
- [1280×720 单层场景和角色目录第二行的模组按钮](artifacts/workspace-actor-directory-1280x720.png)
- [左上角两列 17 个线框工具近照](artifacts/workspace-scene-control-icons.png)
- [1280×720 工具栏完整展开](artifacts/workspace-tools-1280x720.png)
- [1920×1080 工具栏完整展开](artifacts/workspace-tools-1920x1080.png)
- [1280×400 短窗口工具栏滚动](artifacts/workspace-tools-1280x400.png)
- [1280×720 战斗面板与先攻控件](artifacts/workspace-combat-tracker-1280x720.png)
- [853×480 拖动后组队 HUD](artifacts/workspace-party-853x480.png)
- [1280×720 组队 HUD 的三组资源](artifacts/workspace-party-resources-1280x720.png)
- [1280×720 武器图标底边的圆形弹药徽标](artifacts/workspace-weapon-ammo-1280x720.png)
- [1920×1080 行动栏和法术库 Chromium 截图](artifacts/workspace-1920x1080.png)
- [1280×720 的 Innate Sorcery 玩家悬浮卡](artifacts/workspace-hover-1280x720.png)
- [1280×720 法术悬浮卡与筛选胶囊](artifacts/workspace-spell-preview-1280x720.png)
- [1920×1080 的四条法术库](artifacts/workspace-library-1920x1080.png)
- [1920×1080 的 Preserve Life 资源快捷操作](artifacts/workspace-resources-1920x1080.png)
- [1920×1080 DAS 预算与攻击附加夹具截图](artifacts/workspace-das-1920x1080.png)
- [视口测量 JSON](artifacts/viewport-measurements.json)
- [模组测试日志](artifacts/demo-test-results.txt)
- [仓库回归日志](artifacts/repository-regression.txt)
- [清单 URL 安装说明](README.md#安装)
- [Foundry 清单专用 ZIP](https://github.com/DraculaCradle/bg3-video-hud/releases/download/player-workspace-v1.0.12/player-workspace-demo-foundry-v1.0.12.zip)
- [独立模组 ZIP](https://github.com/DraculaCradle/bg3-video-hud/releases/download/player-workspace-v1.0.12/player-workspace-demo-v1.0.12.zip)

## 规则与实机验收边界

- DAS 以原生攻击和目标计算其支持的附加能力。工作台的上下文选择供查看原生聊天，只有主动攻击替换会启动新活动。未知能力可以经 GM 确认后走原生模式。15 级战斗大师 Relentless 的免费优势骰替代由 GM 裁定。
- DAS 活跃时显示引擎预算和剩余移动，其他情况下显示本客户端的原生活动记录和角色速度。原生聊天可供核对。
- 施法、消耗、专注、HP 与临时 HP 伤害顺序以及再充能由 dnd5e 处理。未准备的法术提供原生人物卡入口，以便核对合法来源或仪式资格。
- 实机仍须用 GM 与两名玩家验证场景切换、私有／隐藏目标、取消时消耗、原生伤害与临时 HP、共享资源、角色权限和数据同步。备用世界使用独立安装 ZIP。截图使用原创地图和人物头像夹具。行动栏布局与操作对照用户补发的六张参考图。

## 上游接口核验

先攻条读自活跃战斗。核对 Foundry 的 `Combat.rollInitiative`、`setInitiative`、`previousTurn`、`nextTurn`、`endCombat` 和 `Combatant.update`，并核对两版 dnd5e 的先攻覆盖方法。画布定位只发送当前场景可见 Token 的坐标。

核对 dnd5e 6.1.1 与 6.1.2 的主队伍成员访问路径 `game.actors.party.system.members` 与 `Actor5e.shortRest()`、`Actor5e.longRest()`。角色休息和资源恢复由原生系统处理。

使用 Foundry 14.371 公开样式交叉验证侧栏展开和收起、聊天标题、模式行、格式工具及编辑区域。100% 和 80% UI 缩放下，展开的侧栏三边留白各 16 px，收起后页签栏顶部和底部仍各留 16 px，右侧留 12 px，面板完全移出窗口。V14 原生先攻按钮仍为 28×28 px。顶部先攻条在两档分辨率使用 D&D5e 原生战败状态图标核对头像覆盖。6.1.1 和 6.1.2 的该图标文件一致。缺少系统图标配置时使用 Foundry 的通用战败图标。Foundry 14.370 备份世界仍待验收。 [公开演示样式](https://demo.foundryvtt.com/css/foundry2.css) · [ChatLog](https://foundryvtt.com/api/classes/foundry.applications.sidebar.tabs.ChatLog.html) · [D&D5e 战败图标](https://github.com/foundryvtt/dnd5e/blob/release-6.1.2/icons/svg/statuses/dead.svg)

对照 dnd5e 6.1.1 与 6.1.2 的 `Item5e.use`、`Activity.use`、施法数据和 `Actor5e` 掷骰方法。两版保留相同的原生活动发起签名与 `dnd5e.postUseActivity` 参数。6.1.2 将系统内部的 `_finalizeMessageConfig` 改为异步，工作台与 DAS 均未覆写该方法。使用两个版本源码中的实际 `getOriginatingMessage()` 验证普通攻击来源与旧聊天标记都可关联。 [dnd5e 6.1.1 源码](https://github.com/foundryvtt/dnd5e/tree/bc1b2c921e2f306dc5079f8de883ad64607118a6) · [dnd5e 6.1.2 发版说明](https://github.com/foundryvtt/dnd5e/releases/tag/release-6.1.2) · [Foundry 14.370 发版说明](https://foundryvtt.com/releases/14.370)

两版上游的 `Preserve Life` 都以 `feat:channel-divinity-cleric` 指向池，系统准备活动时会解析为角色实际物品 ID。工作台读取已解析 ID，也能从角色已有的物品关联查找源引用，只用余额显示和原生使用委派。 [dnd5e 6.1.2 的 Preserve Life 数据](https://github.com/foundryvtt/dnd5e/blob/75750bf1b8bd79f8448af40495c8bb5c99f49551/packs/_source/classes24/cleric/subclass-features/life-domain/preserve-life.yml)
