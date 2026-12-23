import test from 'node:test'
import assert from 'node:assert/strict'
import { example, encode, decode, draw } from '../src/scene.ts'

test('the portable copy reproduces an edit', () => {
  const edited = { ...example, loops: 23 }
  assert.notEqual(draw(edited), draw(example))
  assert.equal(draw(decode(encode(edited))), draw(edited))
})

test('reject damaged, newer and out-of-range files before replacing a draft', () => {
  for (const raw of ['{', '{}', 'null', JSON.stringify({ version: 2, ...example }), encode({ ...example, loops: 2000 })])
    assert.throws(() => decode(raw))
})
