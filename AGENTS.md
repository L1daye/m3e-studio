# AGENTS.md — 接手 m3e-studio 的人（或模型）先读这个

## 这是什么

**一句话**：一个**选择器**，不是生成器。用户在这里挑形状 / 配色 / 动效 / 组件 / 字体，产出一段 brief JSON 交给模型当约束，模型照着 brief 自己写代码。

"选择器"这三个字是设计红线：这里不产出任何代码模板、不拼 HTML、不"帮用户生成页面"。预设用**约束**表达，不用模板表达。

零构建：没有 webpack / vite / tsc。`index.html` 里的 import map 指向本地 `node_modules`，`app.js` 是原生 ES 模块，`styles.css` 是普通 CSS。

## 结构

```
index.html          外壳文档：import map、启动占位、看门狗、顶栏/导航/舞台/brief 骨架
app.js              全部逻辑：读清单、八个视图、brief、页面配色、自检、FLIP、手势读数（单文件）
lib/pure.js         纯函数层：easing/曲线统计、settleScheme、预算归一、配色白名单、WCAG 对比度、brief 版本判定（无 DOM，可单测）
lib/pure.test.mjs   上者的单测：node --test lib/pure.test.mjs（36 项）
demos.js            演示数据：六个分类、141 条 demo（含浮层字幕）、136 个中文名、字体预设
styles.css          全部样式：三栏布局、卡片网格与 FLIP、弹层、审计/对比度表、令牌行、配色面板
manifest.json       构建产物：145 个组件 + 35 个形状名（gen-manifest 生成，不要手改）
shapes.json         构建产物：35 个 clip-path 多边形（/bake 写回，不要手改）
tokens.json         构建产物：3130 条组件级 CSS 变量（gen-manifest 生成，423KB，只在令牌页搜索时懒加载）
package.json        两个依赖（@m3e/web、@m3e/icons）+ 四个脚本（studio / manifest / check-brief / test）
dev/serve.mjs       零依赖静态服务器 + POST /bake（把剪影落盘到 shapes.json）
dev/cdp-anim.mjs    一次性 CDP 探针：验证展开高度曲线、读菜单浮层状态
scripts/gen-manifest.mjs  构建期用 @m3e/mcp 生成 manifest.json
scripts/check-brief.mjs   给消费方用的核对脚本：拿一份 brief 去查一个项目有没有照做（逐行正则，不解析 AST）
start-studio.cmd    双击启动（检查 node / node_modules → 开浏览器 → npm run studio）
```

启动：`npm install` → `npm run manifest`（改过组件清单才需要）→ `npm run studio` → `http://127.0.0.1:4317/`

## 验证方式：跑 `dev/cdp-anim.mjs`，54 项断言

自证分三层，从快到慢：

1. `node --test lib/pure.test.mjs`（或 `npm test`）—— 纯函数单测，不起浏览器，<100ms，**全绿是 36/36**。改 easing / 预算 / 配色白名单 / 对比度 / brief 版本 / 否决 / 参考落位时先跑它，能单点定位到哪条判定坏了。
2. `node dev/cdp-anim.mjs` —— 开一个无头 Chrome，按段打开真实页面、执行断言、打一行汇总、用退出码表态。**全绿是 54/54。** 改渲染、动效、弹层、链接、否决、参考落地必须跑它。
3. 刷新页面肉眼比对（这个项目的需求都是截图提的，有些东西验也只验得回截图）。

规则：纯逻辑改动必须让 1 和 2 同时绿；只改渲染/样式可以只跑 2。`lib/pure.js` 与 `app.js` 是同一份语义——单测改了判定，`app.js` 那边必须同步（它 import 同一份）。

```powershell
node dev/cdp-anim.mjs                  # 全部七段
node dev/cdp-anim.mjs --list           # 段名：boot deeplink views tokens contrast flip overlay
node dev/cdp-anim.mjs --only flip      # 只跑一段（改动画时）
node dev/cdp-anim.mjs --port 9350      # 并发跑时必换端口（默认 9339）
node dev/cdp-anim.mjs --slow --keep    # 低配机器防掉帧 / 跑完保留 profile 事后翻查
```

七段各管什么：

| 段 | 断言 | 关键判据 |
|---|---|---|
| `boot` | 7 | 零 error/warning；占位是**移除**而不是被看门狗顶掉；8 个图标按名字**和字形**都互不重复；import map 无重复键、94 个文件目标全部 200；自定义元素全部 upgrade；导航当前项带 `aria-current` |
| `deeplink` | 14 | `?view=` `?q=` `?expand=` `?layer=` `?page=` 五个深链各自能落到目标状态；**`#docz=` 打开即还原整份 brief**；否决开关写进 constraints；参考落地按 brief 生成骨架；坏链接明说原因；切视图后刷新仍停在同一页 |
| `views` | 10 | 八个视图逐个验"该画的都画了"（shape 数 clip-path、color 数已算出的色值、tokens 要求各组行数之和等于总数…），外加 rail 点击同步，以及配色方案的存 → 换种子 → 点回 → 删 |
| `tokens` | 6 | 语义令牌 212 条 / 8 组 / 只默认展开一组；`tokens.json` 不搜索不加载；`container-color` = 151；**命中 ≥200 封顶 200**；空态文案 |
| `contrast` | 6 | 12 行 × 4 列；默认零不合格；**首帧与稳态数值一致**；强制 `primary=#777777` 掉到 2.31:1 并标红；撤掉后恢复 |
| `flip` | 6 | 展开 96→199→293→300、收起 300→197→97→96；body 不变滚动容器、列数不变；**展开别的卡不重播动画**（`startTime` 不变）+ 切视图销毁旧节点的对照组 |
| `overlay` | 5 | menu 浮层 bare 模式、rect 120×98；**模态组件不摆死 ✕**（改成 Esc 提示且 Esc 真能关）；非模态组件（calendar）的 ✕ 仍可点；画出来的弹层不挂「没画出来」假警报 |

写断言的三条纪律：

- **判据优取结构不变量，不写魔法数字。** 加一条 demo、换一批令牌不该让探针红；但"外壳画了、值是空的"必须红 —— 所以 color 数的是已算出 `#rrggbb` 的色值，tokens 要求 `各组行数之和 === 总行数`，audit 要求 `行数 === 去重后的组件数`。
- **等待用轮询，不用固定 sleep。** 每段有 `wait` 表达式，`runViews` 会轮询到真（18s 上限）；audit 的 145 行是异步跑出来的，写死 sleep 早晚会假红。
- **故意不带 `--hide-scrollbars`。** 滚动条那组断言要验的就是"body 会不会变成滚动容器"，把滚动条藏起来等于把被测对象藏起来。代价是展开高度比藏滚动条时略小，数字以本脚本为准（`96 → 300`，不是历史笔记里的 `240`）。

所以：**不要说"改好了"，除非 54 项全绿。**

## 十二条硬事实（都是踩出来的）

1. **import map 掉一条 = 整页白屏，不是少一个图标。** 整个模块图解析失败，`app.js` 一行都不会执行。`@m3e/web/core`、`core/a11y`、`core/bidi`、`lit`、`lit-element/`、`lit-html/` 必须显式映射 —— 这些是子路径，`@m3e/web/` 那条通配不会替你兜住它们。
2. **`m3e-shape` 只应用宿主样式**，内部 `:host([name])` 的 `clip-path` 和容器色在当前 Chromium 里不生效。所以预览不依赖组件内部渲染：把组件自己注入的 `clip-path` 读出来，用普通 `<span>` 渲染。数据仍然来自组件，显示层自己控制。
3. **读剪影的位置有两种**：shadow 里的 `<style>` 标签，或 `adoptedStyleSheets`。只读前者在支持的浏览器上一个都读不到 —— 整片形状变方块。`styleTexts()` 两个都读。
4. **`m3e-theme` 不是同步改 token**：它自己排一帧再写 inline style。`setAttribute` 之后立刻 `getComputedStyle` 读到的一定是**上一套** —— 这就是"选 expressive 却看到 standard 曲线"的根因。`waitForSprings()` 轮询到签名真的变了才重画。
5. **`@m3e/mcp` 只在构建期用一次**。页面运行期不联网、不调 MCP。`manifest.json` 是产物，不是实时数据。
6. **brief 里不许出现 `auto`。** `scheme: "auto"` 是唯一一个「由读者决定结果」的字段：消费端按 `prefers-color-scheme` 解析，同一份 brief 在一台亮色系统上和在暗色系统上算出两套 role，看上去像「两边算法不一致」。所以 `brief()` 里先用 `settleScheme()` 落成 `light`/`dark`，原意另存 `schemeIntent`。同理 `generatedBy` 必须带 `@m3e/web` 的版本——配色映射在那个库里，不记版本，「同一个种子」就没有锁死。
7. **brief 自带 `v`，且它在第一个字段。** 版本决定读者怎么解释后面每一个字段。缺 `v` 的旧 brief 按 v1 读（字段集同形），`v` 比 `BRIEF_SCHEMA_VERSION` 新的直接拒，不做「猜着解析」。判定只在 `lib/pure.js` 的 `checkBriefVersion()` 一处，`app.js` 导出与 `scripts/check-brief.mjs` 核对共用——不要在任一侧另写一份。加字段就升 `BRIEF_SCHEMA_VERSION`，同时改 `check-brief.mjs` 的规则与单测。
8. **链接只走压缩一种形态（`#docz=`），不提供明文兜底。** 实测最坏 brief 明文要 3155 字符、在聊天窗口会被截断；压缩后只有 862。`BRIEF_LINK_MAX = 1800` 是给 schema 增长留的余量：超了就不生成链接、提示存文件，绝不给一条会被截断的 URL。fragment 不上服务器，所以站点保持纯静态；链接是**只读入口**，打开不写 `localStorage`——分享来的设计不该覆盖用户自己的存档。
9. **brief 的「注释」档是词典，不是备注。** 它把同一份 brief 排成带注解的 JSON：每个字段的值下面紧跟一句话说明它是什么（`BRIEF_FIELD_DOCS` 在 `lib/pure.js`，顺序与 `brief()` 写出顺序一致），只改展示、不改导出；模型拿到的仍是纯 JSON。别把用户可编辑的备注塞进 brief——JSON 没有注释语法，任何 `notes` 字段都会变成第二套需要解释的东西。
10. **否决只有一套语法：`no: <id>` 写在 `constraints` 里。** 绝不另起 `rejects` 对象——两套语法模型不知道该听哪套，`check-brief` 也得写两份解析。词表在 `lib/pure.js` 的 `VETOES` 里，必须封闭：每个 id 在 `scripts/check-brief.mjs` 里都要有一条机器核对规则；认不出的 id 报 `unknown-veto`，绝不当成"已遵守"放过。
11. **参考落地按角色出骨架，不是预览器。** 每个组件先经 `roleOf()` 判成 bar / tabs / block / input / control / action / progress / icon / overlay，再按角色画成不同形状的块（卡片是圆角块、输入是描边行、动作是胶囊、进度分圆环与横条），每区有 `ZONE_CAP`，超出折成"还有 N 个"。用完即弃、不回写 brief；故意不实例化 `m3e-*` 组件——要的是密度与秩序，再造一个预览器只会和真预览打架。布局分区域：顶栏 / 标签条 / 主内容 / 表单 / 动作 / 浮层；手机单列、电脑两栏（`is-phone` / `is-desktop` + `.ref-grid`）。组件本体用 `demos.js` 的真实 HTML 渲染，渲染后必须 `reviveZeroSized()`；弹层类只给徽标，别实例化。`?ref=1` 可直接打开，`?refmode=desktop` 切平台，供截图与评审；`?ref=1` 必须排在 `renderAll()` 之后，因为模块自上而下执行，写在前面会拿到还没被链接还原的默认 state。
12. **所有设计控件一律用 M3E 组件。** 页面设置、brief、参考落地和所有新控件都用 `m3e-*`（`m3e-form-field`、`m3e-slider`、`m3e-filter-chip-set`、`m3e-segmented-button`、`m3e-button`…）；只有纯文本、布局容器和 M3E 没有对应组件的装饰元素可以用普通 HTML。原生 `input[type=range]`、`select`、自绘按钮不是例外——除非 M3E 真的没有对应组件，并在注释里说明原因。

## 为什么这么写（改之前先看这条）

**配色分成两套，永远不要合并**
- `state.color / variant / contrast / scheme` = 设计配色，只进 brief，只作用于**预览窗口**（`#preview`、配色页的色板、组件页的组件预览）。
- `state.page.color / scheme` = 页面配色，只画 studio 自己的外壳（背景、顶栏、导航、brief），不进 brief，存在 `localStorage['m3e-studio:page']`。
- 混用的后果是"点一个种子色整页在变色"——用户要的是预览变，不是换皮。`applyPreviewTheme()` 和 `applyPageTheme()` 是两条独立的路。

**`m3e-*` 元素不能当成普通 HTML 用**
- 用 `innerHTML` 创建的自定义元素量出来宽 0（组件还没 upgrade 完），所以 `paintCatalog()` 之后要 `reviveZeroSized()` 用 `createElement` 重建一遍。
- 重建时**必须搬整棵子树**：`while (el.firstChild) clone.appendChild(el.firstChild)`。只搬 `textContent` 会把子元素全丢掉 —— `m3e-menu` 的 `menu-item` 就是这么消失的。
- 同理，`m3e-button` / 组件**不能直接做 flex 项**（固有宽度被算成 0）。要么套一层普通 div，要么用 `display: block` + `vertical-align`（见 `.preview-strip` / `.demo-strip` 的注释）。

**渲染即重建，所以状态必须自己记**
- `renderStage()` 每次都 `innerHTML = ...`，DOM 里的开合、选中全部会丢。
- 分类开合 → `state.openCats`（Set）；展开态 → `state.expanded`；弹层 → `state.layer`。
- `state.expanded` 的键是 **`分类:tag`**，不是 tag。同一个组件在「常用」和它自己的分类里各有一张卡，按 tag 记会让两张同时展开。

**弹层组件关不住，就别关**
- `m3e-snackbar` / `m3e-bottom-sheet` / `m3e-tooltip` / `m3e-rich-tooltip` / `m3e-floating-panel` / `m3e-menu` 用的是浏览器顶层（popover / dialog），塞进任何容器都会跑到视口边缘，硬塞只会得到一块空白。
- 所以 `renderLayer()` 对这批走 **bare 模式**：不给框，只给关闭按钮 + 一行说明"按规范会出现在屏幕哪一边"，组件按自己的规则定位。
- 其余弹层走 `demo-layer-frame`。frame 上那句 `transform: translateZ(0)` 是**关键**：它让 `position: fixed` 的子孙以这个框为包含块，dialog / snackbar 才待在框里、不铺满整页。
- 只挂 `open` 属性不够：dialog / snackbar / bottom-sheet 要走各自的显示流程，`renderLayer()` 里挨个调 `show()` 或补 `open = true`，否则停在 `visibility: hidden`。
- **`m3e-bottom-sheet` 还要再晚一帧**：它的入场是宿主自己的 `transform` 过渡（`translateY(100%) → 0`，约 350ms）。属性在**第一次布局之前**就为真时，浏览器没有"变更前的样式"，过渡根本不会创建 —— 实测 46 帧 `translateY` 恒为 0、`getAnimations()` 恒为 0，就是"啪一下直接出现"。所以 demo 里**不能带 `open`**（否则 `show()` 是 no-op），并且 `show()` 要排到第二帧（`LATE` 集合 + 内层 rAF，让组件先量到内容高度）。改完实测 `translateY 500 → 156 → 65 → 26 → 7 → 0`。
- **`m3e-menu` 是例外里的例外**：`open` 属性不管用，`show()` 也不管用（实测仍然是 `display:none`、`:popover-open` 为 false）——它只认 **trigger 的点击**：`trig.click()` 之后立刻 `display:block` + 进 top layer，rect 120×98。而且 `m3e-menu-trigger` 自身量出来是 **0×0**（只溢出一行裸文字，没有按钮外观），所以演示得先给它可见的外壳，再点它。

**"没画出来"必须穿 shadow 判断**
- 组件的可见内容在 shadow DOM 里，浅层 `querySelectorAll` 一个子节点都看不到。
- `hasVisiblePaint()` 要一起看：shadow 树、伪元素 `::before/::after`、`background-image`（骨架屏）、`outline` / `box-shadow`（chip 类）、`display: contents` 的宿主、0.5px 发丝线（divider）、svg/canvas 子元素。
- **不能用宿主自己的盒子判断**：dialog / snackbar 是 `position: fixed`，宿主 rect 经常是 0×0，真正内容在里面。

**动画：View Transition 拆了，卡片展开改成了 FLIP**
- 用过 `document.startViewTransition`，结果是切页要等 500ms、展开时整页抖一下（整页快照）。永久弃用。
- 现在是三条独立的路：视图切换 = `#stageBody.is-entering` 180ms 淡入上移（`fill: backwards`，播完不留 transform）；卡片展开 = **`app.js` 里的 FLIP**（`pinCard` + `playCardFlip`）；浮层 = `layer-in` 160ms + frame 的 scale。
- **FLIP 的四个坑**（都实测过）：① `pinCard` 必须和 `renderStage()` **同一帧同步**执行，隔一帧就会先按全尺寸画一帧，观感是"先撑大、再缩回去、再长起来"；② 卡片是 `position: fixed`（视口坐标），动画期间**不能滚**，滚动要放在动画前（瞬时归位）和动画后（`nearest` 平滑）；③ `#stageBody` 只要带非 `none` 的 transform，fixed 就会以它为包含块、坐标整体偏移 —— `is-entering` 用 `backwards` 之外，`toggleExpand` 里还有 `stageTransformed` 守卫；④ 不要用 `transform: scale` 做这种 FLIP，宽比 4.2×、高比 2.8× 会把内容压扁，必须动 `left/top/width/height`。
- **兄弟卡也要跟着动**：展开会让整片网格重排，兄弟卡只是移位、尺寸不变，所以 `animateSiblings()` 用 translate 的 FLIP（`old.left - now.left` → 0），不用 scale。位置快照必须在 `renderStage()` **之前**量，否则旧位置就没了。
- **展开不许重建整片网格**：`toggleExpand()` 只对那一张卡切 `is-open`（`setCardOpen()`），**不再调 `renderStage()`**。一旦整块重建，每个卡片节点都是新的，自带循环动画的组件（骨架屏、加载指示、进度环）会集体从头再播一遍 —— 实测 `m3e-skeleton` 的动画 `startTime` 会在展开瞬间被重置。判据：展开另一张卡后，被观察卡片的 `el.isConnected === true` 且动画 `startTime` 不变；对照，切视图仍然走 `renderStage()`，那时 `isConnected === false`。
- `@starting-style` 在这台机器的 Chrome 上不触发，别指望它。

**滚动条会挤布局 —— 有两条，别只治一条**
- 根元素那条：`html { overflow-y: scroll; scrollbar-gutter: stable; }`，槽位常驻。
- **body 那条才是真凶**：`html, body { overflow-x: hidden }` 会把这一轴的 `visible` 计算成 `auto`，于是 body 自己变成滚动容器（computed `overflow: hidden auto`）；内容一变高就长出第二条 15px 滚动条，把网格挤窄、卡片从 4 列掉到 3 列。必须用 `overflow-x: clip`（clip 不建立滚动容器），`hidden` 不行。
- 判据：`getComputedStyle(document.body).overflowY === 'visible'` 且 `body.offsetWidth - body.clientWidth === 0`，内容变高后 `document.querySelector('.demo-grid')` 的列数不变。

**审计表要 `border-collapse: separate`**
- `collapse` 会让 sticky 表头丢底色和边框（Chrome 老毛病），表头变透明、第一行从底下穿过去 —— 就是"表头和内容叠在一起"。边框改放 `td` 上。

**首屏：先藏后显**
- `body.booting` 把外壳 `visibility: hidden`，`app.js` 渲染完才 `reveal()`（rAF + 1200ms 兜底，后台标签页 rAF 会被节流）。
- 4 秒看门狗写在 `<script>`（模块外）：`app.js` 自己挂了，它里面的兜底也跟着挂。

**`unexpected hex` 会毁掉整套 token**
- `localStorage` 里存了非 `#rrggbb`（手改过、旧版本写的），`m3e-theme` 会抛错，整套 `--md-sys-color-*` 停在空串上，所有 `var()` 声明作废 —— 页面看起来"字发红、按钮没底色"。`app.js` 末尾有个专门的 `unhandledrejection` 自愈：清掉存档、回默认色、重画。

**补一条 demo 要动三处，缺一处就是白卡或搜不到**
1. **`app.js` 的 import**：组件没 import 就等于没注册，卡片会渲染成空白或裸文字。加之前先确认：`customElements.get('m3e-xxx')` 是 undefined 就说明模块没进页面。查它属于哪个 dist 文件：`Select-String -Path node_modules\@m3e\web\dist\*.js -Pattern 'customElement\("m3e-xxx"\)'`（**排除 all.js**，它把所有 customElement 都重导了一遍，照着它会得出"全都来自 all.js"的假结论）。
2. **`demos.js` 的 DEMOS**：`{ tag, category, html }`，可选 `common / modal / interaction / manual / gesture / caption`。
3. **`demos.js` 的 ZH**：中文名。`demoMatches()` 同时匹配 tag 和 `ZH[tag]`，**没写进 ZH 的组件用中文搜不到**，中文模式下也只会显示裸 tag。

另外两条和 demo 强相关的实测结论：
- **先翻 dist 的类注释再动手**：`node_modules/@m3e/web/dist/*.js` 里每个组件类几乎都有 `@example` 段，直接抄示例比试属性快一个数量级（`m3e-select` + `m3e-optgroup` + `m3e-form-field` 的正确写法就是这么拿到的）。
- **手势类特殊**：`m3e-*-gesture` 自己不画任何东西，继承 `HtmlFor`、靠 `for` 绑到元素上，只 dispatch 一个名为 `gesture` 的 CustomEvent（`detail = { gestureName, phase, inputId, clientX/Y… }`，**没有 `type` 字段**）。所以 demo 必须给一个可见盒子 + `.gesture-readout`，由 `wireGestureReadout()` 写读数；而且这个接线要放在 `reviveZeroSized()` **之后**——识别器是零尺寸元素，会被整个重建，之前挂的监听随旧节点一起死。桌面单指只能演 tap / long-press / pan / swipe；rotate / scale 要双指、repeat / sequence 要与别的识别器组合，这四个没做。

**输入法：组合期间不许重渲染**
- 拼音还在组合阶段就 `renderStage()`，会把正在组合的输入框整个换掉 —— 表现为"中文打不进去，要再点一次"。`compositionstart` 期间跳过，`compositionend` 再过滤并 `refocus`。

**字体只作用于预览块**
- 直接改 `#shell` 的 style 等于把侧栏、组件目录、brief 一起换掉 —— 那是换皮，不是预览。`fontCss()` 只写 `#typeSample`。

**动效 token 只有一种写法（2.13.8 实测，不是推断）**
- 六条 spring token **全是** `500ms linear(0, 0.0012 0.5%, …)` 这种"按阻尼/刚度采样出来的分段线性"，**没有任何一条是 `cubic-bezier`**。`easingPoints()` 里的 bezier 分支只是兼容将来写法，当前构建走不到。
- expressive spatial：`fast 350ms / default 500ms / slow 650ms`，default 峰值 1.0152（+2% 过冲）。
- standard spatial：`fast 350ms / default 500ms / slow 750ms`，峰值 1.0015（几乎不过冲）。
- 两套 scheme 的 **effects 完全一样**：`150 / 200 / 300ms`，零过冲。所以动效页那句"两套 scheme 的 effects 完全一样"不是文案，是实测结论 —— 两套的差别只在 spatial。
- 曲线图必须能画 `linear(...)`；纵轴要按实测峰值自适应，否则 expressive 的过冲会被切掉。

**令牌页与对比度页的四个决定**
- **颜色不自己解析**：把 `var(--md-sys-color-x)` 赋给 `#preview` 里的一个隐藏探针，再读它的计算 `color` —— 浏览器归一化成 `rgb()`。主题当前吐的是 hex，但换 variant 后写法可能变，手写解析器迟早翻车。
- **语义令牌不写死清单**：从 `getComputedStyle(#preview)` 里枚举 `--md-sys-*`（当前 212 条、8 组）。注意 `CSSStyleDeclaration` 是类数组、**不可迭代**，必须按下标取，`for...of` 会直接抛错。
- **组件令牌懒加载**：`tokens.json` 423KB / 3130 条，进令牌页不加载，只在输入搜索词时才 fetch。`list_css_properties` 单次调用会截断（末尾写 "… N more"），所以构建期按 145 个组件逐个问一遍。
- **对比度按 WCAG 2.1**：正文 4.5、大字与图形 3.0，走 sRGB 线性化。M3 的色调算法保证 on-X/X 基本都过 4.5，所以"全绿"是常态 —— 想验证检测能力，把 `primary` 临时改成 `#777777`，`on-primary / primary` 会掉到 **2.31:1** 并标红。

## 和 dsh-m3e-mcp 的边界

- **数据源同一个**：都对着 `@m3e/mcp`。这个项目只在**构建期**用它（`gen-manifest.mjs`），桥在**运行期**用它。
- **默认 CLI 路径是隔壁**：`../dsh-m3e-mcp/node_modules/@m3e/mcp/dist/cli.js`，可以用 `M3E_CLI=<cli.js>` 覆盖。**所以两个仓库必须并排放**，否则 `npm run manifest` 直接报错退出。
- **端口 4317 是契约**：`package.json` 的 `studio` 脚本、桥的 `studioUrl` 默认值、`start-studio.cmd` 打开的地址，三处必须一致。
- **`dev/serve.mjs` 的 argv 是 `(root, port)`**：桥就是这么 spawn 它的（`spawn(node, [entry, dir, port])`）。参数顺序一换，桥会静默服务错目录。
- 桥在**运行期**只**探活、沿用、spawn**，不代理、不读源码。
- **但它在发版前打包。** `dsh-m3e-mcp` 的 `npm run vendor` 会把本目录按 `index.html` 的 import map 裁成它包内的 `studio/`（377 个文件 / 8.4 MB），`files` 白名单里带着 `studio/` 和 `host/studio-serve.mjs`。装成插件后桥拉的是那份副本、入口是 `host/studio-serve.mjs`；只有并排放着开发时才是本目录的 `dev/serve.mjs`。**所以本目录改完必须回 `dsh-m3e-mcp` 重跑 `npm run vendor`**，否则随包发出去的是旧站。

## 已知未修（都实测过，改之前先想清楚代价）

这些不是「没找到」，是查实了、但改动会牵动设计决定或超出本仓能改的范围。

| 严重度 | 问题 | 根因 / 为什么留着 |
|---|---|---|
| P2 | 日期/时间选择器 **Esc 关不掉**（`select` / `fab-menu` / `autocomplete` 都正常） | 组件内部行为，仓里只能绕过；先确认组件有没有公开的 `hide()` 再决定加不加 shim |
| P2 | `m3e-rich-tooltip-action` 点「知道了」不关闭 | `hide` 被 `PINNED` 集合覆盖成 no-op，取消覆盖可能让 top-layer 组件跑出容器 |
| P2 | 96px 舞台装不下：app-bar 压成 60×64、paginator 溢出 71px、nav-rail 被裁 46px、datepicker-toggle 溢出 27px、timepicker-dial 上下各裁 12px、input-chip 空白 | 属于「演示容器该多大」的策略问题；展开态（300px）全部正常，给 6 个各开特例性价比最低 |
| P3 | 组件卡里的 M3E 组件 Tab 过去没有焦点环 | 组件 shadow 内 `.focus-ring` 的 outline 是 none，仓里改不到，硬覆盖等于和组件打架 |

**已经修掉、并钉进探针的（别改回去）**：模态组件的 ✕ 改成 Esc 提示（`overlay` 段 2 条）· 弹层「没画出来」假警报（`overlay` 段 1 条）· 导航 `aria-current`（`boot` 段）· 堆叠线在 1100，1101–1320 改压窄两侧列（148 / 1fr / 300）而不是提前堆叠 · `prefers-reduced-motion` 补全 · 手势读数去掉误导性的 `×N`。

## 不要做

- **不要把设计配色写进 `#shell`**（会整页变色，见上）。
- **不要在页面里引 CDN**。换成远程地址就等于把"运行期零外网"这条扔了。
- **不要手改 `manifest.json` / `shapes.json`**。它们是产物，改完下次生成就没了。
- **不要用 View Transition 做视图切换**（500ms + 抖动，已经拆过一次）。语言切换试过圆形揭示和整屏容器变换，都退掉了：前者 700ms 里看不出波浪，后者会整页盖一块颜色。现在是 fade through——只动 `.bar` 与 `main.shell` 的 opacity，淡出、换文、淡入，不铺任何覆盖层；曲线读主题 spring token（`m3eSpring`），且 `easing` 必须先过 `CSS.supports` 再交给 WAAPI，否则一个不合法的 `linear(...)` 就能让 `animate()` 抛错、把面板留在屏幕上。
- **不要给弹层组件套容器**（top layer 关不住，只会得到空白 + 变暗的屏幕）。
- **不要在重渲染路径里销毁原生 `<input type=color>`**：拖动取色器时会断。改色只 `setAttribute` 到预览板，不整块重渲染。
- **不要把"没画出来"当成目录坏了**：先看是不是当前浏览器画不出（自检页有完整清单），再动代码。

---

<!-- 下面这段是 AOCI 托管的认知块，不要手改；它由 aoci init 生成并随索引维护。 -->

<!-- aoci:begin -->
## AOCI Repository Cognition

AOCI maintains a stable, versioned, incrementally updatable repository-level cognition layer so models can reuse their understanding of this system across tasks.

`aoci.txt` is a structured cognition index for models. It assigns one independent Entry to every managed file, database table, or other managed object. Symbolic tags and F/R/A/S semantics describe the object's core responsibility, important relationships, external contracts, and non-obvious constraints or design decisions needed to understand or modify the system.

The Header, directory sections, and all Entries form the complete repository index. They can cover frontend, backend, configuration, database structures, and other managed content. When managed content changes, normally only the affected cognition Entries need maintenance; the complete index does not need to be regenerated.

AOCI provides a high-density view of system architecture, object responsibilities, important relationships, external contracts, and key constraints.

### How it works

AOCI uses a model-generated, model-read cognition loop.

Header, Entry, and Curation semantics follow only the current machine-issued Plan and live Guide. The Host model independently authors them from the current bound evidence.

Entry semantics must come from the model's understanding of actual evidence. Never derive, prefill, assemble, or rewrite index semantics solely from paths, filenames, extensions, an AST, symbol lists, dependency scans, regular expressions, fixed templates, or rule engines.

For a Fresh Bootstrap, follow only the current machine-issued Plan and live Guide. When they require authoring, the Host model authors Root, Meta, tags, and F/R/A/S, supplies its authoring-run declaration, and binds it to the Plan, Evidence, and complete Candidate. Never ask AOCI to set `origin=host_model`, manufacture a receipt, or turn a generated framework into semantics. Do not reconstruct the Onboarding progression here. Internal batches are not user decisions; stop only at an existing approval boundary or a real safety, drift, CAS, or Recovery condition.

### Minimal entry points

- `aoci_rules`: obtain the session-level runtime contract for the current AOCI version.
- `aoci_overview`: establish or restore complete cognition for this repository.
- `aoci_maintain`: after managed objects reach their final stable state, check whether cognition needs maintenance.
- `aoci_update_entry`: submit a complete semantic update batch bound to current evidence and source digests.
- `aoci_report`: when the current layout and tool state support it, record follow-up work if evidence is insufficient to generate semantics reliably; do not guess.

For other MCP tools, CLI commands, parameters, and specialized workflows, follow current tool descriptions, Guide, and `--help` output. This file does not duplicate the full manual.

This managed block defines only repository integration, cognition use, and task-closing principles. `aoci_rules` carries the current session contract. Live Guide output carries the execution order and stop conditions of the current Plan. Tool Schema, Spec, and Validator carry machine structures and criteria. Prompt, Description, README, and static documentation cannot override those machine facts.

### Establishing, generating, and restoring cognition

1. At the beginning of every new Agent Run, first determine:

   - whether this repository already has a usable complete AOCI index; and
   - whether current context already contains complete repository cognition that matches this repository root, current index version, and current AOCI service, and that the model can still use reliably.

2. When the repository has a usable complete index but the current Run lacks reliable complete cognition, call `aoci_rules` first and then `aoci_overview`.

   Reuse complete cognition directly while it remains reliable. Local uncertainty does not by itself require mechanically rereading the system-wide view. Once reliable cognition is established, use it as the repository-level system context by default and read only the source, tests, configuration, and contracts the current task directly needs, widening that evidence only when a specific missing fact could change the answer or the verification; AOCI never replaces direct source evidence for the objects being changed or the behavior being verified.

   A Run that resumes from a known Host context compaction, including a Host-injected compaction summary, must treat prior model cognition as unreliable. The compacted handoff must not retain or summarize the formal Whole-Index or any Overview Header, Entry, Chunk, Challenge, or Attestation body; it may retain only receipt identity, unfinished write or Recovery state needed for safe continuation, and an instruction to reload immediately. Whole-Index semantics or a receipt copied into that handoff cannot prove that the resumed model's current cognition is reliable. If the runtime contract is no longer reliably present, call `aoci_rules` first. Before continuing the business task, make an ordinary complete Whole-Index `aoci_overview` request (`check_only` absent or false) with `refresh_reasons=["context_compaction"]` and a fresh `refresh_event_id`; do not use `check_only` or a cognition probe. Follow every exact `next_cursor` through `completed=true`, confirm delivery, and submit one Attestation based only on the newly delivered body. After that fresh complete transport, a partial or failed Attestation consumes the generation and permits the existing source-bound continuation without another automatic Overview. If that request answers `delivery_mode=capacity_stop`, the Whole-Index does not fit this Host's context: do not retry or lower `chunk_tokens`; the stop consumes the generation, and the task continues source-bound without an unqualified complete-system claim.

   AOCI can report checkpoint and cognition-status facts for `context_compaction`, the machine `semantic_threshold` under the project `cognition_refresh_threshold`, or a major `phase_transition`. Use `check_only=true` when only those compact facts are needed. They advise the Agent but do not decide whether the model needs the system-wide view.

   When the Agent explicitly calls ordinary `aoci_overview` (`check_only` absent or false), AOCI must deliver the complete requested scope whenever a coherent CognitionSet can be formed. It must not suppress that body because a receipt already exists, a threshold was not reached, or no refresh reason is pending; the one exception is that capacity stop of a pending compaction refresh. Dirty or stale formal cognition is still delivered but is marked unreliable. Pending recovery or an incoherent snapshot fails closed without a mixed body.

   When an ordinary Overview reports `continuation_required=true`, submit its exact `next_cursor` automatically until `completed=true`. Do not ask the user to continue, begin the business task, or state a partial system conclusion. Request each Chunk in its own tool call; never fetch several in one script or merge their output. Stop the cognition chain on a missing, duplicate, or reordered Chunk, cursor failure, Index change, or `chunk_tokens` change. Until Attestation completes, never use Memory, source, Spec, `aoci.txt`, historical sessions, scope, search, or Entry reads to repair or supplement Whole-Index cognition. A challenge ordinal is the 1-based position in the formal Entry sequence; Header content, comments, blank lines, Section/Overview/Chunk markers, receipts, and Metadata are excluded, and Chunk Receipt ordinals use that same sequence. The Attestation must echo the Challenge's exact current `index_sha256`, `entry_sequence_sha256`, and `entry_count`; a prior Index, Entry sequence, count, or Attestation is invalid. After the complete chain, submit the existing model cognition Attestation once. One same-response JSON Schema or field-format error may be corrected once without changing semantic answers; a result short of pass (fewer than 80 percent of the ordinals fully correct, or more than one object identity miss) records an uncertain receipt, with no semantic retry or information bypass. During initial cognition it also blocks Root/Meta, Migration, layout-wide, or other unbound system decisions. During a context-compaction refresh with complete transport, unchanged cognition identity, aligned governance, and no Recovery or third-party conflict, the attempt consumes that refresh generation even when Attestation is partial or failed; continue the existing task without another automatic Overview. `system_mastery_percent` self-assesses only the system framework—architecture, responsibilities, strong relationships, stable external contracts, and high-entropy safety and maintenance constraints—not complete implementation or runtime knowledge. Keep machine Index coverage separate, and normally give the user only the prescribed single success or failure sentence derived from actual coverage, Challenge, Chunk, token, and mastery results. If the Host truncates a Chunk, request the same cursor once more and check its `chunk_sha256`; the server returns the identical bytes. Only if it is truncated again, stop and ask the user to set `overview_delivery.chunk_tokens` to a smaller valid value and restart; do not change it automatically.

   Interpret the additive cognition level independently from strict proof fields. `delivery_verified` means the Index was loaded and Host delivery was confirmed while complete cognition verification is still unfinished; describe that state as loaded and delivery-verified, never as no cognition or failure to understand the system. `cognition_verified` requires a passing Attestation (at least 80 percent of Challenge ordinals fully correct with at most one object identity miss), and `cognition_governed` additionally requires governance alignment. A generic complete-read failure sentence is reserved for an actual delivery fault.

   When an Overview response contains the optional `cognition-state/v2` projection, use its dimensions independently. Its Level ends at `model_cognition_usable`; `strict_attestation_verified`, `governance_aligned`, and `current_system_cognition_reliable` are independent states and never participate in that Level. An ordinal, object identity, Tag, or core F mismatch can make strict Attestation fail while model cognition remains usable; do not report that mismatch alone as proof that the model did not understand the system. Only `current_system_cognition_reliable=true` permits an unqualified current complete-system cognition claim. When the projection is absent, keep using the legacy interpretation above.

   An ordinary read-only audit, analysis, or check, a request not to modify code, or a request not to commit or push does not automatically mean strictly zero writes and does not alter the cognition-validity decision above. Codex Memory and historical Skills may only help recover experience, user preferences, and investigation directions. They cannot replace a current cognition receipt matching the repository root, index digest, AOCI service identity, and cognition scope. Project AGENTS and current AOCI identity take precedence over historical Memory for AOCI state.

   Treat a task as strictly zero-write only when the user explicitly prohibits Ledger, metadata, `.aoci` runtime assets, and every filesystem write. If necessary cognition establishment conflicts with that boundary, report the conflict and ask the user to decide or recommend an isolated copy. Never silently substitute Memory for current repository cognition.

3. If the repository has no usable complete index, or has only a minimal skeleton, an incomplete Header, unfinished Entries, or undecided required Curation, obtain `aoci_rules` and enter the current AOCI Guide when a formal complete AOCI index is required. Let Guide choose the next phase from actual repository state and complete the required safety steps.

   `aoci_maintain` does not replace the index-establishment workflow.

   Do not reconstruct or hard-code the full-index generation state machine in this file.

4. During a long-running task, the model is responsible for preserving the current cognition receipt and using the refresh gate correctly:

   - when the Host reports context compaction or the model knows the system-wide view was lost, follow the mandatory `context_compaction` reload rule above; AOCI cannot infer the Host event;
   - when entering a genuinely major phase, declare `phase_transition`, not a function, test run, or small step;
   - at a plausible stable checkpoint, use `check_only=true` to obtain the machine semantic count when that fact is useful;
   - except for the mandatory known-compaction reload, decide whether the current task needs another explicit scoped or complete Overview; and
   - keep the Dirty or Stale reliability state reported by AOCI until maintenance and alignment complete.

### Task closing and cognition maintenance

5. A purely read-only question, analysis, version check, or task that changes no AOCI-managed object does not require a maintenance-tool call. The AOCI version in use is `cognition_receipt.mcp_service_version` in any `aoci_overview` check_only or `aoci_maintain` response; the binary path is the `command` in the project's `.mcp.json`, and the CLI need not be on PATH.

6. When AOCI-managed objects change, call `aoci_maintain` once after they reach the task's final stable state. Do not maintain files individually after each intermediate edit.

7. If maintenance returns actual semantic candidates, the Host model must independently author the complete tag and F/R/A/S updates from each candidate's bound object and necessary evidence. Submit the complete candidate set for that current machine-issued batch in one `aoci_update_entry` call while preserving each path and the domain batch identity; `source_sha256` and `candidate_id` may be omitted, since the server takes them from the issued batch. `max_entries` limits one request and atomic transaction, not the logical plan, Whole-Index, or Managed Scope. When `remaining` is nonzero, call Maintain again after the successful Apply and continue from the new preimage; never shrink Index coverage or slice a returned batch to satisfy transport limits.

   When evidence is insufficient and the current layout supports `aoci_report`, use it instead of guessing, applying a template, or generating unsupported cognition merely to eliminate follow-up work.

8. Obey structured tool states and safety boundaries:

   - `repair_required`: repair only the explicitly identified candidates, then resubmit the complete current machine-issued batch;
   - `stopped`: end that write attempt and inspect `failed_step`, error, formal-write evidence, and Recovery. In auto mode, a proven zero-write closure is followed by a fresh Plan; a complete Intent with provable postimage is resumed; a policy-selected Rollback with exact preimage is completed and replanned. Stop the user task only when proof is unavailable, third-party bytes conflict, approval or external action is required, or another real safety boundary applies;
   - never ignore conflicts, approvals, human decisions, permissions, or safety signals; and
   - after alignment, do not repeat maintenance or writes; `refresh_ready_for_overview` is a checkpoint fact, and the Agent decides whether to request an ordinary complete Overview for its next phase.

   If any managed object changes after maintenance completes, the previous result is invalid. Complete closing again from the new final stable state.

9. When the user limits only business-file scope and does not explicitly forbid repository-managed assets, AOCI-managed assets may be updated during closing to preserve cognition consistency. Distinguish them from business files in audits and commits.

   When the user explicitly forbids changes to `aoci.txt`, `.aoci`, metadata, or any additional file, obey that restriction, do not write, and report any remaining inconsistency accurately.

### Specialized workflows

Initialization, complete-index generation, Header generation, Entries generation, database-structure indexing, Curation, human review, and failure recovery must follow only the instructions, commands, and safety stops returned by the current AOCI Guide or tool at the corresponding stage.

Do not preload, guess, or reconstruct these specialized workflows. The relevant Guide, tool descriptions, model Prompt, and CLI help provide platform invocation, request format, batch limits, approval rules, index-format details, and recovery steps as needed.
<!-- aoci:end -->
