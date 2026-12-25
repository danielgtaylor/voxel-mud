import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { create } from '../new.mjs'

test('an app notices edited, missing and unlocked kit files on its own', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'kit-pins-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const root = create(join(parent, 'orbit'), 'Orbit')
  // Load the app's copy to prove it doesn't depend on the launcher.
  const { check } = await import(pathToFileURL(join(root, 'vmkit/tools/check.mjs')))
  const config = join(root, 'vmkit.json')
  const { files } = JSON.parse(readFileSync(config, 'utf8'))
  assert.ok(files.includes('tools/check.mjs'))
  assert.equal(check(pathToFileURL(root + '/')), files.length)
  assert.equal(check(root), files.length)

  const theme = join(root, 'vmkit/theme.css')
  const original = readFileSync(theme)
  writeFileSync(theme, original + '\n')
  assert.throws(() => check(root), /theme\.css was edited/)
  rmSync(theme)
  assert.throws(() => check(root), /theme\.css is missing/)
  writeFileSync(theme, original)
  assert.equal(check(root), files.length)

  const select = next => writeFileSync(config, JSON.stringify({ files: next }))
  select([...files, 'web/extra.ts'])
  assert.throws(() => check(root), /web\/extra\.ts is selected but not locked/)
  select(files.filter(file => file !== 'theme.css'))
  assert.throws(() => check(root), /theme\.css is locked but not selected/)
  select(['../package.json'])
  assert.throws(() => check(root), /Invalid module/)
  select([])
  assert.throws(() => check(root), /Select modules/)
})
