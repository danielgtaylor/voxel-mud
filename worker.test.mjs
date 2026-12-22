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

test('unsupported methods and upstream redirect loops stop at the worker', async t => {
  const request = new Request('https://voxelmud.com/')
  assert.equal((await worker.fetch(new Request(request, { method: 'POST' }))).status, 405)
  t.mock.method(globalThis, 'fetch', async () => Response.redirect(request.url))
  assert.equal((await worker.fetch(request)).status, 502)
})
