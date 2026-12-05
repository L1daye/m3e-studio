// dev/cdp-anim.mjs — 无头 Chrome 断言探针。
//
// 这个项目没有测试套件，所以它是唯一的"改完能自证"的手段。它开一个无头 Chrome，
// 按段（section）打开真实页面、执行断言、最后打一行汇总并以退出码表态。
//
// 用法：
//   node dev/cdp-anim.mjs                    跑全部段
//   node dev/cdp-anim.mjs --only flip,views  只跑指定段（逗号分隔）
//   node dev/cdp-anim.mjs --list             列出所有段名
//   node dev/cdp-anim.mjs --port 9350        换 CDP 端口（默认 9339；并发跑时必换）
//   node dev/cdp-anim.mjs --url http://...   换页面地址（默认 http://127.0.0.1:4317/）
//   node dev/cdp-anim.mjs --slow             每段结束停 400ms 再走（低配机器防掉帧）
//   node dev/cdp-anim.mjs --keep             跑完保留临时 profile，便于事后翻查
//
// 退出码：0 全绿，1 有失败，2 环境问题（Chrome 起不来 / 端口没人应答）。
//
// 刻意**不**加 --hide-scrollbars：滚动条那组断言要验的就是"body 会不会变成滚动容器"，
// 把滚动条藏起来等于把被测对象藏起来。代价是展开高度比藏滚动条时略小，数字以本脚本为准。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { encodeBriefParam, BRIEF_HASH_PARAM } from '../lib/pure.js'
import os from 'node:os'
import path from 'node:path'

const DEFAULT_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const CHROME = process.env.CHROME_PATH || DEFAULT_CHROME

const argv = process.argv.slice(2)
const argOf = (flag, fallback) => {
  const at = argv.indexOf(flag)
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback
}
const has = (flag) => argv.includes(flag)

const PORT = Number(argOf('--port', '9339'))
const BASE_URL = argOf('--url', 'http://127.0.0.1:4317/').replace(/\/+$/, '') + '/'
const ONLY = argOf('--only', '').split(',').map((s) => s.trim()).filter(Boolean)
const SLOW = has('--slow')
const KEEP = has('--keep')

// ---- 断言收集 -------------------------------------------------------------------------
const checks = []
const check = (section, name, pass, detail) => {
  checks.push({ section, name, pass: Boolean(pass), detail })
  const mark = pass ? '[ok]  ' : '[FAIL]'
  console.log(`${mark} ${section}.${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}
const skip = (section, name, why) => {
  checks.push({ section, name, pass: true, skipped: true, detail: why })
  console.log(`[skip] ${section}.${name} — ${why}`)
}

// ---- CDP 管道 -------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = path.join(os.tmpdir(), `cdp-anim-${Date.now()}`)
let child = null
let ws = null
let nextId = 0
const pending = new Map()
const events = []

async function cdpJson(p) {
  for (let i = 0; i < 75; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}${p}`)
      if (r.ok) return await r.json()
    } catch { /* 还没起来 */ }
    await sleep(200)
  }
  throw new Error(`CDP 没起来：127.0.0.1:${PORT}${p}`)
}

function send(method, params = {}) {
  return new Promise((resolve) => {
    const callId = nextId += 1
    pending.set(callId, (m) => resolve(m.result ?? m.error))
    ws.send(JSON.stringify({ id: callId, method, params }))
  })
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r && r.exceptionDetails) {
    throw new Error(`页面里抛错：${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`)
  }
  return r?.result?.value
}

async function launch() {
  child = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-proxy-server',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1200,900',
    'about:blank',
  ], { stdio: 'ignore' })

  const page = (await cdpJson('/json/list')).find((t) => t.type === 'page')
  if (!page) throw new Error('CDP 里没有 page target')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
    if (m.method) events.push(m)
  })
  await new Promise((r, j) => {
    ws.addEventListener('open', r)
    ws.addEventListener('error', () => j(new Error('CDP WebSocket 连不上')))
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Log.enable')
}

// 打开一个页面并等到"真的画完了"。
// 不能只等 load：@m3e/web 要 upgrade，m3e-theme 自己排一帧才写 token，
// 卡片还要跑 reviveZeroSized。所以就绪判据是 booting 摘掉 + 舞台里有东西。
async function waitReady(timeout = 20_000) {
  const deadline = Date.now() + timeout
  for (;;) {
    if (Date.now() > deadline) throw new Error(`页面 ${timeout}ms 没有就绪`)
    const ready = await evaluate(`(() => {
      const b = document.body
      if (!b || b.classList.contains('booting')) return false
      const stage = document.getElementById('stageBody')
      if (!stage || stage.children.length === 0) return false
      return true
    })()`).catch(() => false)
    if (ready) return
    await sleep(120)
  }
}

async function open(query = '', { settle = 0 } = {}) {
  const sep = query ? (query.startsWith('?') ? '' : '?') : ''
  const url = `${BASE_URL}${sep}${query}`
  await send('Page.navigate', { url })
  await waitReady()
  // 给主题排帧、组件 upgrade、FLIP/入场动画留时间
  await sleep(settle)
}

// ---- 段 1：启动健康 --------------------------------------------------------------------
async function runBoot() {
  const s = 'boot'
  events.length = 0
  await open('?view=shape', { settle: 1600 })

  const errors = events.filter((e) =>
    (e.method === 'Runtime.exceptionThrown') ||
    (e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error'))
  const warnings = events.filter((e) =>
    (e.method === 'Log.entryAdded' && e.params?.entry?.level === 'warning') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'warning'))
  // 带上 URL：404 类问题只有资源地址能定位，光看 "Failed to load resource" 等于没说
  const detailOf = (e) => {
    const entry = e.params?.entry
    if (entry) return `${entry.text}${entry.url ? ` <${entry.url}>` : ''}`
    return e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text || String(e.params?.args?.[0]?.value ?? '')
  }
  check(s, '启动过程零 error / 零 warning', errors.length === 0 && warnings.length === 0,
    { errors: errors.slice(0, 4).map(detailOf), warnings: warnings.slice(0, 4).map(detailOf) })

  // 只判 !booting 是不够的：4 秒看门狗触发时也会摘掉 booting、移除 #boot，
  // 然后往舞台上写「页面没起来」。所以要同时要求舞台有内容、且没被看门狗接管。
  const done = await evaluate(`(() => {
    const stage = document.getElementById('stageBody')
    return {
      booting: document.body.classList.contains('booting'),
      bootPresent: Boolean(document.getElementById('boot')),
      shellVisible: getComputedStyle(document.getElementById('shell')).visibility === 'visible',
      stageChildren: stage ? stage.childElementCount : -1,
      watchdogTripped: /页面没起来/.test(stage ? stage.textContent : ''),
      problems: Array.isArray(window.__m3eBoot?.problems) ? window.__m3eBoot.problems.length : 0,
    }
  })()`)
  check(s, '启动完成（占位已移除，不是被看门狗顶掉）',
    done.booting === false && done.bootPresent === false && done.shellVisible === true
      && done.stageChildren > 0 && done.watchdogTripped === false && done.problems === 0, done)

  const rail = await evaluate(`(() => {
    const btns = [...document.querySelectorAll('#rail button[data-act="view"]')]
    const icons = btns.map((b) => b.querySelector('m3e-icon'))
    const svgs = icons.map((i) => (i && i.shadowRoot ? i.shadowRoot.querySelector('svg') : null))
    return {
      count: btns.length,
      views: btns.map((b) => b.dataset.view),
      on: btns.filter((b) => b.classList.contains('on')).map((b) => b.dataset.view),
      names: icons.map((i) => (i ? i.getAttribute('name') : null)),
      uniqueNames: new Set(icons.map((i) => (i ? i.getAttribute('name') : null))).size,
      uniqueGlyphs: new Set(svgs.map((x) => (x ? x.innerHTML : null))).size,
      allSvg: svgs.every(Boolean),
      widths: [...new Set(icons.map((i) => Math.round(i.getBoundingClientRect().width)))],
    }
  })()`)
  check(s, '导航八个按钮、只有一个高亮、图标都画出来',
    rail.count === 8 && rail.on.length === 1 && rail.on[0] === 'shape' && rail.allSvg === true, { count: rail.count, on: rail.on, allSvg: rail.allSvg })
  // 历史上的 bug 是两个视图共用同一个图标：名字集合够 8 不够，字形内容也得各不同
  check(s, '八个图标按名字与字形都互不重复',
    rail.uniqueNames === 8 && rail.uniqueGlyphs === 8, { names: rail.names, uniqueNames: rail.uniqueNames, uniqueGlyphs: rail.uniqueGlyphs, widths: rail.widths })

  const im = await evaluate(`(() => {
    const el = document.querySelector('script[type="importmap"]')
    if (!el) return { error: '没有 import map' }
    const text = el.textContent
    const literal = [...text.matchAll(/"([^"]+)":/g)].map((x) => x[1])
    const map = JSON.parse(text).imports || {}
    // 裸 "@m3e/web" 不是必需项：页面只用子路径，靠 "@m3e/web/" 这条前缀规则兜。
    // 真正会白屏的是这几个子路径漏映射（@m3e/web/core 等是独立文件，前缀规则不管它们）。
    const need = ['@m3e/web/', '@m3e/web/core', '@m3e/web/core/a11y', '@m3e/web/core/bidi', 'lit', 'lit-element/', 'lit-html/']
    return {
      keys: Object.keys(map).length,
      duplicateKeys: [...new Set(literal.filter((k, i) => literal.indexOf(k) !== i))],
      missing: need.filter((k) => !(k in map)),
      fileTargets: Object.entries(map).filter(([, v]) => !v.endsWith('/')).length,
      prefixTargets: Object.entries(map).filter(([, v]) => v.endsWith('/')).map(([k]) => k),
    }
  })()`)
  check(s, 'import map 无重复键且必需子路径齐全',
    im.missing.length === 0 && im.duplicateKeys.length === 0 && im.keys > 90, im)

  // 94 个文件目标必须全部 200；以 / 结尾的是前缀规则，GET 目录必然 404，不能算进来
  const reach = await evaluate(`(async () => {
    const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports
    const files = Object.entries(map).filter(([, v]) => !v.endsWith('/'))
    const bad = []
    await Promise.all(files.map(async ([k, v]) => {
      try { const r = await fetch(v, { method: 'GET' }); if (!r.ok) bad.push(k + ' → ' + r.status) }
      catch (e) { bad.push(k + ' → ' + String(e.message || e)) }
    }))
    return { checked: files.length, bad }
  })()`)
  check(s, 'import map 每个文件目标都取得到', reach.checked > 90 && reach.bad.length === 0, reach)

  const ce = await evaluate(`(() => {
    const els = [...document.querySelectorAll('*')].filter((e) => e.tagName.toLowerCase().startsWith('m3e-'))
    const tags = [...new Set(els.map((e) => e.tagName.toLowerCase()))]
    const probe = ['m3e-theme', 'm3e-button', 'm3e-icon', 'm3e-shape', 'm3e-nav-rail', 'm3e-tabs', 'm3e-menu', 'm3e-snackbar', 'm3e-dialog', 'm3e-switch']
    return {
      total: els.length,
      distinct: tags.length,
      unregistered: tags.filter((t) => !customElements.get(t)),
      undefinedProbes: probe.filter((t) => typeof customElements.get(t) !== 'function'),
      upgraded: els.filter((e) => !/^HTML/.test(e.constructor.name)).length,
    }
  })()`)
  check(s, '自定义元素全部已注册且已 upgrade',
    ce.unregistered.length === 0 && ce.undefinedProbes.length === 0 && ce.upgraded === ce.total, ce)

  // 导航的当前项必须用 ARIA 说出来：读屏用户只有这一条能知道"我在哪一页"
  const aria = await evaluate(`(() => {
    const btns = [...document.querySelectorAll('#rail button[data-act="view"]')]
    return {
      withCurrent: btns.filter((b) => b.getAttribute('aria-current') === 'page').map((b) => b.dataset.view),
      on: btns.filter((b) => b.classList.contains('on')).map((b) => b.dataset.view),
    }
  })()`)
  check(s, '导航当前项带 aria-current="page" 且只有一个',
    aria.withCurrent.length === 1 && aria.withCurrent[0] === aria.on[0], aria)
}

// ---- 段 1b：深链 ------------------------------------------------------------------------
async function runDeepLink() {
  const s = 'deeplink'

  await open('?view=color', { settle: 1200 })
  const view = await evaluate(`({ on: document.querySelector('#rail button.on')?.dataset.view, h2: document.querySelector('#stageBody h2')?.textContent || '' })`)
  check(s, '?view= 落到对应视图（导航与标题双证）', view.on === 'color' && /配色/.test(view.h2), view)

  await open('?view=component&q=m3e-card', { settle: 1600 })
  const q = await evaluate(`({
    value: document.getElementById('compSearch')?.value,
    cards: document.querySelectorAll('#stageBody .demo-card').length,
    slots: [...document.querySelectorAll('#stageBody .demo-card')].map((c) => c.dataset.slot),
  })`)
  check(s, '?q= 过滤到目标卡片', q.value === 'm3e-card' && q.cards === 2, q)

  await open('?view=component&expand=common:m3e-tabs', { settle: 1800 })
  const expand = await evaluate(`(() => {
    const o = document.querySelector('#stageBody .demo-card.is-open')
    return {
      open: document.querySelectorAll('#stageBody .demo-card.is-open').length,
      slot: o ? o.dataset.slot : null,
      aria: o ? o.querySelector('.demo-expand')?.getAttribute('aria-expanded') : null,
      height: o ? Math.round(o.getBoundingClientRect().height) : 0,
    }
  })()`)
  check(s, '?expand= 直接落到展开态', expand.open === 1 && expand.slot === 'common:m3e-tabs' && expand.aria === 'true' && expand.height > 300, expand)

  await open('?layer=m3e-snackbar', { settle: 1800 })
  const layer = await evaluate(`(() => {
    const l = document.getElementById('demoLayer')
    const snack = l ? l.querySelector('m3e-snackbar') : null
    const r = snack ? snack.getBoundingClientRect() : null
    return {
      layer: Boolean(l),
      bare: Boolean(l && l.classList.contains('is-bare')),
      snackbar: Boolean(snack),
      open: Boolean(snack && snack.hasAttribute('open')),
      visibility: snack ? getComputedStyle(snack).visibility : null,
      rect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
    }
  })()`)
  check(s, '?layer= 让顶层组件真的显形（bare 模式）',
    layer.layer === true && layer.bare === true && layer.open === true && layer.visibility === 'visible', layer)

  // ?page= 会写 localStorage，不清掉会污染后面的用例
  await open('?page=%23b3261e', { settle: 1200 })
  const page = await evaluate(`(() => {
    const shell = document.getElementById('shell')
    const cs = getComputedStyle(shell)
    return {
      attr: shell.getAttribute('color'),
      primary: cs.getPropertyValue('--md-sys-color-primary').trim(),
      stored: localStorage.getItem('m3e-studio:page'),
    }
  })()`)
  await evaluate(`localStorage.removeItem('m3e-studio:page')`)
  check(s, '?page= 换掉页面配色且不外泄到后续用例',
    String(page.attr).toLowerCase() === '#b3261e' && page.primary !== '' && page.primary.toLowerCase() !== '#d5cbff', page)

  // #docz= 把整份 brief 装进链接：打开即还原。链接是只读入口，不写 localStorage。
  const linkBrief = {
    v: 1, color: '#b3261e', variant: 'vibrant', contrast: 'high', scheme: 'light',
    motion: 'standard', spring: 'fast', palettes: [],
    font: { family: 'system', size: 15, weight: 400 },
    shapes: ['gem'], components: ['m3e-switch'], constraints: ['shapes<=7'],
    generatedBy: { name: 'm3e-studio', app: '1.1.0', theme: '@m3e/web@2.13.8' },
  }
  const encoded = await encodeBriefParam(linkBrief)
  await send('Page.navigate', { url: `${BASE_URL}#${BRIEF_HASH_PARAM}=${encoded.param}` })
  await waitReady()
  await sleep(1200)
  const restored = await evaluate(`(() => {
    const b = JSON.parse(document.getElementById('briefBody').textContent)
    return {
      v: b.v, color: b.color, scheme: b.scheme, shapes: b.shapes,
      limits: b.constraints.filter((c) => /<=/.test(c)),
      hasButton: Boolean(document.getElementById('copyLink')),
    }
  })()`)
  check(s, '#docz= 打开即还原整份选择，且「复制链接」按钮在位',
    restored.v === 1 && restored.color === '#b3261e' && restored.scheme === 'light'
    && restored.shapes.length === 1 && restored.limits.includes('shapes<=7') && restored.hasButton === true, restored)

  // 单条否决：点亮一个 chip，brief 的 constraints 里必须多一条 no: <id>
  await send('Page.navigate', { url: `${BASE_URL}?veto=1` })
  await waitReady()
  await sleep(800)
  const veto = await evaluate(`(() => {
    const chip = document.querySelector('#briefRejects [data-reject="infinite-animation"]')
    if (!chip) return { missing: true }
    chip.click()
    // m3e-filter-chip 选中后自身维护 selected 属性；这里不重建 chip，只重画 brief。
    const again = document.querySelector('#briefRejects [data-reject="infinite-animation"]')
    const brief = JSON.parse(document.getElementById('briefBody').textContent)
    return { selected: again ? again.selected === true : false, has: brief.constraints.includes('no: infinite-animation') }
  })()`)
  check(s, '否决开关点亮后写进 brief.constraints（no: <id>）', veto.missing !== true && veto.has === true && veto.selected === true, veto)

  // 参考落地：按当前 brief 的数量生成骨架。默认不再预选组件，先用 #docz= 装一份有内容的 brief。
  await send('Page.navigate', { url: `${BASE_URL}#${BRIEF_HASH_PARAM}=${encoded.param}` })
  await waitReady()
  await sleep(700)
  // 先点开，等两帧再做断言：入场靠 rAF 加 class，点完立刻读会读到 opacity 0。
  await evaluate(`document.getElementById('openReference')?.click()`)
  await sleep(320)
  const ref = await evaluate(`(() => {
    const layer = document.getElementById('refLayer')
    const body = document.getElementById('refBody')
    if (!layer) return { missing: true }
    return {
      open: layer ? !layer.hidden : false,
      // 每组真实组件一个 .ref-live；浮层类退化成 .ref-modal 徽标
      parts: body ? body.querySelectorAll('.ref-live').length : 0,
      modals: body ? body.querySelectorAll('.ref-modal').length : 0,
      upgraded: body ? [...body.querySelectorAll('.ref-live *')].filter((el) => el.tagName.includes('-') && el.constructor !== HTMLElement).length : 0,
      shapes: body ? body.querySelectorAll('.ref-shape .shape').length : 0,
      fab: Boolean(body && body.querySelector('.ref-fab')),
      caption: body ? (body.querySelector('.ref-caption')?.textContent || '') : '',
      // 入场动画：layer 的 opacity 过渡必须真的存在，否则就是"啪"地出现
      transition: layer ? getComputedStyle(layer).transitionDuration : '',
      opacity: layer ? getComputedStyle(layer).opacity : '',
    }
  })()`)
  const modeSwitch = await evaluate(`(async () => {
    const screen = document.querySelector('.ref-screen')
    const phoneW = screen ? Math.round(screen.getBoundingClientRect().width) : 0
    document.querySelector('[data-ref-mode="desktop"]')?.click()
    // 等 100ms 再采样：无头 Chrome 的前两帧有时还没推进弹簧，容易把动画误判成瞬切。
    await new Promise((r) => setTimeout(r, 100))
    const midScreen = document.querySelector('.ref-screen')
    const midW = midScreen ? Math.round(midScreen.getBoundingClientRect().width) : 0
    const refAnim = midScreen ? midScreen.getAnimations().find((a) => a.effect && a.effect.target === midScreen) : null
    const animating = Boolean(refAnim)
    const frames = refAnim ? refAnim.effect.getKeyframes() : []
    const fromW = frames.length ? Math.round(parseFloat(frames[0].width)) : 0
    const toW = frames.length ? Math.round(parseFloat(frames[frames.length - 1].width)) : 0
    const panel = document.querySelector('.ref-panel')
    const panelOverflow = panel ? panel.scrollWidth - panel.clientWidth : -1
    const bodyOverflowX = getComputedStyle(document.querySelector('.ref-body')).overflowX
    const cols = midScreen ? getComputedStyle(document.querySelector('.ref-grid')).gridTemplateColumns.split(' ').length : 0
    await new Promise((r) => setTimeout(r, 500))
    const desktopW = document.querySelector('.ref-screen') ? Math.round(document.querySelector('.ref-screen').getBoundingClientRect().width) : 0
    document.querySelector('[data-ref-mode="phone"]')?.click()
    await new Promise((r) => setTimeout(r, 500))
    return { phoneW, midW, desktopW, cols, animating, fromW, toW, panelOverflow, bodyOverflowX }
  })()`)
  check(s, '参考落地可切手机/电脑，电脑两栏且宽度用 fast 弹簧过渡', modeSwitch.desktopW > modeSwitch.phoneW && modeSwitch.cols === 2
    && modeSwitch.animating === true && modeSwitch.fromW === modeSwitch.phoneW && modeSwitch.toW === modeSwitch.desktopW
    && modeSwitch.panelOverflow <= 1 && modeSwitch.bodyOverflowX === 'clip', modeSwitch)

  check(s, '参考落地用真实组件出骨架（且组件已 upgrade）', ref.missing !== true && ref.open === true && ref.parts > 0 && ref.shapes > 0 && ref.upgraded > 0 && ref.fab === true && /形状/.test(ref.caption) && ref.transition !== '0s' && Number(ref.opacity) > 0.9, ref)

  // brief 注释视图：每条字段值下面紧跟它的说明，且 JSON 档把注释完全收起
  const briefDoc = await evaluate(`(async () => {
    const docBtn = document.querySelector('#briefModes m3e-button-segment[value="doc"]')
    if (!docBtn) return { missing: true }
    docBtn.click()
    await new Promise((r) => setTimeout(r, 180))
    const box = document.getElementById('briefDoc')
    const rows = box ? [...box.querySelectorAll('.brief-line')] : []
    const keys = rows.map((r) => (r.querySelector('.bl-key')?.textContent || '').replace(/"/g, ''))
    const colorRow = rows.find((r) => r.querySelector('.bl-key')?.textContent === '"color"')
    const colorValue = colorRow ? (colorRow.querySelector('.bl-code')?.textContent || '') : ''
    const documented = rows.every((r) => (r.querySelector('.bl-doc')?.textContent || '').length > 8)
    const noteBelow = rows.every((r) => {
      const code = r.querySelector('.bl-code')
      const note = r.querySelector('.bl-doc')
      return Boolean(code && note && (code.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING))
    })
    const docVisible = box ? getComputedStyle(box).display !== 'none' : false
    document.querySelector('#briefModes m3e-button-segment[value="json"]')?.click()
    await new Promise((r) => setTimeout(r, 180))
    const after = document.getElementById('briefDoc')
    return { rows: rows.length, keys, colorValue, documented, noteBelow, docVisible,
      backToJson: after ? getComputedStyle(after).display === 'none' : false }
  })()`)
  check(s, 'brief 注释视图：每条值下面紧跟说明，JSON 档完全隐藏注释',
    briefDoc.missing !== true && briefDoc.rows >= 10 && briefDoc.keys.includes('constraints')
    && /^"color":/.test(briefDoc.colorValue) && briefDoc.documented === true
    && briefDoc.noteBelow === true && briefDoc.docVisible === true && briefDoc.backToJson === true, briefDoc)

  // 语言切换是 fade through：旧内容先淡出，换完再淡入；不留任何覆盖层
  const langFx = await evaluate(`(async () => {
    const html = document.documentElement
    document.querySelector('#langSwitch [data-lang="zh"]')?.click()
    await new Promise((r) => setTimeout(r, 900))
    const bar = document.querySelector('.bar')
    const before = bar ? getComputedStyle(bar).opacity : ''
    document.querySelector('#langSwitch [data-lang="en"]')?.click()
    const during = html.dataset.langFx || ''
    await new Promise((r) => setTimeout(r, 90))
    const mid = bar ? Number(getComputedStyle(bar).opacity) : -1
    await new Promise((r) => setTimeout(r, 1400))
    return {
      during,
      before,
      mid,
      after: html.dataset.langFx || '',
      finalOpacity: bar ? Number(getComputedStyle(bar).opacity) : -1,
      overlayLeft: Boolean(document.querySelector('.lang-transform')),
      lang: html.lang,
      copy: document.getElementById('copyBrief')?.textContent || '',
    }
  })()`)
  check(s, '语言切换是 fade through：中段透明度下降、结束后回到 1，文案已换',
    langFx.during === 'fade' && langFx.mid < 0.9 && Math.abs(langFx.finalOpacity - 1) < 0.01
    && langFx.overlayLeft === false && langFx.after === '' && langFx.lang === 'en'
    && langFx.copy === 'Copy brief', langFx)

  // 英文模式下参考落地整块必须是英文（按钮、标题、说明、设备、脚注）
  await send('Page.navigate', { url: `${BASE_URL}?ref=1&lang=en` })
  await waitReady()
  await sleep(900)
  const en = await evaluate(`(() => ({
    btn: document.getElementById('refOpenLabel')?.textContent || '',
    title: document.querySelector('.ref-head strong')?.textContent || '',
    phone: document.querySelector('[data-ref-mode="phone"]')?.textContent || '',
    caption: document.querySelector('.ref-caption')?.textContent || '',
    copyLink: document.getElementById('copyLink')?.textContent || '',
  }))()`)
  check(s, '英文模式下参考落地与复制链接都已翻译',
    en.btn === 'Open reference' && en.title === 'Reference' && en.phone === 'Phone'
    && /^Shapes /.test(en.caption) && en.copyLink === 'Copy link', en)

  // 坏链接要说清楚，而不是静默停在默认态让人以为链接没生效
  // 必须带一个 query 让整页重载：只改 fragment 不会重新执行模块，测的会是上一页的 DOM。
  await send('Page.navigate', { url: `${BASE_URL}?badlink=1#${BRIEF_HASH_PARAM}=!!!bad!!!` })
  await waitReady()
  await sleep(900)
  const badHint = await evaluate(`document.querySelector('.brief .hint')?.textContent || ''`)
  check(s, '坏链接在 brief 面板里明说原因', /读不出来/.test(badHint), badHint.slice(0, 70))

  // 点导航切视图后刷新，要停在同一页 —— 靠 rail 点击把 view 写进地址栏。
  // 只断言"地址栏变了"和"刷新后还在"，不关心实现用的是 replaceState 还是别的。
  await open('?view=shape', { settle: 900 })
  await evaluate(`document.querySelector('#rail button[data-view="tokens"]').click()`)
  await sleep(600)
  const urlView = await evaluate(`new URLSearchParams(location.search).get('view')`)
  await send('Page.reload', { ignoreCache: true })
  await waitReady()
  await sleep(900)
  const afterReload = await evaluate(`({
    on: document.querySelector('#rail button.on')?.dataset.view,
    h2: document.querySelector('#stageBody h2')?.textContent || '',
  })`)
  check(s, '点导航切视图后刷新仍停在同一页',
    urlView === 'tokens' && afterReload.on === 'tokens', { urlView, afterReload })
}

// ---- 段 2：八个视图 ----------------------------------------------------------------------
// 每个视图三条：wait = 就绪判据（轮询到真为止），probe = 读状态，ok = 通过条件。
// 判据优先取**结构不变量**而不是魔法数字：加一条 demo、换一批令牌不该让探针红；
// 但"壳画了、值是空的"这种半成品必须红 —— 所以 shape 数 clip-path、color 数已填色值、
// tokens 要求各组行数之和等于总数、audit 要求行数等于去重后的组件数。
const VIEW_EXPECT = [
  {
    id: 'shape',
    wait: `document.querySelectorAll('#stageBody .grid .cell .shape').length >= 35`,
    probe: `(() => {
      const s = [...document.querySelectorAll('#stageBody .grid .cell .shape')]
      return { count: s.length, clipped: s.filter((e) => e.style.clipPath).length, width: Math.round(s[0]?.getBoundingClientRect().width || 0) }
    })()`,
    ok: (v) => v.count === 35 && v.clipped === 35 && v.width > 20,
    label: '35 个剪影且 clip-path 全部就位',
  },
  {
    id: 'color',
    wait: `[...document.querySelectorAll('#stageBody [data-role-hex]')].every((n) => /^#[0-9a-f]{6}$/i.test(n.textContent.trim()))`,
    probe: `(() => {
      const q = (s) => [...document.querySelectorAll(s)]
      const hex = q('#stageBody [data-role-hex]').map((n) => n.textContent.trim())
      return {
        roles: q('#stageBody .role-grid .role').length,
        chips: q('#stageBody .role-chip').length,
        hexesReady: hex.filter((h) => /^#[0-9a-f]{6}$/i.test(h)).length,
        hexSample: hex[0] || null,
        swatches: q('#stageBody .swatches .sw').length,
        variant: q('#stageBody .pill[data-act="variant"]').length,
        contrast: q('#stageBody .pill[data-act="contrast"]').length,
        scheme: q('#stageBody .pill[data-act="scheme"]').length,
      }
    })()`,
    ok: (v) => v.roles === 6 && v.chips === 6 && v.hexesReady === 6 && v.swatches === 14 && v.variant === 6 && v.contrast === 3 && v.scheme === 3,
    label: '14 种子 / 6 角色且色值已算出 / 6+3+3 档位',
  },
  {
    id: 'contrast',
    wait: `document.querySelectorAll('#stageBody table.contrast-table tbody tr').length === 12`,
    probe: `(() => {
      const t = document.querySelector('#stageBody table.contrast-table')
      const r = t ? [...t.querySelectorAll('tbody tr')] : []
      return {
        rows: r.length,
        cols: [...new Set(r.map((x) => x.children.length))],
        samples: t ? t.querySelectorAll('.ct-sample').length : 0,
        ratios: r.filter((x) => /^\\d+\\.\\d{2}:1$/.test((x.children[2]?.textContent || '').trim())).length,
        bad: r.filter((x) => x.classList.contains('bad')).length,
      }
    })()`,
    ok: (v) => v.rows === 12 && v.cols.length === 1 && v.cols[0] === 4 && v.samples === 12 && v.ratios === 12 && v.bad === 0,
    label: '12 行 × 4 列，比值全部算出且默认零不合格',
  },
  {
    id: 'motion',
    wait: `document.querySelectorAll('#stageBody .curve-card svg.curve path').length >= 3`,
    probe: `(() => {
      const q = (s) => [...document.querySelectorAll(s)]
      const raw = document.querySelector('#stageBody .curve-card .spring-detail .mono')?.textContent || ''
      const play = document.querySelector('#stageBody [data-act="play"]')
      if (play) play.click()
      const track = document.querySelector('#stageBody .track-el[data-el="slide"]')
      const tr = track ? getComputedStyle(track).transition : ''
      return {
        tracks: q('#stageBody .track-row').length,
        els: q('#stageBody .track-el').length,
        cards: q('#stageBody .curve-card').length,
        svgs: q('#stageBody .curve-card svg.curve').length,
        linearToken: /linear\\(/.test(raw),
        linearTransition: /linear\\(/.test(tr),
        tokenHead: raw.slice(0, 40),
      }
    })()`,
    ok: (v) => v.tracks === 6 && v.els === 6 && v.cards === 2 && v.svgs === 2 && v.linearToken === true && v.linearTransition === true,
    label: '6 条轨道 + 2 张曲线，linear() 真作用到 transition',
  },
  {
    id: 'component',
    wait: `document.querySelectorAll('#stageBody .demo-card').length > 100`,
    probe: `(() => {
      const q = (s) => [...document.querySelectorAll(s)]
      const c = document.querySelector('#stageBody details.cat[data-cat-id="common"]')
      return {
        cards: q('#stageBody .demo-card').length,
        uniqueTags: new Set(q('#stageBody .demo-card').map((x) => x.dataset.tag)).size,
        details: q('#stageBody details.cat').length,
        withCat: q('#stageBody details.cat[data-cat-id]').length,
        commonOpen: !!c && c.open,
        commonCards: c ? c.querySelectorAll('.demo-card').length : 0,
        commonLeads: c ? [...c.querySelectorAll('.demo-card')].filter((card) => card.querySelector('.demo-lead')).length : 0,
        grids: q('#stageBody .demo-grid').length,
      }
    })()`,
    // 不变量：卡片的重复只来自「常用」那一组；每个分类各有一片网格；
    // 多出来的那个 details 是没有 data-cat-id 的「未做演示」块。
    ok: (v) => v.cards >= 140 && v.uniqueTags === v.cards - v.commonCards && v.commonOpen === true
      && v.commonCards > 0 && v.commonLeads === v.commonCards && v.details === v.withCat + 1 && v.grids === v.withCat,
    label: '卡片数 = 唯一 demo + 常用重复；常用每张都有演示标题；每个分类一片网格',
  },
  {
    id: 'type',
    wait: `Boolean(document.getElementById('typeSample'))`,
    probe: `(() => {
      const read = () => {
        const s = document.getElementById('typeSample')
        const cs = getComputedStyle(s)
        const ctx = document.createElement('canvas').getContext('2d')
        ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
        return { family: cs.fontFamily, size: cs.fontSize, width: Math.round(ctx.measureText('The quick brown fox jumps over the lazy dog').width) }
      }
      const before = read()
      const serif = document.querySelector('#stageBody [data-act="font-family"][data-value="serif"]')
      if (!serif) return { exists: false }
      serif.click()
      const after = read()
      const system = document.querySelector('#stageBody [data-act="font-family"][data-value="system"]')
      if (system) system.click()
      return {
        exists: true,
        changed: before.family !== after.family,
        serif: /Georgia/i.test(after.family),
        sizeKept: before.size === after.size,
        before: before.family.slice(0, 40),
        after: after.family.slice(0, 40),
      }
    })()`,
    // 字体切换必须真的改到预览块，且不牵连字号
    ok: (v) => v.exists === true && v.changed === true && v.serif === true && v.sizeKept === true,
    label: '切到 serif 真的换了字族，字号不变',
  },
  {
    id: 'tokens',
    wait: `document.querySelectorAll('#stageBody .tk-semantic .tk-row').length > 100`,
    probe: `(() => {
      const q = (s) => [...document.querySelectorAll(s)]
      const g = q('#stageBody .tk-semantic details.tk-group')
      return {
        groups: g.length,
        rows: q('#stageBody .tk-semantic .tk-row').length,
        sum: g.reduce((n, x) => n + x.querySelectorAll('.tk-row').length, 0),
        open: g.filter((x) => x.open).length,
        swatches: q('#stageBody .tk-semantic .tk-sw').length,
        hints: g.map((x) => (x.querySelector('summary .hint-inline')?.textContent || '').trim()).join(','),
      }
    })()`,
    // rows === sum 能区分「只画了外层壳」和「每组都铺开」；色块数等于颜色组行数
    ok: (v) => v.groups === 8 && v.rows > 150 && v.rows === v.sum && v.open === 1 && v.swatches > 0,
    label: '8 组、各组行数之和等于总行数、只默认展开一组',
  },
  {
    id: 'audit',
    wait: `document.querySelectorAll('#stageBody table.audit').length === 2`,
    probe: `(() => {
      const t = [...document.querySelectorAll('#stageBody table.audit')]
      const rows = t[1] ? [...t[1].querySelectorAll('tbody tr')] : []
      return {
        tables: t.length,
        paintRows: t[0] ? t[0].querySelectorAll('tbody tr').length : 0,
        rows: rows.length,
        cols: [...new Set(rows.map((r) => r.children.length))],
        uniqueTags: new Set(rows.map((r) => (r.children[0]?.textContent || '').trim())).size,
      }
    })()`,
    ok: (v) => v.tables === 2 && v.rows >= 140 && v.rows === v.uniqueTags && v.cols.length === 1 && v.cols[0] === 6,
    label: '两张表；主表每行一个不重复的组件、6 列',
  },
]

async function runViews() {
  const s = 'views'
  for (const view of VIEW_EXPECT) {
    await open(`?view=${view.id}&v=${Date.now()}`, { settle: 500 })
    let ready = false
    const deadline = Date.now() + 18_000
    while (Date.now() < deadline) {
      ready = await evaluate(view.wait).catch(() => false)
      if (ready) break
      await sleep(200)
    }
    const got = await evaluate(view.probe).catch((e) => ({ error: String(e.message || e) }))
    const rail = await evaluate(`([...document.querySelectorAll('#rail [data-act="view"].on')].map((b) => b.dataset.view))`)
    const pass = ready && !got.error && view.ok(got) && rail.length === 1 && rail[0] === view.id
    check(s, `${view.id} —— ${view.label}`, pass, { ready, got, on: rail })
  }

  // 跨视图：rail 点击必须同步高亮，且每次重渲染都真的产出内容
  const cross = await evaluate(`(async () => {
    const out = []
    for (const id of ['shape', 'color', 'contrast', 'motion', 'component', 'type', 'tokens', 'audit']) {
      document.querySelector('#rail [data-act="view"][data-view="' + id + '"]').click()
      await new Promise((r) => setTimeout(r, 700))
      const on = [...document.querySelectorAll('#rail .on')]
      out.push({ id, children: document.getElementById('stageBody').children.length, on: on.map((b) => b.dataset.view), onCount: on.length })
    }
    return out
  })()`)
  const bad = cross.filter((x) => x.children === 0 || x.onCount !== 1 || x.on[0] !== x.id)
  check(s, '点击导航：高亮唯一且视图都产出内容', bad.length === 0, bad.length === 0 ? cross.map((x) => `${x.id}:${x.children}`).join(' ') : bad)

  // 配色方案：存两套 → 勾选两套进 brief → 点回预览 → 取消勾选 → 删掉。
  // 判据只认"点回来和原来一致"和"勾了几套 brief 就写几套"，不写死色值；
  // 每次跑都是新 profile，localStorage 天然是空的。
  await open(`?view=color&v=${Date.now()}`, { settle: 600 })
  const palHome = await evaluate(`document.querySelector('#colorPreview').getAttribute('color')`)
  const palBefore = await evaluate(`document.querySelectorAll('.pal-row .pal').length`)
  await evaluate(`document.querySelector('.pal-add').click()`)
  await sleep(350)
  const palSaved = await evaluate(`({ slots: document.querySelectorAll('.pal-row .pal').length,
    active: document.querySelectorAll('.pal-use.on').length,
    locked: document.querySelector('.pal-add').disabled === true })`)
  await evaluate(`document.querySelectorAll('.sw')[1].click()`)
  await sleep(450)
  const palOther = await evaluate(`document.querySelector('#colorPreview').getAttribute('color')`)
  await evaluate(`document.querySelector('.pal-add').click()`)
  await sleep(400)
  const palTwo = await evaluate(`JSON.parse(document.getElementById('briefBody').textContent).palettes.length`)
  await evaluate(`document.querySelectorAll('.pal-use')[0].click()`)
  await sleep(550)
  const palBack = await evaluate(`({ color: document.querySelector('#colorPreview').getAttribute('color'),
    active: document.querySelectorAll('.pal-use.on').length })`)
  await evaluate(`document.querySelectorAll('.pal-pick')[0].click()`)
  await sleep(400)
  const palOne = await evaluate(`JSON.parse(document.getElementById('briefBody').textContent).palettes.length`)
  await evaluate(`document.querySelectorAll('.pal-del')[0].click()`)
  await sleep(300)
  await evaluate(`document.querySelectorAll('.pal-del')[0].click()`)
  await sleep(350)
  const palGone = await evaluate(`document.querySelectorAll('.pal-row .pal').length`)
  check(s, '配色方案：存两套 → 勾选进 brief → 点回 → 删',
    palBefore === 0 && palSaved.slots === 1 && palSaved.active === 1 && palSaved.locked
      && palOther !== palHome && palTwo === 2 && palBack.color === palHome && palBack.active === 1
      && palOne === 1 && palGone === 0,
    { palHome, palBefore, palSaved, palOther, palTwo, palBack, palOne, palGone })
}

// ---- 段 3：令牌页 ------------------------------------------------------------------------
// 组件令牌有 200 条硬上限（性能护栏）：任何命中 ≥200 的查询都返回 200，
// 所以断言只能用不会饱和的词（container-color 151 / snackbar 11）。
const TOKEN_SEARCH = `(async (term) => {
  // #tokenSearch 每次输入后被整块重建，不能缓存节点
  const el = document.getElementById('tokenSearch')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  setter.call(el, term)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  for (let i = 0; i < 80; i += 1) {
    await new Promise((r) => setTimeout(r, 100))
    const fetched = performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/tokens.json')).length
    if (fetched > 0) break
  }
  await new Promise((r) => setTimeout(r, 300))
  const comp = document.querySelector('#stageBody > details.tk-group:not(:has(.tk-body.tk-semantic))')
  const hint = comp ? (comp.querySelector('summary .hint-inline')?.textContent || '').trim() : ''
  const stageText = document.getElementById('stageBody')?.innerText || ''
  return {
    rows: document.querySelectorAll('#stageBody .tk-row').length,
    hint,
    hits: Number((hint.match(/^(\\d+)/) || [])[1]),
    total: Number((hint.match(/\\/\\s*(\\d+)/) || [])[1]),
    hasEmpty: stageText.includes('没有匹配的令牌'),
    fetched: performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/tokens.json')).length,
  }
})`

async function runTokens() {
  const s = 'tokens'
  await open('?view=tokens', { settle: 1800 })

  const semantic = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#stageBody .tk-row')]
    const groups = document.querySelectorAll('#stageBody details.tk-group').length
    return {
      rows: rows.length,
      groups,
      threeSpan: rows.filter((r) => r.children.length === 3).length,
      twoSpan: rows.filter((r) => r.children.length === 2).length,
      sample: rows[0] ? rows[0].innerText.replace(/\\n/g, ' · ').trim().slice(0, 60) : null,
    }
  })()`)
  check(s, '语义令牌 212 条且分成 8 组', semantic.rows === 212 && semantic.groups >= 8 && Boolean(semantic.sample),
    { rows: semantic.rows, groups: semantic.groups, sample: semantic.sample })
  check(s, '颜色行带色块、其余行只有名与值', semantic.threeSpan === 53 && semantic.twoSpan === 159,
    { threeSpan: semantic.threeSpan, twoSpan: semantic.twoSpan })

  const lazyBefore = await evaluate(`performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/tokens.json')).length`)
  check(s, '未搜索时不加载 tokens.json', lazyBefore === 0, `请求数=${lazyBefore}`)

  const hit = await evaluate(`${TOKEN_SEARCH}('container-color')`)
  check(s, '搜索 container-color = 151 / 3130', hit.hits === 151 && hit.total === 3130 && hit.fetched === 1, hit)

  const saturated = await evaluate(`${TOKEN_SEARCH}('color')`)
  check(s, '命中 ≥200 时封顶在 200（性能护栏，不是全部）', saturated.hits === 200 && saturated.total === 3130, saturated)

  const empty = await evaluate(`${TOKEN_SEARCH}('zzz-no-such-token-9999')`)
  check(s, '无匹配时给出空态文案且不留旧行', empty.rows === 0 && empty.hasEmpty === true, empty)
}

// ---- 段 4：对比度 ------------------------------------------------------------------------
// rgbOf() 走的是 #preview 里那个 position:-9999px 的探针 span：
// 给它自己设一个内联自定义属性，优先级高于从 m3e-theme 继承来的值，
// 这样既能强改颜色，又不会去动主题的 inline style（改主题那边会被它排帧时覆盖）。
async function runContrast() {
  const s = 'contrast'
  await open('?view=contrast', { settle: 1600 })

  const table = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#stageBody tbody tr')]
    return {
      rows: rows.length,
      bad: rows.filter((r) => r.classList.contains('bad')).length,
      pairs: rows.map((r) => (r.querySelector('.ct-pair')?.textContent || '').trim()),
      ratios: rows.map((r) => (r.children[2]?.textContent || '').trim()),
      verdicts: rows.map((r) => (r.children[3]?.textContent || '').trim()),
    }
  })()`)
  check(s, '十二对配色全部列出来', table.rows === 12 && table.pairs.every(Boolean), { rows: table.rows, pairs: table.pairs.length })
  check(s, '默认配色零不合格', table.bad === 0, { bad: table.bad, first: table.verdicts[0] })
  const ratios = table.ratios.map((t) => Number((t.match(/([\d.]+)\s*:\s*1/) || [])[1])).filter(Number.isFinite)
  check(s, '每行都算出了对比度数值', ratios.length === 12 && ratios.every((n) => n > 0), ratios)

  // 首帧 vs 稳态：contrastView() 在 renderStage() 里同步算比值，而 m3e-theme 是"排一帧才写 token"。
  // 首帧算得早的话，表格会短暂显示上一套配色的数值 —— 用户看到的是一组会自己变的数。
  const steady = await evaluate(`(async () => {
    const read = () => [...document.querySelectorAll('#stageBody tbody tr')].map((r) => (r.children[2]?.textContent || '').trim())
    const first = read()
    document.querySelector('#rail [data-act="view"][data-view="shape"]').click()
    await new Promise((r) => setTimeout(r, 350))
    document.querySelector('#rail [data-act="view"][data-view="contrast"]').click()
    await new Promise((r) => setTimeout(r, 800))
    const second = read()
    return { first, second, equal: JSON.stringify(first) === JSON.stringify(second) }
  })()`)
  check(s, '首帧与稳态数值一致（没有陈旧配色）', steady.equal === true,
    steady.equal ? '一致' : { firstFrame: steady.first, steadyState: steady.second })

  const forced = await evaluate(`(async () => {
    // 颜色探针现在挂在 #designProbe（设计配色的取样主题）里，不再是 #preview ——
    // #preview 跟页面外壳配色走，量设计值必须用设计探针。
    const probe = document.querySelector('#designProbe span[style*="-9999px"]') || document.querySelector('#preview span[style*="-9999px"]')
    if (!probe) return { error: '找不到颜色探针' }
    const rail = (v) => document.querySelector('#rail [data-act="view"][data-view="' + v + '"]')
    probe.style.setProperty('--md-sys-color-primary', '#777777')
    rail('shape').click()
    await new Promise((r) => setTimeout(r, 400))
    rail('contrast').click()
    await new Promise((r) => setTimeout(r, 900))
    const rows = [...document.querySelectorAll('#stageBody tbody tr')]
    const bad = rows.filter((r) => r.classList.contains('bad'))
    const hit = rows.find((r) => /primary\\s*\\/\\s*primary/.test(r.querySelector('.ct-pair')?.textContent || ''))
    const out = {
      fail: bad.length,
      pair: hit?.querySelector('.ct-pair')?.textContent?.trim() || null,
      ratio: hit?.children[2]?.textContent?.trim() || null,
      verdict: hit?.children[3]?.textContent?.trim() || null,
      banner: (document.querySelector('#stageBody .ct-warn')?.textContent || '').trim().slice(0, 60) || null,
    }
    probe.style.removeProperty('--md-sys-color-primary')
    rail('shape').click()
    await new Promise((r) => setTimeout(r, 300))
    rail('contrast').click()
    await new Promise((r) => setTimeout(r, 700))
    return out
  })()`)
  check(s, '检测器抓得到不合格配对（强制 primary=#777777）', !forced.error && forced.fail > 0 && Boolean(forced.ratio),
    forced.error ? forced.error : { fail: forced.fail, pair: forced.pair, ratio: forced.ratio, verdict: forced.verdict, banner: forced.banner })

  const restored = await evaluate(`(() => ({ bad: document.querySelectorAll('#stageBody tbody tr.bad').length, rows: document.querySelectorAll('#stageBody tbody tr').length }))()`)
  check(s, '撤掉强制值后回到全绿（不残留）', restored.bad === 0 && restored.rows === 12, restored)
}

// ---- 段 5：FLIP 展开 / 动画不重播 / 滚动条 ------------------------------------------------
async function runFlip() {
  const s = 'flip'
  const SEL = '.demo-card[data-slot="common:m3e-card"]'
  await open('?view=component&q=m3e-card', { settle: 2000 })

  // 展开前后各量一次列数：body 一旦变成滚动容器，第二条滚动条会把网格挤掉一列
  const colsBefore = await evaluate(`(() => {
    const g = document.querySelector('.demo-grid')
    return g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length : 0
  })()`)

  const expand = await evaluate(`(async () => {
    const sel = ${JSON.stringify(SEL)}
    const card = document.querySelector(sel)
    if (!card) return { error: 'no card' }
    const before = card.querySelector('.demo-stage')?.getBoundingClientRect().height ?? 0
    card.querySelector('.demo-expand').click()
    const samples = []
    const t0 = performance.now()
    for (const target of [0, 40, 120, 260, 400]) {
      const wait = target - (performance.now() - t0)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      const el = document.querySelector(sel + ' .demo-stage')
      samples.push({ t: target, h: Math.round(el.getBoundingClientRect().height) })
    }
    const after = document.querySelector(sel)
    return { before: Math.round(before), samples, isOpen: after.classList.contains('is-open'), detail: Boolean(after.querySelector('.demo-detail')) }
  })()`)
  const grew = expand.samples && expand.samples[0].h > 0 && expand.samples[expand.samples.length - 1].h > expand.samples[0].h * 1.5
  check(s, '展开：高度真的长起来', !expand.error && grew && expand.isOpen && expand.detail, expand)

  const colsAfter = await evaluate(`(() => {
    const g = document.querySelector('.demo-grid')
    return g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length : 0
  })()`)
  const scrollbar = await evaluate(`(() => {
    const body = document.body
    return { bodyOverflowY: getComputedStyle(body).overflowY, bodyDelta: body.offsetWidth - body.clientWidth }
  })()`)
  check(s, 'body 没有变成滚动容器', scrollbar.bodyOverflowY === 'visible' && scrollbar.bodyDelta === 0, scrollbar)
  check(s, '展开后网格列数不变', colsAfter === colsBefore && colsBefore > 0, { before: colsBefore, after: colsAfter })

  const collapse = await evaluate(`(async () => {
    const sel = ${JSON.stringify(SEL)}
    const card = document.querySelector(sel)
    card.querySelector('.demo-expand').click()
    const samples = []
    const t0 = performance.now()
    for (const target of [0, 40, 120, 260, 400]) {
      const wait = target - (performance.now() - t0)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      const el = document.querySelector(sel + ' .demo-stage')
      samples.push({ t: target, h: Math.round(el.getBoundingClientRect().height) })
    }
    const after = document.querySelector(sel)
    return { samples, isOpen: after.classList.contains('is-open'), detail: Boolean(after.querySelector('.demo-detail')) }
  })()`)
  const first = collapse.samples?.[0]?.h ?? 0
  const last = collapse.samples?.[collapse.samples.length - 1]?.h ?? 0
  check(s, '收起：回到初始高度且标记清干净', !collapse.error && last < first && collapse.isOpen === false && collapse.detail === false, collapse)

  // 展开另一张卡时，被观察卡片必须仍是同一个节点、动画不许重播。
  //
  // 观察对象**不能**用 m3e-skeleton：它的 startTime 锚在全局 __motionOrigin 上，
  // 整页重建后新节点的 startTime 仍是同一个值（实测旧 149.632 / 新 149.632），
  // 拿它当判据等于永远通过 —— 这是 40 项里最容易骗过自己的一条。
  // 真正有效的是 m3e-circular-progress-indicator shadow 里那个 spin-reverse：
  // 重建后 startTime 会从 482.936 跳到 6766.018。
  await open('?view=component', { settle: 2200 })
  const preserved = await evaluate(`(async () => {
    const find = () => {
      const host = document.querySelector('.demo-card[data-slot="common:m3e-circular-progress-indicator"] .demo-stage m3e-circular-progress-indicator')
      return host && host.shadowRoot ? host.shadowRoot.querySelector('path') : null
    }
    const beforeEl = find()
    if (!beforeEl) return { error: '找不到圆环的 shadow path' }
    const stamp = (el) => {
      const a = el.getAnimations()[0]
      return a ? { name: a.animationName, startTime: a.startTime, currentTime: a.currentTime, playState: a.playState } : null
    }
    const before = stamp(beforeEl)
    if (!before) return { error: '圆环没有在跑动画' }
    const btn = document.querySelector('.demo-card[data-slot="common:m3e-card"] .demo-expand')
    if (!btn) return { error: '找不到可展开的另一张卡' }
    btn.click()
    await new Promise((r) => setTimeout(r, 600))
    const afterEl = find()
    const after = stamp(afterEl)
    return {
      name: before.name,
      sameNode: afterEl === beforeEl,
      connected: Boolean(afterEl && afterEl.isConnected),
      before: before.startTime,
      after: after ? after.startTime : null,
      unchanged: Boolean(after) && before.startTime === after.startTime,
    }
  })()`)
  check(s, '展开别的卡不重播已运行动画（圆环 spin-reverse 起点不变）',
    !preserved.error && preserved.sameNode === true && preserved.connected === true && preserved.unchanged === true,
    preserved.error ? preserved.error : preserved)

  // 对照组：切视图走的是全量重渲染，那条路上节点确实会被销毁、动画确实会重来。
  // 没有这一条，"不重播"无法证伪 —— 它证明判据本身是灵敏的。
  const control = await evaluate(`(async () => {
    const find = () => {
      const host = document.querySelector('.demo-card[data-slot="common:m3e-circular-progress-indicator"] .demo-stage m3e-circular-progress-indicator')
      return host && host.shadowRoot ? host.shadowRoot.querySelector('path') : null
    }
    const oldPath = find()
    if (!oldPath) return { error: '找不到圆环的 shadow path' }
    const oldStart = oldPath.getAnimations()[0]?.startTime
    document.querySelector('#rail [data-act="view"][data-view="shape"]').click()
    await new Promise((r) => setTimeout(r, 500))
    const gone = oldPath.isConnected
    document.querySelector('#rail [data-act="view"][data-view="component"]').click()
    await new Promise((r) => setTimeout(r, 1400))
    const newPath = find()
    const newStart = newPath ? newPath.getAnimations()[0]?.startTime : null
    return {
      oldDisconnected: gone === false,
      newIsDifferentNode: newPath !== oldPath,
      oldStart, newStart,
      startChanged: Boolean(newPath) && newStart !== oldStart,
    }
  })()`)
  check(s, '对照：切视图确实销毁旧节点并重启动画',
    !control.error && control.oldDisconnected === true && control.newIsDifferentNode === true && control.startChanged === true,
    control.error ? control.error : control)
}

// ---- 段 6：浮层 --------------------------------------------------------------------------
async function runOverlay() {
  const s = 'overlay'
  await open('?view=component&layer=m3e-menu', { settle: 2200 })
  const menu = await evaluate(`(() => {
    const l = document.getElementById('demoLayer')
    if (!l) return { exists: false }
    const menuEl = l.querySelector('m3e-menu')
    const r = menuEl ? menuEl.getBoundingClientRect() : null
    return {
      exists: true,
      bare: l.classList.contains('is-bare'),
      items: [...l.querySelectorAll('m3e-menu-item')].map((n) => n.textContent.trim()),
      rect: r ? [Math.round(r.width), Math.round(r.height)] : null,
      hint: l.querySelector('.demo-layer-hint')?.textContent || null,
    }
  })()`)
  check(s, 'menu 浮层出现且走 bare 模式', menu.exists === true && menu.bare === true && menu.rect !== null && menu.rect[0] > 0,
    { bare: menu.bare, rect: menu.rect, items: menu.items })

  // 走 showModal() 的组件把整页变成 inert：页内任何按钮都点不到（含 ✕）。
  // 与其摆一个点了没反应的按钮，不如换成一句"按 Esc 关闭"—— 这条守着别改回去。
  await open('?view=component&layer=m3e-dialog', { settle: 2200 })
  const modal = await evaluate(`(async () => {
    const layer = document.getElementById('demoLayer')
    const esc = layer.querySelector('.demo-layer-esc')
    const escText = esc ? esc.textContent.trim() : null
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise((r) => setTimeout(r, 600))
    return { hasClose: Boolean(layer.querySelector('.demo-layer-close')), escText, gone: !document.getElementById('demoLayer') }
  })()`)
  check(s, '模态组件不摆死 ✕，改成 Esc 提示且 Esc 真能关',
    modal.hasClose === false && /Esc/.test(String(modal.escText)) && modal.gone === true, modal)

  // 非模态的不能被误伤：calendar 的 ✕ 必须还能点到
  await open('?view=component&layer=m3e-calendar', { settle: 2200 })
  const cal = await evaluate(`(() => {
    const btn = document.getElementById('demoLayer').querySelector('.demo-layer-close')
    if (!btn) return { hasClose: false }
    const r = btn.getBoundingClientRect()
    return { hasClose: true, clickable: document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)) === btn }
  })()`)
  check(s, '非模态组件（calendar）的 ✕ 仍可点', cal.hasClose === true && cal.clickable === true, cal)

  // 400ms 一次性检查会给"画得慢"的组件挂假警报，而且挂上就没人摘。
  // 这 6 个弹层 1.8s 后必须没有 hint（它们确实画出来了）。
  const falsePositives = []
  for (const tag of ['m3e-calendar', 'm3e-dialog']) {
    await open(`?view=component&layer=${tag}`, { settle: 3600 })
    const hint = await evaluate(`(document.querySelector('.demo-layer-hint') || {}).textContent || null`)
    if (hint) falsePositives.push({ tag, hint })
  }
  check(s, '画出来的弹层不挂「没画出来」假警报', falsePositives.length === 0, falsePositives.length === 0 ? '0 条' : falsePositives)
}

// ---- 主流程 ------------------------------------------------------------------------------
const SECTIONS = [
  { name: 'boot', run: runBoot },
  { name: 'deeplink', run: runDeepLink },
  { name: 'views', run: runViews },
  { name: 'tokens', run: runTokens },
  { name: 'contrast', run: runContrast },
  { name: 'flip', run: runFlip },
  { name: 'overlay', run: runOverlay },
]

if (has('--list')) {
  console.log(SECTIONS.map((x) => x.name).join('\n'))
  process.exit(0)
}

const selected = ONLY.length > 0 ? SECTIONS.filter((x) => ONLY.includes(x.name)) : SECTIONS
if (selected.length === 0) {
  console.error(`没有匹配的段：${ONLY.join(',')}。可选：${SECTIONS.map((x) => x.name).join(', ')}`)
  process.exit(2)
}

let exitCode = 0
try {
  await launch()
  for (const section of selected) {
    console.log(`\n── ${section.name} ${'─'.repeat(Math.max(0, 56 - section.name.length))}`)
    try {
      await section.run()
    } catch (error) {
      check(section.name, '段执行未抛错', false, String(error?.message || error).slice(0, 200))
    }
    if (SLOW) await sleep(400)
  }
} catch (error) {
  console.error(`\n环境问题：${error?.message || error}`)
  exitCode = 2
} finally {
  try { ws?.close() } catch { /* gone */ }
  try { child?.kill() } catch { /* gone */ }
  if (!KEEP) { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}

const failed = checks.filter((c) => !c.pass)
const ran = checks.filter((c) => !c.skipped)
console.log(`\n${failed.length === 0 ? '全部通过' : `${failed.length} 项失败`}（${ran.length - failed.length}/${ran.length}）`)
if (failed.length > 0) {
  console.log('失败项：')
  for (const f of failed) console.log(`  - ${f.section}.${f.name}`)
  exitCode = 1
}
process.exit(exitCode)
