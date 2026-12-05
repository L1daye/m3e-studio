// M3E Studio — 挑形状 / 配色 / 动效 / 组件，导出一段设计 brief。
// 所有预览都是真实的 M3E 自定义元素或它自己的 token，没有截图、没有编造数值。
import '@m3e/web/theme.js'
import '@m3e/web/icon.js'
import '@m3e/web/icon-button.js'
import '@m3e/web/shape.js'
import '@m3e/web/switch.js'
import '@m3e/web/fab.js'
import '@m3e/web/button.js'
import '@m3e/web/button-group.js'
import '@m3e/web/chips.js'
import '@m3e/web/progress-indicator.js'
import '@m3e/web/slider.js'
import '@m3e/web/checkbox.js'
import '@m3e/web/textarea-autosize.js'
import '@m3e/web/app-bar.js'
import '@m3e/web/toolbar.js'
import '@m3e/web/card.js'
import '@m3e/web/callout.js'
import '@m3e/web/divider.js'
import '@m3e/web/content-pane.js'
import '@m3e/web/carousel.js'
import '@m3e/web/nav-bar.js'
import '@m3e/web/nav-rail.js'
import '@m3e/web/tabs.js'
import '@m3e/web/breadcrumb.js'
import '@m3e/web/paginator.js'
import '@m3e/web/toc.js'
import '@m3e/web/menu.js'
import '@m3e/web/split-button.js'
import '@m3e/web/radio-group.js'
import '@m3e/web/segmented-button.js'
import '@m3e/web/dialog.js'
import '@m3e/web/bottom-sheet.js'
import '@m3e/web/snackbar.js'
import '@m3e/web/loading-indicator.js'
import '@m3e/web/skeleton.js'
import '@m3e/web/badge.js'
import '@m3e/web/tooltip.js'
import '@m3e/web/tree.js'
import '@m3e/web/avatar.js'
import '@m3e/web/list.js'
import '@m3e/web/expansion-panel.js'
import '@m3e/web/swipe-reveal.js'
import '@m3e/web/split-pane.js'
import '@m3e/icons/outlined/category'
import '@m3e/icons/outlined/palette'
import '@m3e/icons/outlined/animation'
import '@m3e/icons/outlined/widgets'
import '@m3e/icons/outlined/add'
import '@m3e/icons/outlined/check'
import '@m3e/icons/outlined/settings'
import '@m3e/icons/outlined/code'
import '@m3e/icons/outlined/contrast'
import '@m3e/icons/outlined/text_fields'
import '@m3e/web/autocomplete.js'
import '@m3e/web/calendar.js'
import '@m3e/web/core.js'
import '@m3e/web/date-input.js'
import '@m3e/web/datepicker.js'
import '@m3e/web/drawer-container.js'
import '@m3e/web/fab-menu.js'
import '@m3e/web/form-field.js'
import '@m3e/web/heading.js'
import '@m3e/web/nav-menu.js'
import '@m3e/web/option.js'
import '@m3e/web/search.js'
import '@m3e/web/select.js'
import '@m3e/web/slide-group.js'
import '@m3e/web/stepper.js'
import '@m3e/web/timepicker.js'
import { CATEGORIES, DEMOS, DEMO_META, ZH, FONTS } from './demos.js'
import {
  easingPoints, curveStats, BRIEF_CONSTRAINTS, settleScheme as settleSchemePure, limitConstraints as limitConstraintsPure, normalizeLimits,
  PALETTE_CAP, PALETTE_CHOICES, sanitizePalettes, paletteKey, luminanceOf, contrastRatioOf,
  BRIEF_SCHEMA_VERSION, encodeBriefParam, decodeBriefParam, briefParamOf, BRIEF_HASH_PARAM,
  VETOES, VETO_IDS, vetoConstraints, parseVetoes, referenceLayout, briefFields,
} from './lib/pure.js'

// manifest / shapes 是启动的必经之路。只要其中一次 fetch 撞上服务重启或瞬时断连，
// 整个模块就会 reject —— 页面停成一屏静态 HTML：导航空、舞台空、brief 空，
// 而且看起来"字还变红了"（外壳用的是主题 on-surface，配上红色主色就像报错）。
// 所以：带重试，并且失败时把原因写在页面上，绝不留一屏空白。
async function fetchJson(url, tries = 3) {
  let lastError = null
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const response = await fetch(url, { cache: 'no-store' })
      if (!response.ok) throw new Error(`${url} → HTTP ${response.status}`)
      return await response.json()
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
    }
  }
  throw lastError
}

// 启动失败时把原因摆到台面上：空白页比报错更难查。
// 这个函数在第一次 await 之前就要挂好，否则 fetch 一失败就没人接住。
function showBootFailure(reason) {
  const stage = document.getElementById('stageBody')
  if (!stage || stage.childElementCount > 0) return
  // 外壳还在 booting 里藏着，先把它的遮罩撤掉，否则这句提示永远看不见
  document.body.classList.remove('booting')
  document.getElementById('boot')?.remove()
  const text = String(reason == null ? 'unknown' : reason).slice(0, 300)
    .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  stage.innerHTML = `<h2>页面没起来</h2><p class="lead">${text}</p>
    <p class="lead">多半是一次请求没成功（服务刚重启 / 被代理拦了）。按 F5 再试一次；一直这样就在 m3e-studio 目录跑 node dev/serve.mjs 看日志。</p>`
}
window.addEventListener('unhandledrejection', (event) => showBootFailure(event.reason && event.reason.message ? event.reason.message : event.reason))
window.addEventListener('error', (event) => {
  if (!event.message) return
  showBootFailure(event.message)
})

const manifest = await fetchJson('./manifest.json')

// 同一份 brief 必须只有一种结果，所以它得记住自己是被哪一版主题算出来的：
// (seed, variant, contrast) → role 的映射在 @m3e/web 里，版本一变，同一份 brief 换一套颜色。
// 打包版（dsh-m3e-mcp 的 studio/）没有这两个文件，退回 unknown —— 宁可显形，也不装作知道。
const buildInfo = await (async () => {
  const lock = await fetchJson('./package-lock.json').catch(() => null)
  const pkg = await fetchJson('./package.json').catch(() => null)
  const pinned = lock && lock.packages && lock.packages['node_modules/@m3e/web']
    ? lock.packages['node_modules/@m3e/web'].version : null
  const range = pkg && pkg.dependencies ? pkg.dependencies['@m3e/web'] : null
  return {
    app: (pkg && pkg.version) || 'unknown',
    theme: pinned || (range ? String(range).replace(/^[^0-9]*/, '') : 'unknown'),
  }
})()

/* ---------------- 形状：读组件自己注入的 clip-path ---------------- */
// m3e-shape 在当前 Chromium 里只应用宿主样式，内部 :host([name]) 的 clip-path / 容器色不生效。
// 做法：批量挂一批带 name 的探针，等它把样式注入进 shadow DOM，再把 clip-path 抄出来。
// 单元素逐个等会漏（rAF 一被节流就全空），所以批量 + 多轮重试。
const shapeClips = new Map()
// 组件的样式可能落在两种地方：shadow 里的 <style> 标签，或 adoptedStyleSheets。
// 只读前者，在支持 adoptedStyleSheets 的浏览器上会一个都读不到（整片形状变方块）。
function styleTexts(el) {
  const texts = []
  if (!el.shadowRoot) return texts
  for (const tag of el.shadowRoot.querySelectorAll('style')) texts.push(tag.textContent || '')
  for (const sheet of el.shadowRoot.adoptedStyleSheets || []) {
    try { texts.push([...sheet.cssRules].map((rule) => rule.cssText).join('\n')) } catch { /* cross-origin sheet */ }
  }
  return texts
}

async function collectShapeClips(names) {
  // 没有要补的直接返回。之前的退出条件是 `shapeClips.size === names.length`，
  // 待补为 0 时 35 !== 0 永远不成立，于是白等 8 轮（约 1 秒）——"刷新后形状晚 1 秒出来"就是它。
  const pending = names.filter((name) => !shapeClips.has(name))
  if (pending.length === 0) return
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden'
  const probes = pending.map((name) => {
    const el = document.createElement('m3e-shape')
    el.setAttribute('name', name)
    el.style.cssText = 'display:block;width:8px;height:8px'
    host.appendChild(el)
    return [name, el]
  })
  document.body.appendChild(host)
  for (let round = 0; round < 8; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    for (const [name, el] of probes) {
      if (shapeClips.has(name)) continue
      const text = styleTexts(el).find((chunk) => chunk.includes(`[name="${name}"]`))
      const clip = text && /clip-path:\s*([^;}]+)/.exec(text)
      if (clip) shapeClips.set(name, clip[1].trim())
    }
    if (pending.every(([name]) => shapeClips.has(name))) break
  }
  host.remove()
}
// 形状剪影分两步：
//   1) 读构建期固化的 shapes.json —— 150KB、本地 48ms，值得在首屏前等，等它换来"第一帧就有剪影"；
//   2) 现场从组件里抠（最多 8 轮 × 120ms）—— 这一步才是慢的，放到首屏之后，只补第 1 步没覆盖的。
async function loadBakedShapeClips() {
  try {
    const baked = await fetchJson('./shapes.json').catch(() => ({}))
    for (const [name, clip] of Object.entries(baked)) if (typeof clip === 'string') shapeClips.set(name, clip)
  } catch (error) {
    console.warn('[m3e-studio] shapes.json unavailable:', error && error.message ? error.message : error)
  }
}

async function probeMissingShapeClips() {
  const missing = manifest.shapes.filter((name) => !shapeClips.has(name))
  if (missing.length === 0) return
  try {
    await collectShapeClips(missing)
  } catch (error) {
    console.warn('[m3e-studio] shape probe failed:', error && error.message ? error.message : error)
  }
  if (state.view === 'shape') renderStage()
}

// 首屏之前就把固化剪影读进来（本地 48ms），这样第一次渲染形状页就是有剪影的
await loadBakedShapeClips()

const shapeVisual = (name, size = 56) => {
  const clip = shapeClips.get(name)
  const fallback = name === 'circle' ? 'border-radius: 50%; ' : ''
  return `<span class="shape" style="${fallback}${clip ? `clip-path:${clip}; ` : ''}width:${size}px;height:${size}px"></span>`
}

/* ---------------- 常量 ---------------- */
const VIEWS = [
  { id: 'shape', label: '形状', labelEn: 'Shapes', icon: 'category', lead: 'Material Shape 库里的 35 个真实剪影，点选后进 brief。', leadEn: 'All 35 real silhouettes from the Material Shape library — click to add to the brief.' },
  { id: 'color', label: '配色', labelEn: 'Color', icon: 'palette', lead: '种子色 + 变体 + 对比度，由 m3e-theme 现场算出整套角色色。', leadEn: 'Seed color, variant and contrast — m3e-theme derives every role color live.' },
  { id: 'contrast', label: '对比度', labelEn: 'Contrast', icon: 'contrast', lead: '当前这套配色的 WCAG 体检：哪些文字配对比度不够，一眼看到。', leadEn: 'A WCAG check of this palette: which foreground/background pairs fall short.' },
  { id: 'motion', label: '动效', labelEn: 'Motion', icon: 'animation', lead: '两套 motion 方案 × 三档弹簧；曲线和时长都是主题里算出来的真值。', leadEn: 'Two motion schemes × three springs; curve and duration come from the theme itself.' },
  { id: 'component', label: '组件', labelEn: 'Components', icon: 'widgets', lead: '点卡片选中，下面是它们的实时预览。', leadEn: 'Click a card to add it to the brief; the preview below is live.' },
  { id: 'type', label: '字体', labelEn: 'Type', icon: 'text_fields', lead: '字体族、基准字号与字重，只作用于下面的预览，页面本身不变。', leadEn: 'Family, base size and weight — applied to the preview only; the page itself keeps its own font.' },
  { id: 'tokens', label: '令牌', labelEn: 'Tokens', icon: 'code', lead: '主题算出来的语义令牌 + 3130 条组件级变量。令牌是 brief 的下半截：约束之外的具体值。', leadEn: 'The semantic tokens the theme derives, plus 3130 component-level variables — the concrete values behind the brief.' },
  { id: 'audit', label: '自检', labelEn: 'Audit', icon: 'settings', lead: '逐个渲染编目里的组件并测量，看这个浏览器到底能画出哪些。', leadEn: 'Render every catalog component and measure what this browser can paint.' },
]
// 打包进插件的那份副本由 dsh-m3e-mcp 的 vendor 脚本注入这个标记：包目录可能只读，
// 而且用户本地再落一份 shapes.json 会在下次升级后静默盖掉随包发的那份。
// 开发态没有这个标记，按钮照旧。
const PACKAGED = Boolean(window.__M3E_PACKAGED)

const SEEDS = [
  { hex: '#7c5cff', label: '插件紫', labelEn: 'Plugin violet' }, { hex: '#6750a4', label: 'M3 基线', labelEn: 'M3 baseline' },
  { hex: '#0b57d0', label: '蓝', labelEn: 'Blue' }, { hex: '#00696d', label: '青', labelEn: 'Teal' },
  { hex: '#386a20', label: '绿', labelEn: 'Green' }, { hex: '#8b5000', label: '琥珀', labelEn: 'Amber' },
  { hex: '#b3261e', label: '红', labelEn: 'Red' }, { hex: '#8e4585', label: '品红', labelEn: 'Magenta' },
  // 后补六个：把色相环的空档填上，另外故意放一个低彩度的。石墨的 chroma 只有个位数，
  // 配 tonal-spot / fidelity 推出来几乎是灰的，但配 expressive 照样会被拉出彩色——
  // expressive 自己加色相和彩度，不吃种子这一套。四个变体的实测差得很明显。
  { hex: '#00658f', label: '天青', labelEn: 'Sky' }, { hex: '#7a9c00', label: '酸橙', labelEn: 'Lime' },
  { hex: '#a33d00', label: '橙', labelEn: 'Orange' }, { hex: '#a03a62', label: '玫瑰', labelEn: 'Rose' },
  { hex: '#6b4423', label: '可可', labelEn: 'Cocoa' }, { hex: '#3f4750', label: '石墨', labelEn: 'Graphite' },
]
const VARIANTS = ['expressive', 'tonal-spot', 'vibrant', 'fidelity', 'content', 'monochrome']
const CONTRASTS = ['standard', 'medium', 'high']
const SCHEMES = ['dark', 'light', 'auto']
const MOTIONS = ['expressive', 'standard']
const SPRING_SPEEDS = ['fast', 'default', 'slow']

// 配色方案：把「种子色 + 变体 + 对比度 + 深浅」整套存下来，方便在几套候选之间来回切。
// 只影响挑选过程，不进 brief —— brief 永远只带当前生效的那一套，否则等于把决定权
// 又还给了模型，选择器就不成立了。
const PALETTE_KEY = 'm3e-studio:palettes'
const LIMIT_KEY = 'm3e-studio:limits'
const REJECT_KEY = 'm3e-studio:rejects'
const DESIGN_KEY = 'm3e-studio:design'
// 首次进入默认什么都不选；一旦用户开始挑，整套选择（配色、动效、字体、形状、组件）都要能刷新后回来。
function loadDesign() {
  const fallback = {
    color: '#7c5cff', variant: 'expressive', contrast: 'standard', scheme: 'dark',
    motion: 'expressive', spring: 'slow',
    font: { family: 'system', size: 15, weight: 400 },
    shapes: new Set(), components: new Set(),
  }
  try {
    const raw = JSON.parse(localStorage.getItem(DESIGN_KEY) || 'null') || {}
    const font = raw.font && typeof raw.font === 'object' ? raw.font : {}
    const shapes = Array.isArray(raw.shapes)
      ? raw.shapes.filter((name) => typeof name === 'string' && manifest.shapes.includes(name))
      : []
    const components = Array.isArray(raw.components)
      ? raw.components.filter((tag) => typeof tag === 'string' && manifest.components.some((c) => c.tag === tag))
      : []
    return {
      color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : fallback.color,
      variant: VARIANTS.includes(raw.variant) ? raw.variant : fallback.variant,
      contrast: CONTRASTS.includes(raw.contrast) ? raw.contrast : fallback.contrast,
      scheme: SCHEMES.includes(raw.scheme) ? raw.scheme : fallback.scheme,
      motion: MOTIONS.includes(raw.motion) ? raw.motion : fallback.motion,
      spring: SPRING_SPEEDS.includes(raw.spring) ? raw.spring : fallback.spring,
      font: {
        family: FONTS.some((item) => item.id === font.family) ? font.family : fallback.font.family,
        size: Number.isFinite(Number(font.size)) ? Number(font.size) : fallback.font.size,
        weight: Number.isFinite(Number(font.weight)) ? Number(font.weight) : fallback.font.weight,
      },
      shapes: new Set(shapes),
      components: new Set(components),
    }
  } catch { return fallback }
}
const savedDesign = loadDesign()
// PALETTE_CAP / PALETTE_CHOICES 来自 lib/pure.js（白名单与上限和单测共用一份）。

const state = {
  view: 'shape',
  query: '',
  lang: 'zh',
  font: savedDesign.font,
  color: savedDesign.color, variant: savedDesign.variant, contrast: savedDesign.contrast, scheme: savedDesign.scheme, motion: savedDesign.motion,
  spring: savedDesign.spring,
  // 数量预算：0 表示不限制。写成 constraints 里的 `shapes<=N` 而不是另起一个 budget 对象 ——
  // brief 只能有一套约束语法，两套的话模型不知道该听哪套，检查脚本也要写两份。
  limits: loadLimits(),
  // 单条否决：用户明确说"这一条我不要"。进 brief 时写成 constraints 里的 no: <id>。
  rejects: loadRejects(),
  // 存下来的几套候选配色；关掉页面也还在，选择器才有"来回比"的意义
  palettes: loadPalettes(),
  shapes: savedDesign.shapes,
  // 必须用真实的 demo.tag（m3e-*），不能用短 id：卡片的选中态是 `state.components.has(demo.tag)`
  // 算出来的，写短 id 会得到"brief 里有三条、界面上一条都不亮、而且永远删不掉"。
  components: savedDesign.components,
  // 页面外壳自己的配色：不属于 brief，只决定 studio 长什么样
  page: { color: '#7c5cff', scheme: 'dark', font: 'm3e', fontSize: 14 },
  // brief 面板的两档视图：json = 原样，doc = 逐项说明
  briefMode: 'json',
  composing: false,
  // 组件卡片的放大态 / 弹层演示（同一时刻各只有一个）
  // 放大态用 "分类:tag" 定位：同一个组件在「常用」和它自己的分类里各有一张卡，
  // 只按 tag 记会让两张同时展开（那正是之前的叠加 bug）。
  expanded: null,
  layer: null,
  // 分类的开合由 state 管：renderStage 会重建 <details>，不记下来就会"点展开→分类自己收起"
  openCats: new Set(['common']),
  // 令牌页：语义令牌从 #preview 现场枚举，组件令牌的清单是构建产物，输入时才懒加载
  tokenQuery: '',
  tokenCatalog: null,
}

function saveDesign() {
  try {
    localStorage.setItem(DESIGN_KEY, JSON.stringify({
      color: state.color, variant: state.variant, contrast: state.contrast, scheme: state.scheme,
      motion: state.motion, spring: state.spring, font: state.font,
      shapes: [...state.shapes], components: [...state.components],
    }))
  } catch { /* 隐私模式写不了，忽略 */ }
}

// 界面文案：中英两套。组件名在中文下显示「中文 · tag」，英文下只显示 tag。
const TEXT = {
  zh: {
    subtitle: '挑定形状、配色、动效、组件和字体，导出一段 brief，模型照着实现。',
    copy: '复制 brief', copied: '已复制', copyFailed: '复制失败',
    selected: '已选 BRIEF', briefHint: '这段 JSON 是给模型的设计约束，不是代码。改完再导一次。',
    search: '搜索组件名…', pickHint: '点卡片选中，选中项会进右上角的 brief。',
    common: '常用', modal: '弹层', undemoed: '未做演示', notRendered: '此环境不渲染', needsInteraction: '需要交互才出现', layerNoRender: '这个组件在当前环境没有画出来（{tag}）', topLayerNote: '用浏览器顶层渲染，位置由组件按自己的规范决定', layerAnchored: '{tag} 按规范固定在视口{where}，请看屏幕{where}', bottom: '底部', top: '顶部', expand: '放大演示', demoOpen: '打开演示', close: '关闭', escToClose: '按 Esc 关闭',
    lang: 'EN',
    // 各行标签
    seed: '种子色', variant: '配色变体', contrast: '对比度', scheme: '深浅',
    colorNote: '这块只预览配色；页面底色、顶栏、导航和 brief 由右下角的「页面配色」管。',
    palettes: '配色方案', paletteSave: '存为方案', paletteFull: '最多 {n} 套', paletteSame: '这套已存过', paletteDelete: '删除这套方案',
    palettePick: '勾选后进 brief；勾多套时让模型在应用里做配色切换',
    curveBlock: '曲线 · 上面六条动画跑的就是它',
    rhythm: '节奏', springSpeed: '弹簧速度', springPanel: '动效曲线与演示',
    fontFamily: '字体族', baseSize: '基准字号', weight: '字重', preview: '预览',
    fontNote: '只改这块预览的字形，页面和其他视图不受影响。',
    // 动效
    motionExpressive: '活泼 expressive', motionStandard: '稳重 standard',
    speedFast: '快', speedDefault: '标准', speedSlow: '慢',
    play: '全部播一次', playHint: '点任意一行只播那一个；缓动就是下面那条真曲线。',
    params: '参数', duration: '时长', overshoot: '过冲', noOvershoot: '无过冲',
    curveSpatial: 'spatial · 位移 / 缩放', curveEffects: 'effects · 透明度 / 颜色',
    ghostLabel: '虚线 = 另一套（{name}）', effectsSame: '两套 scheme 的 effects 完全一样',
    trackSlide: '平移', trackScale: '缩放', trackRotate: '旋转', trackStretch: '拉伸',
    trackFade: '淡入', trackTint: '变色', trackSpatial: '空间运动（允许过冲）', trackEffects: '效果类属性（不过冲）',
    // 页面配色
    pageTheme: '页面配色', pageThemeSeed: '主题色', pageThemeScheme: '明暗', pageThemeFont: '字体', pageThemeSize: '字号',
    pageSchemeDark: '深色', pageSchemeLight: '浅色', pageSchemeAuto: '跟随系统',
    engineExpl: '页面配色只影响 studio 自己的外壳，不进 brief。',
    shapeMissing: '有 {n} 个形状没取到剪影，显示为方块。',
    shapeReady: '{total} 个剪影都已就绪（可用 {n} 个）。',
    bake: '固化剪影到 shapes.json', baking: '固化中…',
    baked: '已固化 {n} 个剪影到 shapes.json。', bakeFail: '固化失败：{e}',
    auditBrowser: '浏览器：', auditSelector: '选择器：', yes: '生效', no: '不生效', unknown: '未知', noPaint: '未上色', border: '边框',
    auditRunAll: '运行自检（{n} 个组件）', auditRerun: '重新运行',
    auditLoaded: '已加载 {a}/{b}', auditTotal: '共 {n} 个：',
    auditPaint: '着色抽查', auditPaintPass: '通过',
    auditPaintWarn: '—— 应有底色的组件在这个环境里没上色',
    thPaint: '着色抽查（本就该有底色/描边）', thSize: '尺寸', thActual: '实测',
    thComp: '组件', thReg: '注册', thNodes: 'shadow 节点', thBg: '底色', thVerdict: '结论',
    verdictOk: '正常', verdictUnloaded: '未加载', verdictBlank: '无渲染',
    verdictLarge: 'AA 大字', contrastFailLabel: '不达标', needsRatio: '需',
    verdictZero: '零尺寸', verdictClear: '底色透明', verdictFail: '构造失败',
    // 令牌页
    tokenSearch: '搜索令牌名（组件级 3130 条）…', tokenHint: '点任意一行复制变量名。语义令牌的值跟着「配色」页实时变化。',
    tokenCopied: '已复制', tokenSemanticGroup: '语义令牌', tokenComponentGroup: '组件令牌',
    tokenLoading: '正在加载组件令牌清单…', tokenNoMatch: '没有匹配的令牌。',
    // 对比度页
    ctSample: '示例', ctPair: '配对', ctRatio: '对比度', ctVerdict: '等级',
    contrastAllPass: '全部达到 AA 门槛。',
    contrastFail: '有 {n} 组低于 AA 门槛（正文 4.5、大字与图形 3.0）。换 variant 或把 contrast 调高通常能补上。',
    contrastHint: '这张表跟着「配色」页的种子色 / 变体 / 对比度实时变化。',
    // 参考落地
    refOpen: '看参考落地', refTitle: '参考落地', refPhone: '手机', refDesktop: '电脑',
    refNote: '按当前 brief 的数量与预算生成的结构参考，不是成品，也不代表最终布局与文案。',
    refShapes: '形状', refComponents: '组件', refColor: '配色', refTruncated: '（已按预算截断）',
    refMore: '还有 {n} 个未展开', refModal: '{name} · 以浮层出现', refNoDemo: '{name}（无演示）',
    refEmpty: '还没选组件：骨架只有外壳。', refLabel: '参考',
  },
  en: {
    subtitle: 'Pick shapes, color, motion, components and type, then export a brief the model implements.',
    copy: 'Copy brief', copied: 'Copied', copyFailed: 'Copy failed',
    selected: 'SELECTED BRIEF', briefHint: 'This JSON is a constraint for the model, not code.',
    search: 'Search components…', pickHint: 'Click a card to add it to the brief.',
    common: 'Common', modal: 'Overlays', undemoed: 'Not demoed', notRendered: 'not painted here', needsInteraction: 'appears on interaction', layerNoRender: 'this component did not paint here ({tag})', topLayerNote: 'renders in the browser top layer; the component places itself by spec', layerAnchored: '{tag} is anchored to the viewport {where} by spec — look at the screen {where}', bottom: 'bottom', top: 'top', expand: 'Expand demo', demoOpen: 'Open demo', close: 'Close', escToClose: 'Press Esc to close',
    lang: '中文',
    seed: 'Seed', variant: 'Variant', contrast: 'Contrast', scheme: 'Scheme',
    colorNote: 'This board previews the palette only; page background, top bar, rail and brief belong to Page theme.',
    palettes: 'Palettes', paletteSave: 'Save palette', paletteFull: 'Max {n}', paletteSame: 'Already saved', paletteDelete: 'Remove this palette',
    palettePick: 'Ticked palettes go into the brief; with several, build a palette switcher in the app',
    curveBlock: 'Curves · what the six animations above actually run on',
    rhythm: 'Tempo', springSpeed: 'Spring speed', springPanel: 'Curves and demo',
    fontFamily: 'Family', baseSize: 'Base size', weight: 'Weight', preview: 'Preview',
    fontNote: 'Only this sample changes; the page and every other view keep their own type.',
    motionExpressive: 'Expressive', motionStandard: 'Standard',
    speedFast: 'Fast', speedDefault: 'Default', speedSlow: 'Slow',
    play: 'Play all', playHint: 'Click a row to play just that one — its easing is the real curve below.',
    params: 'Parameters', duration: 'Duration', overshoot: 'Overshoot', noOvershoot: 'no overshoot',
    curveSpatial: 'spatial · position / scale', curveEffects: 'effects · opacity / color',
    ghostLabel: 'dashed = the other scheme ({name})', effectsSame: 'effects are identical in both schemes',
    trackSlide: 'translate', trackScale: 'scale', trackRotate: 'rotate', trackStretch: 'stretch',
    trackFade: 'fade', trackTint: 'tint', trackSpatial: 'spatial motion (overshoots)', trackEffects: 'effects (no overshoot)',
    pageTheme: 'Page theme', pageThemeSeed: 'Accent', pageThemeScheme: 'Appearance', pageThemeFont: 'Font', pageThemeSize: 'Size',
    pageSchemeDark: 'Dark', pageSchemeLight: 'Light', pageSchemeAuto: 'System',
    engineExpl: 'Page theme only repaints the studio shell; it never enters the brief.',
    shapeMissing: '{n} shapes have no clip and render as squares.',
    shapeReady: 'All {total} silhouettes are ready ({n} available).',
    bake: 'Bake clips into shapes.json', baking: 'Baking…',
    baked: 'Baked {n} clips into shapes.json.', bakeFail: 'Bake failed: {e}',
    auditBrowser: 'Browser: ', auditSelector: 'selector: ', yes: 'works', no: 'does not work', unknown: 'unknown', noPaint: 'no paint', border: 'border',
    auditRunAll: 'Run the audit ({n} components)', auditRerun: 'Run again',
    auditLoaded: 'loaded {a}/{b}', auditTotal: '{n} components: ',
    auditPaint: 'Paint checks', auditPaintPass: 'passed',
    auditPaintWarn: '— components that should paint a surface did not',
    thPaint: 'Paint checks (should have a surface)', thSize: 'Size', thActual: 'Measured',
    thComp: 'Component', thReg: 'Defined', thNodes: 'shadow nodes', thBg: 'Surface', thVerdict: 'Verdict',
    verdictOk: 'ok', verdictUnloaded: 'not loaded', verdictBlank: 'no render',
    verdictLarge: 'AA large', contrastFailLabel: 'fail', needsRatio: 'needs',
    verdictZero: 'zero size', verdictClear: 'clear', verdictFail: 'construct failed',
    // tokens
    tokenSearch: 'Search token names (3130 component-level)…', tokenHint: 'Click a row to copy the variable name. Semantic values follow the Color page live.',
    tokenCopied: 'Copied', tokenSemanticGroup: 'Semantic tokens', tokenComponentGroup: 'Component tokens',
    tokenLoading: 'Loading the component token catalog…', tokenNoMatch: 'No matching tokens.',
    // contrast
    ctSample: 'Sample', ctPair: 'Pair', ctRatio: 'Ratio', ctVerdict: 'Grade',
    contrastAllPass: 'Every pair meets the AA threshold.',
    contrastFail: '{n} pairs fall below AA (4.5 for body text, 3.0 for large text and shapes). Raising contrast or changing the variant usually fixes it.',
    contrastHint: 'This table follows the seed, variant and contrast chosen on the Color page.',
    // reference landing
    refOpen: 'Open reference', refTitle: 'Reference', refPhone: 'Phone', refDesktop: 'Desktop',
    refNote: 'A structural sketch built from this brief’s counts and budgets — not a finished screen, and not the final layout or copy.',
    refShapes: 'Shapes', refComponents: 'Components', refColor: 'Palette', refTruncated: ' (truncated to budget)',
    refMore: '{n} more not shown', refModal: '{name} · appears as an overlay', refNoDemo: '{name} (no demo)',
    refEmpty: 'No components yet — the shell only.', refLabel: 'Reference',
  },
}
const t = (key) => (TEXT[state.lang] || TEXT.zh)[key] || key
const fmt = (key, vars) => String(t(key)).replace(/\{(\w+)\}/g, (whole, name) => (vars && name in vars ? vars[name] : whole))
const zhName = (tag) => (ZH[tag] ? `${ZH[tag]} · ${tag}` : tag)
const label = (tag) => (state.lang === 'zh' ? zhName(tag) : tag)

const rail = document.getElementById('rail')
const stageBody = document.getElementById('stageBody')
const preview = document.getElementById('preview')
const briefBody = document.getElementById('briefBody')
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/* ---------------- 动效：读主题算出来的 spring token ---------------- */
const springs = {}
let springSig = ''
function readSprings() {
  const cs = getComputedStyle(preview)
  let sig = ''
  for (const speed of SPRING_SPEEDS) {
    for (const kind of ['spatial', 'effects']) {
      const key = `${speed}-${kind}`
      const raw = cs.getPropertyValue(`--md-sys-motion-spring-${key}`).trim()
      if (raw) springs[key] = raw
      sig += `${raw}|`
    }
  }
  springSig = sig
  applyMotionTokens()
  return springs
}
const springsReady = () => SPRING_SPEEDS.every((speed) => easingPoints(springs[`${speed}-spatial`]) && easingPoints(springs[`${speed}-effects`]))

// 页面自己的动效参数也跟着主题走：把 spring token 拆成"时长 + 曲线"两个变量，
// 视图切换、卡片展开都用它，而不是手写一个 ease。
function applyMotionTokens() {
  const raw = springs['default-spatial'] || ''
  const match = /^([\d.]+)ms\s+(.+)$/.exec(raw.trim())
  if (!match) return
  const root = document.documentElement.style
  root.setProperty('--page-motion-duration', `${Math.round(Number(match[1]))}ms`)
  root.setProperty('--page-motion-ease', match[2].trim())
}

// m3e-theme 换 motion 时不是同步改 token：它自己排一帧再写 inline style。
// 以前的写法是 setAttribute 之后立刻 requestAnimationFrame(readSprings)，
// 读到的一定还是上一套 —— 于是"选 expressive 看到 standard 的曲线"，永远慢一步。
// 这里改成：轮询到 token 真的变了（最多约 500ms）再重画。
async function waitForSprings(previous) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    readSprings()
    if (springSig !== previous && springsReady()) return true
    await new Promise((resolve) => setTimeout(resolve, 24))
  }
  return false
}

// 两套 motion 的 token 各缓存一份：主题一次只算一套，但对比需要另一套。
// 探针主题必须塞进一个 div —— m3e-theme 直接挂在 body 下会顺手改掉页面底色。
const schemeSprings = {}
async function cacheSchemeSprings(motion) {
  if (schemeSprings[motion]) return schemeSprings[motion]
  let wrap = document.getElementById('themeProbeWrap')
  if (!wrap) {
    wrap = document.createElement('div')
    wrap.id = 'themeProbeWrap'
    wrap.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden'
    const probe = document.createElement('m3e-theme')
    probe.id = 'themeProbe'
    wrap.appendChild(probe)
    document.body.appendChild(wrap)
  }
  const probe = document.getElementById('themeProbe')
  probe.setAttribute('scheme', 'dark')
  probe.setAttribute('motion', motion)
  const out = {}
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const cs = getComputedStyle(probe)
    let complete = true
    for (const speed of SPRING_SPEEDS) {
      for (const kind of ['spatial', 'effects']) {
        const raw = cs.getPropertyValue(`--md-sys-motion-spring-${speed}-${kind}`).trim()
        if (raw) out[`${speed}-${kind}`] = raw
        if (!raw) complete = false
      }
    }
    if (complete) break
    await new Promise((resolve) => setTimeout(resolve, 24))
  }
  schemeSprings[motion] = out
  return out
}
// M3E 的 spring token 有两种写法：
//   expressive → `350ms cubic-bezier(0.42,1.67,0.21,0.90)`（写死的曲线）
//   standard   → `500ms linear(0, 0.0012 0.5%, …)`（按阻尼/刚度算出来的分段线性）
// 两种都得画得出来，否则用户看到的是一张空图。
// easingPoints 搬到 lib/pure.js（可单测）。这里保留语义：见 import。

// 弹簧会过冲（y > 1），纵轴按实测的最高点自适应，不然 expressive 的峰会被切掉
// curveStats 搬到 lib/pure.js。

function curveSvg(easing, ghost, size = 150) {
  if (!easing || easing.points.length < 2) return ''
  const pad = 26
  const w = size - pad * 2
  let maxY = 1.02
  let minY = 0
  for (const set of [easing, ghost]) {
    if (!set) continue
    for (const point of set.points) {
      if (point.y > maxY) maxY = point.y
      if (point.y < minY) minY = point.y
    }
  }
  const span = Math.max(0.05, maxY - minY)
  const X = (x) => pad + x * w
  const Y = (y) => size - pad - ((y - minY) / span) * (size - pad * 2)
  const path = (set) => set.points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${X(point.x).toFixed(1)} ${Y(point.y).toFixed(1)}`).join(' ')
  let peak = easing.points[0]
  for (const point of easing.points) if (point.y > peak.y) peak = point
  void peak
  return `<svg class="curve" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <line x1="${pad}" y1="${Y(0)}" x2="${size - pad}" y2="${Y(0)}" stroke="currentColor" stroke-opacity=".2"/>
    <line x1="${pad}" y1="${Y(1)}" x2="${size - pad}" y2="${Y(1)}" stroke="currentColor" stroke-opacity=".22"/>
    ${ghost ? `<path d="${path(ghost)}" fill="none" stroke="var(--md-sys-color-tertiary, currentColor)" stroke-width="1.8" stroke-dasharray="4 5" opacity=".7"/>` : ''}
    <path d="${path(easing)}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${X(0)}" cy="${Y(0)}" r="3.5" fill="currentColor" opacity=".7"/>
    <circle cx="${X(1)}" cy="${Y(1)}" r="4" fill="currentColor"/>
  </svg>`
}

// 一张曲线卡。spatial 会把「另一套 scheme」画成虚线，并且把它的过冲值写出来 ——
// 两套默认档只差 1%，只画线看不出来，得有一行字能对上。
function curveCard(kind, easing, ghost, ghostNote, sameInBoth) {
  const stats = curveStats(easing)
  const raw = springs[`${state.spring}-${kind}`] || ''
  const meta = stats
    ? `${t('duration')} ${stats.duration} ms · ${stats.overshoot > 0 ? `${t('overshoot')} +${stats.overshoot}%` : t('noOvershoot')}`
    : '—'
  const note = ghost
    ? `<span class="curve-note">${esc(ghostNote)}</span>`
    : sameInBoth ? `<span class="curve-note">${esc(t('effectsSame'))}</span>` : ''
  return `<div class="curve-card">
    <span class="curve-title">${esc(t(kind === 'spatial' ? 'curveSpatial' : 'curveEffects'))}</span>
    ${curveSvg(easing, ghost)}
    <span class="curve-meta">${esc(meta)}</span>
    ${note}
    <details class="spring-detail"><summary>${t('params')}</summary><p class="mono">${esc(raw || '—')}</p></details>
  </div>`
}

/* ---------------- brief ---------------- */
// 铁律，跟着 brief 一起走，不是建议。前三条是实测踩出来的：模型会把主题算出来的
// container 色套一层 filter: hue-rotate()，令牌本身是对的，用出来却在色板外——
// 整屏单色、封面横跨色环，观感就是"配色辣眼睛"。第四条来自对照实验：brief 里
// components[] 越长，模型实现的东西越多，所以清单一旦给了就必须被用上。
// BRIEF_CONSTRAINTS 搬到 lib/pure.js。
// brief 是给别人实现的约束，不能留「由读者决定」的字段。scheme 写 auto 时，真正的深浅
// 由打开页面的那台机器决定（prefers-color-scheme）——同一份 brief 在两台机上算出两套颜色，
// 看上去像"两边算法不一致"。所以导出时先把它落成具体值，原意另存为 schemeIntent。
// 纯逻辑在 lib/pure.js；这里只负责把浏览器里的 prefers-color-scheme 喂进去。
const settleScheme = (value) => settleSchemePure(value, window.matchMedia('(prefers-color-scheme: light)').matches)
function brief() {
  const scheme = settleScheme(state.scheme)
  return {
    // 版本必须打头：它决定读者怎么解释后面每一个字段。
    v: BRIEF_SCHEMA_VERSION,
    color: state.color, variant: state.variant, contrast: state.contrast, scheme,
    ...(state.scheme === 'auto' ? { schemeIntent: 'auto' } : {}),
    motion: state.motion, spring: state.spring,
    // 勾选的那几套全部进 brief：模型据此在应用里做一个主题配色切换。
    // 一个都没勾时留空数组，模型就按上面那四个字段做单套。
    palettes: state.palettes.filter((item) => item.pick)
      .map(({ color, variant, contrast, scheme: s }) => ({
        color, variant, contrast, scheme: settleScheme(s),
      })),
    font: { family: state.font.family, size: state.font.size, weight: state.font.weight },
    shapes: [...state.shapes], components: [...state.components],
    // 约束串只有这一套语法：预算写 key<=N，否决写 no: <id>，不另起 rejects 对象。
    constraints: [...BRIEF_CONSTRAINTS, ...limitConstraints(), ...vetoConstraints(state.rejects)],
    // 记名字也记版本：颜色是算出来的，不写清楚是谁按什么版本算的，"同一个种子"就没有锁死。
    generatedBy: { name: 'm3e-studio', app: buildInfo.app, theme: `@m3e/web@${buildInfo.theme}` },
  }
}

/* ---------------- 各视图 ---------------- */
function renderRail() {
  rail.innerHTML = VIEWS.map((view) => `
    <button data-act="view" data-view="${view.id}" class="${state.view === view.id ? 'on' : ''}"${state.view === view.id ? ' aria-current="page"' : ''}>
      <m3e-icon name="${view.icon}"></m3e-icon><span>${state.lang === 'zh' ? view.label : (view.labelEn || view.label)}</span>
    </button>`).join('')
}
const viewLead = () => {
  const view = VIEWS.find((item) => item.id === state.view)
  const name = state.lang === 'zh' ? view.label : (view.labelEn || view.label)
  const lead = state.lang === 'zh' ? view.lead : (view.leadEn || view.lead)
  return `<h2>${name}</h2><p class="lead">${esc(lead)}</p>`
}

function shapeView() {
  const cells = manifest.shapes.map((name) => `
    <button class="cell ${state.shapes.has(name) ? 'on' : ''}" data-act="shape" data-name="${esc(name)}">
      ${shapeVisual(name)}<span>${esc(name)}</span>
    </button>`).join('')
  const missing = manifest.shapes.filter((name) => !shapeClips.has(name) && name !== 'circle').length
  const noteText = missing
    ? fmt('shapeMissing', { n: missing })
    : fmt('shapeReady', { total: manifest.shapes.length, n: shapeClips.size })
  const baked = bakeNote ? ` ${esc(fmt(bakeNote.key, bakeNote.vars))}` : ''
  const note = `<p class="lead" style="margin:-6px 0 14px">${esc(noteText)}${baked}</p>${shapeClips.size > 0 && !PACKAGED ? `<div style="margin:-6px 0 16px"><span class="play-btn" role="button" tabindex="0" data-act="bake">${esc(t('bake'))}</span></div>` : ''}`
  return `${viewLead()}${note}<div class="grid">${cells}</div>`
}

// 配色视图：控件在上，预览窗口在下。
// 预览窗口是一个真的 m3e-theme —— 里面既有角色色卡，也有真组件，
// 调种子色时只有这一块（和组件页的组件预览）跟着变，页面外壳不受影响。
const ROLE_TOKENS = ['primary', 'secondary', 'tertiary', 'error', 'surface-container', 'on-surface']

/* ---------------- 配色方案 ---------------- */
// paletteKey 来自 lib/pure.js。
const currentPalette = () => ({
  color: state.color, variant: state.variant, contrast: state.contrast, scheme: state.scheme,
})
function loadPalettes() {
  try {
    // 白名单与上限在 lib/pure.js 里（可单测）：坏存档会让 m3e-theme 抛错，整套 token 停在空串。
    return sanitizePalettes(JSON.parse(localStorage.getItem(PALETTE_KEY) || '[]'), PALETTE_CHOICES, PALETTE_CAP)
  } catch { return [] }
}
function savePalettes() {
  try { localStorage.setItem(PALETTE_KEY, JSON.stringify(state.palettes)) } catch { /* 隐私模式写不了，忽略 */ }
}

/* ---------------- 数量预算 ---------------- */
// brief 只会「加」不会「减」：清单越长，模型越会找地方把每一条都用上。
// 所以除了挑哪些，还要能说「最多几个」。0 表示不限制，此时不写进 brief —— 没设的约束
// 不该出现在里面，否则模型会以为你在要求"最少 0 个"。
function loadLimits() {
  try { return normalizeLimits(JSON.parse(localStorage.getItem(LIMIT_KEY) || 'null')) }
  catch { return { shapes: 0, components: 0, roles: 0 } }
}
function saveLimits() {
  try { localStorage.setItem(LIMIT_KEY, JSON.stringify(state.limits)) } catch { /* 隐私模式写不了，忽略 */ }
}
// 否决词表只在 lib/pure.js 里维护一份；存档里认不出的 id 直接丢掉，避免旧版本留下幽灵项。
function loadRejects() {
  try {
    const raw = JSON.parse(localStorage.getItem(REJECT_KEY) || '[]')
    if (!Array.isArray(raw)) return new Set()
    return new Set(raw.filter((id) => VETO_IDS.includes(id)))
  } catch { return new Set() }
}
function saveRejects() {
  try { localStorage.setItem(REJECT_KEY, JSON.stringify([...state.rejects])) } catch { /* 忽略 */ }
}
// 预算写成约束串而不是另起 budget 对象：brief 只有 constraints 这一套约束语法。
// 解析方（模型、scripts/check-brief.mjs）按 `key<=N` 读，加一条不需要改 schema。
const limitConstraints = () => limitConstraintsPure(state.limits)
const LIMIT_FIELDS = [
  { key: 'shapes', zh: '形状 ≤', en: 'Shapes ≤' },
  { key: 'components', zh: '组件 ≤', en: 'Components ≤' },
  { key: 'roles', zh: '角色 ≤', en: 'Roles ≤' },
]
// 否决开关：每个 chip 是一个词表里的 id，点亮就写进 brief 的 constraints。
function renderRejects() {
  const box = document.getElementById('briefRejects')
  if (!box) return
  box.setAttribute('aria-label', state.lang === 'zh' ? '单条否决' : 'Rejections')
  box.innerHTML = VETOES.map(({ id, zh, en }) => {
    const on = state.rejects.has(id)
    return `<m3e-filter-chip value="${id}" data-reject="${id}"${on ? ' selected' : ''}
      title="${esc(id)}">${esc(state.lang === 'zh' ? zh : en)}</m3e-filter-chip>`
  }).join('')
}

function renderLimits() {
  const box = document.getElementById('briefLimits')
  if (!box) return
  box.setAttribute('aria-label', state.lang === 'zh' ? '数量预算' : 'Quantity budget')
  box.innerHTML = LIMIT_FIELDS.map(({ key, zh, en }) => {
    const label = state.lang === 'zh' ? zh : en
    const id = `limit-${key}`
    return `<m3e-form-field class="limit" variant="filled" float-label="always" hide-subscript="always">
      <label slot="label" for="${id}">${esc(label)}</label>
      <input id="${id}" type="number" min="0" max="999" step="1" inputmode="numeric"
             data-limit="${key}" value="${state.limits[key] || 0}" aria-label="${esc(label)}">
    </m3e-form-field>`
  }).join('')
}

function colorView() {
  const swatches = SEEDS.map((seed) => `
    <button class="sw ${state.color.toLowerCase() === seed.hex ? 'on' : ''}" data-act="color" data-hex="${seed.hex}" title="${esc(state.lang === 'zh' ? seed.label : (seed.labelEn || seed.label))}">
      <span style="--sw:${seed.hex}"></span></button>`).join('')
  const pills = (items, act, active) => items.map((value) =>
    `<button class="pill ${active === value ? 'on' : ''}" data-act="${act}" data-value="${value}">${value}</button>`).join('')
  // 已存方案：勾选框决定进不进 brief（可多选），点药丸把整套换到预览，✕ 删掉。
  // 两件事分开：预览永远只有一套（不然 m3e-theme 不知道听谁的），brief 可以带多套。
  const curKey = paletteKey(currentPalette())
  const slots = state.palettes.map((item, i) => `
    <span class="pal">
      <input class="pal-pick" type="checkbox" data-act="palette-pick" data-i="${i}"${item.pick ? ' checked' : ''}
        aria-label="${esc(t('palettePick'))}" title="${esc(t('palettePick'))}">
      <button class="pill pal-use ${paletteKey(item) === curKey ? 'on' : ''}" data-act="palette-use" data-i="${i}"
        title="${esc(`${item.color} · ${item.variant} · ${item.contrast} · ${item.scheme}`)}">
        <span class="pal-sw" style="--sw:${item.color}"></span>${item.color}</button>
      <button class="pal-del" data-act="palette-del" data-i="${i}" aria-label="${esc(t('paletteDelete'))}">✕</button>
    </span>`).join('')
  const savedFull = state.palettes.length >= PALETTE_CAP
  const savedSame = state.palettes.some((item) => paletteKey(item) === curKey)
  const addText = savedSame ? t('paletteSame') : savedFull ? fmt('paletteFull', { n: PALETTE_CAP }) : t('paletteSave')
  const roles = ROLE_TOKENS.map((role) => `
    <div class="role">
      <span class="role-chip" style="--role:var(--md-sys-color-${role})"></span>
      <span class="role-name">${role}</span>
      <span class="role-hex" data-role-hex="${role}">—</span>
    </div>`).join('')
  return `${viewLead()}<div class="rows">
    <div class="row"><label>${esc(t('seed'))}</label><div class="swatches">${swatches}<input type="color" id="customColor" value="${state.color}" aria-label="${esc(t('seed'))}"></div></div>
    <div class="row"><label>${esc(t('variant'))}</label><div class="pills">${pills(VARIANTS, 'variant', state.variant)}</div></div>
    <div class="row"><label>${esc(t('contrast'))}</label><div class="pills">${pills(CONTRASTS, 'contrast', state.contrast)}</div></div>
    <div class="row"><label>${esc(t('scheme'))}</label><div class="pills">${pills(SCHEMES, 'scheme', state.scheme)}</div></div>
    <div class="row"><label>${esc(t('palettes'))}</label><div class="pills pal-row">${slots}<button class="pill pal-add" data-act="palette-save"${savedSame || savedFull ? ' disabled' : ''}>＋ ${esc(addText)}</button></div></div>
    <div class="row"><label>${esc(t('preview'))}</label>
      <m3e-theme id="colorPreview" class="color-preview"
        color="${state.color}" variant="${state.variant}" contrast="${state.contrast}" scheme="${state.scheme}">
        <div class="role-grid">${roles}</div>
        <div class="preview-strip">
          <m3e-button variant="filled">主要操作</m3e-button>
          <m3e-button variant="tonal">次要操作</m3e-button>
          <m3e-button variant="outlined">描边按钮</m3e-button>
          <m3e-chip>标签</m3e-chip>
          <m3e-switch checked></m3e-switch>
        </div>
        <m3e-card variant="filled"><div class="card-body">卡片：surface-container 上的正文，颜色全部来自这套角色色。</div></m3e-card>
      </m3e-theme>
      <p class="lead" style="margin:0">${esc(t('colorNote'))}</p>
    </div>
  </div>`
}

// 角色色卡上的十六进制：只有真算出来才知道，所以渲染后读一次计算值
function paintColorPreview() {
  const board = document.getElementById('colorPreview')
  if (!board) return
  const cs = getComputedStyle(board)
  for (const node of board.querySelectorAll('[data-role-hex]')) {
    const raw = cs.getPropertyValue(`--md-sys-color-${node.dataset.roleHex}`).trim()
    node.textContent = raw || '—'
  }
}

// 动效演示：6 条轨道，全都用主题里那条真曲线，不用手写的缓动
const TRACKS = [
  { id: 'slide', label: 'trackSlide' },
  { id: 'scale', label: 'trackScale' },
  { id: 'rotate', label: 'trackRotate' },
  { id: 'stretch', label: 'trackStretch' },
  { id: 'fade', label: 'trackFade', effects: true },
  { id: 'tint', label: 'trackTint', effects: true },
]
const trackRow = (track) => `<button class="track-row" data-act="play-track" data-track="${track.id}" type="button">
      <span class="track-name">${esc(t(track.label))}</span>
      <span class="track-stage"><span class="track-el" data-el="${track.id}"></span></span>
    </button>`

function motionView() {
  const spatial = easingPoints(springs[`${state.spring}-spatial`])
  const effects = easingPoints(springs[`${state.spring}-effects`])
  const other = state.motion === 'expressive' ? 'standard' : 'expressive'
  const ghostEasing = easingPoints((schemeSprings[other] || {})[`${state.spring}-spatial`])
  const ghostName = state.lang === 'zh'
    ? (other === 'expressive' ? '活泼' : '稳重')
    : (other === 'expressive' ? 'Expressive' : 'Standard')
  const ghostStats = curveStats(ghostEasing)
  const ghostValue = ghostStats ? (ghostStats.overshoot > 0 ? `${t('overshoot')} +${ghostStats.overshoot}%` : t('noOvershoot')) : '—'
  const ghostNote = t('ghostLabel').replace('{name}', `${ghostName} · ${ghostValue}`)
  const effectsBoth = (schemeSprings.expressive || {})[`${state.spring}-effects`]
  const effectsSame = Boolean(effectsBoth) && effectsBoth === (schemeSprings.standard || {})[`${state.spring}-effects`]
  const speedLabel = { fast: t('speedFast'), default: t('speedDefault'), slow: t('speedSlow') }
  const motionLabel = { expressive: t('motionExpressive'), standard: t('motionStandard') }
  return `${viewLead()}<div class="rows">
    <div class="row"><label>${esc(t('rhythm'))}</label><div class="pills">${MOTIONS.map((motion) =>
      `<button class="pill ${state.motion === motion ? 'on' : ''}" data-act="motion" data-value="${motion}">${esc(motionLabel[motion])}</button>`).join('')}</div></div>
    <div class="row"><label>${esc(t('springSpeed'))}</label><div class="pills">${SPRING_SPEEDS.map((speed) =>
      `<button class="pill ${state.spring === speed ? 'on' : ''}" data-act="spring" data-value="${speed}">${esc(speedLabel[speed])}</button>`).join('')}</div></div>
    <div class="row">
      <div class="motion-panel">
        <div class="motion-actions">
          <span class="play-btn" role="button" tabindex="0" data-act="play">${esc(t('play'))}</span>
          <span class="motion-hint">${esc(t('playHint'))}</span>
        </div>
        <div class="track-groups">
          <div class="track-group">
            <span class="track-head">${esc(t('trackSpatial'))}</span>
            ${TRACKS.filter((track) => !track.effects).map(trackRow).join('')}
          </div>
          <div class="track-group">
            <span class="track-head">${esc(t('trackEffects'))}</span>
            ${TRACKS.filter((track) => track.effects).map(trackRow).join('')}
          </div>
        </div>
        <div class="curve-block">
          <span class="track-head">${esc(t('curveBlock'))}</span>
          <div class="curve-grid">${curveCard('spatial', spatial, ghostEasing, ghostNote, false)}${curveCard('effects', effects, null, '', effectsSame)}</div>
        </div>
      </div>
    </div>
  </div>`
}

// 组件目录：每张卡渲染一个真实的 M3E 组件。innerHTML 创建的 m3e-button 宽度会是 0，
// 所以渲染后扫一遍零宽的自定义元素，用 createElement 重建一次（属性与文本都带过去）。
function reviveZeroSized(root) {
  for (const el of [...root.querySelectorAll('*')]) {
    if (!el.tagName.includes('-')) continue
    if (el.getBoundingClientRect().width > 0) continue
    const clone = document.createElement(el.tagName.toLowerCase())
    for (const attr of el.attributes) clone.setAttribute(attr.name, attr.value)
    // 只搬文本会把子元素整片丢掉（m3e-menu 的 menu-item 就是这样消失的），整棵子树一起搬
    while (el.firstChild) clone.appendChild(el.firstChild)
    el.replaceWith(clone)
  }
}

function buildDemoCard(demo, catId) {
  const slot = `${catId}:${demo.tag}`
  const open = state.expanded === slot
  const card = document.createElement('div')
  card.className = `demo-card${state.components.has(demo.tag) ? ' is-picked' : ''}${open ? ' is-open' : ''}`
  card.dataset.tag = demo.tag
  card.dataset.slot = slot
  if (demo.interaction) card.dataset.interaction = '1'
  card.setAttribute('role', 'button')
  card.tabIndex = 0
  const stage = document.createElement('div')
  stage.className = 'demo-stage'
  // 弹层类内联本来就看不见，卡里只放一个提示；真正的演示在 ▶ 打开的浮层里
  stage.innerHTML = demo.modal
    ? `<span class="demo-modal-hint">▶<small>${esc(t('demoOpen'))}</small></span>`
    : demo.html
  const meta = DEMO_META[demo.tag]
  if (meta && meta.height) stage.style.setProperty('--demo-stage-height', `${meta.height}px`)
  let lead = null
  if (meta) {
    lead = document.createElement('p')
    lead.className = 'demo-lead'
    lead.textContent = state.lang === 'zh' ? meta.titleZh : meta.titleEn
  }
  const name = document.createElement('span')
  name.className = 'demo-name'
  name.textContent = label(demo.tag)
  // 行尾的放大按钮：弹出的 demo 和"选中进 brief"是两件事，必须各管各的
  const expand = document.createElement('button')
  expand.type = 'button'
  expand.className = 'demo-expand'
  expand.dataset.expand = demo.tag
  expand.dataset.slot = slot
  expand.dataset.modal = demo.modal ? '1' : ''
  expand.setAttribute('aria-label', t(demo.modal ? 'demoOpen' : 'expand'))
  expand.setAttribute('aria-expanded', String(open))
  expand.textContent = demo.modal ? '▶' : '⤢'
  expand.addEventListener('click', (event) => {
    event.stopPropagation()
    event.preventDefault()
    toggleExpand(demo, slot)
  })
  const toggle = () => {
    const picked = !state.components.has(demo.tag)
    if (picked) state.components.add(demo.tag)
    else state.components.delete(demo.tag)
    // 同一个组件在「常用」和它自己的分类里各有一张卡，必须一起翻。
    // 只翻当前这张的话，界面会和 brief 互相说谎：点掉一张，另一张还亮着，
    // 用户以为没点掉，再点一次反而把 brief 里的组件加回来。
    for (const el of document.querySelectorAll(`.demo-card[data-tag="${CSS.escape(demo.tag)}"]`)) {
      el.classList.toggle('is-picked', picked)
    }
    saveDesign()
    renderBrief()
  }
  // 名字和按钮排在同一行：长 tag 自己换行，按钮永远在行尾。
  // 之前按钮是绝对定位在卡片右下角，"复选框 · m3e-checkbox" 这种一行放满的名字会直接压到字母上。
  const row = document.createElement('div')
  row.className = 'demo-name-row'
  row.append(name, expand)
  if (lead) card.append(lead)
  card.append(stage, row)
  if (meta && meta.hintZh) {
    const hint = document.createElement('p')
    hint.className = 'demo-hint'
    hint.textContent = state.lang === 'zh' ? meta.hintZh : meta.hintEn
    card.append(hint)
  }
  if (demo.manual) activateManualDemo(stage, demo.manual)
  // 展开态不只是"把空白放大"：把这段标记也放出来，看到的是"组件 + 它是怎么写的"
  setCardOpen(card, demo, open)
  card.addEventListener('click', toggle)
  // 只处理"焦点就在卡片本体上"的那次按键。卡里还有 ⤢ 按钮、输入框和组件自己的可聚焦元素：
  // 以前不判 target 就 preventDefault，结果 Tab 到 ⤢ 按 Enter 变成"选中卡片"而不是展开，
  // 在卡内输入框里打空格也会被吞掉（实测 "a b" 只剩 "ab"）。
  card.addEventListener('keydown', (event) => {
    if (event.target !== card) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    toggle()
  })
  return card
}

// 展开：普通组件在原地撑开（横跨整行），弹层类放进一个临时的固定舞台。
// 150px 小格子和整行大卡之间是 grid-column 的变化，CSS transition 管不到 —— 用 FLIP：
//   FIRST   渲染前量旧卡（视口坐标）
//   （改 state + renderStage，不碰渲染管线，还是全量重建）
//   LAST    量新卡
//   INVERT  把新卡 fixed 钉回旧 rect，占位块守住网格
//   PLAY    left/top/width/height 动画到新 rect，stage 高度同步长，detail 被裁出来
const FLIP_MS = 320

function motionEase() {
  // 主题把 spring 拆成了 --page-motion-ease（一条 linear(...) 弹簧），WAAPI 直接认
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--page-motion-ease').trim()
  return raw || 'cubic-bezier(.2, 0, 0, 1)'
}

// 动画开始前把旧卡瞬时滚进视口。滚动绝不能放进动画里：
// 卡片是 position: fixed（视口坐标），页面一滚它不会跟着走，收尾会甩一下。
function scrollCardIntoView(el) {
  const rect = el.getBoundingClientRect()
  const pad = 8
  const delta = rect.top < pad ? rect.top - pad
    : rect.bottom > innerHeight - pad ? rect.bottom - (innerHeight - pad)
      : 0
  if (delta) window.scrollBy({ top: delta, behavior: 'auto' })
}

// 把卡片钉回旧 rect。必须和 renderStage() 同一帧同步做完：
// 中间只要隔一帧，那一帧就会按"展开后的全尺寸"画出来 —— 观感是先撑大、再缩回去、再长起来。
function pinCard(card, opening, demo, first, last) {
  // 卡片 fixed 之后就不占网格了：先插一个同格同高的占位块，后面的卡才不会瞬间塌上来。
  // 占位块用的是「展开后」的网格位置，所以动画期间页面高度恒定，不会逐帧 reflow。
  const placeholder = document.createElement('div')
  placeholder.className = 'demo-flip-placeholder'
  placeholder.style.gridColumn = getComputedStyle(card).gridColumn
  placeholder.style.height = `${last.height}px`
  card.before(placeholder)

  // 收起时新卡没有代码块：临时补一个，让它跟着卡片一起缩回去，而不是先空一块再消失
  let leavingDetail = null
  if (!opening) {
    leavingDetail = document.createElement('div')
    leavingDetail.className = 'demo-detail is-flip-leaving'
    const code = document.createElement('code')
    code.className = 'demo-snippet'
    code.textContent = demo.html
    leavingDetail.appendChild(code)
    card.appendChild(leavingDetail)
  }

  card.classList.add('is-flipping')
  card.style.position = 'fixed'
  card.style.margin = '0'
  card.style.left = `${first.left}px`
  card.style.top = `${first.top}px`
  card.style.width = `${first.width}px`
  card.style.height = `${first.height}px`
  card.style.zIndex = '40'
  return { placeholder, leavingDetail }
}

function playCardFlip(card, pinned, opening, first, last, firstStageHeight, lastStageHeight) {
  const stage = card.querySelector('.demo-stage')
  const { placeholder, leavingDetail } = pinned
  const easing = motionEase()
  const box = card.animate([
    { left: `${first.left}px`, top: `${first.top}px`, width: `${first.width}px`, height: `${first.height}px` },
    { left: `${last.left}px`, top: `${last.top}px`, width: `${last.width}px`, height: `${last.height}px` },
  ], { duration: FLIP_MS, easing, fill: 'both' })
  // stage 高度单独走：卡片盒子被钉住时，里面的组件仍然是「居中长大」，不是从顶上被揭开
  const stageAnim = stage
    ? stage.animate([
      { height: `${firstStageHeight}px` },
      { height: `${lastStageHeight}px` },
    ], { duration: FLIP_MS, easing, fill: 'both' })
    : null
  const detailAnim = leavingDetail
    ? leavingDetail.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FLIP_MS, easing, fill: 'both' })
    : null

  document.documentElement.classList.add('demo-flipping')
  let settled = false
  const finish = () => {
    if (settled) return
    settled = true
    box.cancel()
    stageAnim?.cancel()
    detailAnim?.cancel()
    card.classList.remove('is-flipping')
    for (const prop of ['position', 'margin', 'left', 'top', 'width', 'height', 'zIndex']) card.style[prop] = ''
    placeholder.remove()
    leavingDetail?.remove()
    document.documentElement.classList.remove('demo-flipping')
    if (!card.isConnected || !opening) return
    // 动画结束后再滚：卡片已经在文档流里，滚动不会和 fixed 打架
    const rect = card.getBoundingClientRect()
    if (rect.top < 8 || rect.bottom > innerHeight - 8) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  box.addEventListener('finish', finish, { once: true })
  box.addEventListener('cancel', finish, { once: true })
}

// 兄弟卡联动：展开/收起会让整片网格重排，兄弟们的位置是瞬间跳过去的。
// 它们只是移位、尺寸不变，所以 translate 就够 —— 不用 scale，避免把里面的组件压扁。
// 同一帧里建动画，起手值就是旧位置，不会先闪一下新位置。
function animateSiblings(flippingCard, before, easing) {
  const running = []
  for (const el of document.querySelectorAll('.demo-card[data-slot]')) {
    if (el === flippingCard) continue
    const old = before.get(el.dataset.slot)
    if (!old) continue
    const now = el.getBoundingClientRect()
    const dx = old.left - now.left
    const dy = old.top - now.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
    running.push(el.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: 'translate(0px, 0px)' },
    ], { duration: FLIP_MS, easing, fill: 'backwards' }))
  }
  return running
}

// 手势类组件（m3e-*-gesture）自己不画任何东西：它继承自 HtmlFor，只监听 for 指向的元素，
// 然后 dispatch 一个名为 `gesture` 的 CustomEvent（detail 里带 type / phase）。
// 所以静态卡片里它们看不见 —— 必须给一个可见的盒子 + 一行读数，才谈得上"演示"。
function wireGestureReadout(stage) {
  const readout = stage.querySelector('.gesture-readout')
  const recognizer = [...stage.children].find((el) => /-gesture$/.test(el.tagName.toLowerCase()))
  if (!readout || !recognizer) return
  // 识别器是零尺寸元素，reviveZeroSized 会把整个节点重建掉（监听也跟着没了），
  // 所以这一步必须在重建之后调用，并且用标记防重复绑定。
  if (recognizer.dataset.gestureWired === '1') return
  recognizer.dataset.gestureWired = '1'
  const name = recognizer.tagName.toLowerCase().slice(4, -8)
  recognizer.addEventListener('gesture', (event) => {
    const detail = event.detail || {}
    // detail 的真实字段是 { gestureName, phase, inputId, clientX/Y, ... }，没有 type。
    // 不用计数器：一次 tap 会发 start + end 两个事件，显示 ×2 会让用户以为是"点了两次"。
    const who = detail.gestureName || name
    const phase = detail.phase || '?'
    readout.textContent = `${who} · ${phase}`
    readout.classList.add('is-live')
  })
}

// 只动这一张卡：切 is-open、插入/移除代码块、同步 aria。
// **不要**在这里调 renderStage() —— 那会把整片网格的卡片全部销毁重造，
// 每个自带循环动画的组件（进度环、骨架屏、加载指示）都会跟着从头再播一遍。
function setCardOpen(card, demo, open) {
  card.classList.toggle('is-open', open)
  const expand = card.querySelector('.demo-expand')
  if (expand) expand.setAttribute('aria-expanded', String(open))
  const existing = card.querySelector('.demo-detail')
  if (open && !demo.modal && !existing) {
    const detail = document.createElement('div')
    detail.className = 'demo-detail'
    const code = document.createElement('code')
    code.className = 'demo-snippet'
    code.textContent = demo.html
    detail.appendChild(code)
    card.appendChild(detail)
  }
  if (!open && existing) existing.remove()
}

// 展开：普通组件在原地撑开（横跨整行），弹层类放进一个临时的固定舞台
function toggleExpand(demo, slot) {
  if (demo.modal) {
    state.layer = state.layer === demo.tag ? null : demo.tag
    renderLayer()
    return
  }
  const opening = state.expanded !== slot
  // 同一时刻只允许一张卡展开。以前只对新卡 setCardOpen，不关上一张：
  // 连开两张会得到两行全宽大卡并存，而且「点另一张已展开的卡」因为 opening=false 变成空操作，
  // 看起来就是 ⤢ 按钮坏了。先原地收起上一张（不重建），再走后面的 FLIP。
  if (opening && state.expanded) {
    const prevSlot = state.expanded
    const prevCard = document.querySelector(`.demo-card[data-slot="${CSS.escape(prevSlot)}"]`)
    if (prevCard) {
      const prevDemo = DEMOS.find((d) => d.tag === prevSlot.slice(prevSlot.indexOf(':') + 1))
      if (prevDemo) setCardOpen(prevCard, prevDemo, false)
    }
  }
  const oldCard = document.querySelector(`.demo-card[data-slot="${CSS.escape(slot)}"]`)
  const oldStage = oldCard?.querySelector('.demo-stage')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // 视图入场那 180ms 里 #stageBody 带 transform（backwards，播完回到 none）。
  // 非 none 的 transform 会让 fixed 以 #stageBody 为包含块，FLIP 的视口坐标会整体偏移 —— 这一小段直接跳过。
  const stageTransformed = getComputedStyle(stageBody).transform !== 'none'
  const canFlip = Boolean(oldCard) && !reduced && !stageTransformed

  // 1) FIRST：先把旧卡瞬时归位，再量（滚动不能放进动画里）
  if (canFlip && opening) scrollCardIntoView(oldCard)
  const first = canFlip ? oldCard.getBoundingClientRect() : null
  const firstStageHeight = canFlip && oldStage ? oldStage.getBoundingClientRect().height : 0

  // 2) 兄弟卡的位置快照，必须在重建之前量 —— 重排之后旧位置就没了
  const siblings = canFlip ? new Map() : null
  if (siblings) {
    for (const el of document.querySelectorAll('.demo-card[data-slot]')) siblings.set(el.dataset.slot, el.getBoundingClientRect())
  }

  state.expanded = opening ? slot : null
  // 原地开合，不重建：renderStage() 会把所有卡片销毁重造，那些自带循环动画的组件
  // （进度环、骨架屏、加载指示）就会集体重播一遍。展开只该影响这一张卡。
  const card = oldCard
  if (!card) { renderStage(); return }
  setCardOpen(card, demo, opening)
  if (!first) {
    // 减少动态 / 入场动画期间：直接给出结果，滚动也走瞬时
    if (opening && !stageTransformed) card.scrollIntoView({ block: 'center', behavior: 'auto' })
    return
  }
  // FIRST 之后立刻量 LAST、并把卡片钉回旧 rect —— 全在同一帧同步做完。
  // 只要中间隔一帧，那一帧就会按全尺寸画出来（实测 t=2ms 时宽 785、紧接着又跳回 366）。
  const last = card.getBoundingClientRect()
  const stageEl = card.querySelector('.demo-stage')
  const lastStageHeight = stageEl ? stageEl.getBoundingClientRect().height : 0
  const pinned = pinCard(card, opening, demo, first, last)
  const easing = motionEase()
  playCardFlip(card, pinned, opening, first, last, firstStageHeight, lastStageHeight)
  if (siblings) animateSiblings(card, siblings, easing)
}

// 弹层演示：dialog / bottom-sheet / snackbar 这些自带 position: fixed 的组件，
// 塞进居中的小面板里会被它们自己的 fixed 定位甩到视口边缘（之前那块空白就是这么来的）。
// 所以这里不给"面板"，直接铺满视口，只留一个关闭按钮；组件按它自己的规则定位。
function renderLayer() {
  const shell = document.getElementById('shell')
  if (!shell) return
  let layer = document.getElementById('demoLayer')
  const demo = state.layer ? DEMOS.find((item) => item.tag === state.layer) : null
  if (!demo) { layer?.remove(); return }
  if (!layer) {
    layer = document.createElement('div')
    layer.id = 'demoLayer'
    layer.className = 'demo-layer'
    shell.appendChild(layer)
  }
  // 这几个组件用的是浏览器顶层（popover / dialog），任何容器都关不住它们，
  // 硬塞进浮窗只会得到一块空白 —— 那就别放浮窗，让它们按自己的规则出现在屏幕上。
  const TOP_LAYER = new Set(['m3e-snackbar', 'm3e-bottom-sheet', 'm3e-tooltip', 'm3e-rich-tooltip', 'm3e-floating-panel', 'm3e-menu'])
  // 这几个走 showModal()，整页变 inert：页内**任何**按钮都点不到（实测 elementFromPoint 返回的是组件自己，
  // 连点四次不关）。z-index / popover 提层都救不了 —— 模态层下 showPopover 直接抛错。
  // 摆一个点了没反应的按钮比不摆更糟，所以这几个换成把真正的关法写出来（Esc 实测有效）。
  const MODALISH = new Set(['m3e-dialog', 'm3e-dialog-trigger', 'm3e-dialog-action', 'm3e-search-view', 'm3e-bottom-sheet-action', 'm3e-bottom-sheet-trigger'])
  const bare = TOP_LAYER.has(demo.tag)
  layer.className = `demo-layer${bare ? ' is-bare' : ''}`
  const closeControl = MODALISH.has(demo.tag)
    ? `<span class="demo-layer-esc mono">${esc(t('escToClose'))}</span>`
    : `<button class="demo-layer-close" type="button" aria-label="${esc(t('close'))}">✕</button>`
  layer.innerHTML = bare
    ? `<button class="demo-layer-close" type="button" aria-label="${esc(t('close'))}">✕</button>
       <p class="demo-layer-caption mono">${esc(demo.tag)} · ${esc(demo.caption || t('topLayerNote'))}</p>
       <div class="demo-layer-stage"><div class="demo-layer-anchor">${demo.html}</div></div>`
    : `<div class="demo-layer-frame" role="dialog" aria-label="${esc(demo.tag)}">
      <div class="demo-layer-head">
        <span class="mono">${esc(demo.tag)}</span>
        ${closeControl}
      </div>
      <div class="demo-layer-stage"><div class="demo-layer-anchor">${demo.html}</div></div>
    </div>`
  layer.addEventListener('click', (event) => {
    if (event.target !== layer) return
    state.layer = null
    renderLayer()
  })
  layer.querySelector('.demo-layer-close')?.addEventListener('click', () => { state.layer = null; renderLayer() })
  const stage = layer.querySelector('.demo-layer-stage')
  reviveZeroSized(stage)
  // 这些组件不是"有 open 属性就显示"：snackbar / dialog / bottom-sheet 要走各自的显示流程，
  // 只挂属性会停在 visibility: hidden（之前那块空白面板就是这么来的）。
  requestAnimationFrame(() => {
    // 抽屉的入场是宿主自己的 transform 过渡（translateY(100%) → 0，300ms）。属性在第一次
    // 布局之前就为真，浏览器没有"变更前的样式"，过渡根本不会创建 —— 实测 46 帧 translateY
    // 恒为 0、getAnimations() 恒为 0，就是"啪一下直接显示出来"。所以它不进第一帧。
    const LATE = new Set(['m3e-bottom-sheet'])
    const late = new Set()
    // 锚点式浮层 show() 之后会自己 hide()（指针移开 / 点面板外），演示里要一直看得见。
    // 只在这一份实例上接管 hide()；关掉演示时整棵子树随浮层销毁，不需要还原。
    const PINNED = new Set(['m3e-tooltip', 'm3e-rich-tooltip', 'm3e-floating-panel'])
    // for 指向的锚点可能不在舞台里，先查舞台再退回文档，别让 getElementById 抓到别处的同名 id
    const anchorFor = (el) => {
      const id = el.getAttribute('for')
      return id ? stage.querySelector(`#${CSS.escape(id)}`) || document.getElementById(id) : null
    }
    for (const el of stage.querySelectorAll('*')) {
      if (!el.tagName.includes('-')) continue
      const tag = el.tagName.toLowerCase()
      if (LATE.has(tag)) { late.add(el); continue }
      // tip / 浮层这类是"挂到锚点上"的：有 show() 就调，不看 open 属性
      try {
        if (typeof el.show === 'function') {
          // m3e-floating-panel.show(trigger, anchor) 必须带 trigger：内部要写 trigger.ariaExpanded，
          // 不带就抛 TypeError —— 面板一直不出现、而且没有任何提示，就是这么来的。
          if (tag === 'm3e-floating-panel') {
            const anchor = anchorFor(el)
            if (anchor) el.show(anchor, anchor)
          } else {
            el.show()
          }
        }
      } catch { /* ignore */ }
      if (PINNED.has(tag) && typeof el.hide === 'function') el.hide = () => {}
      if (!el.hasAttribute('open')) continue
      try { if (el.open === false) el.open = true } catch { /* ignore */ }
    }
    // 第二帧（rAF 里再排一帧）：这时组件已经量过内容高度，抽屉是"整块上滑"。
    // 第一帧就 show() 会先按最小高度出现、再被顶高（实测 h=16 → 之后才变）。
    if (late.size) {
      requestAnimationFrame(() => {
        for (const el of late) {
          if (!el.isConnected) continue
          try { el.show() } catch { /* ignore */ }
        }
      })
    }
    // m3e-menu 是例外：open 属性不管用，show() 也不管用（实测仍是 display:none）。
    // 它只认 trigger 的点击——点完立刻 display:block 并进浏览器顶层。
    const trigger = stage.querySelector('m3e-menu-trigger')
    if (trigger) { try { trigger.click() } catch { /* 组件不支持就保持关闭 */ } }
    // 已知遗留：走 showModal() 的组件（dialog / search-view）会把整页变成 inert 的模态层，
    // 页内的 ✕ 点不到（elementFromPoint 返回的是组件自己），只有 Esc 和点层外有效。
    // 试过把 ✕ 提进顶层（popover + showPopover），但模态层让整棵子树 inert，showPopover 直接抛错 —— 见 AGENTS.md「已知未修」。
    // 还有些组件在别的条件下不出现（缺数据 / 需要锚点）。与其让用户对着变暗的屏幕发呆，
    // 不如直接说清楚是哪个组件没画出来。
    // 注意：不能用"宿主自己的盒子"来判断 —— dialog / snackbar 是 position: fixed，
    // 宿主的 rect 经常是 0×0，真正的内容在里面。复用同一个可见性检测。
    setTimeout(() => {
      if (!layer.isConnected) return
      if (hasVisiblePaint(stage)) return
      const hint = document.createElement('p')
      hint.className = 'demo-layer-hint'
      // 有些组件按 Material 规范就是贴着视口边缘的（snackbar 在底、bottom-sheet 在底），
      // 它们会进入浏览器顶层，浮窗关不住 —— 与其报"没画出来"，不如说清楚去哪看。
      const anchored = { 'm3e-snackbar': 'bottom', 'm3e-bottom-sheet': 'bottom' }[demo.tag]
      hint.textContent = anchored
        ? t('layerAnchored').replaceAll('{tag}', demo.tag).replaceAll('{where}', t(anchored))
        : t('layerNoRender').replaceAll('{tag}', demo.tag)
      stage.appendChild(hint)
    }, 400)
    // 有些组件比 400ms 更晚才画出来（dialog 要等 showModal 的入场、calendar 要等网格铺开）。
    // 一次性检查会给它们挂上"没画出来"的假警报，而且挂上就再没人摘 —— 这里复查一次，
    // 真画出来了就把提示撤掉。撤销是幂等的，不影响那些确实没画的。
    setTimeout(() => {
      if (!layer.isConnected) return
      if (!hasVisiblePaint(stage)) return
      layer.querySelector('.demo-layer-hint')?.remove()
    }, 1800)
  })
}

// 没做演示的组件分三类原因，写清楚比留一片空白好
// 返回稳定的 key 而不是文案：分组靠它做 Map 的键，文案在渲染时按当前语言取。
// 以前直接返回中文字面量，英文模式下这一列永远是中文。
const REASONS = {
  child: { zh: '子元素：必须嵌在父容器里才有意义', en: 'Child element: only meaningful inside its parent' },
  internal: { zh: '非视觉或内部实现：单独渲染看不到东西', en: 'Non-visual or internal: nothing paints on its own' },
  interactive: { zh: '需要交互或数据：静态展示没意义', en: 'Needs interaction or data: a static view shows nothing' },
  compose: { zh: '需要和其他组件组合：留到具体用例', en: 'Composes with other components: left for a concrete case' },
}
function reasonFor(tag) {
  if (/-item|-action|-trigger|-option|-segment|-header|-panel|-set|-group|-thumbnail|-thumb|-tab$|-step|-next$|-previous$|-reset$|-input$|-dial|-period-toggle|-toggle$/.test(tag)
    && !/^m3e-(list|nav-bar|nav-rail|tabs|expansion-panel|segmented-button|tree|menu)$/.test(tag)) return 'child'
  if (/gesture|focus-trap|focus-ring|ripple|state-layer|elevation|theme-icon|text-overflow|text-highlight|optgroup/.test(tag)) return 'internal'
  if (/calendar|datepicker|date-input|timepicker|month-view|year-view|multi-year-view|stepper|select|search|collapsible/.test(tag)) return 'interactive'
  return 'compose'
}
const reasonText = (key) => (REASONS[key] || REASONS.compose)[state.lang === 'zh' ? 'zh' : 'en']

// 搜索：tag 和中文名都匹配（ZH 里就是每个组件的中文名），否则中文永远搜不到
const demoMatches = (demo, query) => !query || demo.tag.includes(query) || (ZH[demo.tag] || '').includes(query)

function componentView() {
  const query = (state.query || '').trim().toLowerCase()
  // 分类开合读 state.openCats：否则 renderStage 一重建 <details>，刚点开的那类就自己收起了
  const isOpen = (id) => Boolean(query) || state.openCats.has(id)
  const cat = (id, title, hint, count) => `<details class="cat" data-cat-id="${id}"${isOpen(id) ? ' open' : ''}><summary>${title}<span class="hint-inline">${hint} · ${count}</span></summary><div class="demo-grid" data-cat="${id}"></div></details>`
  const commonCount = DEMOS.filter((demo) => demo.common && !demo.modal && demoMatches(demo, query)).length
  const common = commonCount
    ? cat('common', t('common'), state.lang === 'zh' ? '最常点开的那批' : 'the usual suspects', commonCount)
    : ''
  const sections = CATEGORIES.map((category) => {
    const list = DEMOS.filter((demo) => demo.category === category.id && !demo.modal && demoMatches(demo, query))
    if (list.length === 0) return ''
    const name = state.lang === 'zh' ? category.label : category.labelEn
    const hint = state.lang === 'zh' ? category.hint : category.hintEn
    return cat(category.id, name, hint, list.length)
  }).join('')
  const covered = new Set(DEMOS.map((demo) => demo.tag))
  const rest = manifest.components.filter((item) => !covered.has(item.tag))
  // 编目里有 4 个组件没有 demo（repeat / rotate / scale / sequence-gesture）——
  // 它们以前在搜索时被整块藏起来：搜 m3e-rotate-gesture 得到"没有匹配"，
  // 但清空搜索又能在「未做演示」里看到它。搜索时必须一起参与匹配。
  const restMatched = query
    ? rest.filter((item) => item.tag.includes(query) || (ZH[item.tag] || '').toLowerCase().includes(query))
    : rest
  const modals = DEMOS.filter((demo) => demo.modal && demoMatches(demo, query))
  const groups = new Map()
  for (const item of restMatched) {
    const reason = reasonFor(item.tag)
    if (!groups.has(reason)) groups.set(reason, [])
    groups.get(reason).push(item)
  }
  const restHtml = [...groups].map(([reason, items]) => `
    <div class="reason">
      <span class="reason-label">${esc(reasonText(reason))} · ${items.length}</span>
      <div class="names">${items.map((item) => `<span class="name" title="${esc(item.description)}">${esc(item.tag)}</span>`).join('')}</div>
    </div>`).join('')
  // 空态只在**真的什么都没匹配到**时出现。以前用的是 `sections || 空态`，而 sections 只算非弹层分类 ——
  // 搜 calendar 这种只有弹层卡片的词，会一边给出卡片一边说"没有匹配"。
  const hasAnyResult = Boolean(common) || Boolean(sections) || modals.length > 0 || restMatched.length > 0
  const restSummary = query
    ? (state.lang === 'zh' ? `匹配 ${restMatched.length} 个（未做演示）` : `${restMatched.length} matched (not demoed)`)
    : (state.lang === 'zh' ? `编目里还有 ${restMatched.length} 个 · 按原因分组` : `${restMatched.length} more · grouped by reason`)
  // 组件卡片跟「页面配色」走，不再套设计配色的主题：
// 这里展示的是"这个组件长什么样"，不是"你选的配色长什么样"——后者在配色页的预览窗口里看。
  return `${viewLead()}
    <div class="row"><input class="search" id="compSearch" placeholder="${t('search')}" value="${esc(state.query || '')}"></div>
    <p class="lead" style="margin:-4px 0 16px">${t('pickHint')}</p>
    <p class="lead" style="margin:-10px 0 16px;opacity:.5">${state.lang === 'zh' ? '部分卡片在当前浏览器里画不出底色（app-bar / divider / carousel 等），这是组件层的问题，点「自检」看完整清单。' : 'Some cards do not paint their surfaces in this browser; see the audit page for the full list.'}</p>
    ${common}
    ${sections}
    ${modals.length ? cat('modal', t('modal'), state.lang === 'zh' ? '点右下角的 ▶ 在浮层里演示' : 'hit ▶ to open them in a layer', modals.length) : ''}
    ${restMatched.length ? `<details class="cat"${query ? ' open' : ''}><summary>${t('undemoed')}<span class="hint-inline">${esc(restSummary)}</span></summary>${restHtml}</details>` : ''}
    ${hasAnyResult ? '' : `<p class="lead">${state.lang === 'zh' ? '没有匹配的组件。' : 'No matching components.'}</p>`}`
}

function paintCatalog() {
  const query = (state.query || '').trim().toLowerCase()
  const pick = (kind) => DEMOS.filter((demo) => {
    if (!demoMatches(demo, query)) return false
    if (kind === 'modal') return Boolean(demo.modal)
    if (demo.modal) return false
    return kind === 'common' ? demo.common : demo.category === kind
  })
  for (const grid of document.querySelectorAll('.demo-grid')) {
    const catId = grid.dataset.cat
    grid.replaceChildren(...pick(catId).map((demo) => buildDemoCard(demo, catId)))
  }
  // 记住用户手动开合的分类（toggle 不冒泡，只能逐个挂）
  for (const details of stageBody.querySelectorAll('details.cat[data-cat-id]')) {
    details.addEventListener('toggle', () => {
      // 搜索期间所有分类都被强制展开，那不是用户的选择 —— 记下来会让清空搜索后满屏都是展开的
      if (state.query) return
      const id = details.dataset.catId
      if (details.open) state.openCats.add(id)
      else state.openCats.delete(id)
    })
  }
  requestAnimationFrame(() => {
    for (const stage of document.querySelectorAll('.demo-stage')) {
      reviveZeroSized(stage)
      // 手势识别器是零尺寸元素，会被 reviveZeroSized 整个重建 —— 监听必须在重建之后挂
      wireGestureReadout(stage)
    }
    requestAnimationFrame(markEmptyStages)
    // 有些组件（m3e-slide 这类靠 slot 排版的）要再等一拍才完成布局，第一次量会把它们
    // 误标成"此环境不渲染"。补一次重测：真画出来了就把标记撤掉（markEmptyStages 自己会撤）。
    setTimeout(markEmptyStages, 420)
  })
}

// 这三个组件的 "show/hide" 是公开方法：静态卡片里它们永远不出现，
// 但可以手动触发一次 —— 这比标一句"需要交互"有用得多。
function activateManualDemo(root, kind) {
  const host = root.querySelector('.fx-host')
  if (!host) return
  const el = host.querySelector(`m3e-${kind}`)
  if (!el) return
  const play = () => {
    try {
      if (kind === 'ripple' && typeof el.show === 'function') {
        el.show(Math.round(host.clientWidth / 2), Math.round(host.clientHeight / 2), false)
        setTimeout(() => { try { el.hide() } catch { /* ignore */ } }, 900)
      } else if (kind === 'state-layer' && typeof el.show === 'function') {
        el.show('hover')
      } else if (kind === 'focus-ring' && typeof el.show === 'function') {
        el.show()
      }
    } catch { /* 组件不支持就保持静态 */ }
  }
  host.addEventListener('pointerdown', play)
  requestAnimationFrame(() => setTimeout(play, 80))
}

// 组件把内容画在 shadow DOM 里，浅层 querySelectorAll 一个子节点都看不到。
// 之前就是这么误判的：m3e-switch / m3e-fab / m3e-icon-button 明明画出来了，
// 却被挂上"此环境不渲染"。判断必须穿进 shadow 树，并且认 svg / canvas / 文本。
function hasVisiblePaint(root, depth = 0) {
  if (!root || depth > 6) return false
  for (const el of root.children || []) {
    const tag = el.tagName
    if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'SLOT') continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue
    const rect = el.getBoundingClientRect()
    // 只有"完全没有盒子"才跳过；0.5px 的发丝线也是画出来的（m3e-divider）
    if (cs.display !== 'contents' && rect.width === 0 && rect.height === 0) continue
    const bg = cs.backgroundColor
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return true
    // 骨架屏的底纹是渐变（background-image），只查 backgroundColor 会漏
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return true
    // 有些组件用 outline / box-shadow 画轮廓（chip 一类），没有背景色可查
    if (parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none') return true
    if (cs.boxShadow && cs.boxShadow !== 'none') return true
    if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') return true
    // 有些组件（m3e-skeleton、m3e-divider）是用伪元素画的，没有子节点可查
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo)
      if (!ps || !ps.content || ps.content === 'none') continue
      if (ps.backgroundColor && ps.backgroundColor !== 'rgba(0, 0, 0, 0)') return true
      if (ps.backgroundImage && ps.backgroundImage !== 'none') return true
    }
    // SVG 子元素的 tagName 是小写的（'svg' / 'path'），HTML 元素是大写 —— 统一抬成大写再比
    if (['SVG', 'PATH', 'IMG', 'CANVAS', 'CIRCLE', 'RECT', 'POLYGON', 'LINE', 'ELLIPSE'].includes(tag.toUpperCase())) return true
    if ([...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) return true
    if (el.shadowRoot && hasVisiblePaint(el.shadowRoot, depth + 1)) return true
    if (hasVisiblePaint(el, depth + 1)) return true
  }
  return false
}

// 卡片没画出东西时挂一个标记：是环境问题，不是目录坏了。
// 交互型组件（水波纹、状态层、焦点环…）静态就是空的，那是设计如此，标"需要交互"而不是"不渲染"。
function markEmptyStages() {
  for (const card of document.querySelectorAll('.demo-card')) {
    const stage = card.querySelector('.demo-stage')
    if (!stage) continue
    if (card.dataset.interaction === '1') {
      if (!card.querySelector('.demo-flag')) {
        const flag = document.createElement('span')
        flag.className = 'demo-flag is-info'
        flag.textContent = t('needsInteraction')
        card.appendChild(flag)
      }
      continue
    }
    const painted = hasVisiblePaint(stage)
    card.classList.toggle('is-empty', !painted)
    if (!painted && !card.querySelector('.demo-flag')) {
      const flag = document.createElement('span')
      flag.className = 'demo-flag'
      flag.textContent = t('notRendered')
      card.appendChild(flag)
    }
    if (painted) card.querySelector('.demo-flag')?.remove()
  }
}

// ---- 环境自检：这个浏览器到底能画出哪些组件 -------------------------------------------
// 先测一件关键事实：`:host([attr])` 选择器是否生效。它不生效的话，所有靠 variant/name
// 之类的属性换外观的组件（button/shape/fab…）都只会画出基础壳子。
function hostAttributeSelectorWorks() {
  try {
    const probe = document.createElement('div')
    probe.setAttribute('data-probe', '')
    const shadow = probe.attachShadow({ mode: 'open' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(':host([data-probe]) { color: rgb(1, 2, 3); }')
    shadow.adoptedStyleSheets = [sheet]
    document.body.appendChild(probe)
    const works = getComputedStyle(probe).color.replace(/\s/g, '') === 'rgb(1,2,3)'
    probe.remove()
    return works
  } catch { return null }
}

// 在 shadow 树里找"真正上色的那一层"：有底色或可见描边。找不到就是没着色。
function paintedSurface(root, depth = 0) {
  if (!root || depth > 3) return null
  const walk = (node, level) => {
    if (level > 4) return null
    for (const child of node.children || []) {
      if (child.tagName === 'STYLE' || child.tagName === 'SLOT') continue
      const cs = getComputedStyle(child)
      const bg = cs.backgroundColor
      const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent'
      // 描边不止 border 一种画法：M3 的 outlined 按钮和 chip 用 outline / box-shadow 画轮廓。
      // 只看 borderTopWidth 会把它们判成"未上色"——自检页 4/6 那两条假阴性就是它。
      const hasEdge = (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none')
        || (parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none')
        || Boolean(cs.boxShadow && cs.boxShadow !== 'none')
      if (hasBg || hasEdge) {
        const edgeColor = (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') ? cs.borderTopColor : cs.outlineColor
        return { bg: hasBg ? bg : 'transparent', border: hasEdge, borderColor: hasEdge ? edgeColor : null }
      }
      if (child.shadowRoot) {
        const deeper = paintedSurface(child.shadowRoot, depth + 1)
        if (deeper) return deeper
      }
      const nested = walk(child, level + 1)
      if (nested) return nested
    }
    return null
  }
  return walk(root, 0)
}

// 这些组件在默认/指定状态下本来就该有底色或描边；全都不上色，说明环境里的样式没生效。
const PAINT_PROBES = [
  { tag: 'm3e-button', attrs: { variant: 'filled' }, label: 'm3e-button · filled' },
  { tag: 'm3e-button', attrs: { variant: 'outlined' }, label: 'm3e-button · outlined' },
  { tag: 'm3e-fab', attrs: { variant: 'primary' }, label: 'm3e-fab · primary' },
  { tag: 'm3e-chip', attrs: {}, label: 'm3e-chip' },
  { tag: 'm3e-switch', attrs: { checked: '' }, label: 'm3e-switch · checked' },
  { tag: 'm3e-checkbox', attrs: { checked: '' }, label: 'm3e-checkbox · checked' },
]

const auditState = { running: false, results: null, paints: null, hostAttr: null, userAgent: '' }
// 测量阶段留下的是 @clear / @border / @nopaint 三个标记，翻译放在渲染时做 ——
// 否则切到英文，已经量完的那张表会整列停在中文（实测 116 格，只有重跑自检才会变）。
const paintLabel = (mark) => mark === '@clear' ? t('verdictClear')
  : mark === '@border' ? t('border')
    : mark === '@nopaint' ? t('noPaint')
      : mark
let bakeNote = null

async function runAudit() {
  if (auditState.running) return
  auditState.running = true
  auditState.hostAttr = hostAttributeSelectorWorks()
  auditState.userAgent = navigator.userAgent
  renderStage()

  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-9999px;top:0;width:420px'
  const wrap = document.createElement('div')
  wrap.style.cssText = 'width:420px'
  host.appendChild(wrap)
  document.body.appendChild(host)

  const entries = []
  for (const item of manifest.components) {
    try {
      const el = document.createElement(item.tag)
      el.textContent = '示例'
      wrap.appendChild(el)
      entries.push({ tag: item.tag, el, defined: Boolean(customElements.get(item.tag)) })
    } catch {
      entries.push({ tag: item.tag, el: null, defined: false })
    }
  }
  const paints = []
  for (const probe of PAINT_PROBES) {
    const el = document.createElement(probe.tag)
    for (const [key, value] of Object.entries(probe.attrs)) el.setAttribute(key, value)
    el.textContent = '示例'
    wrap.appendChild(el)
    paints.push({ ...probe, el })
  }

  // 一次性等布局稳定，再统一量。
  // 这里不能用 requestAnimationFrame 等：标签页在后台/无头模式下 rAF 根本不跑，自检会永远卡住。
  await new Promise((resolve) => setTimeout(resolve, 400))
  void wrap.offsetHeight

  const results = entries.map((entry) => {
    const el = entry.el
    if (!el) return { tag: entry.tag, defined: false, w: 0, h: 0, nodes: 0, paint: '—', verdict: 'fail' }
    const rect = el.getBoundingClientRect()
    const nodes = el.shadowRoot ? [...el.shadowRoot.children].filter((node) => node.tagName !== 'STYLE').length : 0
    const w = Math.round(rect.width)
    const h = Math.round(rect.height)
    const paint = el.shadowRoot ? paintedSurface(el.shadowRoot) : null
    let verdict = 'ok'
    if (!entry.defined) verdict = 'unloaded'
    else if (nodes === 0) verdict = 'blank'
    else if (w === 0 || h === 0) verdict = 'zero'
    else if (!paint) verdict = 'clear'
    // 存的是"标记"不是"文案"：测量在切换语言之前就跑完了，把 t() 的结果烘进来，
    // 切到英文后这一列会一直是中文（实测 116 格）。翻译放到渲染时做。
    return { tag: entry.tag, defined: entry.defined, w, h, nodes, paint: paint ? (paint.bg !== 'transparent' ? paint.bg : '@border') : '@clear', verdict }
  })

  auditState.paints = paints.map((probe) => {
    const rect = probe.el.getBoundingClientRect()
    const paint = probe.el.shadowRoot ? paintedSurface(probe.el.shadowRoot) : null
    return { label: probe.label, ok: Boolean(paint), detail: paint ? (paint.bg !== 'transparent' ? paint.bg : '@border') : '@nopaint', size: `${Math.round(rect.width)}×${Math.round(rect.height)}` }
  })

  host.remove()
  auditState.results = results
  auditState.running = false
  if (state.view === 'audit') renderStage()
}

function auditView() {
  const results = auditState.results
  const hostState = auditState.hostAttr === null ? t('unknown') : auditState.hostAttr ? t('yes') : t('no')
  const head = `<p class="lead">${esc(t('auditBrowser'))}<span class="mono">${esc(auditState.userAgent || navigator.userAgent)}</span><br>
    <code>:host([attr])</code> ${esc(t('auditSelector'))}<b>${esc(hostState)}</b></p>`
  if (!results) {
    return `${viewLead()}${head}
      <div class="demo"><div class="demo-strip">
        <span class="play-btn" role="button" tabindex="0" id="runAudit" data-act="audit">${esc(fmt('auditRunAll', { n: manifest.components.length }))}</span>
      </div></div>`
  }
  // 只统计"页面真的 import 过"的组件：没加载的不是环境问题，是没引入那个 bundle
  const loaded = results.filter((item) => item.defined)
  const counts = loaded.reduce((acc, item) => { acc[item.verdict] = (acc[item.verdict] || 0) + 1; return acc }, {})
  const summary = `${fmt('auditLoaded', { a: loaded.length, b: results.length })} · `
    + Object.entries(counts).map(([verdict, count]) => `${t(`verdict${verdict[0].toUpperCase()}${verdict.slice(1)}`)} ${count}`).join(' · ')
  const paints = auditState.paints || []
  const paintPassed = paints.filter((item) => item.ok).length
  const paintRows = paints.map((item) => `
    <tr class="${item.ok ? '' : 'bad'}">
      <td>${esc(item.label)}</td>
      <td class="mono">${esc(item.size)}</td>
      <td class="mono">${esc(paintLabel(item.detail))}</td>
      <td>${item.ok ? '✓' : '✗'}</td>
    </tr>`).join('')
  const rows = results.map((item) => `
    <tr class="${item.verdict === 'ok' || item.verdict === 'unloaded' ? '' : 'bad'}">
      <td class="mono">${esc(item.tag)}</td>
      <td>${item.defined ? '✓' : '—'}</td>
      <td class="mono">${item.w}×${item.h}</td>
      <td class="mono">${item.nodes}</td>
      <td class="mono">${esc(paintLabel(item.paint))}</td>
      <td>${esc(t(`verdict${item.verdict[0].toUpperCase()}${item.verdict.slice(1)}`))}</td>
    </tr>`).join('')
  return `${viewLead()}${head}
    <p class="lead">${esc(fmt('auditTotal', { n: results.length }))}${esc(summary)}</p>
    <p class="lead" style="margin-top:-8px">${esc(t('auditPaint'))} <b>${paintPassed}/${paints.length}</b> ${esc(t('auditPaintPass'))}${paintPassed < paints.length ? ` ${esc(t('auditPaintWarn'))}` : ''}</p>
    <div class="demo"><div class="demo-strip">
      <span class="play-btn" role="button" tabindex="0" id="runAudit" data-act="audit">${esc(t('auditRerun'))}</span>
    </div></div>
    <div class="table-wrap"><table class="audit">
      <thead><tr><th>${esc(t('thPaint'))}</th><th>${esc(t('thSize'))}</th><th>${esc(t('thActual'))}</th><th></th></tr></thead>
      <tbody>${paintRows}</tbody>
    </table></div>
    <div class="table-wrap"><table class="audit">
      <thead><tr><th>${esc(t('thComp'))}</th><th>${esc(t('thReg'))}</th><th>${esc(t('thSize'))}</th><th>${esc(t('thNodes'))}</th><th>${esc(t('thBg'))}</th><th>${esc(t('thVerdict'))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`
}

function renderStage() {
  stageBody.innerHTML = state.view === 'shape' ? shapeView()
    : state.view === 'color' ? colorView()
    : state.view === 'contrast' ? contrastView()
    : state.view === 'motion' ? motionView()
    : state.view === 'type' ? typeView()
    : state.view === 'tokens' ? tokensView()
    : state.view === 'audit' ? auditView()
    : componentView()
  if (state.view === 'component') paintCatalog()
  // 角色色的十六进制要等主题算完才有，排一帧再读
  if (state.view === 'color') requestAnimationFrame(paintColorPreview)
  // 组件令牌清单是 423KB 的构建产物，只在真的要搜时才拉
  if (state.view === 'tokens' && state.tokenQuery) hydrateTokenCatalog()
  // 进「自检」就直接量一遍：进来只看到一个按钮、还要再点一次，没道理
  if (state.view === 'audit' && !auditState.results && !auditState.running) void runAudit()
}
function renderBrief() {
  // 每次都现查节点：初次渲染时缓存的引用在某些时序下会指向还没稳定下来的节点
  const data = brief()
  const node = document.getElementById('briefBody')
  if (node) node.textContent = JSON.stringify(data, null, 2)
  renderBriefDoc(data)
  // 两档由 data-brief-mode 决定：JSON 看原样，注释看每一项是什么
  const doc = document.getElementById('briefDoc')
  if (node && doc) {
    const isDoc = state.briefMode === 'doc'
    node.hidden = isDoc
    doc.hidden = !isDoc
  }
  const modes = document.getElementById('briefModes')
  if (modes) {
    for (const seg of modes.querySelectorAll('m3e-button-segment')) {
      seg.toggleAttribute('checked', seg.getAttribute('value') === state.briefMode)
    }
  }
}

// 「注释」档排成一份带注解的 JSON：每个字段的值原样列出，说明紧跟在它下面。
// 顺序取 Object.keys(data)，与右上角 JSON 档逐行对应——读的人不需要在两张表之间找对应。
function renderBriefDoc(data) {
  const box = document.getElementById('briefDoc')
  if (!box) return
  const docs = new Map(briefFields(data).map((field) => [field.key, field]))
  const keys = Object.keys(data)
  box.innerHTML = keys.map((key, index) => {
    const doc = docs.get(key)
    const text = JSON.stringify({ [key]: data[key] }, null, 2)
      .split('\n')
      .slice(1, -1)
      .map((line) => line.replace(/^  /, ''))
      .join('\n')
    const [first, ...rest] = text.split('\n')
    const match = first.match(/^("(?:[^"\\]|\\.)*")(: )(.*)$/)
    const head = match
      ? `<span class="bl-key">${esc(match[1])}</span>${esc(match[2])}<span class="bl-val">${esc(match[3])}</span>`
      : esc(first)
    const body = [head, ...rest.map((line) => esc(line))].join('\n')
    const comma = index === keys.length - 1 ? '' : ','
    return `<div class="brief-line">
      <pre class="bl-code">${body}${comma}</pre>
      <p class="bl-doc">${esc(doc ? (state.lang === 'zh' ? doc.zh : doc.en) : '')}</p>
    </div>`
  }).join('')
}

// 参考落地：把选中的组件按"屏幕上该待的位置"排成一屏，而不是竖着列成清单。
// 组件本身用 demos.js 的真实 HTML 渲染；布局只用 CSS 网格，不引入任何文档模型——
// 这里是"看一眼约束的后果"，不是画布。
// ?refmode=desktop 便于截图与评审；否则默认手机
let refPlatform = new URLSearchParams(location.search).get('refmode') === 'desktop' ? 'desktop' : 'phone'
let refSwitchAnim = null

function renderReference() {
  const host = document.getElementById('refBody')
  if (!host) return
  const ref = referenceLayout(brief())
  const z = ref.zones
  const demoOf = (tag) => DEMOS.find((d) => d.tag === tag && d.html)
  const live = (tag, extra = '') => {
    const demo = demoOf(tag)
    if (!demo) return `<div class="ref-ph ${extra}">${esc(fmt('refNoDemo', { name: tag.replace(/^m3e-/, '') }))}</div>`
    if (demo.modal) return `<div class="ref-modal">${esc(fmt('refModal', { name: tag.replace(/^m3e-/, '') }))}</div>`
    return `<div class="ref-live ${extra}">${demo.html}</div>`
  }
  // 区域分工：顶栏 / 标签条 / 主内容 / 表单 / 进度 / 动作 / 浮层。
  // 主内容与表单在手机上竖排，在电脑上并成两栏——这就是平台切换真正改变的东西。
  const bar = z.bar.length ? z.bar.map((item) => live(item)).join('') : `<div class="ref-appbar"><span class="ref-dot"></span><strong>${esc(t('refLabel'))}</strong><span class="ref-dot"></span></div>`
  const tabs = z.tabs.map((t) => live(t, 'ref-tab-item')).join('')
  const content = [...z.block, ...z.icon].map((t) => live(t, 'ref-block-item')).join('')
  const form = [...z.input, ...z.control, ...z.progress].map((t) => live(t, 'ref-form-item')).join('')
  const actions = z.action.map((t) => live(t, 'ref-action-item')).join('')
  const overlay = z.overlay.map((t) => live(t)).join('')
  const shapes = ref.shapes.map((name) => `<span class="ref-shape">${shapeVisual(name, 24)}</span>`).join('')
  const moreShapes = ref.shapesRest > 0 ? `<span class="ref-more">+${ref.shapesRest}</span>` : ''
  const moreComps = ref.rest > 0 ? `<div class="ref-more">${esc(fmt('refMore', { n: ref.rest }))}</div>` : ''
  const hasContent = content || form || actions
  // 用户自己选了 m3e-fab 时，动作区里已经有一个真的 FAB，角落那个装饰块就多余了。
  const fabSelected = (brief().components || []).includes('m3e-fab')
  host.innerHTML = `
    <div class="ref-screen is-${refPlatform}">
      ${bar}
      ${tabs ? `<div class="ref-tabs">${tabs}</div>` : ''}
      ${shapes ? `<div class="ref-row ref-shapes">${shapes}${moreShapes}</div>` : ''}
      <div class="ref-grid">
        ${content ? `<div class="ref-cell main">${content}</div>` : ''}
        ${form ? `<div class="ref-cell side">${form}</div>` : ''}
      </div>
      ${actions ? `<div class="ref-actions">${actions}</div>` : ''}
      ${overlay}
      ${moreComps}
      ${hasContent ? '' : `<div class="ref-empty">${esc(t('refEmpty'))}</div>`}
      ${ref.fab && !fabSelected ? '<div class="ref-fab"></div>' : ''}
    </div>
    <p class="ref-caption">${esc(t('refShapes'))} ${ref.counts.shapes} · ${esc(t('refComponents'))} ${ref.counts.components}${ref.counts.truncated ? esc(t('refTruncated')) : ''} · ${esc(t('refColor'))} ${esc(brief().color)} / ${esc(brief().variant)} / ${esc(brief().scheme)}</p>
  `
  reviveZeroSized(host)
  wireGestureReadout(host)
  // 平台切换按钮的状态跟着重画走，避免两个按钮都"看起来选中"
  for (const btn of host.parentElement.querySelectorAll('[data-ref-mode]')) {
    btn.classList.toggle('on', btn.dataset.refMode === refPlatform)
  }
}
const refLayer = document.getElementById('refLayer')
const openReference = document.getElementById('openReference')
const closeReference = document.getElementById('closeReference')
// 入场/退场：hidden 是瞬时开关，直接切会"啪"地出现。先取消 hidden，下一帧再加 is-open，
// 浏览器才有一帧的初始状态可以过渡；关闭反过来，等过渡跑完再藏。
const openRefPanel = () => {
  if (!refLayer) return
  renderReference()
  refLayer.hidden = false
  requestAnimationFrame(() => refLayer.classList.add('is-open'))
}
const closeRefPanel = () => {
  if (!refLayer || refLayer.hidden) return
  refLayer.classList.remove('is-open')
  const hide = () => { refLayer.hidden = true; refLayer.removeEventListener('transitionend', hide) }
  refLayer.addEventListener('transitionend', hide, { once: true })
  setTimeout(hide, 260)   // 过渡被系统关掉时（reduced-motion）兜底
}
// 设备切换：只改画框宽度与列数，不重建 DOM——重建会把里面的 demo 组件重新入场，
// 也看不出"从手机窄屏展开到电脑宽屏"的连续性。宽度用 expressive 的 fast 弹簧做形变。
function syncRefModeButtons() {
  const host = document.getElementById('refBody')
  if (!host) return
  for (const btn of host.parentElement.querySelectorAll('[data-ref-mode]')) {
    btn.classList.toggle('on', btn.dataset.refMode === refPlatform)
  }
}
function switchRefPlatform(next) {
  const host = document.getElementById('refBody')
  const screen = host && host.querySelector('.ref-screen')
  if (!screen) { refPlatform = next; renderReference(); return }
  if (next === refPlatform) return
  const before = screen.getBoundingClientRect()
  refPlatform = next
  screen.classList.toggle('is-phone', next === 'phone')
  screen.classList.toggle('is-desktop', next === 'desktop')
  syncRefModeButtons()
  const after = screen.getBoundingClientRect()
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  // 固定用 expressive 的 fast-spatial：这是切换画框的动效参数，不跟 brief 的 spring 档走。
  const raw = (schemeSprings.expressive && schemeSprings.expressive['fast-spatial']) || springs['fast-spatial'] || ''
  const match = /^([\d.]+)ms\s+(.+)$/.exec(raw)
  const easing = match && CSS.supports('animation-timing-function', match[2]) ? match[2] : 'cubic-bezier(.2, 0, 0, 1)'
  const duration = match ? Math.round(Number(match[1])) : 350
  try {
    if (refSwitchAnim) refSwitchAnim.cancel()
    refSwitchAnim = screen.animate([
      { width: `${before.width}px`, height: `${before.height}px`, opacity: .68 },
      { width: `${after.width}px`, height: `${after.height}px`, opacity: 1 },
    ], { duration, easing, fill: 'none' })
    refSwitchAnim.finished.catch(() => {}).finally(() => { refSwitchAnim = null })
  } catch { refSwitchAnim = null }
}
document.addEventListener('click', (event) => {
  const btn = event.target.closest && event.target.closest('[data-ref-mode]')
  if (!btn) return
  switchRefPlatform(btn.dataset.refMode === 'desktop' ? 'desktop' : 'phone')
})
if (openReference) openReference.addEventListener('click', openRefPanel)
if (closeReference) closeReference.addEventListener('click', closeRefPanel)
if (refLayer) refLayer.addEventListener('click', (event) => { if (event.target === refLayer) closeRefPanel() })
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeRefPanel() })

// 舞台外壳跟着「页面配色」走，设计配色不再重刷整块舞台：
// 它只作用在各视图自己的预览窗口里（配色页的色板、组件页的组件预览）。
// 这样调种子色时，用户看到变化的是"预览"，不是"整页在变色"。
function applyPreviewTheme() {
  preview.setAttribute('color', state.page.color)
  preview.setAttribute('scheme', state.page.scheme)
  preview.setAttribute('variant', 'tonal-spot')
  preview.setAttribute('contrast', 'standard')
  preview.setAttribute('motion', state.motion)
  applyDesignTheme()
  void repaintWhenPaletteSettled()
}

// 设计配色的取样主题：对比度表与令牌页量的是「brief 里那套配色」，不是外壳配色。
// #preview 跟页面配色走（组件卡片展示组件本身的样子，不该被用户选的配色染一遍），
// 但 tokensView / contrastView 读的也是 #preview —— 结果就是
// 「换了种子色，brief 已经变红，令牌页和对比度表纹丝不动」。设计值必须另起一个不参与视觉的主题。
let designProbe = null
function ensureDesignProbe() {
  if (designProbe && designProbe.isConnected) return designProbe
  let wrap = document.getElementById('designProbeWrap')
  if (!wrap) {
    wrap = document.createElement('div')
    wrap.id = 'designProbeWrap'
    wrap.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden'
    document.body.appendChild(wrap)
  }
  designProbe = document.createElement('m3e-theme')
  designProbe.id = 'designProbe'
  wrap.appendChild(designProbe)
  return designProbe
}
function applyDesignTheme() {
  const el = ensureDesignProbe()
  el.setAttribute('color', state.color)
  el.setAttribute('scheme', state.scheme)
  el.setAttribute('variant', state.variant)
  el.setAttribute('contrast', state.contrast)
  el.setAttribute('motion', state.motion)
}

// m3e-theme 换配色同样不是同步的：setAttribute 之后它自己排一帧才写 token。
// 而对比度表 / 令牌页 / 配色页的色值都是**在渲染时**读 token 烘焙进 DOM 的，
// 所以首帧那一枪读到的是上一套 —— 用户第一眼看到一组会自己变掉的数
// （实测 on-surface/surface 15.41→15.29、primary/surface 12.71→11.32）。
// 这里等 token 连续两帧不变，再补一次重画。
let paletteSettleToken = 0
async function repaintWhenPaletteSettled() {
  const token = (paletteSettleToken += 1)
  let last = ''
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const now = getComputedStyle(designProbe || preview).getPropertyValue('--md-sys-color-primary').trim()
    if (now && now === last) break
    last = now
  }
  // 这期间又换了配色就别补画了：后一枪会负责，两枪会互相打架
  if (token !== paletteSettleToken) return
  if (state.view === 'contrast' || state.view === 'tokens') renderStage()
  else if (state.view === 'color') requestAnimationFrame(paintColorPreview)
}

/* ---------------- 页面外壳配色：不属于 brief，只决定 studio 自己长什么样 ---------------- */
const PAGE_KEY = 'm3e-studio:page'
// Page-shell font choices. The first stack is the M3E default: Roboto with the CJK fallbacks;
// the others reuse the same presets as the type page so the page and the preview do not invent two vocabularies.
const PAGE_FONTS = [
  { id: 'm3e', label: 'M3E 默认', labelEn: 'M3E default', stack: 'Roboto, "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif' },
  ...FONTS,
]
const pageIsDark = () => (state.page.scheme === 'auto'
  ? !window.matchMedia('(prefers-color-scheme: light)').matches
  : state.page.scheme !== 'light')

// 滚动条与「页面留白」用的是 html 的底色；换主题后必须跟着换，
// 否则浅色页在列表底部会露出一条深色带子。
// 同时把外壳要用的几个角色色抄成 --page-*：主题万一算不出来（token 是空串时
// var() 既不回退也不生效，整条声明直接作废），外壳还能停在上一套好颜色上。
function syncPageSurface() {
  const shell = document.getElementById('shell')
  if (!shell) return
  const cs = getComputedStyle(shell)
  const read = (name) => cs.getPropertyValue(`--md-sys-color-${name}`).trim()
  const surface = read('background') || read('surface')
  const onSurface = read('on-surface')
  const primary = read('primary')
  const onPrimary = read('on-primary')
  const primaryContainer = read('primary-container')
  const onPrimaryContainer = read('on-primary-container')
  const root = document.documentElement.style
  if (surface) root.setProperty('--page-surface', surface)
  if (onSurface) root.setProperty('--page-on-surface', onSurface)
  if (primary) root.setProperty('--page-primary', primary)
  if (onPrimary) root.setProperty('--page-on-primary', onPrimary)
  if (primaryContainer) root.setProperty('--page-primary-container', primaryContainer)
  if (onPrimaryContainer) root.setProperty('--page-on-primary-container', onPrimaryContainer)
  root.colorScheme = pageIsDark() ? 'dark' : 'light'
  // 把这次算出来的底色一起存下来。刷新那一刻模块还没加载、算不出颜色，预涂脚本只能靠它
  // 把首帧直接涂对；否则先吃到兜底的 #121016，等主题算完再跳成真底色，看起来就是闪一下。
  try {
    const saved = JSON.parse(localStorage.getItem(PAGE_KEY) || 'null') || {}
    // 首帧预涂需要的不只是 surface：把整组页面角色色一起存，刷新时才不会先闪回默认紫。
    if (surface || primary) {
      saved.color = state.page.color
      saved.scheme = state.page.scheme
      if (surface) saved.surface = surface
      if (primary) saved.primary = primary
      if (onSurface) saved.onSurface = onSurface
      if (onPrimary) saved.onPrimary = onPrimary
      if (primaryContainer) saved.primaryContainer = primaryContainer
      if (onPrimaryContainer) saved.onPrimaryContainer = onPrimaryContainer
      const fontStack = (PAGE_FONTS.find((font) => font.id === state.page.font) || PAGE_FONTS[0]).stack
      if (fontStack) saved.fontStack = fontStack
      saved.fontSize = state.page.fontSize
      localStorage.setItem(PAGE_KEY, JSON.stringify(saved))
    }
  } catch { /* 隐私模式写不了，忽略 */ }
}

function applyPageTheme() {
  const shell = document.getElementById('shell')
  if (!shell) return
  shell.setAttribute('color', state.page.color)
  shell.setAttribute('scheme', state.page.scheme)
  const pageFont = PAGE_FONTS.find((font) => font.id === state.page.font) || PAGE_FONTS[0]
  shell.style.fontFamily = pageFont.stack
  document.documentElement.style.setProperty('--page-font-size', `${state.page.fontSize}px`)
  // 舞台外壳跟页面配色同源，换配色时一起刷新
  applyPreviewTheme()
  try { localStorage.setItem(PAGE_KEY, JSON.stringify(state.page)) } catch { /* 隐私模式下写不了，忽略 */ }
  requestAnimationFrame(() => requestAnimationFrame(syncPageSurface))
  setTimeout(syncPageSurface, 180)
}

function renderPageThemeChrome() {
  const panel = document.getElementById('pageThemePanel')
  if (!panel) return
  const seedLabel = panel.querySelector('[data-label="seed"]')
  const schemeLabel = panel.querySelector('[data-label="scheme"]')
  const fontLabel = panel.querySelector('[data-label="font"]')
  const sizeLabel = panel.querySelector('[data-label="size"]')
  const note = panel.querySelector('.page-theme-note')
  const toggle = document.getElementById('pageThemeToggle')
  if (seedLabel) seedLabel.textContent = t('pageThemeSeed')
  if (schemeLabel) schemeLabel.textContent = t('pageThemeScheme')
  if (fontLabel) fontLabel.textContent = t('pageThemeFont')
  if (sizeLabel) sizeLabel.textContent = t('pageThemeSize')
  if (note) note.textContent = t('engineExpl')
  if (toggle) { toggle.setAttribute('aria-label', t('pageTheme')); toggle.title = t('pageTheme') }
  // 面板标题和三档明暗的文案以前写死在 index.html 里，切到英文会露出中文 —— 这里统一接管
  const title = panel.querySelector('.page-theme-title')
  if (title) title.textContent = t('pageTheme')
  const schemeKey = { dark: 'pageSchemeDark', light: 'pageSchemeLight', auto: 'pageSchemeAuto' }
  for (const pill of panel.querySelectorAll('[data-page-scheme]')) {
    pill.textContent = t(schemeKey[pill.dataset.pageScheme] || 'pageThemeScheme')
  }
  for (const swatch of panel.querySelectorAll('[data-page-color]')) {
    swatch.classList.toggle('on', swatch.dataset.pageColor.toLowerCase() === state.page.color.toLowerCase())
  }
  for (const pill of panel.querySelectorAll('[data-page-scheme]')) {
    pill.classList.toggle('on', pill.dataset.pageScheme === state.page.scheme)
  }
  const fontBox = document.getElementById('pageFontPills')
  if (fontBox) {
    fontBox.innerHTML = PAGE_FONTS.map((font) => `<button type="button" data-page-font="${font.id}" class="${state.page.font === font.id ? 'on' : ''}">${esc(state.lang === 'zh' ? font.label : font.labelEn)}</button>`).join('')
  }
  const custom = document.getElementById('pageCustomColor')
  if (custom) { custom.value = state.page.color; custom.setAttribute('aria-label', t('pageThemeSeed')) }
  const size = document.getElementById('pageFontSize')
  const sizeThumb = size && (size.thumb || size.querySelector('m3e-slider-thumb'))
  if (sizeThumb) sizeThumb.value = state.page.fontSize
  const sizeValue = document.getElementById('pageFontSizeValue')
  if (sizeValue) sizeValue.textContent = `${state.page.fontSize}px`
}

// 每条轨道都用主题自己的 token 做 transition：过冲、回弹都是真弹簧算出来的
function playMotion(only) {
  const spatial = springs[`${state.spring}-spatial`]
  const effects = springs[`${state.spring}-effects`]
  for (const el of document.querySelectorAll('.track-el')) {
    const id = el.dataset.el
    if (only && id !== only) continue
    const token = id === 'fade' || id === 'tint' ? effects : spatial
    if (!token) continue
    const stage = el.parentElement
    // 轨道块宽 24px、左边距 10px，末端也留 10px —— 平移行程按这个算，别让它顶到边框
    const travel = Math.max(40, (stage ? stage.clientWidth : 220) - 44)
    const prop = id === 'fade' ? 'opacity' : id === 'tint' ? 'background-color' : 'transform'
    el.style.transition = 'none'
    if (id === 'slide') el.style.transform = `translateX(${travel}px)`
    else if (id === 'scale') el.style.transform = 'scale(.35)'
    else if (id === 'rotate') el.style.transform = 'rotate(-60deg)'
    else if (id === 'stretch') el.style.transform = 'scaleX(.15)'
    else if (id === 'fade') el.style.opacity = '0'
    else if (id === 'tint') el.style.background = 'var(--md-sys-color-surface-container-highest)'
    void el.offsetWidth
    el.style.transition = `${prop} ${token}`
    requestAnimationFrame(() => {
      // 静止态一律回到原位：这样每行的终点都是同一个样子，
      // 截图或动画结束后不会有一行是空着的（平移是"飞进来"，过冲照样看得见）。
      if (id === 'slide') el.style.transform = 'translateX(0)'
      else if (id === 'scale') el.style.transform = 'scale(1)'
      else if (id === 'rotate') el.style.transform = 'rotate(60deg)'
      else if (id === 'stretch') el.style.transform = 'scaleX(1)'
      else if (id === 'fade') el.style.opacity = '1'
      else if (id === 'tint') el.style.background = 'var(--md-sys-color-primary)'
    })
  }
}

// 换 motion / 弹簧速度：先只翻 pill 的选中态，等主题把 token 真的换过来再整块重画。
// 这样用户点下去看到的第一帧就是新曲线，不会先闪一下旧的那条。
async function changeMotion(act, value) {
  const previous = springSig
  state[act] = value
  saveDesign()
  applyPreviewTheme()
  for (const pill of stageBody.querySelectorAll(`.pill[data-act="${act}"]`)) {
    pill.classList.toggle('on', pill.dataset.value === value)
  }
  renderBrief()
  await waitForSprings(previous)
  if (state.view === 'motion') renderStage()
}

// ---- 字体：只作用于预览块，绝不写 #shell --------------------------------
// 以前直接改 #shell 的 style，等于把整页（侧栏、组件目录、brief）一起换掉，
// 用户看到的是「改个字重全站跟着变」——那不是预览，是换皮。
function fontCss() {
  const preset = FONTS.find((item) => item.id === state.font.family) || FONTS[0]
  return [
    preset.stack ? `font-family:${preset.stack}` : '',
    `font-size:${state.font.size}px`,
    `font-weight:${state.font.weight}`,
    'line-height:1.7',
  ].filter(Boolean).join(';')
}
function applyFont() {
  const node = document.getElementById('typeSample')
  if (node) node.style.cssText = fontCss()
}

function typeView() {
  const pills = (items, act, active) => items.map((item) =>
    `<button class="pill ${active === item.id ? 'on' : ''}" data-act="${act}" data-value="${item.id}">${state.lang === 'zh' ? item.label : item.labelEn}</button>`).join('')
  const sizes = [14, 15, 16, 17].map((size) => ({ id: String(size), label: `${size}px`, labelEn: `${size}px` }))
  const weights = [400, 500, 600].map((weight) => ({ id: String(weight), label: `字重 ${weight}`, labelEn: `Weight ${weight}` }))
  return `${viewLead()}<div class="rows">
    <div class="row"><label>${esc(t('fontFamily'))}</label><div class="pills">${pills(FONTS, 'font-family', state.font.family)}</div></div>
    <div class="row"><label>${esc(t('baseSize'))}</label><div class="pills">${pills(sizes, 'font-size', String(state.font.size))}</div></div>
    <div class="row"><label>${esc(t('weight'))}</label><div class="pills">${pills(weights, 'font-weight', String(state.font.weight))}</div></div>
    <div class="row"><label>${esc(t('preview'))}</label>
      <div class="demo"><div id="typeSample" style="${esc(fontCss())}">
        The quick brown fox jumps over the lazy dog<br>敏捷的棕色狐狸跳过懒狗 0123456789
      </div></div>
      <p class="lead" style="margin:0">${esc(t('fontNote'))}</p>
    </div>
  </div>`
}

/* ---------------- 对比度：WCAG 体检 ---------------- */
// 颜色一律走"临时元素归一化"：主题吐出来的是 hex（实测 --md-sys-color-* 全是 #rrggbb），
// 但换 variant / scheme 后写法可能变。让浏览器自己解析成 rgb() 最稳，不手写解析器。
const colorProbe = document.createElement('span')
colorProbe.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px'
ensureDesignProbe().appendChild(colorProbe)

function rgbOf(varName) {
  colorProbe.style.color = `var(${varName})`
  const text = getComputedStyle(colorProbe).color
  const match = /rgba?\(([^)]+)\)/.exec(text)
  if (!match) return null
  const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number)
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) return null
  return parts.slice(0, 3)
}

// luminanceOf / contrastRatioOf 来自 lib/pure.js（WCAG sRGB 线性化，可单测）。

// 配对按"界面上真会同时出现的组合"挑，不按角色清单排。
// min 用 WCAG AA：正文 4.5、大字与图形 3.0。低于 3 的一律不合格。
const CONTRAST_PAIRS = [
  { fg: 'on-surface', bg: 'surface', zh: '正文 · 页面底色', en: 'Body on surface', min: 4.5 },
  { fg: 'on-surface-variant', bg: 'surface', zh: '次要正文 · 页面底色', en: 'Secondary text on surface', min: 4.5 },
  { fg: 'on-surface', bg: 'surface-container', zh: '卡片正文 · 容器底', en: 'Text on container', min: 4.5 },
  { fg: 'on-surface', bg: 'surface-container-high', zh: '弹层正文 · 高层容器', en: 'Text on high container', min: 4.5 },
  { fg: 'on-primary', bg: 'primary', zh: '主要按钮文字', en: 'Label on primary', min: 4.5 },
  { fg: 'on-secondary', bg: 'secondary', zh: '次要按钮文字', en: 'Label on secondary', min: 4.5 },
  { fg: 'on-tertiary', bg: 'tertiary', zh: '强调按钮文字', en: 'Label on tertiary', min: 4.5 },
  { fg: 'on-error', bg: 'error', zh: '错误按钮文字', en: 'Label on error', min: 4.5 },
  { fg: 'on-primary-container', bg: 'primary-container', zh: '高亮块文字', en: 'Text on primary container', min: 4.5 },
  { fg: 'on-secondary-container', bg: 'secondary-container', zh: '标签块文字', en: 'Text on secondary container', min: 4.5 },
  { fg: 'primary', bg: 'surface', zh: '链接文字 · 页面底色', en: 'Link on surface', min: 3 },
  { fg: 'outline', bg: 'surface', zh: '描边 / 分隔线', en: 'Outline on surface', min: 3 },
]

function contrastRow(pair) {
  const fg = rgbOf(`--md-sys-color-${pair.fg}`)
  const bg = rgbOf(`--md-sys-color-${pair.bg}`)
  if (!fg || !bg) return ''
  const ratio = contrastRatioOf(fg, bg)
  const verdict = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? t('verdictLarge') : t('contrastFailLabel')
  const pass = ratio >= pair.min
  return `<tr class="${pass ? '' : 'bad'}">
    <td><span class="ct-sample" style="color:var(--md-sys-color-${pair.fg});background:var(--md-sys-color-${pair.bg})">Aa</span></td>
    <td>${esc(state.lang === 'zh' ? pair.zh : pair.en)}<span class="mono ct-pair">${esc(pair.fg)} / ${esc(pair.bg)}</span></td>
    <td class="mono">${ratio.toFixed(2)}:1</td>
    <td class="${pass ? 'ct-ok' : 'ct-bad'}">${esc(pass ? verdict : `${verdict} · ${t('needsRatio')} ${pair.min}`)}</td>
  </tr>`
}

function contrastView() {
  const rows = CONTRAST_PAIRS.map(contrastRow).join('')
  const fails = CONTRAST_PAIRS.filter((pair) => {
    const fg = rgbOf(`--md-sys-color-${pair.fg}`)
    const bg = rgbOf(`--md-sys-color-${pair.bg}`)
    return Boolean(fg && bg) && contrastRatioOf(fg, bg) < pair.min
  }).length
  const note = fails
    ? `<p class="lead ct-warn">${fmt('contrastFail', { n: fails })}</p>`
    : `<p class="lead">${esc(t('contrastAllPass'))}</p>`
  return `${viewLead()}${note}
    <div class="table-wrap"><table class="audit contrast-table">
      <thead><tr><th>${esc(t('ctSample'))}</th><th>${esc(t('ctPair'))}</th><th>${esc(t('ctRatio'))}</th><th>${esc(t('ctVerdict'))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="lead" style="margin-top:12px;opacity:.5">${esc(t('contrastHint'))}</p>`
}

/* ---------------- 令牌 ---------------- */
const TOKEN_GROUPS = [
  ['color', '颜色', 'Color'],
  ['typescale', '字体', 'Type scale'],
  ['shape', '形状', 'Shape'],
  ['motion', '动效', 'Motion'],
  ['measurement', '间距', 'Measurement'],
  ['density', '密度', 'Density'],
  ['elevation', '投影', 'Elevation'],
  ['state', '状态', 'State'],
]
const SYS_PREFIX = '--md-sys-'

// 语义令牌由 m3e-theme 现场算出，不写死清单：枚举设计配色探针的计算样式。
// 不能读 #preview —— 那个跟页面外壳配色走，换种子色它纹丝不动，量出来的会是另一套。
function semanticTokens() {
  const cs = getComputedStyle(designProbe || preview)
  const groups = new Map()
  // CSSStyleDeclaration 是类数组、不是可迭代对象，必须按下标取
  for (let i = 0; i < cs.length; i += 1) {
    const name = cs[i]
    if (!name || !name.startsWith(SYS_PREFIX)) continue
    const group = name.slice(SYS_PREFIX.length).split('-')[0]
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(name)
  }
  return groups
}

let tokenCatalogRequest = null
function hydrateTokenCatalog() {
  if (state.tokenCatalog || tokenCatalogRequest) return
  tokenCatalogRequest = fetchJson('./tokens.json')
    .then((data) => { state.tokenCatalog = Array.isArray(data.tokens) ? data.tokens : [] })
    .catch(() => { state.tokenCatalog = [] })
    .then(() => {
      if (state.view !== 'tokens') return
      // renderStage() 会把输入框整个换掉，焦点跟着丢 —— 不还回去的话，
      // 第一次搜索只吃进第一个字符，后面的字母全打在 body 上（实测 c→a→r→d 只剩 "c"）。
      const wasFocused = document.activeElement === document.getElementById('tokenSearch')
      renderStage()
      if (!wasFocused) return
      const input = document.getElementById('tokenSearch')
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length) }
    })
}

function tokensView() {
  const query = (state.tokenQuery || '').trim().toLowerCase()
  const cs = getComputedStyle(designProbe || preview)
  const groups = semanticTokens()
  const total = [...groups.values()].reduce((sum, list) => sum + list.length, 0)
  const semanticHits = TOKEN_GROUPS.reduce((sum, [id]) => sum + (groups.get(id) || []).filter((name) => !query || name.toLowerCase().includes(query)).length, 0)

  const semantic = TOKEN_GROUPS.map(([id, zh, en]) => {
    const names = (groups.get(id) || []).filter((name) => !query || name.toLowerCase().includes(query)).sort()
    if (!names.length) return ''
    const rows = names.map((name) => {
      const value = cs.getPropertyValue(name).trim()
      const swatch = id === 'color' ? `<span class="tk-sw" style="--sw:var(${name})"></span>` : ''
      return `<button type="button" class="tk-row" data-act="copy-token" data-token="${esc(name)}">${swatch}<span class="tk-name mono">${esc(name.slice(SYS_PREFIX.length))}</span><span class="tk-value mono">${esc(value || '—')}</span></button>`
    }).join('')
    const label = state.lang === 'zh' ? zh : en
    return `<details class="cat tk-group"${id === 'color' || query ? ' open' : ''}><summary>${esc(label)}<span class="hint-inline">${names.length}</span></summary><div class="tk-body">${rows}</div></details>`
  }).join('')

  let componentBlock = ''
  if (query) {
    const catalog = state.tokenCatalog
    if (!catalog) {
      componentBlock = `<p class="lead">${esc(t('tokenLoading'))}</p>`
    } else {
      // 200 条是性能护栏，不是全部命中：必须说出来，否则用户会读成"库里只有 200 条"
      const allHits = catalog.filter((item) => item.name.toLowerCase().includes(query) || item.component.includes(query))
      const hits = allHits.slice(0, 200)
      const rows = hits.map((item) => `<button type="button" class="tk-row" data-act="copy-token" data-token="${esc(item.name)}"><span class="tk-name mono">${esc(item.name)}</span><span class="tk-value mono">${esc(item.component)} · ${esc(item.description)}</span></button>`).join('')
      const capNote = allHits.length > hits.length
        ? `<p class="lead" style="opacity:.65;font-size:11px;padding:8px 10px 2px">${state.lang === 'zh'
          ? `共 ${allHits.length} 条命中，只显示前 ${hits.length} 条 —— 把搜索词写具体一点。`
          : `${allHits.length} matches; showing the first ${hits.length} — narrow the query.`}</p>`
        : ''
      componentBlock = `<details class="cat tk-group" open><summary>${esc(t('tokenComponentGroup'))}<span class="hint-inline">${hits.length} / ${catalog.length}</span></summary><div class="tk-body">${rows || `<p class="lead">${esc(t('tokenNoMatch'))}</p>`}${capNote}</div></details>`
    }
  }

  return `${viewLead()}
    <div class="row"><input class="search" id="tokenSearch" placeholder="${esc(t('tokenSearch'))}" value="${esc(state.tokenQuery || '')}"></div>
    <p class="lead" style="margin:-4px 0 16px">${esc(t('tokenHint'))}</p>
    <details class="cat tk-group" open><summary>${esc(t('tokenSemanticGroup'))}<span class="hint-inline">${query ? `${semanticHits} / ${total}` : total}</span></summary><div class="tk-body tk-semantic">${semantic}</div></details>
    ${componentBlock}`
}

function applyTokenQuery(value, refocus) {
  state.tokenQuery = value
  hydrateTokenCatalog()
  renderStage()
  if (!refocus) return
  const input = document.getElementById('tokenSearch')
  if (input) { input.focus(); input.setSelectionRange(value.length, value.length) }
}

function renderChrome() {
  // 语言不只是页面文案：<html lang> 决定读屏用哪套音库，标签页标题和 aria-label 也在里面。
  // 以前这三处写死在 index.html，切到英文还是 zh-CN / 中文标题。
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
  document.title = state.lang === 'zh' ? 'M3E Studio · 挑一套设计语言' : 'M3E Studio · Pick a design language'
  const railEl = document.getElementById('rail')
  if (railEl) railEl.setAttribute('aria-label', state.lang === 'zh' ? '分类' : 'Categories')
  const langGroup = document.getElementById('langSwitch')
  if (langGroup) langGroup.setAttribute('aria-label', state.lang === 'zh' ? '语言' : 'Language')
  const subtitle = document.querySelector('.brand p')
  if (subtitle) subtitle.textContent = t('subtitle')
  const copy = document.getElementById('copyBrief')
  if (copy && !copy.dataset.busy) copy.textContent = t('copy')
  // 复制链接按钮同样要跟语言走；busy 时不覆盖，否则会把"已复制 (n 字符)"顶掉。
  const copyLinkBtn = document.getElementById('copyLink')
  if (copyLinkBtn && !copyLinkBtn.dataset.busy) copyLinkBtn.textContent = state.lang === 'zh' ? '复制链接' : 'Copy link'
  for (const button of document.querySelectorAll('#langSwitch button')) button.classList.toggle('on', button.dataset.lang === state.lang)
  const selected = document.querySelector('.brief h2')
  if (selected) selected.textContent = t('selected')
  const hint = document.querySelector('.brief .hint')
  if (hint) hint.textContent = t('briefHint')
  // 参考落地的静态文案（按钮、标题、说明、设备切换）也必须在切语言时更新，
  // 否则整页变英文、只有这块还是中文。
  const refLabel = document.getElementById('refOpenLabel')
  if (refLabel) refLabel.textContent = t('refOpen')
  // brief 视图的分段按钮也要跟语言走：JSON 两边都叫 JSON，注释在英文里叫 Notes。
  const briefModes = document.getElementById('briefModes')
  if (briefModes) {
    briefModes.setAttribute('aria-label', state.lang === 'zh' ? 'brief 视图' : 'Brief view')
    const docSeg = briefModes.querySelector('m3e-button-segment[value="doc"]')
    if (docSeg) docSeg.textContent = state.lang === 'zh' ? '注释' : 'Notes'
  }
  const refTitle = document.querySelector('.ref-head strong')
  if (refTitle) refTitle.textContent = t('refTitle')
  const refNote = document.querySelector('.ref-note')
  if (refNote) refNote.textContent = t('refNote')
  for (const btn of document.querySelectorAll('[data-ref-mode]')) {
    btn.textContent = btn.dataset.refMode === 'desktop' ? t('refDesktop') : t('refPhone')
  }
  const refLayerEl = document.getElementById('refLayer')
  if (refLayerEl) {
    refLayerEl.querySelector('.ref-panel')?.setAttribute('aria-label', t('refTitle'))
    // 面板开着时立刻重画，让里面的标签跟着换语言
    if (!refLayerEl.hidden) renderReference()
  }
  renderPageThemeChrome()
}

function renderAll() { applyFont(); applyPreviewTheme(); renderChrome(); renderRail(); renderStage(); renderLimits(); renderRejects(); renderBrief() }

// 刷新要停在同一页。用 replaceState 而不是 pushState：切视图是同一页里的局部变化，
// 塞进历史会让后退键变成"上一个视图"，那不是用户理解的后退。
function syncViewUrl(id) {
  try {
    const url = new URL(location.href)
    url.searchParams.set('view', id)
    history.replaceState(null, '', url)
  } catch { /* 没有 history 的场景（about:srcdoc 之类）忽略 */ }
}

rail.addEventListener('click', (event) => {
  const button = event.target.closest('[data-act="view"]')
  if (!button) return
  state.view = button.dataset.view
  syncViewUrl(state.view)
  renderRail(); renderStage()
  // 只给内容区一个 180ms 的入场，不再用 View Transition（整页快照会让布局抖一下、还要等 500ms）
  stageBody.classList.remove('is-entering')
  void stageBody.offsetWidth
  stageBody.classList.add('is-entering')
})

stageBody.addEventListener('click', (event) => {
  const target = event.target.closest('[data-act]')
  if (!target) return
  const act = target.dataset.act
  if (act === 'copy-token') {
    const name = target.dataset.token || ''
    if (!name) return
    // 点一行就把变量名复制走；顺手把右侧那格闪成"已复制"，不弹窗打断
    const slot = target.querySelector('.tk-value')
    const restore = slot ? slot.textContent : null
    navigator.clipboard?.writeText(name).then(() => {
      if (!slot) return
      slot.textContent = t('tokenCopied')
      setTimeout(() => { if (slot.isConnected && restore !== null) slot.textContent = restore }, 1200)
    }).catch(() => { /* 剪贴板被拒就用不了，静默跳过 */ })
    return
  }
  if (act === 'audit') { runAudit(); return }
  if (act === 'bake') {
    bakeNote = { key: 'baking' }
    renderStage()
    fetch('/bake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(shapeClips)) })
      .then((response) => response.json())
      .then((result) => {
        bakeNote = result.ok
          ? { key: 'baked', vars: { n: result.count } }
          : { key: 'bakeFail', vars: { e: result.error || t('unknown') } }
        renderStage()
      })
      .catch((error) => {
        bakeNote = { key: 'bakeFail', vars: { e: String(error && error.message ? error.message : error) } }
        renderStage()
      })
    return
  }
  if (act === 'shape') {
    const name = target.dataset.name
    if (state.shapes.has(name)) state.shapes.delete(name); else state.shapes.add(name)
    target.classList.toggle('on', state.shapes.has(name))
    saveDesign()
    renderBrief()
  } else if (act === 'color') {
    state.color = target.dataset.hex
    saveDesign()
    applyPreviewTheme(); renderStage(); renderBrief()
  } else if (act === 'font-family') {
    state.font.family = target.dataset.value
    saveDesign()
    applyFont(); renderStage(); renderBrief()
  } else if (act === 'font-size' || act === 'font-weight') {
    state.font[act === 'font-size' ? 'size' : 'weight'] = Number(target.dataset.value)
    saveDesign()
    applyFont(); renderStage(); renderBrief()
  } else if (act === 'variant' || act === 'contrast' || act === 'scheme') {
    state[act] = target.dataset.value
    saveDesign()
    applyPreviewTheme(); renderStage(); renderBrief()
  } else if (act === 'palette-save') {
    const next = currentPalette()
    const known = state.palettes.some((item) => paletteKey(item) === paletteKey(next))
    if (!known && state.palettes.length < PALETTE_CAP) {
      state.palettes.push({ ...next, pick: true }); savePalettes(); renderStage(); renderBrief()
    }
  } else if (act === 'palette-pick') {
    const item = state.palettes[Number(target.dataset.i)]
    if (item) { item.pick = !item.pick; savePalettes(); renderStage(); renderBrief() }
  } else if (act === 'palette-use') {
    const picked = state.palettes[Number(target.dataset.i)]
    if (picked) {
      state.color = picked.color; state.variant = picked.variant
      state.contrast = picked.contrast; state.scheme = picked.scheme
      saveDesign()
      applyPreviewTheme(); renderStage(); renderBrief()
    }
  } else if (act === 'palette-del') {
    const at = Number(target.dataset.i)
    if (Number.isInteger(at) && at >= 0 && at < state.palettes.length) {
      state.palettes.splice(at, 1); savePalettes(); renderStage()
    }
  } else if (act === 'motion' || act === 'spring') {
    void changeMotion(act, target.dataset.value)
  } else if (act === 'play') {
    playMotion()
  } else if (act === 'play-track') {
    playMotion(target.dataset.track)
  }
})

stageBody.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const target = event.target.closest('[data-act]')
  if (!target || target.tagName === 'BUTTON') return
  event.preventDefault()
  target.click()
})

stageBody.addEventListener('change', (event) => {
  const target = event.target
  if (!target || target.dataset.act !== 'component') return
  const id = target.dataset.id
  if (target.checked) state.components.add(id); else state.components.delete(id)
  saveDesign()
  renderBrief()
  renderBrief()
})

// 中文输入法：拼音还在组合阶段就重渲染，会把正在组合的输入框整个换掉，
// 结果就是"中文打不进去"。组合期间先不重渲染，等 compositionend 再过滤。
stageBody.addEventListener('compositionstart', () => { state.composing = true })
stageBody.addEventListener('compositionend', (event) => {
  state.composing = false
  // 必须 refocus：compositionend 之后不会再有 input 事件，而 applyTokenQuery 会重建整块舞台。
  // 传 false 的话，中文一上屏焦点就掉到 body，下一个字母打不进去。
  if (event.target.id === 'tokenSearch') { applyTokenQuery(event.target.value, true); return }
  if (event.target.id !== 'compSearch') return
  applyQuery(event.target.value, true)
})

function applyQuery(value, refocus) {
  state.query = value
  renderStage()
  if (!refocus) return
  const input = document.getElementById('compSearch')
  if (input) { input.focus(); input.setSelectionRange(state.query.length, state.query.length) }
}

stageBody.addEventListener('input', (event) => {
  if (event.target.id === 'tokenSearch') {
    if (state.composing) return
    applyTokenQuery(event.target.value, true)
    return
  }
  if (event.target.id === 'compSearch') {
    if (state.composing) return
    applyQuery(event.target.value, true)
    return
  }
  if (event.target.id !== 'customColor') return
  state.color = event.target.value
  // 不整块重渲染：否则原生取色器会被销毁、拖动就断了。只改色板的属性。
  const board = document.getElementById('colorPreview')
  if (board) board.setAttribute('color', state.color)
  // 但种子色的高亮必须单独同步：自定义色通常不等于任何预设，这时应该一个都不亮。
  // 不同步的话，界面停在旧的那个种子上，和 brief 里的值互相矛盾，用户没法确认自己选了什么。
  for (const swatch of document.querySelectorAll('#stageBody .sw[data-hex]')) {
    swatch.classList.toggle('on', swatch.dataset.hex.toLowerCase() === state.color.toLowerCase())
  }
  requestAnimationFrame(paintColorPreview)
  renderBrief()
})

// 数量预算的输入框。只重画 brief，不重画输入框本身 —— 每敲一个字符就重建 DOM，
// 光标会跳、连续输入会丢字（和输入法组合期不重渲染是同一条理由）。
const limitsBox = document.getElementById('briefLimits')
if (limitsBox) {
  limitsBox.addEventListener('input', (event) => {
    const field = event.target.closest('[data-limit]')
    if (!field) return
    const value = Math.max(0, Math.min(999, Math.trunc(Number(field.value) || 0)))
    if (state.limits[field.dataset.limit] === value) return
    state.limits[field.dataset.limit] = value
    saveLimits()
    renderBrief()
  })
  // 失焦时把越界的值写回真实的状态值，免得框里留着一个 brief 里并不存在的数字
  limitsBox.addEventListener('change', (event) => {
    const field = event.target.closest('[data-limit]')
    if (field) field.value = state.limits[field.dataset.limit] || 0
  })
}

// 否决开关：切换后只重画这一排 + brief，不动舞台（否决不影响当前预览的样子，
// 它约束的是"模型实现时不许做什么"，不是"现在给我改掉"）。
const rejectsBox = document.getElementById('briefRejects')
if (rejectsBox) {
  // m3e-filter-chip-set 在选中变化后派发 change；多选时 value 是数组。
  rejectsBox.addEventListener('change', () => {
    const raw = rejectsBox.value
    const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw]
    state.rejects = new Set(values.filter((id) => VETO_IDS.includes(id)))
    saveRejects()
    renderBrief()
  })
}

// brief 视图切换：JSON ↔ 注释。只换展示，不改数据；切档用 expressive fast 的淡出/淡入。
let briefSwitching = false
function switchBriefMode(next) {
  const mode = next === 'doc' ? 'doc' : 'json'
  if (mode === state.briefMode || briefSwitching) return
  const node = document.getElementById('briefBody')
  const doc = document.getElementById('briefDoc')
  const oldEl = state.briefMode === 'doc' ? doc : node
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const commit = () => {
    state.briefMode = mode
    renderBrief()
    const newEl = mode === 'doc' ? doc : node
    if (newEl) {
      const spring = springFromRaw((schemeSprings.expressive && schemeSprings.expressive['fast-spatial']) || springs['fast-spatial'] || '')
      try {
        newEl.animate([
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: spring.duration, easing: spring.easing, fill: 'none' })
      } catch { /* 动画失败就保留静态切换 */ }
    }
    briefSwitching = false
  }
  if (reduced || !oldEl || oldEl.hidden) { commit(); return }
  briefSwitching = true
  const out = oldEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, easing: 'ease', fill: 'forwards' })
  out.finished.catch(() => {}).then(() => { out.cancel(); commit() })
}
const briefModes = document.getElementById('briefModes')
if (briefModes) {
  briefModes.addEventListener('change', () => switchBriefMode(briefModes.value))
}

// 「复制链接」：把 brief 压进 #docz=，任何人打开这个地址都会还原成同一份选择。
// 超过 BRIEF_LINK_MAX 不生成——提示存文件，而不是给一条会被聊天窗口截断的 URL。
const copyLink = document.getElementById('copyLink')
if (copyLink) copyLink.addEventListener('click', async (event) => {
  const button = event.currentTarget
  button.dataset.busy = '1'
  try {
    const encoded = await encodeBriefParam(brief())
    if (!encoded.ok) {
      button.textContent = state.lang === 'zh' ? '太大，请存文件' : 'Too large — save a file'
    } else {
      const url = `${location.origin}${location.pathname}#${BRIEF_HASH_PARAM}=${encoded.param}`
      await navigator.clipboard.writeText(url)
      button.textContent = state.lang === 'zh' ? `已复制 (${encoded.length} 字符)` : `Copied (${encoded.length} chars)`
      history.replaceState(null, '', `#${BRIEF_HASH_PARAM}=${encoded.param}`)
    }
  } catch (error) {
    button.textContent = state.lang === 'zh' ? '复制失败' : 'Copy failed'
    console.warn('[m3e-studio] copy link failed:', error && error.message ? error.message : error)
  }
  setTimeout(() => { delete button.dataset.busy; button.textContent = state.lang === 'zh' ? '复制链接' : 'Copy link' }, 2000)
})

document.getElementById('copyBrief').addEventListener('click', async (event) => {
  const button = event.currentTarget
  button.dataset.busy = '1'
  try {
    await navigator.clipboard.writeText(JSON.stringify(brief(), null, 2))
    button.textContent = t('copied')
  } catch { button.textContent = t('copyFailed') }
  setTimeout(() => { delete button.dataset.busy; button.textContent = t('copy') }, 1600)
})

/* ---------------- 右下角：页面配色 ---------------- */
const pageThemeToggle = document.getElementById('pageThemeToggle')
const pageThemePanel = document.getElementById('pageThemePanel')
// 设置小面板的出场/退场：expressive 的 fast-spatial 弹簧，从右下角按钮方向长出来/缩回去。
// hidden 不能直接拨——先播完动画再摘，否则退场永远是一帧消失。
let pageThemePhase = 'closed'
let pageThemeAnim = null
const pageThemeReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const pageThemeSpring = () => springFromRaw(
  (schemeSprings.expressive && schemeSprings.expressive['fast-spatial']) || springs['fast-spatial'] || ''
)
const pageThemeNow = () => {
  const cs = getComputedStyle(pageThemePanel)
  return {
    opacity: cs.opacity,
    transform: cs.transform === 'none' ? 'translateY(0) scale(1)' : cs.transform,
  }
}
const cancelPageThemeAnim = () => {
  if (!pageThemeAnim) return
  try { pageThemeAnim.cancel() } catch { /* 已经结束 */ }
  pageThemeAnim = null
}
const openPageThemePanel = () => {
  if (pageThemePhase === 'open') return
  const reopening = !pageThemePanel.hidden
  const from = reopening ? pageThemeNow() : { opacity: 0, transform: 'translateY(10px) scale(.9)' }
  cancelPageThemeAnim()
  pageThemePanel.hidden = false
  pageThemePhase = 'open'
  if (pageThemeReduced() || typeof pageThemePanel.animate !== 'function') return
  const spring = pageThemeSpring()
  try {
    pageThemeAnim = pageThemePanel.animate([
      from,
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: spring.duration, easing: spring.easing, fill: 'none' })
    pageThemeAnim.finished.catch(() => {}).finally(() => { pageThemeAnim = null })
  } catch { pageThemeAnim = null }
}
const closePageThemePanel = () => {
  if (pageThemePanel.hidden) { pageThemePhase = 'closed'; return }
  const from = pageThemeNow()
  cancelPageThemeAnim()
  pageThemePhase = 'closing'
  if (pageThemeReduced() || typeof pageThemePanel.animate !== 'function') {
    pageThemePanel.hidden = true
    pageThemePhase = 'closed'
    return
  }
  const spring = pageThemeSpring()
  try {
    const anim = pageThemePanel.animate([
      from,
      { opacity: 0, transform: 'translateY(8px) scale(.94)' },
    ], { duration: spring.duration, easing: spring.easing, fill: 'forwards' })
    pageThemeAnim = anim
    anim.finished.catch(() => {}).then(() => {
      if (pageThemeAnim !== anim) return
      pageThemePanel.hidden = true
      pageThemePhase = 'closed'
      try { anim.cancel() } catch { /* 已经结束 */ }
      pageThemeAnim = null
    })
  } catch {
    pageThemeAnim = null
    pageThemePanel.hidden = true
    pageThemePhase = 'closed'
  }
}
if (pageThemeToggle && pageThemePanel) {
  pageThemeToggle.addEventListener('click', (event) => {
    event.stopPropagation()
    if (pageThemePhase === 'open') closePageThemePanel()
    else openPageThemePanel()
  })
  pageThemePanel.addEventListener('click', (event) => {
    const target = event.target.closest('[data-page-color],[data-page-scheme],[data-page-font]')
    if (!target) return
    if (target.dataset.pageColor) state.page.color = target.dataset.pageColor
    if (target.dataset.pageScheme) state.page.scheme = target.dataset.pageScheme
    if (target.dataset.pageFont) state.page.font = target.dataset.pageFont
    applyPageTheme()
    renderPageThemeChrome()
  })
  pageThemePanel.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const target = event.target.closest('[data-page-color],[data-page-scheme],[data-page-font]')
    if (!target) return
    event.preventDefault()
    target.click()
  })
  document.addEventListener('click', (event) => {
    if (pageThemePanel.hidden) return
    if (pageThemePanel.contains(event.target) || pageThemeToggle.contains(event.target)) return
    closePageThemePanel()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    closePageThemePanel()
    if (state.layer) { state.layer = null; renderLayer() }
    else if (state.expanded) { state.expanded = null; renderStage() }
  })
}
const pageCustomColor = document.getElementById('pageCustomColor')
if (pageCustomColor) {
  pageCustomColor.addEventListener('input', (event) => {
    state.page.color = event.target.value
    applyPageTheme()
    renderPageThemeChrome()
  })
}
const pageFontSize = document.getElementById('pageFontSize')
if (pageFontSize) {
  pageFontSize.addEventListener('input', (event) => {
    const thumb = event.target.closest('m3e-slider-thumb') || pageFontSize.thumb || pageFontSize.querySelector('m3e-slider-thumb')
    const value = Number(thumb && thumb.value)
    state.page.fontSize = Math.min(18, Math.max(12, Math.round(value || 14)))
    applyPageTheme()
    renderPageThemeChrome()
  })
}

// 语言切换：M3E 的 fade through（淡出 → 换 → 淡入）。
// 之前试过圆形揭示和容器变换，都太重：圆形在 700ms 里看不出来，整屏面板会盖住页面。
// fade through 是 Material 里"同级内容切换"的标准做法——旧内容先退，新内容再进，
// 中间不留任何覆盖层，所以不可能出现"整页被一块颜色盖住"。
// 曲线读主题的 spring token，和组件自身动效同一套物理。
let langSwitching = false

// 主题把 spring 暴露成 "500ms linear(0, 0.0012 0.5%, …)"，拆成 WAAPI 的 duration + easing。
// WAAPI 对 easing 字符串挑剔：不合法会直接抛错，所以先问 CSS.supports，再决定用哪个。
const springFromRaw = (raw) => {
  const match = /^([\d.]+)ms\s+(.+)$/.exec(String(raw || '').trim())
  const easing = match ? match[2] : ''
  const safe = easing && (typeof CSS === 'undefined' || CSS.supports('animation-timing-function', easing))
    ? easing
    : 'cubic-bezier(.2, 0, 0, 1)'
  return { duration: match ? Math.round(Number(match[1])) : 420, easing: safe }
}
const m3eSpring = (key = 'default-spatial') => springFromRaw(springs[key] || '')

const swapLanguage = (lang, _originEl) => {
  if (state.lang === lang || langSwitching) return
  const apply = () => {
    state.lang = lang
    renderAll()
    if (state.view === 'component') paintCatalog()
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const targets = [document.querySelector('.bar'), document.querySelector('main.shell')].filter(Boolean)
  if (reduced || targets.length === 0 || typeof targets[0].animate !== 'function') { apply(); return }

  const spring = m3eSpring('default-spatial')
  langSwitching = true
  document.documentElement.dataset.langFx = 'fade'
  let anims = []
  try {
    const out = targets.map((el) => el.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: 140, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' },
    ))
    anims = out
    Promise.all(out.map((a) => a.finished.catch(() => {}))).then(() => {
      apply()
      const back = targets.map((el) => el.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: spring.duration, easing: spring.easing, fill: 'forwards' },
      ))
      anims = anims.concat(back)
      return Promise.all(back.map((a) => a.finished.catch(() => {})))
    }).catch(() => { apply() }).finally(() => {
      // 收尾必须无条件执行：动画失败也把 fill 撤掉，绝不留一层"看不见但还在"的覆盖。
      for (const a of anims) { try { a.cancel() } catch { /* gone */ } }
      targets.forEach((el) => { el.style.opacity = '' })
      langSwitching = false
      delete document.documentElement.dataset.langFx
    })
  } catch {
    for (const a of anims) { try { a.cancel() } catch { /* gone */ } }
    targets.forEach((el) => { el.style.opacity = '' })
    langSwitching = false
    delete document.documentElement.dataset.langFx
    apply()
  }
}

for (const button of document.querySelectorAll('#langSwitch button')) {
  button.addEventListener('click', (event) => swapLanguage(button.dataset.lang, event.currentTarget))
}

// 启动：先恢复上次的页面配色，再渲染第一屏
try {
  const saved = JSON.parse(localStorage.getItem(PAGE_KEY) || 'null')
  if (saved && typeof saved === 'object') {
    state.page = {
      color: typeof saved.color === 'string' ? saved.color : state.page.color,
      scheme: ['dark', 'light', 'auto'].includes(saved.scheme) ? saved.scheme : state.page.scheme,
      font: PAGE_FONTS.some((font) => font.id === saved.font) ? saved.font : state.page.font,
      fontSize: Number.isFinite(Number(saved.fontSize)) ? Math.min(18, Math.max(12, Math.round(Number(saved.fontSize)))) : state.page.fontSize,
    }
  }
} catch { /* 存的东西坏了就用默认 */ }

// 深链：?view=color 直接落到某一页（截图、分享、从 chip 跳过来都用得上）
const initialView = new URLSearchParams(location.search).get('view')
if (initialView && VIEWS.some((view) => view.id === initialView)) state.view = initialView
// ?page=%23b3261e 顺手设一个页面主色，方便截图和分享某个配色
const pageParam = new URLSearchParams(location.search).get('page')
if (pageParam && /^#[0-9a-f]{6}$/i.test(pageParam)) state.page.color = pageParam
// ?q=m3e- 预置搜索：分类会被搜索强制展开，截图和排查时一眼看全。
// 令牌页用的是另一个搜索框（state.tokenQuery），同一个 q 在那边以前静默失效 —— 这里补上。
const queryParam = new URLSearchParams(location.search).get('q')
if (queryParam) {
  state.query = queryParam
  if (state.view === 'tokens') state.tokenQuery = queryParam
}
// ?lang=en|zh 直接切语言（截图、评审用）；正常使用走左上角切换。
const langParam = new URLSearchParams(location.search).get('lang')
if (langParam === 'en' || langParam === 'zh') state.lang = langParam
// ?brief=doc 直接打开注释视图（截图、评审用）
if (new URLSearchParams(location.search).get('brief') === 'doc') state.briefMode = 'doc'
// ?expand=common:m3e-tabs 直接展开某张卡；?layer=m3e-snackbar 直接打开弹层演示（截图 / 分享用）
const expandParam = new URLSearchParams(location.search).get('expand')
if (expandParam) {
  const slot = expandParam.includes(':') ? expandParam : `common:${expandParam}`
  state.expanded = slot
  // 深链落到非「常用」分类时，那个分类默认是收起的 —— 卡片展开了却被折在关闭的 details 里，
  // 页面看上去和默认组件页一模一样。所以顺手把所在分类打开。
  const catId = slot.slice(0, slot.indexOf(':'))
  if (catId && catId !== 'common') state.openCats.add(catId)
}
const layerParam = new URLSearchParams(location.search).get('layer')
if (layerParam) state.layer = layerParam

// 先把界面画出来，再去做那些"慢且可能失败"的补数据动作。
// 顺序反了就会出现"整页空白 + 外壳还在"的样子：一次 await 挂住，就什么都不画。
// 存进去的颜色如果 m3e-theme 不认（手工改过 localStorage、旧版本写进去的非 #rrggbb），
// 它会抛 "unexpected hex"，而且整套 --md-sys-color-* 会停在空串上 —— 那种状态下所有
// var(--md-sys-color-x) 的声明都作废，页面看起来"按钮没底、字色发怪"。这里直接自愈。
window.addEventListener('unhandledrejection', (event) => {
  const message = String(event.reason && event.reason.message ? event.reason.message : event.reason || '')
  if (!/unexpected hex/i.test(message)) return
  event.preventDefault()
  console.warn('[m3e-studio] stored page theme was invalid, reset to defaults:', event.reason.message)
  try { localStorage.removeItem(PAGE_KEY) } catch { /* ignore */ }
  state.page = { color: '#7c5cff', scheme: 'dark', font: 'm3e', fontSize: 14 }
  applyPageTheme()
  renderPageThemeChrome()
  syncPageSurface()
})

// #docz= 打开即还原：链接是只读入口，不写 localStorage——分享来的设计不该覆盖用户自己的存档。
// 解不出来就说清楚是哪一步坏了，而不是静默停在默认态让人以为链接没生效。
const sharedParam = briefParamOf(location.hash)
let sharedLinkError = null
if (sharedParam) {
  try {
    const shared = await decodeBriefParam(sharedParam)
    for (const key of ['color', 'variant', 'contrast', 'motion', 'spring']) {
      if (typeof shared[key] === 'string') state[key] = shared[key]
    }
    // scheme 可能带 schemeIntent=auto 的原意，但值本身已经是落定的 light/dark
    if (shared.scheme === 'light' || shared.scheme === 'dark') state.scheme = shared.scheme
    if (Array.isArray(shared.shapes)) state.shapes = new Set(shared.shapes)
    if (Array.isArray(shared.components)) state.components = new Set(shared.components)
    if (Array.isArray(shared.palettes)) state.palettes = sanitizePalettes(shared.palettes, PALETTE_CHOICES, PALETTE_CAP)
    if (shared.font && typeof shared.font === 'object') {
      state.font = {
        family: typeof shared.font.family === 'string' ? shared.font.family : state.font.family,
        size: Number.isFinite(shared.font.size) ? shared.font.size : state.font.size,
        weight: Number.isFinite(shared.font.weight) ? shared.font.weight : state.font.weight,
      }
    }
    // 预算在 brief 里是 constraints 的 key<=N 串，反解回输入框，否则用户看到的数字和导出的对不上
    for (const item of Array.isArray(shared.constraints) ? shared.constraints : []) {
      const hit = /^(shapes|components|roles)<=([0-9]+)$/.exec(String(item))
      if (hit) state.limits[hit[1]] = Number(hit[2])
    }
    // 否决同理：no: <id> 反解成开关状态，否则链接打开后 chips 全是灭的、brief 里却有 no:
    if (Array.isArray(shared.constraints)) {
      state.rejects = new Set(parseVetoes(shared.constraints).filter((id) => VETO_IDS.includes(id)))
    }
  } catch (error) {
    sharedLinkError = String(error && error.message ? error.message : error)
    console.warn('[m3e-studio] shared brief rejected:', sharedLinkError)
  }
}

applyPageTheme()
renderAll()
// ?ref=1 直接打开参考落地（截图、评审、深链用）。必须排在 renderAll 之后：
// 这个模块是自上而下执行的，写在 refLayer 接线处会拿到还没被链接还原的默认 state。
if (new URLSearchParams(location.search).get('ref') === '1') openRefPanel()
// renderChrome() 会按语言重写 hint，所以链接报错必须写在它之后，否则刚设上就被覆盖掉。
if (sharedLinkError) {
  const hint = document.querySelector('.brief .hint')
  if (hint) hint.textContent = state.lang === 'zh' ? `链接里的 brief 读不出来：${sharedLinkError}` : `Could not read the brief in this link: ${sharedLinkError}`
}
readSprings()
syncPageSurface()
if (state.layer) renderLayer()

// 渲染完整了才把外壳放出来：之前藏着，用户不会看到"顶栏和 brief 在、导航和舞台空着"那一帧。
// m3e-theme 的 token 不是同步写出的：先等 --md-sys-color-primary 真的算出来再 reveal，
// 否则首帧会先露出默认紫色的卡片，再跳成用户主题色。
const waitForPageTheme = async () => {
  const shell = document.getElementById('shell')
  if (!shell) return
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    if (getComputedStyle(shell).getPropertyValue('--md-sys-color-primary').trim()) {
      syncPageSurface()
      return
    }
  }
}
const reveal = () => {
  document.body.classList.remove('booting')
  document.getElementById('boot')?.remove()
}
void (async () => { await waitForPageTheme(); reveal() })()
setTimeout(reveal, 1400) // rAF 在后台标签页里可能被节流，兜一个

void probeMissingShapeClips()

// 两套 scheme 的 token 都读一份，动效页才画得出对比虚线；读不到就只是少一条虚线
try {
  await cacheSchemeSprings('expressive')
  await cacheSchemeSprings('standard')
} catch (error) {
  console.warn('[m3e-studio] scheme springs unavailable:', error && error.message ? error.message : error)
}
if (state.view === 'motion') renderStage()
