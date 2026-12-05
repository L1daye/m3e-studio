// 纯函数层：从 app.js 搬出来的、不碰 DOM / localStorage / window 的判定与计算。
// 一切为了能脱离浏览器单测（node --test lib/pure.test.mjs）。
// 语义与原实现逐行一致；这里只做搬家与导出，不修 bug、不改行为。

/* ---------------- brief 的 schema 版本 ---------------- */
// brief 一旦离开浏览器（存文件、进链接、贴给模型），它的字段结构就是对外契约。
// 没有版本号的 brief 只能靠"猜"来判断该怎么读，所以从这一版起 brief 自带 v。
//
// 兼容策略（写死在这里，导出方与核对方共用同一份判断）：
//   v 缺失   → 视为 v1。此字段是后加的；在它之前导出的 brief 字段集与 v1 相同，按 v1 读是安全的。
//   v === 1  → 接受。
//   v 是其它整数 → 拒绝，并说明是太新还是太旧，而不是解析出一堆错字段。
//   v 不是整数   → 拒绝，格式损坏。
export const BRIEF_SCHEMA_VERSION = 1

export function checkBriefVersion(brief) {
  const v = brief && typeof brief === 'object' ? brief.v : undefined
  if (v === undefined) return { ok: true, version: BRIEF_SCHEMA_VERSION, legacy: true }
  if (!Number.isInteger(v)) return { ok: false, version: null, problem: `brief.v 必须是整数，实际是 ${JSON.stringify(v)}` }
  if (v === BRIEF_SCHEMA_VERSION) return { ok: true, version: v, legacy: false }
  const side = v > BRIEF_SCHEMA_VERSION ? '比本工具新' : '比本工具旧'
  return { ok: false, version: v, problem: `brief 版本 v${v} ${side}（本工具只认 v${BRIEF_SCHEMA_VERSION}）` }
}

/* ---------------- brief 链接（#docz=） ---------------- */
// 一份 brief 可以整个装进链接的 fragment：JSON → deflate → base64url。
// fragment 不会发到服务器，所以站点保持纯静态，也不需要任何后端。
//
// 只做压缩一种形式，不提供明文 #doc= 兜底：实测最坏 2366 字节的 brief 明文要 3155 字符，
// 在聊天窗口里会被截断；而 CompressionStream 在目标浏览器里全都有。真给不了就存文件。
//
// 超过 BRIEF_LINK_MAX 就不再生成链接，让调用方提示"存文件"——这是给未来 schema 增长
// 留的余量，不是当前尺寸。实测最坏压缩后 862，离上限还有一倍。
export const BRIEF_HASH_PARAM = 'docz'
export const BRIEF_LINK_MAX = 1800

const B64_ALPHABET_OK = /^[A-Za-z0-9_-]*$/

function bytesToBase64Url(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(text) {
  if (!B64_ALPHABET_OK.test(text)) throw new Error('链接里的 brief 不是合法的 base64url')
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  // atob 对长度不合法的输入抛的是浏览器原生 DOMException，包一句人话再往外扔，
  // 否则用户看到的会是 "The string to be decoded is not correctly encoded"。
  let bin
  try { bin = atob(b64) } catch { throw new Error('链接里的 brief 解压失败：内容被截断或已损坏') }
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

// CompressionStream 是异步的，所以编码/解码都是 async。两边都用 'deflate'（带 zlib 头），
// 不用 'deflate-raw'：前者在更老的浏览器上也有，多出来的几字节对 1800 的预算无关紧要。
export async function encodeBriefParam(brief) {
  const json = JSON.stringify(brief)
  const bytes = new TextEncoder().encode(json)
  const stream = new CompressionStream('deflate')
  const writer = stream.writable.getWriter()
  writer.write(bytes).catch(() => {})
  writer.close().catch(() => {})
  const deflated = new Uint8Array(await new Response(stream.readable).arrayBuffer())
  const text = bytesToBase64Url(deflated)
  if (text.length > BRIEF_LINK_MAX) return { ok: false, reason: 'too-large', length: text.length, max: BRIEF_LINK_MAX }
  return { ok: true, param: text, length: text.length }
}

export async function decodeBriefParam(param) {
  const bytes = base64UrlToBytes(String(param || '').trim())
  const stream = new DecompressionStream('deflate')
  const writer = stream.writable.getWriter()
  writer.write(bytes).catch(() => {})
  writer.close().catch(() => {})
  let json
  try {
    json = await new Response(stream.readable).text()
  } catch {
    throw new Error('链接里的 brief 解压失败：内容被截断或已损坏')
  }
  let brief
  try { brief = JSON.parse(json) } catch { throw new Error('链接里的 brief 不是合法 JSON') }
  const verdict = checkBriefVersion(brief)
  if (!verdict.ok) throw new Error(verdict.problem)
  return brief
}

// 从一段 URL 或纯 fragment 里取出参数值；不是链接就返回 null。
export function briefParamOf(text) {
  const raw = String(text || '')
  const at = raw.indexOf('#' + BRIEF_HASH_PARAM + '=')
  if (at < 0) return null
  return raw.slice(at + BRIEF_HASH_PARAM.length + 2)
}

/* ---------------- 动效曲线 ---------------- */
// 解析 theme 算出来的 easing 字符串：500ms linear(0, 0.0012 0.5%, …) 或未来的 cubic-bezier。
export function easingPoints(raw) {
  const text = String(raw || '').trim()
  const bezier = /^([\d.]+)ms\s+cubic-bezier\(([^)]+)\)/.exec(text)
  if (bezier) {
    const [x1, y1, x2, y2] = bezier[2].split(',').map((value) => Number(value.trim()))
    const at = (t, p1, p2) => 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3
    const points = []
    for (let i = 0; i <= 48; i += 1) { const t = i / 48; points.push({ x: at(t, x1, x2), y: at(t, y1, y2) }) }
    return { duration: Number(bezier[1]), points }
  }
  const linear = /^([\d.]+)ms\s+linear\(([^)]+)\)/.exec(text)
  if (linear) {
    const parts = linear[2].split(',').map((part) => part.trim()).filter(Boolean)
    const points = parts.map((part, index) => {
      const [value, percent] = part.split(/\s+/)
      const x = percent && percent.endsWith('%') ? Number(percent.slice(0, -1)) / 100 : index / Math.max(1, parts.length - 1)
      return { x, y: Number(value) }
    }).sort((a, b) => a.x - b.x)
    return { duration: Number(linear[1]), points }
  }
  return null
}

// 弹簧会过冲（y > 1），纵轴按实测的最高点自适应，不然 expressive 的峰会被切掉
export function curveStats(easing) {
  if (!easing || easing.points.length < 2) return null
  let peak = 1
  for (const point of easing.points) if (point.y > peak) peak = point.y
  return { duration: Math.round(easing.duration), overshoot: Math.round((peak - 1) * 100) }
}

/* ---------------- brief ---------------- */
export const BRIEF_CONSTRAINTS = [
  'color-tokens-only',
  'derived-color-color-mix-only',
  'no-filter-hue-rotate-hsl-raw-hex',
  'use-every-listed-component',
]

// brief 是给别人实现的约束，不能留「由读者决定」的字段。scheme 写 auto 时真正的深浅
// 由打开页面的那台机器决定，同一份 brief 在两台机上算出两套颜色。导出时先落成具体值。
// prefersLight 由调用方传入（浏览器里是 matchMedia(...).matches），这里不碰 window。
export function settleScheme(value, prefersLight) {
  if (value !== 'auto') return value
  return prefersLight ? 'light' : 'dark'
}

/* ---------------- brief 字段说明 ---------------- */
// brief 每一项是什么——给读的人看的词典，不是给模型的约束。
// 顺序固定：和 brief() 里写出去的顺序一致，读的时候从版本开始。
export const BRIEF_FIELD_DOCS = [
  { key: 'v', zh: 'brief 的 schema 版本。读之前先看它，版本不认识就别猜字段。', en: 'Schema version. Read this before anything else; do not guess fields from an unknown version.' },
  { key: 'color', zh: '种子色。整套角色色由它算出来，不是随便填的十六进制。', en: 'Seed colour. Every role colour is derived from it.' },
  { key: 'variant', zh: '配色变体，决定色相如何从种子展开（expressive / tonal-spot / vibrant / fidelity / content / monochrome）。', en: 'Palette variant: how hue spreads from the seed (expressive / tonal-spot / vibrant / fidelity / content / monochrome).' },
  { key: 'contrast', zh: '对比度档位（standard / medium / high），影响文字与底色的配比。', en: 'Contrast level (standard / medium / high); it shifts text-to-surface ratios.' },
  { key: 'scheme', zh: '明暗。永远是 light 或 dark，绝不会是 auto——auto 会把决定权交给打开页面的那台机器。', en: 'Light or dark. Never auto: auto would hand the decision to the machine that opens the page.' },
  { key: 'schemeIntent', zh: '只在原本选了 auto 时出现，记录原意；真正生效的仍是上面的 scheme。', en: 'Present only when auto was chosen; it records the intent while scheme holds the resolved value.' },
  { key: 'motion', zh: '动效方案（expressive / standard），决定弹簧的过冲程度。', en: 'Motion scheme (expressive / standard); it decides how much the springs overshoot.' },
  { key: 'spring', zh: '弹簧速度档（fast / default / slow），对应主题的两条 spring token。', en: 'Spring speed (fast / default / slow), mapping to the theme spring tokens.' },
  { key: 'palettes', zh: '额外保存的配色方案。勾选几套就带几套，模型据此在应用里做主题切换。', en: 'Extra saved palettes. Whatever is ticked ships here, so the app can offer a theme switcher.' },
  { key: 'font', zh: '字体族、基准字号与字重。只作用于预览块，不改变页面本身。', en: 'Family, base size and weight. Applies to the preview block only.' },
  { key: 'shapes', zh: '选中的形状名，取自 Material Shape 库的 35 个剪影。', en: 'Selected shape names from the 35 Material Shape silhouettes.' },
  { key: 'components', zh: '选中的组件 tag。这是一份功能清单，不是白名单——写了几个，模型就会找地方用几个。', en: 'Selected component tags. This is a feature list, not an allowlist: every entry finds a home.' },
  { key: 'constraints', zh: '硬约束。既有固定四条，也有 shapes<=N 预算和 no: <id> 否决，全套只有这一种语法。', en: 'Hard constraints: the fixed four, the shapes<=N budgets and the no: <id> vetoes, all in one grammar.' },
  { key: 'generatedBy', zh: '这份 brief 由哪个版本的 studio 与 @m3e/web 算出。版本变了，同一颗种子会换一套颜色。', en: 'Which studio and @m3e/web produced this brief. Change the version and the same seed yields another palette.' },
]

export function briefFields(brief) {
  if (!brief || typeof brief !== 'object') return []
  return BRIEF_FIELD_DOCS
    .filter((doc) => Object.prototype.hasOwnProperty.call(brief, doc.key))
    .map((doc) => ({ key: doc.key, value: brief[doc.key], zh: doc.zh, en: doc.en }))
}

/* ---------------- 单条否决 ---------------- */
// brief 只会「加」不会「减」：清单越长，模型越会找地方把每一条都用上。预算管住了数量，
// 但管不住"我明确不想要这一条"。否决就是那个减号。
//
// 设计约束（必须守）：
//   1. 否决必须写成 constraints 里的 'no: <id>'，不能另起一个 rejects 对象——
//      两套语法的话，模型不知道该听哪套，check-brief 也得写两份解析。
//   2. 词表是封闭的：每个 id 都要有一条机器可核对的规则（在 check-brief.mjs 里）。
//      认不出的 id 由 check-brief 报 unknown-veto，绝不当成"已遵守"悄悄放过。
export const VETO_PREFIX = 'no: '
export const VETOES = [
  { id: 'extra-components', zh: '不许多加组件', en: 'No extra components' },
  { id: 'extra-shapes', zh: '不许多加形状', en: 'No extra shapes' },
  { id: 'infinite-animation', zh: '不许无限循环动画', en: 'No infinite animation' },
  { id: 'decorative-gradient', zh: '不许装饰性渐变', en: 'No decorative gradients' },
  { id: 'shadow-glow', zh: '不许发光阴影', en: 'No glow shadows' },
]
export const VETO_IDS = VETOES.map((v) => v.id)

export function vetoConstraints(rejects) {
  const picked = rejects instanceof Set ? [...rejects] : Array.isArray(rejects) ? rejects : []
  return VETO_IDS.filter((id) => picked.includes(id)).map((id) => VETO_PREFIX + id)
}

export function parseVetoes(constraints) {
  const out = []
  for (const item of Array.isArray(constraints) ? constraints : []) {
    const text = String(item)
    if (!text.startsWith(VETO_PREFIX)) continue
    out.push(text.slice(VETO_PREFIX.length).trim())
  }
  return out
}

/* ---------------- 参考落位 ---------------- */
// 用户把布局和文案委托出去了，brief 里却看不到那半边被决定成了什么。参考落位就是
// 「照这份约束会长成什么样」的一版只读骨架——不是画布，不能拖拽，也不回写 brief。
//
// 这里只做纯决策：拿到 brief，算出这一版骨架由哪些块组成。渲染在 app.js 里，
// 所以布局规则可以脱离浏览器单测（数量、截断、分组都能验）。
export function parseLimits(constraints) {
  const out = { shapes: 0, components: 0, roles: 0 }
  for (const item of Array.isArray(constraints) ? constraints : []) {
    const hit = /^(shapes|components|roles)<=([0-9]+)$/.exec(String(item))
    if (hit) out[hit[1]] = Number(hit[2])
  }
  return out
}

// 组件在屏幕上"占什么位置"，决定参考骨架画成方块还是胶囊。
// 顺序有意义：更具体的先匹配（segmented-button 不能被 tabs 抢走）。
export const COMPONENT_ROLES = [
  { role: 'bar', match: /(app-bar|nav-bar|toolbar|nav-rail|nav-menu)/ },
  { role: 'tabs', match: /(segmented-button|tabs|chip-set|chips)/ },
  { role: 'overlay', match: /(snackbar|dialog|bottom-sheet|menu|tooltip|popover|floating-panel)/ },
  { role: 'progress', match: /(progress-indicator|loading-indicator|skeleton)/ },
  { role: 'input', match: /(text-field|search|select|autocomplete|date-input|datepicker|timepicker|textarea|form-field)/ },
  { role: 'control', match: /(switch|checkbox|radio|slider|chip|stepper|paginator)/ },
  { role: 'block', match: /(card|list|expansion-panel|carousel|split-pane|content-pane|tree|table)/ },
  { role: 'action', match: /(button|fab|icon-button)/ },
  { role: 'icon', match: /(avatar|badge|icon)/ },
]

export function roleOf(tag) {
  const name = String(tag || '').toLowerCase()
  for (const { role, match } of COMPONENT_ROLES) if (match.test(name)) return role
  return 'other'
}

// 一屏骨架能容纳的量：超出就折叠成 +N，否则参考落位会变成一张无限长的清单。
const ZONE_CAP = { bar: 1, tabs: 1, block: 3, control: 2, input: 2, action: 3, progress: 1, icon: 2, overlay: 1, other: 2 }

export function referenceLayout(brief) {
  const limits = parseLimits(brief && brief.constraints)
  const shapesAll = Array.isArray(brief && brief.shapes) ? brief.shapes : []
  const compsAll = Array.isArray(brief && brief.components) ? brief.components : []
  // 预算为 0 表示不限；设了预算就按预算截断，和 brief 里写出去的数字一致。
  const shapes = limits.shapes > 0 ? shapesAll.slice(0, limits.shapes) : shapesAll
  const components = limits.components > 0 ? compsAll.slice(0, limits.components) : compsAll
  // 按角色分区：同一个组件在不同屏上位置不同，但"它是什么形状的块"是稳定的——
  // 这就是参考落位要表达的东西：密度、层级、秩序，而不是组件名清单。
  const zones = { bar: [], tabs: [], block: [], control: [], input: [], action: [], progress: [], icon: [], overlay: [], other: [] }
  for (const tag of components) {
    const role = roleOf(tag)
    if (zones[role].length < ZONE_CAP[role]) zones[role].push(tag)
  }
  const shown = Object.values(zones).reduce((n, list) => n + list.length, 0)
  return {
    appBar: { title: 'Reference', hasMenu: zones.bar.length > 0, hasAction: true },
    shapes: shapes.slice(0, 6),
    shapesRest: Math.max(0, shapes.length - 6),
    zones,
    rest: Math.max(0, components.length - shown),
    fab: true,
    counts: { shapes: shapes.length, components: components.length, truncated: limits.shapes > 0 || limits.components > 0 },
  }
}

/* ---------------- 数量预算 ---------------- */
// 预算写成约束串而不是另起 budget 对象；解析方（模型、check-brief.mjs）按 key<=N 读。
export function limitConstraints(limits) {
  const box = limits || {}
  return ['shapes', 'components', 'roles']
    .filter((key) => box[key] > 0)
    .map((key) => `${key}<=${box[key]}`)
}

// 存档读回的预算归一：非正数、非数字、超出 999 一律当 0（0 表示不限，不写进 brief）。
export function normalizeLimits(raw) {
  const zero = { shapes: 0, components: 0, roles: 0 }
  if (!raw || typeof raw !== 'object') return zero
  const pick = (value) => {
    const n = Math.trunc(Number(value))
    return Number.isFinite(n) && n > 0 ? Math.min(n, 999) : 0
  }
  return { shapes: pick(raw.shapes), components: pick(raw.components), roles: pick(raw.roles) }
}

/* ---------------- 配色存档 ---------------- */
// 存坏的值会让 m3e-theme 抛错、整套 --md-sys-color-* 停在空串上；
// 读回来先过白名单，认不出的直接丢掉。
export const PALETTE_CAP = Number.POSITIVE_INFINITY
export const PALETTE_CHOICES = {
  variant: ['expressive', 'tonal-spot', 'vibrant', 'fidelity', 'content', 'monochrome'],
  contrast: ['standard', 'medium', 'high'],
  scheme: ['dark', 'light', 'auto'],
}

export function sanitizePalettes(raw, choices = PALETTE_CHOICES, cap = PALETTE_CAP) {
  if (!Array.isArray(raw)) return []
  return raw.filter((p) => p && typeof p === 'object'
    && typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color)
    && choices.variant.includes(p.variant)
    && choices.contrast.includes(p.contrast)
    && choices.scheme.includes(p.scheme),
  ).map((p) => ({
    color: p.color, variant: p.variant, contrast: p.contrast, scheme: p.scheme,
    // pick = 进不进 brief。老存档没这个字段，默认放进去。
    pick: p.pick !== false,
  })).slice(0, cap)
}

export const paletteKey = (p) => `${p.color}|${p.variant}|${p.contrast}|${p.scheme}`

/* ---------------- 对比度 ---------------- */
const srgbLinear = (channel) => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
export const luminanceOf = ([r, g, b]) => 0.2126 * srgbLinear(r) + 0.7152 * srgbLinear(g) + 0.0722 * srgbLinear(b)
export function contrastRatioOf(a, b) {
  const high = Math.max(luminanceOf(a), luminanceOf(b))
  const low = Math.min(luminanceOf(a), luminanceOf(b))
  return (high + 0.05) / (low + 0.05)
}
