// lib/pure.js 的单测：只测纯函数，不起浏览器、不碰 DOM。
// 跑法：node --test lib/
// 断言的边界值都是实测出来的（过冲峰值、WCAG 阈值、存档白名单），不是拍脑袋。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  easingPoints, curveStats, settleScheme, limitConstraints, normalizeLimits,
  sanitizePalettes, paletteKey, luminanceOf, contrastRatioOf, BRIEF_CONSTRAINTS,
  checkBriefVersion, BRIEF_SCHEMA_VERSION,
  encodeBriefParam, decodeBriefParam, briefParamOf, BRIEF_LINK_MAX,
  VETOES, VETO_IDS, vetoConstraints, parseVetoes, parseLimits, referenceLayout, roleOf,
  BRIEF_FIELD_DOCS, briefFields,
} from './pure.js'

/* ---------------- 动效曲线 ---------------- */
test('easingPoints: 解析 linear(...) 分段采样', () => {
  const e = easingPoints('500ms linear(0, 1.0152 100%)')
  assert.equal(e.duration, 500)
  assert.ok(e.points.length >= 2)
  assert.equal(e.points[0].y, 0)
  assert.equal(e.points.at(-1).y, 1.0152)
})

test('easingPoints: 解析 cubic-bezier 并采样出 49 个点', () => {
  const e = easingPoints('350ms cubic-bezier(.2, 0, 0, 1)')
  assert.equal(e.duration, 350)
  assert.equal(e.points.length, 49)
})

test('easingPoints: 认不出的一律 null（不抛错）', () => {
  assert.equal(easingPoints(''), null)
  assert.equal(easingPoints(undefined), null)
  assert.equal(easingPoints('not-an-easing'), null)
})

test('curveStats: 峰值按实测过冲计算，不足两点返回 null', () => {
  const e = easingPoints('500ms linear(0, 1.0152 50%, 1 100%)')
  assert.deepEqual(curveStats(e), { duration: 500, overshoot: 2 })
  assert.equal(curveStats(null), null)
  assert.equal(curveStats({ duration: 100, points: [{ x: 0, y: 0 }] }), null)
})

/* ---------------- brief ---------------- */
test('settleScheme: 非 auto 原样返回，auto 按系统深浅落地', () => {
  assert.equal(settleScheme('dark'), 'dark')
  assert.equal(settleScheme('light'), 'light')
  assert.equal(settleScheme('auto', true), 'light')
  assert.equal(settleScheme('auto', false), 'dark')
})

test('BRIEF_CONSTRAINTS: 四条铁律顺序固定', () => {
  assert.deepEqual(BRIEF_CONSTRAINTS, [
    'color-tokens-only', 'derived-color-color-mix-only',
    'no-filter-hue-rotate-hsl-raw-hex', 'use-every-listed-component',
  ])
})

/* ---------------- 数量预算 ---------------- */
test('limitConstraints: 只写正数，0 与缺省不出现', () => {
  assert.deepEqual(limitConstraints({ shapes: 3, components: 0, roles: 2 }), ['shapes<=3', 'roles<=2'])
  assert.deepEqual(limitConstraints({}), [])
  assert.deepEqual(limitConstraints(undefined), [])
})

test('normalizeLimits: 非正数/非数字/超 999 一律归一成 0', () => {
  assert.deepEqual(normalizeLimits({ shapes: 5, components: '4', roles: 0 }), { shapes: 5, components: 4, roles: 0 })
  assert.deepEqual(normalizeLimits({ shapes: -2, components: 9999, roles: 'x' }), { shapes: 0, components: 999, roles: 0 })
  assert.deepEqual(normalizeLimits(null), { shapes: 0, components: 0, roles: 0 })
})

/* ---------------- 配色存档 ---------------- */
const good = { color: '#7c5cff', variant: 'expressive', contrast: 'standard', scheme: 'dark' }

test('sanitizePalettes: 白名单过滤坏存档，pick 缺省为 true', () => {
  const out = sanitizePalettes([
    good,
    { ...good, color: 'red' },              // 非 #rrggbb
    { ...good, variant: 'nope' },           // 词表外
    { ...good, pick: false },
    null,
  ])
  assert.equal(out.length, 2)
  assert.equal(out[0].pick, true)
  assert.equal(out[1].pick, false)
})

test('sanitizePalettes: 保存套数不设上限', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ ...good, color: '#00000' + (i % 10) }))
  assert.equal(sanitizePalettes(many).length, 10)
})

test('sanitizePalettes: 非数组返回空数组', () => {
  assert.deepEqual(sanitizePalettes(null), [])
  assert.deepEqual(sanitizePalettes('{}'), [])
})

test('paletteKey: 四元组合成稳定键', () => {
  assert.equal(paletteKey(good), '#7c5cff|expressive|standard|dark')
})

/* ---------------- 对比度 ---------------- */
test('luminanceOf: 黑白极值', () => {
  assert.equal(luminanceOf([0, 0, 0]), 0)
  assert.ok(Math.abs(luminanceOf([255, 255, 255]) - 1) < 1e-9)
})

test('contrastRatioOf: 黑白 21:1，同色 1:1', () => {
  assert.ok(Math.abs(contrastRatioOf([0, 0, 0], [255, 255, 255]) - 21) < 1e-6)
  assert.ok(Math.abs(contrastRatioOf([120, 120, 120], [120, 120, 120]) - 1) < 1e-9)
})

/* ---------------- brief 版本 ---------------- */
test('checkBriefVersion: 缺 v 按 v1 读且标 legacy', () => {
  const r = checkBriefVersion({ color: '#7c5cff' })
  assert.equal(r.ok, true)
  assert.equal(r.version, BRIEF_SCHEMA_VERSION)
  assert.equal(r.legacy, true)
})

test('checkBriefVersion: 当前版本通过且不是 legacy', () => {
  const r = checkBriefVersion({ v: BRIEF_SCHEMA_VERSION })
  assert.deepEqual(r, { ok: true, version: BRIEF_SCHEMA_VERSION, legacy: false })
})

test('checkBriefVersion: 更高版本被拒并说明"比本工具新"', () => {
  const r = checkBriefVersion({ v: BRIEF_SCHEMA_VERSION + 1 })
  assert.equal(r.ok, false)
  assert.match(r.problem, /比本工具新/)
})

test('checkBriefVersion: 更低版本被拒并说明"比本工具旧"', () => {
  const r = checkBriefVersion({ v: 0 })
  assert.equal(r.ok, false)
  assert.match(r.problem, /比本工具旧/)
})

test('checkBriefVersion: 非整数被拒', () => {
  assert.equal(checkBriefVersion({ v: '1' }).ok, false)
  assert.equal(checkBriefVersion({ v: 1.5 }).ok, false)
  assert.equal(checkBriefVersion({ v: null }).ok, false)
  assert.equal(checkBriefVersion(null).legacy, true)
})

/* ---------------- brief 链接 ---------------- */
const sampleBrief = { v: 1, color: '#7c5cff', variant: 'expressive', contrast: 'standard', scheme: 'dark', motion: 'expressive', spring: 'default', palettes: [], font: { family: 'system', size: 15, weight: 400 }, shapes: ['4-leaf-clover', 'gem'], components: ['m3e-switch'], constraints: [...BRIEF_CONSTRAINTS], generatedBy: { name: 'm3e-studio', app: '1.1.0', theme: '@m3e/web@2.13.8' } }

test('encode/decode: 往返后与原 brief 完全一致', async () => {
  const enc = await encodeBriefParam(sampleBrief)
  assert.equal(enc.ok, true)
  assert.ok(enc.length < 500, 'a default brief should stay far under the ceiling')
  const back = await decodeBriefParam(enc.param)
  assert.deepEqual(back, sampleBrief)
})

test('encode/decode: 压缩后显著小于 JSON', async () => {
  const enc = await encodeBriefParam(sampleBrief)
  assert.ok(enc.length < JSON.stringify(sampleBrief).length, 'deflate must beat raw JSON for a brief')
})

test('decode: 损坏的 base64url 直接报错，不返回半个对象', async () => {
  await assert.rejects(() => decodeBriefParam('!!!not-base64!!!'), /base64url|解压/)
})

test('decode: 截断的数据报"截断或损坏"', async () => {
  const enc = await encodeBriefParam(sampleBrief)
  const cut = enc.param.slice(0, Math.floor(enc.param.length / 2))
  await assert.rejects(() => decodeBriefParam(cut), /截断|损坏|解压|JSON/)
})

test('decode: 版本不认的 brief 被拒', async () => {
  const enc = await encodeBriefParam({ ...sampleBrief, v: 99 })
  await assert.rejects(() => decodeBriefParam(enc.param), /比本工具新/)
})

test('briefParamOf: 从完整 URL / 纯 fragment 取出参数，非链接返回 null', () => {
  assert.equal(briefParamOf('https://x.test/#docz=AbC-_'), 'AbC-_')
  assert.equal(briefParamOf('#docz=xyz'), 'xyz')
  assert.equal(briefParamOf('https://x.test/#other=1'), null)
  assert.equal(briefParamOf(''), null)
})

/* ---------------- 单条否决 ---------------- */
test('vetoConstraints: 只输出词表内且被选中的，顺序稳定', () => {
  assert.deepEqual(vetoConstraints(new Set(['shadow-glow', 'extra-components'])),
    ['no: extra-components', 'no: shadow-glow'])
  assert.deepEqual(vetoConstraints(['bogus']), [])
  assert.deepEqual(vetoConstraints(undefined), [])
})

test('parseVetoes: 只认 no: 前缀，其余约束原样忽略', () => {
  const list = ['color-tokens-only', 'no: extra-shapes', 'components<=6', 'no:  shadow-glow ']
  assert.deepEqual(parseVetoes(list), ['extra-shapes', 'shadow-glow'])
  assert.deepEqual(parseVetoes(null), [])
})

test('veto 往返：写出去再读回来一致', () => {
  const rejects = new Set(['infinite-animation'])
  assert.deepEqual(parseVetoes(vetoConstraints(rejects)), ['infinite-animation'])
})

/* ---------------- 参考落位 ---------------- */
test('parseLimits: 从 constraints 反解预算', () => {
  assert.deepEqual(parseLimits(['color-tokens-only', 'shapes<=7', 'components<=4']), { shapes: 7, components: 4, roles: 0 })
  assert.deepEqual(parseLimits(null), { shapes: 0, components: 0, roles: 0 })
})

test('roleOf: 按组件名判断它在屏幕上占什么位置', () => {
  assert.equal(roleOf('m3e-app-bar'), 'bar')
  assert.equal(roleOf('m3e-tabs'), 'tabs')
  assert.equal(roleOf('m3e-segmented-button'), 'tabs')
  assert.equal(roleOf('m3e-card'), 'block')
  assert.equal(roleOf('m3e-button'), 'action')
  assert.equal(roleOf('m3e-fab'), 'action')
  assert.equal(roleOf('m3e-text-field'), 'input')
  assert.equal(roleOf('m3e-switch'), 'control')
  assert.equal(roleOf('m3e-circular-progress-indicator'), 'progress')
  assert.equal(roleOf('m3e-snackbar'), 'overlay')
  assert.equal(roleOf('m3e-unknown-thing'), 'other')
})

test('referenceLayout: 每个 zone 有上限，超出折叠成 rest', () => {
  const brief = {
    shapes: [], constraints: [],
    components: ['m3e-card', 'm3e-list', 'm3e-tree', 'm3e-table', 'm3e-carousel', 'm3e-button', 'm3e-fab'],
  }
  const ref = referenceLayout(brief)
  assert.equal(ref.zones.block.length, 3)      // ZONE_CAP.block
  assert.equal(ref.zones.action.length, 2)     // button + fab
  assert.equal(ref.rest, 2)                    // 7 selected - 5 shown
})

test('referenceLayout: 预算截断与 brief 写出去的数字一致', () => {
  const brief = {
    shapes: ['a', 'b', 'c', 'd'], components: ['m3e-card', 'm3e-list'],
    constraints: ['shapes<=2', 'components<=2'],
  }
  const ref = referenceLayout(brief)
  assert.deepEqual(ref.shapes, ['a', 'b'])
  assert.deepEqual(ref.zones.block, ['m3e-card', 'm3e-list'])
  assert.equal(ref.counts.truncated, true)
})

test('referenceLayout: 空 brief 也给出可用骨架', () => {
  const ref = referenceLayout({})
  assert.equal(ref.appBar.title, 'Reference')
  assert.deepEqual(Object.values(ref.zones).flat(), [])
  assert.equal(ref.fab, true)
})

/* ---------------- brief 字段说明 ---------------- */
test('briefFields: 只返回 brief 里真实存在的字段，顺序与词典一致', () => {
  const brief = { v: 1, color: '#7c5cff', shapes: ['gem'], constraints: [] }
  const fields = briefFields(brief)
  assert.deepEqual(fields.map((f) => f.key), ['v', 'color', 'shapes', 'constraints'])
  assert.equal(fields[1].value, '#7c5cff')
  assert.ok(fields.every((f) => f.zh && f.en))
})

test('briefFields: 覆盖 brief() 会写出的每一个键', () => {
  const keys = BRIEF_FIELD_DOCS.map((d) => d.key)
  for (const key of ['v', 'color', 'variant', 'contrast', 'scheme', 'motion', 'spring', 'palettes', 'font', 'shapes', 'components', 'constraints', 'generatedBy']) {
    assert.ok(keys.includes(key), 'missing doc for ' + key)
  }
  assert.deepEqual(briefFields(null), [])
})

test('contrastRatioOf: #777 灰对白约 4.48（AA 边缘，低于 4.5）', () => {
  const ratio = contrastRatioOf([0x77, 0x77, 0x77], [0xff, 0xff, 0xff])
  assert.ok(ratio > 4.4 && ratio < 4.6, `got ${ratio}`)
})
