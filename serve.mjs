// Serve only the public parts of the local checkouts. No proxy or build step.
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import projects from './projects.cjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const apps = new Map([
  ['rift', join(projects.rift, 'dist-web')],
  ['drip', join(projects.drip, 'dist')],
  ['prism', join(projects.prism, 'build/web')],
  ['terrain', join(projects.terrain, 'public')],
])
const files = new Set(['index.html', 'style.css', 'app.js', 'mud.js', 'render.js', 'objects.js', 'glass.js', 'prism.js'])
const downloads = new Map([
  ['Drip-Apple-Silicon.zip', join(root, 'downloads')],
])
const types = {
  '.zip': 'application/zip',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.wgsl': 'text/plain', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
}

const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const parts = path.slice(1).split('/')
    if (parts.some(p => p.startsWith('.') || p.includes('\\'))) return res.writeHead(404).end()
    if (parts.length === 1 && apps.has(parts[0])) {
      return res.writeHead(302, { location: path + '/' }).end()
    }
    if (parts.at(-1) === '') parts[parts.length - 1] = 'index.html'
    let base = root
    const download = parts[0] === 'downloads' && parts.length === 2 && downloads.has(parts[1])
    if (download) {
      parts.shift()
      base = downloads.get(parts[0])
    } else if (apps.has(parts[0])) {
      base = apps.get(parts.shift())
    } else if (parts[0] !== 'assets' && !files.has(parts.join('/'))) {
      return res.writeHead(404).end()
    }
    const file = await realpath(join(base, ...parts))
    if (!file.startsWith((await realpath(base)) + sep)) return res.writeHead(404).end()
    const info = await stat(file)
    if (!info.isFile()) return res.writeHead(404).end()
    const size = info.size
    // Inline video on Safari probes the first bytes before requesting the clip.
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
    const start = range ? Number(range[1]) : 0
    const end = Math.min(size - 1, range?.[2] ? Number(range[2]) : size - 1)
    if (range && start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    if (download) res.setHeader('Content-Disposition', 'attachment; filename="' + parts[0] + '"')
    res.writeHead(range ? 206 : 200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    })
    if (req.method === 'HEAD' || !size) return res.end()
    await pipeline(createReadStream(file, { start, end }), res)
  } catch {
    if (res.headersSent) return res.destroy()
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('No local build at this path.')
  }
})

const port = Number(process.argv[2] ?? 4781)
server.listen(port, '127.0.0.1', () => console.log('VoxelMud at http://127.0.0.1:' + server.address().port))
