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
  const state = { downloads: 0, skipped: false, removed: [], fail: false, hang: false, now: () => 1e12 }
  const cache = {
    keys: async () => Array.from(saved, url => ({ url })),
    async addAll(requests) {
      state.downloads++
      for (const req of requests) {
        assert.match(req.integrity, /^sha256-/)
        assert.equal(req.cache, 'no-cache')
        assert.equal(req.redirect, 'error')
      }
      state.requested = Array.from(requests, req => req.url)
      if (state.hang) await new Promise(() => {})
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
  const registration = { scope }
  const self = {
    registration,
    clients: { claim() {} },
    skipWaiting() { state.skipped = true },
    addEventListener(name, listener) { events[name] = listener },
  }
  const Date = { now: () => state.now() }
  runInNewContext(code, { self, caches, URL, Request, Date, fetch: async () => 'network' })
  function dispatch(name, data = {}) {
    let result
    events[name]({ waitUntil(p) { result = p }, respondWith(p) { result = p }, ...data })
    return result
  }
  return { dispatch, saved, state, code, build, dir, registration }
}

test('scope cleanup and GET routing leave unrelated apps and user files alone', async t => {
  const { dispatch, state, code, build, dir } = setup(t)
  await dispatch('install')
  assert.equal(state.skipped, false)
  await dispatch('activate')
  assert.deepEqual(state.removed, [prefix + 'old'])
  const get = (path, method = 'GET') => dispatch('fetch', { request: new Request(scope + path, { method }) })
  assert.equal(await get('?x=5#copy'), scope)
  assert.equal(await get('index.html'), scope)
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
  assert.deepEqual(state.requested, [scope, scope + 'index.js'], 'the page is saved from the address it was opened at')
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

test('an offline check removes old versions, but not while a newer one is waiting', async t => {
  const { dispatch, state, registration } = setup(t)
  const check = () => dispatch('message', { data: 'check-offline', ports: [{ postMessage() {} }] })
  for (const newer of ['installing', 'waiting']) {
    registration[newer] = {}
    await check()
    assert.deepEqual(state.removed, [])
    registration[newer] = null
  }
  await check()
  assert.deepEqual(state.removed, [prefix + 'old'])
})

test('questions during a repair share one download', async t => {
  const { dispatch, state } = setup(t)
  const answers = []
  const check = () => dispatch('message', { data: 'check-offline', ports: [{ postMessage: x => answers.push(x) }] })
  await Promise.all([check(), check(), check()])
  assert.deepEqual(answers, [true, true, true])
  assert.equal(state.downloads, 1)
})

test('a repair that hangs does not hold up a question asked a minute later', async t => {
  const { dispatch, state } = setup(t)
  let now = 1e12
  state.now = () => now
  const answers = []
  const check = () => dispatch('message', { data: 'check-offline', ports: [{ postMessage: x => answers.push(x) }] })
  state.hang = true
  check()
  await settle()
  state.hang = false
  now += 59999
  check()
  await settle()
  assert.equal(state.downloads, 1)
  now += 1
  await check()
  assert.equal(state.downloads, 2)
  assert.deepEqual(answers, [true])
})

// Just enough of a page to drive registration, the reply port and visibility.
function browser(t, { updated = async () => {}, register = async () => {} } = {}) {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible', baseURI: scope })
  const window = Object.assign(new EventTarget(), { isSecureContext: true })
  const state = { updates: 0, registered: 0, asked: 0, port: undefined }
  const registration = Object.assign(new EventTarget(), {
    scope, active: null, waiting: null, installing: null,
    update() { state.updates++; return updated() },
  })
  const worker = {
    scriptURL: scope + 'offline.js',
    postMessage(_, [port]) { state.asked++; state.port = port },
  }
  let activate
  const ready = new Promise(resolve => {
    activate = () => { registration.active = worker; resolve(registration) }
  })
  const previous = navigator.serviceWorker
  Object.assign(globalThis, { window, document })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true, value: {
      ready,
      async register() { state.registered++; return await register() ?? registration },
      async getRegistration() { return registration.active ? registration : undefined },
    },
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
  function online() { window.dispatchEvent(new Event('online')) }
  // A worker as registration.installing, and a way to move it on.
  function install() {
    const worker = registration.installing = Object.assign(new EventTarget(), { state: 'installing' })
    return next => {
      worker.state = next
      registration.installing = null
      worker.dispatchEvent(new Event('statechange'))
    }
  }
  return { state, registration, activate, show, online, install }
}
const settle = () => new Promise(resolve => setImmediate(resolve))
async function until(check) {
  for (let i = 0; i < 200 && !check(); i++) await settle()
  assert.ok(check())
}

test('a slow install or repair keeps preparing until the worker answers', async t => {
  const { state, activate } = browser(t)
  const reports = []
  const stop = watchOffline('offline.js', x => reports.push(x))
  await settle()
  activate()
  await until(() => state.port)
  assert.deepEqual(reports, ['preparing'])
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  assert.deepEqual(reports, ['preparing', 'ready'])
  stop()
})

test('a worker from an earlier visit answers when registering fails or never settles', async t => {
  for (const register of [async () => { throw TypeError('Offline') }, () => new Promise(() => {})]) {
    const { state, activate } = browser(t, { register })
    const reports = []
    activate()
    const stop = watchOffline('./offline.js', x => reports.push(x))
    await until(() => state.port)
    state.port.postMessage(true)
    await until(() => reports.at(-1) === 'ready')
    assert.deepEqual(reports, ['preparing', 'ready'])
    stop()
  }
})

test('the worker of another app on the same page address is not used', async t => {
  const { state, activate } = browser(t, { register: async () => { throw TypeError('Offline') } })
  const reports = []
  activate()
  const stop = watchOffline('./other.js', x => reports.push(x))
  await until(() => reports.at(-1) === 'unavailable')
  assert.equal(state.asked, 0)
  stop()
})

test('a first install that lost its connection starts again when it returns', async t => {
  let offline = false
  const { state, activate, show, online, install } = browser(t, {
    register: async () => { if (offline) throw TypeError('Offline') },
  })
  const reports = []
  const move = install()
  const stop = watchOffline('offline.js', x => reports.push(x))
  await settle()
  await show()
  assert.equal(state.registered, 1, 'a running install is left alone')
  move('redundant')
  assert.equal(reports.at(-1), 'unavailable')
  offline = true
  await show()
  assert.equal(state.registered, 2)
  assert.deepEqual(reports, ['preparing', 'unavailable'], 'another failed attempt is not reported')
  offline = false
  online()
  await until(() => reports.at(-1) === 'preparing')
  activate()
  await until(() => state.port)
  for (let i = 0; i < 5; i++) await settle()
  assert.equal(state.asked, 1, 'only the last attempt asks')
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  stop()
  online()
  assert.equal(state.registered, 3)
})

test('a worker that was stopped before it answered is asked again', async t => {
  const { state, activate, show } = browser(t)
  const reports = []
  activate()
  const stop = watchOffline('offline.js', x => reports.push(x))
  await until(() => state.port)
  state.port.close()
  await show('hidden')
  assert.equal(state.asked, 1)
  await show()
  assert.equal(state.asked, 2)
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  stop()
})

test('a repair that lost its connection is tried again when it returns', async t => {
  const { state, activate, online } = browser(t)
  const reports = []
  activate()
  const stop = watchOffline('offline.js', x => reports.push(x))
  await until(() => state.port)
  state.port.postMessage(false)
  await until(() => reports.at(-1) === 'unavailable')
  online()
  assert.equal(state.asked, 2)
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  assert.equal(state.registered, 1)
  stop()
})

test('a window whose install failed finds the worker that another window installed', async t => {
  const failed = Object.assign(new EventTarget(), { scope, active: null, waiting: null, installing: null })
  const { state, activate } = browser(t, { register: async () => failed })
  const reports = []
  const stop = watchOffline('./offline.js', x => reports.push(x))
  await settle()
  activate()
  await until(() => state.port)
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  stop()
})

test('an update that waits is reported until it takes over', async t => {
  const { state, registration, activate, install } = browser(t)
  const reports = []
  activate()
  const stop = watchOffline('offline.js', x => reports.push(x))
  await until(() => state.port)
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  const move = install()
  registration.dispatchEvent(new Event('updatefound'))
  registration.waiting = {}
  move('installed')
  assert.deepEqual(reports, ['preparing', 'ready', 'update'])
  stop()
})

test('a new worker is asked when the one before it could not answer', async t => {
  const { state, registration, activate, install } = browser(t)
  const reports = []
  activate()
  const stop = watchOffline('offline.js', x => reports.push(x))
  await until(() => state.port)
  state.port.close()
  const move = install()
  registration.dispatchEvent(new Event('updatefound'))
  move('activated')
  assert.equal(state.asked, 2)
  state.port.postMessage(true)
  await until(() => reports.at(-1) === 'ready')
  stop()
})

test('stopping silences late answers and visibility checks', async t => {
  const { state, activate, show, online } = browser(t)
  const reports = []
  const stop = watchOffline('offline.js', x => reports.push(x))
  activate()
  await until(() => state.port)
  stop()
  const count = reports.length
  state.port.postMessage(true)
  online()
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
