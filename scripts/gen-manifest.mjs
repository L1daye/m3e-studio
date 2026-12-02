// scripts/gen-manifest.mjs — 用 MCP 在**构建期**把编目抓成静态清单，页面运行时不联网、也不调 MCP。
//
//   node scripts/gen-manifest.mjs            → 写 manifest.json
//   M3E_CLI=<path/cli.js> node ...           → 指定 @m3e/mcp 的 CLI（默认找隔壁 dsh-m3e-mcp 的那份）
import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const CLI = process.env.M3E_CLI
  || path.resolve(ROOT, '../dsh-m3e-mcp/node_modules/@m3e/mcp/dist/cli.js')

if (!existsSync(CLI)) {
  console.error(`找不到 @m3e/mcp 的 CLI：${CLI}\n用 M3E_CLI=<cli.js 路径> 指定，或先 npm i @m3e/mcp。`)
  process.exit(1)
}

const child = spawn(process.execPath, [CLI], { stdio: ['pipe', 'pipe', 'inherit'] })
let buffer = ''
let nextId = 1
const pending = new Map()

child.stdout.setEncoding('utf8')
child.stdout.on('data', (chunk) => {
  buffer += chunk
  let index
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index)
    buffer = buffer.slice(index + 1)
    if (!line.trim()) continue
    let message
    try { message = JSON.parse(line) } catch { continue }
    const entry = pending.get(message.id)
    if (!entry) continue
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(String(message.error.message || 'MCP error')))
    else entry.resolve(message.result)
  }
})

const request = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++
  pending.set(id, { resolve, reject })
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
})

const textOf = (result) => (result && Array.isArray(result.content) ? result.content : [])
  .filter((block) => block && block.type === 'text')
  .map((block) => block.text)
  .join('\n')

await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'm3e-studio-manifest', version: '0.1.0' } })
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`)

const listed = await request('tools/list', {})
const catalogText = textOf(await request('tools/call', { name: 'list_components', arguments: {} }))
const shapeText = textOf(await request('tools/call', { name: 'get_component', arguments: { name: 'shape' } }))

// 组件清单：每行形如 "- m3e-chip: A non-interactive chip ..."
const components = catalogText.split('\n')
  .map((line) => /^-\s+(m3e-[a-z0-9-]+):\s*(.*)$/.exec(line.trim()))
  .filter(Boolean)
  .map((match) => ({ tag: match[1], name: match[1].slice(4), description: match[2] }))

// 形状名：从 m3e-shape 的文档里抓 —— 那段是折行的，必须取「sourced from」到「Refer to」之间整块，
// 只抓一行会漏掉大部分（第一次就只拿到 9 个）。
const shapeSection = shapeText.split(/Refer to the Material Shape library/i)[0]
const shapeNames = [...new Set((shapeSection.match(/`([a-z0-9-]+)`/g) ?? []).map((token) => token.slice(1, -1)))]
  .filter((name) => name.length > 2 && !name.startsWith('m3e-'))

if (shapeNames.length < 10) {
  console.error(`形状解析只拿到 ${shapeNames.length} 个，检查 get_component("shape") 的输出格式。`)
  process.exit(1)
}

const manifest = {
  generatedAt: new Date().toISOString(),
  source: { cli: CLI.replace(/\\/g, '/'), serverVersion: null, tools: listed.tools.map((tool) => tool.name) },
  components,
  shapes: shapeNames,
}

await writeFile(path.join(ROOT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`manifest.json：${components.length} 个组件 · ${shapeNames.length} 个形状 → ${path.join(ROOT, 'manifest.json')}`)

// ---- 组件级 CSS 变量清单（tokens.json） -----------------------------------------------
// list_css_properties 不带参数时会截断（实测一万多字符就停了，末尾写"… N more"），
// 所以按组件逐个问一遍：145 次 stdio 往返，构建期几秒钟，换来的是一份完整清单。
//
// 语义层（--md-sys-*）不进这个文件 —— 那是 m3e-theme 现场算的，页面自己读实时值即可。
const cssProperties = []
const seen = new Set()
for (const item of components) {
  let text = ''
  try {
    text = textOf(await request('tools/call', { name: 'list_css_properties', arguments: { component: item.tag } }))
  } catch (error) {
    console.warn(`  ! ${item.tag}: ${String(error?.message || error)}`)
    continue
  }
  for (const line of text.split('\n')) {
    const match = /^-\s+(\S+)\s+`([^`]+)`:\s*(.*)$/.exec(line.trim())
    if (!match) continue
    const key = `${match[1]}::${match[2]}`
    if (seen.has(key)) continue
    seen.add(key)
    cssProperties.push({ component: match[1], name: match[2], description: match[3] })
  }
}

const tokens = { generatedAt: new Date().toISOString(), count: cssProperties.length, tokens: cssProperties }
await writeFile(path.join(ROOT, 'tokens.json'), `${JSON.stringify(tokens)}\n`, 'utf8')
console.log(`tokens.json：${cssProperties.length} 条组件级变量 → ${path.join(ROOT, 'tokens.json')}`)
child.kill()
process.exit(0)
