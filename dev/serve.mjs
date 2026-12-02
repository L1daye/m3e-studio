import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

const root = resolve(process.argv[2] ?? '.')
const port = Number(process.argv[3] ?? 4317)
const host = process.env.HOST || '127.0.0.1'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

// 浏览器把从组件里读到的剪影回传，这里落盘成 shapes.json。
// 固化之后就不再依赖"能不能读到组件内部样式"这种运行时不确定性。
async function bake(request, response) {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > 2_000_000) { response.writeHead(413).end('too large'); return }
  }
  try {
    const parsed = JSON.parse(body)
    const count = Object.keys(parsed).length
    if (count === 0) { response.writeHead(400).end('empty'); return }
    await writeFile(join(root, 'shapes.json'), `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok: true, count }))
    console.log(`baked ${count} shapes → shapes.json`)
  } catch (error) {
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error?.message || error))
  }
}

createServer(async (request, response) => {
  try {
    if (request.method === 'POST' && new URL(request.url, 'http://localhost').pathname === '/bake') {
      await bake(request, response)
      return
    }
    const url = new URL(request.url, 'http://localhost')
    let pathname = decodeURIComponent(url.pathname)
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = resolve(root, `.${pathname}`)
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(403).end('forbidden')
      return
    }
    const data = await readFile(file)
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    response.end(data)
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found')
  }
}).listen(port, host, () => console.log(`m3e-studio on http://127.0.0.1:${port}/`))
