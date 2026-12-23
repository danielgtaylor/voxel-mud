import test from 'node:test'
import assert from 'node:assert/strict'
import { sliderValue, parseSliderValue } from '../modules/web/slider.ts'

test('slider precision is relative to the minimum, with inclusive bounds', () => {
  const opts = { min: .05, max: .95, step: .1 }
  assert.equal(sliderValue(opts, -.4), .05)
  assert.equal(sliderValue(opts, .38), .35)
  assert.equal(sliderValue(opts, 1), .95)
  assert.equal(sliderValue({ min: 0, max: 1, step: .001 }, .2012), .201)
  assert.equal(sliderValue({ min: .0625, max: 16, step: .0625 }, .38), .375)
})

test('precise entry accepts visible units and converts before quantizing', () => {
  const percent = { read: n => n / 100, show: n => n * 100 }
  assert.equal(parseSliderValue('20,1 %', '%', percent), .201)
  assert.equal(parseSliderValue('-.5', '%', percent), -.005)
  assert.equal(parseSliderValue('120 bpm', 'BPM'), 120)
  assert.equal(parseSliderValue('1.2s', 'ms'), 1200)
  assert.equal(parseSliderValue('1200 ms', 's'), 1.2)
  assert.equal(parseSliderValue('25L', '%', { ...percent, parse: t => t === '25L' ? -.25 : undefined }), -.25)
  for (const invalid of ['', ' ', '12%%', '0x12', '30px', '3.2.1', 'NaN', 'Infinity', 'five'])
    assert.equal(parseSliderValue(invalid, '%'), undefined)
})
