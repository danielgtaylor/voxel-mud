// Open a finished build in Chrome on a phone-sized touch screen, then reload it
// with the server gone. Runs locally and uploads nothing. See README.md.
import { once } from 'node:events'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve, sep } from 'node:path'

const [directory, ready, tap, expected] = process.argv.slice(2)
const core = process.env.PLAYWRIGHT_CORE
if (!core || !directory || !ready || (tap && !expected))
  throw Error('Usage: PLAYWRIGHT_CORE=<path/to/playwright-core> node kit/smoke.mjs <built-directory> <ready-selector> [<silent-tap-selector> <expected-selector>]')
const { chromium } = createRequire(import.meta.url)(resolve(core))
const root = realpathSync(directory)
readFileSync(join(root, 'index.html')) // Fail early if the app isn't built.
// A build that ships a worker must register it. Never skip that silently.
const worker = readdirSync(root).find(name => /\.m?js$/.test(name) &&
  /addEventListener\(\s*["'`]install["'`]|\boninstall\s*=/.test(readFileSync(join(root, name), 'utf8')))

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.wgsl': 'text/plain',
}
// A nested path catches root-relative URLs, which break on project Pages.
const mount = '/app/'
const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const parts = path.slice(mount.length).split('/')
    if (!path.startsWith(mount) || parts.some(p => p.startsWith('.') || p.includes('\\'))) throw Error('Not found')
    if (parts.at(-1) === '') parts[parts.length - 1] = 'index.html'
    const file = await realpath(join(root, ...parts))
    if (!file.startsWith(root + sep)) throw Error('Not found')
    const bytes = await readFile(file)
    // no-store: only the service worker can satisfy the offline reload.
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': bytes.length, 'Cache-Control': 'no-store',
    }).end(req.method === 'HEAD' ? undefined : bytes)
  } catch { res.writeHead(404).end() }
})

// Swallow the test touch before any app listener sees it. This proves the
// control is on screen and uncovered without starting sound or a preview.
function shield() {
  const state = window.__kitTouch = { on: false, path: [] }
  for (const type of ['pointerover', 'pointerenter', 'pointerdown', 'pointerup', 'touchstart',
    'touchend', 'mousedown', 'mouseup', 'click']) {
    window.addEventListener(type, event => {
      if (!state.on) return
      if (type === 'touchstart') state.path = event.composedPath()
      event.preventDefault()
      event.stopImmediatePropagation()
    }, { capture: true, passive: false })
  }
}

const timeout = 30000
const errors = []
let browser
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  })
  await context.addInitScript(shield)
  const page = await context.newPage()
  page.setDefaultTimeout(timeout)
  page.on('pageerror', error => errors.push(error.stack || error.message))

  async function touch(locator) {
    await locator.scrollIntoViewIfNeeded()
    const box = await locator.boundingBox()
    if (!box) throw Error('No visible area to touch')
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  }
  async function verify(stage) {
    const ui = page.locator(ready).first()
    await ui.waitFor({ state: 'visible' })
    // Entrance animations may still be moving or covering the control.
    const deadline = Date.now() + 10000
    for (;;) {
      await page.evaluate(() => Object.assign(window.__kitTouch, { on: true, path: [] }))
      await touch(ui)
      const hit = await ui.evaluate(el => {
        window.__kitTouch.on = false
        return window.__kitTouch.path.includes(el)
      })
      if (hit) break
      if (Date.now() > deadline) throw Error(stage + ': touch did not reach ' + ready)
      await page.waitForTimeout(250)
    }
    // Let errors from the first frames arrive.
    await page.waitForTimeout(300)
    if (errors.length) throw Error(stage + ': the page reported errors')
    console.log('Passed', stage)
  }

  await page.goto('http://127.0.0.1:' + server.address().port + mount)
  await verify('load and touch')

  if (worker) {
    // Poll inside evaluate. waitForFunction needs eval, which an app's content
    // security policy may block.
    const active = await page.evaluate(async limit => {
      const deadline = Date.now() + limit
      while (Date.now() < deadline) {
        const registration = await navigator.serviceWorker.getRegistration()
        if (registration?.active?.state === 'activated') return true
        await new Promise(done => setTimeout(done, 100))
      }
      return false
    }, timeout)
    if (!active) throw Error(worker + ' did not activate')
    server.close()
    server.closeAllConnections()
    await context.setOffline(true)
    await page.reload()
    await verify('offline reload and touch')
  } else console.log('Skipped offline reload: no service worker in this build')

  if (tap) {
    const result = page.locator(expected).first()
    if (await result.isVisible()) throw Error(expected + ' is already visible before the tap')
    const control = page.locator(tap).first()
    await control.waitFor({ state: 'visible' })
    await touch(control)
    await result.waitFor({ state: 'visible' })
    await page.waitForTimeout(300)
    if (errors.length) throw Error('The page reported errors after the tap')
    console.log('Passed tap response')
  }
} catch (error) {
  if (!errors.length) throw error
  throw Error(error.message + '\n' + errors.join('\n'), { cause: error })
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
}
