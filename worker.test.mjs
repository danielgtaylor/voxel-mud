import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from './worker.js'

test('HTTP and www redirect to the secure launcher, preserving paths and queries', async () => {
  for (const base of ['http://voxelmud.com', 'http://www.voxelmud.com', 'https://www.voxelmud.com']) {
    const res = await worker.fetch(new Request(base + '/assets/rift.jpg?v=1'))
    assert.equal(res.status, 308)
    assert.equal(res.headers.get('Location'), 'https://voxelmud.com/assets/rift.jpg?v=1')
  }
})

test('new Pages deployments can update scripts without a Cloudflare purge', async t => {
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(target, 'https://danielgtaylor.github.io/voxel-mud/app.js')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.headers.get('If-None-Match'), '"v1"')
    return new Response(null, { status: 304 })
  })
  const res = await worker.fetch(new Request('https://voxelmud.com/app.js', {
    headers: { 'If-None-Match': '"v1"' }
  }))
  assert.equal(res.status, 304)
})

test('the worker streams video ranges from Pages without passing credentials', async t => {
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(target, 'https://danielgtaylor.github.io/voxel-mud/assets/drip.mp4')
    assert.equal(options.redirect, 'manual')
    assert.deepEqual(Object.fromEntries(options.headers), { range: 'bytes=0-2' })
    return new Response('abc', { status: 206 })
  })
  const res = await worker.fetch(new Request('https://voxelmud.com/assets/drip.mp4', {
    headers: { Range: 'bytes=0-2', Cookie: 'private', Authorization: 'private' }
  }))
  assert.equal(res.status, 206)
  assert.equal(await res.text(), 'abc')
})

test('Pages directory redirects keep the secure launcher domain and query', async t => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.redirect('https://danielgtaylor.github.io/voxel-mud/assets/?v=1', 301))
  const res = await worker.fetch(new Request('https://voxelmud.com/assets?v=1'))
  assert.equal(res.status, 308)
  assert.equal(res.headers.get('Location'), 'https://voxelmud.com/assets/?v=1')
})

const page = { Accept: 'text/html,*/*;q=0.8', 'Sec-Fetch-Dest': 'document' }
const outages = [
  async () => new Response('raw upstream error', { status: 503 }),
  async () => { throw new TypeError('network') },
]

test('an outage retries a page once, then links to the apps', async t => {
  for (const outage of outages) {
    for (const headers of [page, { Accept: page.Accept }]) {
      const upstream = t.mock.method(globalThis, 'fetch', outage)
      const res = await worker.fetch(new Request('https://voxelmud.com/?x=<script>', { headers }))
      assert.equal(upstream.mock.callCount(), 2)
      assert.equal(res.status, 503)
      assert.equal(res.headers.get('Cache-Control'), 'no-store')
      assert.match(res.headers.get('Content-Type'), /^text\/html/)
      const html = await res.text()
      for (const app of ['rift', 'drip', 'prism']) assert.ok(html.includes('href="https://' + app + '.voxelmud.com/"'))
      assert.ok(!html.includes('raw upstream error') && !html.includes('<script'))
      upstream.mock.restore()
    }
    const upstream = t.mock.method(globalThis, 'fetch', outage)
    const head = await worker.fetch(new Request('https://voxelmud.com/', { method: 'HEAD', headers: page }))
    assert.equal(head.status, 503)
    assert.equal(head.body, null)
    assert.ok(upstream.mock.calls.every(call => call.arguments[1].method === 'HEAD'))
    upstream.mock.restore()
  }
})

test('a page recovers on the retry and an ordinary 404 passes straight through', async t => {
  const replies = [new Response('busy', { status: 502 }), new Response('home')]
  const upstream = t.mock.method(globalThis, 'fetch', async () => replies.shift())
  const res = await worker.fetch(new Request('https://voxelmud.com/', { headers: page }))
  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'home')
  replies.push(new Response('not here', { status: 404 }))
  const missing = await worker.fetch(new Request('https://voxelmud.com/nope', { headers: page }))
  assert.equal(missing.status, 404)
  assert.equal(await missing.text(), 'not here')
  assert.equal(upstream.mock.callCount(), 3)
})

test('scripts and video ranges fail without a retry or an HTML body', async t => {
  for (const [n, outage] of outages.entries()) {
    for (const headers of [{ 'Sec-Fetch-Dest': 'script', Accept: '*/*' }, { ...page, Range: 'bytes=0-2' }]) {
      const upstream = t.mock.method(globalThis, 'fetch', outage)
      const res = await worker.fetch(new Request('https://voxelmud.com/app.js', { headers }))
      assert.equal(upstream.mock.callCount(), 1)
      assert.equal(res.status, n ? 502 : 503)
      assert.ok(!(await res.text()).includes('<html'))
      upstream.mock.restore()
    }
  }
})

test('unsupported methods and upstream redirect loops stop at the worker', async t => {
  const request = new Request('https://voxelmud.com/')
  assert.equal((await worker.fetch(new Request(request, { method: 'POST' }))).status, 405)
  t.mock.method(globalThis, 'fetch', async () => Response.redirect(request.url))
  assert.equal((await worker.fetch(request)).status, 502)
})
