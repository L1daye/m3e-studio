#!/usr/bin/env node
// 拿一份 m3e-studio 导出的 brief，去核对一个项目有没有真的照它做。
//
// 存在的理由：brief 里的 constraints 是散文，模型是可选择的遵守者，不是被约束的执行者。
// 「我按 brief 做了」这句话，在有人去核对之前只是声明。这个脚本做那个核对，
// 只回答「某条约束有没有被违反」，不评价好不好看 —— 好不好看不是它能回答的。
//
//   node scripts/check-brief.mjs <brief.json> [--root <dir>] [--json]
//
// 退出码：0 全部通过 / 1 有违反 / 2 用法或 brief 本身有问题。
//
// 它故意写得笨：逐行正则，不解析 AST，不装依赖。代价是几条已知的误判边界，
// 写在每条规则的注释里。宁可漏报一条，也不要为了完备去引一棵解析器。

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, extname, resolve } from 'node:path'
import { checkBriefVersion, BRIEF_SCHEMA_VERSION, parseVetoes, briefParamOf, decodeBriefParam } from '../lib/pure.js'

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit',
  'coverage', 'vendor', '.cache', 'tmp',
])
const EXTS = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.jsx',
  '.ts', '.tsx', '.vue', '.svelte', '.astro', '.php',
])

/* ---------------- 参数 ---------------- */
const argv = process.argv.slice(2)
const flags = { root: process.cwd(), json: false }
const positional = []
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i]
  if (arg === '--json') flags.json = true
  else if (arg === '--root') { flags.root = argv[i + 1]; i += 1 }
  else if (arg.startsWith('--root=')) flags.root = arg.slice(7)
  else if (arg === '-h' || arg === '--help') { usage(); process.exit(0) }
  else positional.push(arg)
}
function usage() {
  process.stdout.write(`用法：node scripts/check-brief.mjs <brief.json> [--root <dir>] [--json]

  brief.json   从 m3e-studio「复制 brief」得到的 JSON（前后带说明文字也行，脚本会取出最外层的 {}）
               也可以直接给一条分享链接：http…/#docz=…（脚本会就地解压，不需要先打开页面）
  --root       要检查的项目目录，默认当前目录
  --json       以 JSON 输出，方便接进 CI

逐条核对 brief.constraints，外加 brief 本身的自洽性（scheme 不能是 auto）。
不评价设计好坏，只回答约束有没有被违反。
`)
}

if (positional.length === 0) { usage(); process.exit(2) }

/* ---------------- 读 brief ---------------- */
// brief 通常是从聊天窗口里粘出来的，前后常带说明文字。所以先试整段 JSON，
// 失败就把第一个 { 到最后一个 } 之间那段切出来再试一次。
function loadBrief(path) {
  const raw = readFileSync(path, 'utf8').trim()
  try { return JSON.parse(raw) } catch { /* fallthrough */ }
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)) } catch { /* fallthrough */ }
  }
  return null
}

// 输入可以是文件，也可以是一条 m3e-studio 的分享链接（…/#docz=…）。
// 链接里就是同一份 brief，解码走 lib/pure.js 的 decodeBriefParam——不在这个脚本里写第二份。
const briefPath = positional[0]
const linkParam = briefParamOf(briefPath)
let brief = null
if (linkParam) {
  try {
    brief = await decodeBriefParam(linkParam)
  } catch (error) {
    process.stderr.write(`读不出链接里的 brief：${String(error && error.message ? error.message : error)}\n`)
    process.exit(2)
  }
} else {
  brief = loadBrief(briefPath)
}
if (!brief || typeof brief !== 'object') {
  process.stderr.write(`读不出 brief：${briefPath}\n它既不是 JSON，也不是一条带 #docz= 的链接。\n`)
  process.exit(2)
}

/* ---------------- 收源文件 ---------------- */
function walk(dir, out) {
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.') {
      if (entry.isDirectory()) continue
    }
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walk(full, out)
      continue
    }
    if (EXTS.has(extname(entry.name).toLowerCase())) out.push(full)
  }
}

const root = resolve(flags.root)
let stat = null
try { stat = statSync(root) } catch { /* handled below */ }
if (!stat || !stat.isDirectory()) {
  process.stderr.write(`--root 不是一个目录：${root}\n`)
  process.exit(2)
}

const files = []
walk(root, files)
if (files.length === 0) {
  process.stderr.write(`在 ${root} 下没找到可检查的源文件（${[...EXTS].join(' ')}）\n`)
  process.exit(2)
}

// 逐行检查：行号要准确到能被编辑器直接打开，所以不先把全文拼成一块。
// 注释只做最粗的剔除（整行是注释、或 /* */ 之间的整行），行尾注释不剔 ——
// 这会带来一点误报，但比起"为了剔注释去写个词法器"，这个取舍更划算。
const sources = files.map((path) => {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/)
  return { path: relative(root, path).replace(/\\/g, '/'), lines }
})

/* ---------------- 规则 ---------------- */
const findings = []
const add = (rule, file, line, message, snippet) => findings.push({ rule, file, line, message, snippet })

const colorLiteral = /(?<![\w&/-])#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])|(?:rgba?|hsla?)\s*\(/gi
const roleVar = /var\(\s*--md-sys-color-([a-z0-9-]+)/gi
const componentTag = /<\s*(m3e-[a-z0-9-]+)/gi
const shapeName = /<m3e-shape[^>]*\bname\s*=\s*["']([a-z0-9-]+)["']/gi
const hueRotate = /hue-rotate\s*\(/i
// `filter:` 要排除 backdrop-filter / -webkit-filter 这类前缀写法（它们各自也算，但别重复数）
const filterDecl = /(?:^|[^-\w])(?:-\w+-)?filter\s*:/i

const seenComponents = new Set()
const seenShapes = new Set()
const seenRoles = new Set()
// 计数时排掉"承载结构"的那几个标签：<m3e-shape> 装的是 shapes[] 里的剪影，
// <m3e-theme>/<m3e-icon> 是外壳。把它们算进「组件用量」，上限会先被它们撑爆。
// 「必须用到」那条检查仍然看全量——真写进 components[] 的标签必须出现，包括这三个。
const INFRA_TAGS = new Set(['m3e-theme', 'm3e-icon', 'm3e-shape'])
const countedComponents = () => new Set([...seenComponents].filter((tag) => !INFRA_TAGS.has(tag)))

for (const { path, lines } of sources) {
  // 先把物理行拼成"逻辑行"：括号没闭合就继续拼下一行。不这么做，跨行的
  // linear-gradient(...) 会被拆成两半——每半一个 role，而"两个 role 直接拼"
  // 这条规则要抓的正是这种写法，拆开就永远抓不到（Studio README 里那个坏例子就是这么写的）。
  const logical = []
  let buffer = ''
  let bufferLine = 0
  let depth = 0
  let inBlockComment = false
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()
    // 粗剔注释：整行的 // * /* */ 以及块注释内部
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false
      continue
    }
    if (trimmed.startsWith('/*')) { if (!trimmed.includes('*/')) inBlockComment = true; continue }
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) continue
    if (buffer === '') bufferLine = i + 1
    buffer = buffer === '' ? rawLine : `${buffer} ${trimmed}`
    depth += (rawLine.match(/\(/g) || []).length - (rawLine.match(/\)/g) || []).length
    if (depth <= 0) { logical.push({ text: buffer, lineNo: bufferLine }); buffer = ''; depth = 0 }
  }
  if (buffer !== '') logical.push({ text: buffer, lineNo: bufferLine })

  for (const { text: raw, lineNo } of logical) {
    const text = raw.trim()

    // 组件与形状的"用没用"要统计全量，注释里提到的不算
    for (const match of raw.matchAll(componentTag)) seenComponents.add(match[1].toLowerCase())
    for (const match of raw.matchAll(shapeName)) seenShapes.add(match[1])
    for (const match of raw.matchAll(roleVar)) seenRoles.add(match[1].toLowerCase())

    // 规则 1：颜色只能来自 role token —— 抓裸色值
    // 误判边界：`#fade` 这种四位十六进制的 id 选择器会被当成颜色。宁可误报，
    // 因为它和"手写一个四位数颜色"在字面上无法区分。
    for (const match of raw.matchAll(colorLiteral)) {
      const before = raw.slice(0, match.index).replace(/\s+$/, '')
      const lastChar = before.slice(-1)
      // 值位置的判据：前面挨着的是 : , ( = " ' 或者行首的属性值，而不是选择器里的 { 、行首的 #
      const looksLikeValue = lastChar === '' || ':,("= '.includes(lastChar)
      if (!looksLikeValue) continue
      add('color-tokens-only', path, lineNo, `裸色值 ${match[0].trim()}，颜色只能来自 var(--md-sys-color-*)`, text.slice(0, 100))
    }

    // 规则 2：禁用 filter / hue-rotate
    if (hueRotate.test(raw) || filterDecl.test(raw)) {
      add('no-filter-hue-rotate-hsl-raw-hex', path, lineNo, 'filter / hue-rotate 会把色板转出色环', text.slice(0, 100))
    }

    // 规则 3：派生色只能用 color-mix —— 一条声明里出现两个「不同的」role 却没有 color-mix，
    // 就是"两个 token 直接拼"，最典型的是 linear-gradient(a, b) 跨色环。
    // 同一个 role 出现两次不算：那是复用同一个颜色，不是派生。
    const roles = [...new Set([...raw.matchAll(roleVar)].map((m) => m[1].toLowerCase()))]
    if (roles.length >= 2 && !/color-mix\s*\(/i.test(raw)) {
      add('derived-color-color-mix-only', path, lineNo,
        `把 ${roles.length} 个 role 直接拼在一起，派生色应当用 color-mix(in oklab, …)`, text.slice(0, 100))
    }
  }
}

// 规则 4：components[] 里每一个都必须真的出现
const wantedComponents = Array.isArray(brief.components) ? brief.components.map((t) => String(t).toLowerCase()) : []
for (const tag of wantedComponents) {
  if (!seenComponents.has(tag)) {
    add('use-every-listed-component', '(项目)', 0, `brief 要求用 ${tag}，但源码里没有出现 <${tag}>`, '')
  }
}

/* ---------------- 数量预算 ---------------- */
// constraints 里的 `shapes<=N` / `components<=N` / `roles<=N` 由 m3e-studio 的
// 「数量预算」三格生成。0 不限制时根本不写进 brief，所以这里只处理出现的那些。
const limits = {}
for (const item of Array.isArray(brief.constraints) ? brief.constraints : []) {
  const match = /^(shapes|components|roles)<=(\d+)$/.exec(String(item).trim())
  if (match) limits[match[1]] = Number(match[2])
}
if (limits.shapes > 0 && seenShapes.size > limits.shapes) {
  add('limit:shapes', '(项目)', 0, `用了 ${seenShapes.size} 个形状，brief 上限是 ${limits.shapes}：${[...seenShapes].join(', ')}`, '')
}
if (limits.components > 0 && countedComponents().size > limits.components) {
  add('limit:components', '(项目)', 0, `用了 ${countedComponents().size} 个组件，brief 上限是 ${limits.components}`, '')
}
if (limits.roles > 0 && seenRoles.size > limits.roles) {
  add('limit:roles', '(项目)', 0, `用了 ${seenRoles.size} 个色角色，brief 上限是 ${limits.roles}`, '')
}

/* ---------------- 单条否决（no: <id>） ---------------- */
// 否决是 brief 里唯一的「减号」：用户明确说"这一条我不要"。
// 每条 id 都必须有机器可核对的规则；认不出的 id 报 unknown-veto，绝不当成"已遵守"放过。
const VETO_RULES = {
  'extra-components': {
    test: () => [...countedComponents()].filter((tag) => !wantedComponents.includes(tag)),
    message: (list) => `否决了"不许额外组件"，但源码里出现了清单外的组件：${list.join(', ')}`,
  },
  'extra-shapes': {
    test: () => {
      const wanted = new Set((Array.isArray(brief.shapes) ? brief.shapes : []).map((s) => String(s).toLowerCase()))
      return [...seenShapes].filter((name) => !wanted.has(String(name).toLowerCase()))
    },
    message: (list) => `否决了"不许额外形状"，但源码里出现了清单外的形状：${list.join(', ')}`,
  },
  'infinite-animation': {
    test: () => collect(/animation(?:-name)?\s*:[^;{}]*\binfinite\b/i, '无限循环动画'),
    message: (list) => `否决了"不许无限循环动画"，但 ${list.length} 处用了 animation: … infinite`,
  },
  'decorative-gradient': {
    test: () => collect(/\b(?:linear|radial|conic)-gradient\(/i, '装饰性渐变'),
    message: (list) => `否决了"不许装饰性渐变"，但 ${list.length} 处用了 *-gradient(`,
  },
  'shadow-glow': {
    test: () => collect(/box-shadow\s*:[^;{}]*(?:\d{2,}px)\s+(?:\d{2,}px)/i, '发光阴影'),
    message: (list) => `否决了"不许发光阴影"，但 ${list.length} 处的 box-shadow 有大范围模糊`,
  },
}
/** 在已收集的源码里逐条跑正则，返回命中处（供否决规则用） */
function collect(pattern, _label) {
  const hits = []
  for (const file of files) {
    let text
    try { text = readFileSync(file, 'utf8') } catch { continue }
    for (const line of text.split(/\r?\n/)) {
      if (pattern.test(line)) hits.push({ file, line })
    }
  }
  return hits
}
for (const id of parseVetoes(brief.constraints)) {
  const rule = VETO_RULES[id]
  if (!rule) {
    add('unknown-veto', briefPath, 0, `否决项 ${id} 不在本工具的规则表里，无法核对——不要假定它已生效`, '')
    continue
  }
  const hits = rule.test()
  if (hits.length > 0) add(`veto:${id}`, '(项目)', 0, rule.message(hits.map((h) => (typeof h === 'string' ? h : `${relative(root, h.file)}:${h.line}`))), '')
}

/* ---------------- brief 自身的自洽性 ---------------- */
// 先认版本：版本不认识就没法保证后面的字段名还是同一个意思。
// v 缺失是合法的（老 brief 字段集与 v1 同形），但会在 stderr 提一句，免得静默接受来路不明的文件。
const versionVerdict = checkBriefVersion(brief)
if (!versionVerdict.ok) {
  add('brief-version', briefPath, 0, versionVerdict.problem, '')
} else if (versionVerdict.legacy) {
  process.stderr.write(`提示：这份 brief 没有 v 字段，按 v${BRIEF_SCHEMA_VERSION} 读（此字段是后加的）。\n`)
}

// scheme 写 auto 等于把深浅交给打开它的机器，同一份 brief 会算出两套颜色。
// 新版导出已经落成具体值，这里挡住手改和旧存档。
if (brief.scheme === 'auto') {
  add('scheme-resolved', briefPath, 0, 'scheme 是 auto：同一份 brief 在不同系统上会得到不同颜色，请改成 light 或 dark', '')
}
for (const [index, palette] of (Array.isArray(brief.palettes) ? brief.palettes : []).entries()) {
  if (palette && palette.scheme === 'auto') {
    add('scheme-resolved', briefPath, 0, `palettes[${index}].scheme 是 auto，同上`, '')
  }
}

/* ---------------- 输出 ---------------- */
const byRule = new Map()
for (const finding of findings) {
  if (!byRule.has(finding.rule)) byRule.set(finding.rule, [])
  byRule.get(finding.rule).push(finding)
}

if (flags.json) {
  process.stdout.write(`${JSON.stringify({
    brief: briefPath,
    root,
    filesScanned: files.length,
    passing: findings.length === 0,
    counts: { components: countedComponents().size, shapes: seenShapes.size, roles: seenRoles.size },
    findings,
  }, null, 2)}\n`)
  process.exit(findings.length === 0 ? 0 : 1)
}

process.stdout.write(`brief  ${linkParam ? `${briefPath.slice(0, 56)}…（docz ${linkParam.length} 字符）` : briefPath}\n`)
process.stdout.write(`项目  ${root}（${files.length} 个文件）\n`)
process.stdout.write(`用量  组件 ${countedComponents().size} · 形状 ${seenShapes.size} · 色角色 ${seenRoles.size}\n\n`)

if (findings.length === 0) {
  process.stdout.write('全部通过：brief 里的每一条约束，在源码里都找得到对应的做法。\n')
  process.exit(0)
}

for (const [rule, items] of byRule) {
  process.stdout.write(`${rule}  ${items.length} 处\n`)
  for (const item of items.slice(0, 12)) {
    const where = item.line > 0 ? `${item.file}:${item.line}` : item.file
    process.stdout.write(`  ${where}  ${item.message}\n`)
    if (item.snippet) process.stdout.write(`      ${item.snippet}\n`)
  }
  if (items.length > 12) process.stdout.write(`  …还有 ${items.length - 12} 处\n`)
  process.stdout.write('\n')
}
process.stdout.write(`共 ${findings.length} 处违反。这是"约束有没有落地"的核对，不是设计评审。\n`)
process.exit(1)