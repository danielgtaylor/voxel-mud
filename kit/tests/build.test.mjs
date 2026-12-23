import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, symlinkSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { create } from '../new.mjs'
import { sync } from '../sync.mjs'
import { singleEntry, inlinePage } from '../modules/tools/standalone.mjs'

function directory(t) {
  const path = mkdtempSync(join(tmpdir(), 'kit-test-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

test('a new project is independent and cannot overwrite an existing checkout', t => {
  const root = join(directory(t), 'orbit')
  assert.throws(() => create(root, 'bad/name'), /Usage/)
  create(root, 'Orbit')
  const read = path => readFileSync(join(root, path), 'utf8')
  assert.equal(JSON.parse(read('package-lock.json')).name, 'orbit')
  assert.match(read('mac/Info.plist'), /com.voxelmud.orbit/)
  assert.match(read('.github/workflows/release.yml'), /Orbit-Mac.zip/)
  assert.throws(() => create(root, 'Other'), /EEXIST/)
  assert.equal(sync(root, true), 0)
  assert.equal(sync(root), 0)
  writeFileSync(join(root, 'vmkit/theme.css'), 'local edit')
  assert.throws(() => sync(root), /Locally modified/)
  assert.equal(read('vmkit/theme.css'), 'local edit')
})

test('drift checks are read only, reject unsafe paths and never follow module symlinks', t => {
  const root = directory(t)
  const select = file => writeFileSync(join(root, 'vmkit.json'), JSON.stringify({ files: [file] }))
  select('../new.mjs')
  assert.throws(() => sync(root), /Invalid module/)
  select('theme.css')
  assert.throws(() => sync(root, true), /Outdated/)
  assert.ok(!existsSync(join(root, 'vmkit')))
  symlinkSync(root, join(root, 'vmkit'))
  assert.throws(() => sync(root), /Symlink/)
})

test('portable shells survive repeated export, literal replacements and script end tags', () => {
  const output = [
    { type: 'asset', fileName: 'main.css', source: 'a{color:red}' },
    { type: 'chunk', isEntry: true, fileName: 'index.js', code: 'const s = "</ScRiPt>$&"' },
    { type: 'asset', fileName: 'index.html', source: '<link rel="stylesheet" href="x"><body><script type="module" src="x"></script></body>' },
  ]
  assert.throws(() => singleEntry([...output, output[1]]), /one entry/)
  const bundle = singleEntry(output)
  assert.throws(() => inlinePage({ ...bundle, html: '<body></body>' }), /stylesheet/)
  const html = inlinePage(bundle, { portable: true })
  assert.equal(html.match(/<\/script>/gi).length, 1)
  assert.ok(html.includes('<\\/ScRiPt>$&'))
  const shell = Buffer.from(html.match(/data-shell="([^"]+)"/)[1], 'base64').toString()
  assert.equal(shell, '<style>a{color:red}</style><body><!--ENTRY--></body>')
})
