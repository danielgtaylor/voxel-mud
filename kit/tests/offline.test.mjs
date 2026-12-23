import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'
import { writeWorker } from '../modules/tools/offline.mjs'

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
        assert.equal(req.cache, 'reload')
      }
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
  saved.delete(scope + 'index.js')
  assert.equal(await dispatch('fetch', { request: new Request(scope + 'index.js') }), 'network')
  state.fail = true
  await check()
  state.fail = false
  await check()
  assert.deepEqual(answers, [true, false, true])
  assert.ok(saved.has(scope + 'index.js'))
})
