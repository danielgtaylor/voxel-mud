import test from 'node:test'
import assert from 'node:assert/strict'
import { position, parameter, touchAxis, beginGesture, trackpadForce, dragPointer, fineTravel } from '../modules/web/controls.ts'
import { saveFile, shareFile } from '../modules/web/files.ts'

test('scales stay bounded, preserve endpoints and round trip', () => {
  for (const [curve, min, max] of [['log', 20, 20000], ['cubic', 0, 1], ['linear', -7, 3]]) {
    assert.equal(parameter(-1, min, max, curve), min)
    assert.equal(parameter(2, min, max, curve), max)
    for (let i = 0; i <= 100; ++i) {
      const value = parameter(i / 100, min, max, curve)
      assert.ok(Math.abs(position(value, min, max, curve) - i / 100) < 1e-12)
    }
  }
  assert.equal(parameter(.5, 1, 100, 'log'), 10)
  assert.equal(position(1, 0, 8, 'cubic'), .5)
})

test('touch slop, scroll ties and missing pressure are unambiguous', () => {
  assert.equal(touchAxis(7, -7), undefined)
  assert.equal(touchAxis(8, -8), 'y')
  assert.equal(touchAxis(-9, 8), 'x')
  assert.equal(trackpadForce(1, 1, 1), undefined)
  assert.equal(trackpadForce(NaN), undefined)
  assert.equal(trackpadForce(-1), 0)
  assert.equal(trackpadForce(2, 1, 3), .5)
  assert.equal(trackpadForce(10), 1)
})

test('one history marker per changed gesture, none on pointer down', () => {
  let marks = 0
  const move = beginGesture(() => marks++)
  assert.equal(marks, 0)
  move()
  move()
  assert.equal(marks, 1)
})

test('fine travel starts relative and never jumps when Shift changes', () => {
  const travel = fineTravel(10, false, -50, 50)
  assert.equal(travel(30, false), 20)
  assert.equal(travel(30, true), 20)
  assert.equal(travel(50, true), 25)
  assert.equal(travel(50, false), 25)
  assert.equal(travel(60, false), 35)
  // Overshoot follows the pointer back, but isn't magnified by fine mode.
  assert.equal(travel(125, false), 100)
  assert.equal(travel(75, false), 50)
  assert.equal(travel(125, false), 100)
  assert.equal(travel(121, true), 49)
  assert.equal(fineTravel(0, true, -50, 50)(8, true), 2)
})

test('capture ignores other pointers and releases once even when interrupted', () => {
  globalThis.window = new EventTarget()
  try {
    const pointer = (type, id) => Object.assign(new Event(type), { pointerId: id, clientX: 4, clientY: 8 })
    const events = []
    dragPointer({
      setPointerCapture: id => events.push(id), hasPointerCapture: () => true,
      releasePointerCapture: id => events.push(-id),
    }, { pointerId: 7, clientX: 1, clientY: 2 }, (x, y) => events.push([x,y]), e => events.push(e.type))
    for (const [type, id] of [['pointerup', 5], ['pointermove', 7], ['pointercancel', 7],
      ['lostpointercapture', 7], ['pointermove', 7]]) window.dispatchEvent(pointer(type, id))
    assert.deepEqual(events, [7, [3, 6], -7, 'pointercancel'])
  } finally { delete globalThis.window }
})

test('native cancellation and pre-aborted exports do not download', async () => {
  const file = new Blob(['data'])
  let calls = 0
  const bridge = async (blob, name) => {
    calls++
    assert.equal(blob, file)
    assert.equal(name, 'image.svg')
    return false
  }
  await assert.rejects(saveFile(file, 'image.svg', bridge), { name: 'AbortError' })
  await assert.rejects(saveFile(file, 'image.svg', bridge, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(calls, 1)
})

test('sharing distinguishes dismissal, missing activation and unavailable sharing', async () => {
  const file = new File(['data'], 'example.json')
  assert.equal(await shareFile(file), 'download')
  navigator.canShare = ({ files }) => files[0] === file
  try {
    navigator.share = async () => { throw new DOMException('cancel', 'AbortError') }
    assert.equal(await shareFile(file), 'cancelled')
    navigator.share = async () => { throw new DOMException('activation', 'NotAllowedError') }
    assert.equal(await shareFile(file), 'tap')
    navigator.share = async () => {}
    assert.equal(await shareFile(file), 'done')
  } finally {
    delete navigator.share
    delete navigator.canShare
  }
})
