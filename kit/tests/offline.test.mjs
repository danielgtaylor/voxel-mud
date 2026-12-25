import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'
import { writeWorker } from '../modules/tools/offline.mjs'
import { refreshWhenVisible, watchOffline } from '../modules/web/offline.ts'

const scope = 'https://example.test/tools/piano/'
const prefix = 'piano:' + scope + ':'
function setup(t, immediate = false) {
  const dir = mkdtempSync(join(tmpdir(), 'vmkit-offline-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const files = ['index.html', 'index.js']
  for (const file of files) writeFileSync(join(dir, file), file)
  function build() {
    writeWorker(dir, { files, prefix: 'piano:', immediate })
    return readFileSync(join(dir, 'offline.js'), 'utf8')
  }
  const code = build()
  const events = {}
  const saved = new Set()
  const state = { downloads: 0, skipped: false, removed: [], fail: false }
  const cache = {
    keys: async () => Array.from(saved, url => ({ url })),
    async addAll(requests) {
      state.downloads++
      for (const req of requests) {
        assert.match(req.integrity, /^sha256-/)
        assert.equal(req.cache, 'no-cache')
      }
      state.requested = Array.from(requests, req => req.url)
      if (state.fail) throw Error('Partial deploy')
      for (const req of requests) saved.add(req.url)
    },
  }
  const caches = {
    async open(name) { state.current = name; return cache },
    async keys() { return [state.current, prefix + 'old', 'piano:https://example.test/:old', 'other'] },
    async delete(key) { state.removed.push(key) },
    async match(key, { cacheName }) {
      assert.equal(cacheName, state.current)
      if (saved.has(key)) return key
    },
  }
  const self = {
    registration: { scope },
    clients: { claim() {} },
    skipWaiting() { state.skipped = true },
    addEventListener(name, listener) { events[name] = listener },
  }
  runInNewContext(code, { self, caches, URL, Request, fetch: async () => 'network' })
  function dispatch(name, data = {}) {
    let result
    events[name]({ waitUntil(p) { result = p }, respondWith(p) { result = p }, ...data })
    return result
  }
  return { dispatch, saved, state, code, build, dir }
}

test('scope cleanup and GET routing leave unrelated apps and user files alone', async t => {
  const { dispatch, state, code, build, dir } = setup(t)
  await dispatch('install')
  assert.equal(state.skipped, false)
  await dispatch('activate')
  assert.deepEqual(state.removed, [prefix + 'old'])
  const get = (path, method = 'GET') => dispatch('fetch', { request: new Request(scope + path, { method }) })
  assert.equal(await get('?x=5#copy'), scope + 'index.html')
  assert.equal(await get('index.js?t=2'), scope + 'index.js')
  assert.equal(get('draft.json'), undefined)
  assert.equal(get('index.js', 'POST'), undefined)
  assert.equal(build(), code)
  writeFileSync(join(dir, 'index.js'), 'updated')
  assert.notEqual(build(), code)
})

test('a partial deploy blocks activation and offline confirmation retries evicted files', async t => {
  const { dispatch, state, saved } = setup(t, true)
  state.fail = true
  await assert.rejects(dispatch('install'), /Partial deploy/)
  assert.equal(state.skipped, false)
  state.fail = false
  await dispatch('install')
  assert.equal(state.skipped, true)
  const answers = []
  const check = () => dispatch('message', { data: 'check-offline', ports: [{ postMessage: x => answers.push(x) }] })
  await check()
  assert.equal(state.downloads, 2)
  assert.deepEqual(state.requested, [scope + 'index.html', scope + 'index.js'])
  saved.delete(scope + 'index.js')
  assert.equal(await dispatch('fetch', { request: new Request(scope + 'index.js') }), 'network')
  state.fail = true
  await check()
  state.fail = false
  await check()
  assert.deepEqual(answers, [true, false, true])
  assert.ok(saved.has(scope + 'index.js'))
  assert.deepEqual(state.requested, [scope + 'index.js'], 'only the missing file is fetched')
})

// Just enough of a page to drive registration, the reply port and visibility.
function browser(t, { updated = async () => {} } = {}) {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const timers = []
  const window = { isSecureContext: true, setTimeout: (run, delay) => { timers.push({ run, delay }) } }
  const state = { timers, updates: 0, port: undefined }
  const registration = Object.assign(new EventTarget(), {
    scope, active: null, waiting: null, installing: null,
    update() { state.updates++; return updated() },
  })
  const worker = { postMessage(_, [port]) { state.port = port } }
  let activate
  const ready = new Promise(resolve => {
    activate = () => { registration.active = worker; resolve(registration) }
  })
  const previous = navigator.serviceWorker
  Object.assign(globalThis, { window, document })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true, value: { ready, register: async () => registration },
  })
  t.after(() => {
    state.port?.close()
    delete globalThis.window
    delete globalThis.document
    if (previous === undefined) delete navigator.serviceWorker
  })
  async function show(visibilityState = 'visible') {
    document.visibilityState = visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
  }
  return { state, registration, activate, show }
}
const settle = () => new Promise(resolve => setImmediate(resolve))
async function until(check) {
  for (let i = 0; i < 200 && !check(); i++) await settle()
  assert.ok(check())
}

test('a slow install keeps preparing and a late answer corrects the timeout', async t => {
  const { state, activate } = browser(t)
  const reports = []
  const stop = watchOffline('offline.js', x => reports.push(x))
  await settle()
  assert.equal(state.timers.length, 0, 'the limit starts with the check, not the install')
  assert.equal(reports.at(-1), 'preparing')
  activate()
  await settle()
  assert.deepEqual(state.timers.map(x => x.delay), [30000])
  state.timers[0].run()
  assert.equal(reports.at(-1), 'unavailable')
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  stop()
})

test('stopping silences late answers and visibility checks', async t => {
  const { state, activate, show } = browser(t)
  const reports = []
  const stop = watchOffline('offline.js', x => reports.push(x))
  activate()
  await settle()
  stop()
  const count = reports.length
  state.port.postMessage(true)
  state.timers[0].run()
  await show()
  for (let i = 0; i < 5; i++) await settle()
  assert.equal(reports.length, count)
  assert.equal(state.updates, 0)
})

test('becoming visible checks for updates at most once an hour', async t => {
  let offline = true
  const { state, registration, show } = browser(t, {
    updated: async () => { if (offline) throw Error('Offline') },
  })
  let now = 1e12
  t.mock.method(Date, 'now', () => now)
  const stop = refreshWhenVisible(registration)
  await show('hidden')
  assert.equal(state.updates, 0)
  await show()
  offline = false
  await show()
  assert.equal(state.updates, 2, 'a failed check does not use up the hour')
  now += 3599999
  await show()
  assert.equal(state.updates, 2)
  now += 1
  await show()
  assert.equal(state.updates, 3)
  stop()
  now += 3600000
  await show()
  assert.equal(state.updates, 3)
})
