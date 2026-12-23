import test from 'node:test'
import assert from 'node:assert/strict'
import { sliderRanges } from '../modules/web/linkedSlider.ts'

test('opposing ranges meet and keep stable source indices', () => {
  const sources = [{ depth: 21 }, { depth: -35 }]
  const { bands, total, stacked, reverse } = sliderRanges(sources)
  assert.deepEqual(bands, [[[0, 21]], [[-35, 0]]])
  assert.deepEqual(total, [])
  assert.equal(stacked, false)
  assert.equal(reverse, true)
  assert.equal(sliderRanges(sources.toReversed()).reverse, false)
  assert.equal(sliderRanges([sources[0], { depth: 0 }]).reverse, false)
  assert.deepEqual(sliderRanges([]).bands, [])
  assert.throws(() => sliderRanges([...sources, ...sources]), /two sources/)
})

test('same-direction ranges stack and the envelope covers the combined travel', () => {
  const ranges = sliderRanges([{ depth: 34 }, { depth: 23 }])
  assert.deepEqual(ranges.bands, [[[0, 34]], [[0, 23]]])
  assert.deepEqual(ranges.total, [[0, 57]])
  assert.equal(ranges.stacked, true)
  assert.equal(ranges.reverse, false)
  assert.deepEqual(sliderRanges([{ depth: -50 }, { depth: -32 }]).total, [[-82, 0]])
})

test('bipolar travel wraps in both directions and full cycles cover the track', () => {
  const wave = { depth: -25, bipolar: true }
  assert.deepEqual(sliderRanges([wave]).bands, [[[-25, 25]]])
  assert.deepEqual(sliderRanges([wave], true).bands, [[[-25, 25], [-125, -75], [75, 125]]])
  assert.deepEqual(sliderRanges([wave, { depth: 50 }], true).total, [[-100, 100]])
  assert.equal(sliderRanges([{ depth: 25 }, wave]).reverse, false)
})
