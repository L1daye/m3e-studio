# M3E Studio

[English](README.md) · 简体中文

挑定形状、配色、动效和字阶，导出一份 brief JSON 当约束，模型照着实现。

```powershell
npm install
npm run studio        # http://127.0.0.1:4317/
```

`npm run studio` 只要有 Node（`dev/serve.mjs` 只用 `node:http`）。要 Node 22 的是另两处：`node dev/cdp-anim.mjs`（用全局 `WebSocket`）和 `npm run manifest`（`@m3e/mcp` 的 `engines` 是 `>=22`）。`start-studio.cmd` 只查 `node` 在不在，不查版本。`manifest.json` 和 `tokens.json` 已经在库里，装完依赖就能跑；`npm run manifest` 只在组件清单变了时才重跑，它默认读隔壁仓的 `../dsh-m3e-mcp/node_modules/@m3e/mcp/dist/cli.js`，单仓跑会直接报错退出，用 `M3E_CLI` 换路径。

`HOST` 可以把绑定地址从 `127.0.0.1` 挪走（容器、端口转发）。端口写死在 `package.json` 的 `studio` 脚本里，是 4317——桥的 `studioUrl` 默认指的也是这个数，改一处就得两处一起改。

![M3E Studio 的八个页面：形状、配色、对比度、动效、组件、字体、令牌、自检，右栏始终是导出的 brief](docs/views.jpg)

## 它是什么

- **不是生成器**，是选择器：产出的是
  `{ color, variant, contrast, scheme, motion, spring, palettes[], font, shapes[], components[], constraints[] }`，
  由模型按这份约束去写代码。预设用约束表达，不用代码模板。
- **预览是真的**：每个形状、每个组件都是 `@m3e/web` 的自定义元素或它自己的 clip-path 数据，
  不是截图、不是录屏。换配色是 `m3e-theme` 现场算的整套角色色。
- **运行期零外网**：`importmap` 全部指向本地 `node_modules`；manifest 是构建产物，页面不调 MCP。

点卡片名字行末尾的 ⤢ 展开：上面是实时预览，下面是组件名和可以直接抄走的 HTML。弹层类演示那一位是 ▶，因为展开它们走的是浮层，不是舞台。

![组件页展开一张卡：中间是实时预览，下面一行是该组件的 HTML 标记](docs/component-expanded.jpg)

## brief 怎么用

左边导航一共八页，挑过的都进 brief；右栏「已选 brief」里就是这段 JSON。点「复制 brief」整段贴给模型，或点「复制链接」把同一份设计变成一个 URL。四条用法：

**一、值要原样喂给 `<m3e-theme>`。** `color` / `variant` / `contrast` / `scheme` / `motion` 是它的属性名，
一个字符都不用改。模型自作主张换个种子色，这份 brief 就白挑了。

`spring` 是唯一没有同名属性的字段：`<m3e-theme>` 上没有它，所以取它代表的那两条 token——
`--md-sys-motion-spring-<speed>-spatial` 与 `--md-sys-motion-spring-<speed>-effects`，speed 取 `fast` / `default` / `slow`——
用它们的时长和曲线写过渡。

**二、`palettes[]` 有几套，就让模型把切换器做出来。** 配色页可以把挑好的方案存下来、勾选若干套一起导出：

```json
"palettes": [
  { "color": "#7c5cff", "variant": "expressive", "contrast": "standard", "scheme": "dark" },
  { "color": "#8b5000", "variant": "tonal-spot", "contrast": "high", "scheme": "dark" }
]
```

勾了一套以上时，模型该在应用里做一个主题配色切换（设置页单选 / 顶栏切换都行），每套按上面的四个值原样喂给
`<m3e-theme>`。`palettes` 是空数组就按顶层的 `color` / `variant` / `contrast` / `scheme` 做单套。
预览永远只显示一套——多套是交给模型的，不是给预览用的。

**三、`components[]` 是特征引擎，不是白名单。** 对照做过两轮：只给一句话的模型用了 14 个组件、
1284 行、零形状；给了 brief 的用了 53 个、2106 行、8 个形状。多出来的东西——队列面板的拖拽档位、
设置里的 tabs、fab 菜单、snackbar——没有一条是"要有动效"逼出来的，全是清单逼出来的：
**清单越长，模型越会主动找地方把它们用上。** 所以挑组件时想清楚，你挑的每一个都会出现在成品里。

**四、`constraints[]` 是铁律，尤其是配色那三条。** 主题能管住令牌的值，管不住模型拿到令牌之后干什么。
实测最常见的破坏方式是：

```css
/* 令牌是对的，用法在色板外 */
background: linear-gradient(145deg, var(--md-sys-color-primary-container),
            var(--md-sys-color-tertiary-container));
filter: hue-rotate(12deg);          /* ← 这一步把色板转出去了 */
```

同一屏是单色的，封面却横跨色环，观感就是"配色辣眼睛"。正确写法是不离开色板：

```css
background: linear-gradient(148deg, var(--md-sys-color-primary-container),
            color-mix(in oklab, var(--md-sys-color-tertiary-container) 68%, var(--md-sys-color-surface)));
```

| constraint | 含义 |
|---|---|
| `color-tokens-only` | 所有颜色只能来自 `var(--md-sys-color-*)` |
| `derived-color-color-mix-only` | 派生色只能用 `color-mix(in oklab, …)` 在令牌之间混 |
| `no-filter-hue-rotate-hsl-raw-hex` | 禁用 `filter` / `hue-rotate` / `hsl()` / 自写 `#hex` |
| `use-every-listed-component` | `components[]` 里每一个都必须真的出现在页面上 |

### 分享、否决与参考落地

**`v` 是第一个字段，不是装饰。** 它决定读者怎么解释后面每一个字段。没有 `v` 的旧 brief 按 v1 读；比本工具新的版本直接拒，不猜着解析。

**`#docz=` 把整份设计装进 URL 的 fragment。** 「复制链接」会把 brief 压成 deflate + base64url 放在 `#` 后面——通常 400–900 字符，上限 1800（超过就不给链接，改提示存文件）。fragment 不会发到服务器，所以站点保持纯静态；打开链接是只读的，不会覆盖你存过的配色。`node scripts/check-brief.mjs` 可以直接吃这条链接，不用先打开页面就能核对一个项目有没有照做。

**否决是 brief 里唯一的减号。** 在 brief 面板点亮一个 chip，它就写进 `constraints[]` 里的 `no: <id>`——和预算同一套语法，不另起对象。五个 id：`extra-components`、`extra-shapes`、`infinite-animation`、`decorative-gradient`、`shadow-glow`；每个在 `check-brief.mjs` 里都有对应规则，认不出的 id 会被报出来，而不是当成已遵守。

**每一项都就地解释。** brief 面板有两档：`JSON` 是你交给模型的原样字节；`注释` 把同一份 brief 排成带注解的 JSON——每个字段的值下面紧跟一句话说明它是什么（`v` 是版本、`scheme` 永远不会是 `auto`、`components` 是功能清单而不是白名单，等等）。切档只改你怎么读，不改导出的字节。面板自己的控件也都是真的 M3E 组件：三格预算用 `m3e-form-field`，否决用 `m3e-filter-chip-set`，两档视图用 `m3e-segmented-button`，参考落地动作用 `m3e-button`。

**参考落地是"被委托的那一半"长什么样。** 点「看参考落地」会按当前 brief 的数量与预算弹出只读骨架，顶部可切「手机 / 电脑」——换的是画框宽度和主内容/表单是否并排。每个组件按角色画成对应形状：应用栏横在顶部、标签成一排、卡片和列表是圆角块、输入框是描边行、开关和滑杆是胶囊、圆形进度是圆环、snackbar 是浮起的小条，右下角 FAB，放不下的折成「还有 N 个」。它是结构草图，不是预览器——不回写 brief，也故意不实例化 `m3e-*` 组件；`?ref=1` 可直接打开，方便截图和评审。

### 通用提示词模板

任何界面都能用，把最后一段换成你的需求即可。

```text
下面是 m3e-studio 导出的 brief。它是这次实现的约束，不是建议。

<<<BRIEF>>>
（把「复制 brief」得到的 JSON 整段粘在这里）
<<<BRIEF>>>

## 怎么读
- color / variant / contrast / scheme / motion → 原样喂给 <m3e-theme> 的同名属性，一个字符都不改
- spring → 没有同名属性；取 --md-sys-motion-spring-<speed>-spatial 与 --md-sys-motion-spring-<speed>-effects（speed: fast / default / slow）的时长与曲线
- palettes[] → 多于一套时，在应用里做一个配色切换（设置页单选或顶栏切换），每套四个值照样原样喂 <m3e-theme>；空数组就按顶层那四个字段做单套
- font.{family,size,weight} → 全局字体，写在 body 上
- shapes[] → <m3e-shape name="…">，或按这些剪影做容器轮廓
- components[] → 必用清单，每一个都要真的用上
- constraints[] → 铁律，逐条执行；和你自己的审美冲突时以它为准

## 组件 API 要查，不许凭记忆写
每个要用的 <m3e-*> 都先调 `get_component` 查 attributes / slots / events——在 DSH 里它的全名是
`mcp__m3e__get_component`；需要例子就 `mcp__m3e__get_usage_example`。属性名猜错不会报错，只会静默渲染成默认样式，
然后你会以为是 brief 没生效。

## 交付
<设备尺寸 / 几块界面 / 数据 / 交互 / 验收标准>
```


## 做完之后怎么核对

brief 是约束，但没有任何东西在执行它：模型跳过一行，页面照样渲染。`scripts/check-brief.mjs` 拿一份 brief 加一个项目，只回答一件事——每一条约束有没有落地。

```powershell
node scripts/check-brief.mjs brief.json --root ../my-app
```

它核对三条配色规则、`use-every-listed-component`、数量预算，以及 brief 本身自不自足。退出码 0 / 1，能直接接进 CI。它故意写得笨——逐行正则，不解析 AST——已知的误判边界都写在脚本注释里。

**数量预算。** brief 只会加不会减：挑八个剪影，页面就有八个。JSON 上面那三格数字就是上限。`0` 表示不限制、什么都不写；填了数字就变成 `constraints[]` 里的 `shapes<=N` / `components<=N` / `roles<=N`——和散文规则同一条通道，不是另起一个 `budget` 对象。

**两个让 brief 可复现的字段。** `scheme` 只会导出 `light` 或 `dark`，不会导出 `auto`：auto 等于让读它的那台机器决定深浅，同一份 brief 会算出两套配色。选了 auto 会另记一个 `schemeIntent: "auto"`。`generatedBy` 记下算这套色用的是哪一版 `@m3e/web`——配色映射在那个库里，版本是规格的一部分，不是脚注。

## 两个踩过的坑

1. `importmap` 漏一条映射不是"少一个图标"，而是整个模块图解析失败、整页白屏。页头那段内联脚本会把
   失败原因直接印在页面上，省得翻控制台。每条子路径都要自己一条：`@m3e/web/` 那条通配兜不住 `core`、`core/a11y`、`core/bidi`、`core/anchoring`、`core/layout`、`core/platform`，而 `lit` / `lit-element/` / `lit-html/` 是另外几个裸包名。`index.html` 里逐条手写。
2. `m3e-shape` 在当前 Chromium 里只应用宿主样式，内部 `:host([name])` 的 `clip-path` 与容器色没生效。
   所以预览不依赖组件内部渲染：启动时把组件自己注入的 `clip-path` 读出来，用普通元素渲染，
   数据仍来自组件，显示层自己控制。

## 和 dsh-m3e-mcp 的关系

数据源是同一个 `@m3e/mcp`（构建期用一次）。桥那边只管一跳：chip 菜单里的「打开 Studio」会先
`/m3e/api/studio` 探活，不可达就再带 `?start=1` 请桥当场起一个静态站，起好了才开新标签。起哪个看来源：
开发态并排放着就拉本目录的 `dev/serve.mjs`，装成插件后拉包内 `studio/` 副本的 `host/studio-serve.mjs`
（副本由 `npm run vendor` 从本目录拷过去，随包发），所以只装插件就有 Studio，不用克隆两个仓。

## 剪影为什么固化到 shapes.json

m3e-shape 的 clip-path 不是静态字符串，是运行时按 SVG 路径采样算出来的，藏在 shadow 样式里——
有的浏览器放在 <style> 标签里，有的放进 adoptedStyleSheets，读不到就整片显示成方块。
所以形状页有一个「固化剪影到 shapes.json」按钮：把当前读到的 35 个多边形 POST 给 dev server（/bake），
落盘成 shapes.json。之后页面**优先读文件**，只有缺的才现场去抠。换浏览器、清缓存、断网都不影响。

shapes.json 是构建产物，可以进版本库；重新生成只需要在能正常渲染的浏览器里点一次那个按钮。

动过代码就跑 `node dev/cdp-anim.mjs`：开一个无头 Chrome，按八段走一遍（boot、deeplink、views、tokens、contrast、flip、overlay，外加覆盖分享链接的深链用例），50 项全绿才算过；纯逻辑先用 `npm test`（33 项、<100ms、不起浏览器）定位。打一行汇总、用退出码表态——非零就代表至少有一条断言没过。`--list` 列段名，`--only flip` 只跑一段，`--port 9350` 避免两次并发撞端口。其余约束和踩过的坑在 `AGENTS.md`。

## License

ISC，如 `package.json` 所声明。仓库里没有 LICENSE 文件。
