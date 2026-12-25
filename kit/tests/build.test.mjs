import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, symlinkSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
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

test('text that would blank an inline page fails the build', () => {
  const bundle = {
    css: 'a{color:red}', js: 'run()',
    html: '<link rel="stylesheet" href="x"><body><script type="module" src="x"></script></body>',
  }
  const page = (changes, options) => inlinePage({ ...bundle, ...changes }, options)
  for (const js of ['a = "<!-- <script>"', 'a = "<!--"; b = "<SCRIPT src=x>"', 'a = "<!-- <!-- <script "'])
    assert.throws(() => page({ js }), /<!-- followed by <script/)
  for (const js of ['a = "<!--"', 'a = "<script>"', 'a = "<!--ENTRY-->"; b = "<script>"', 'a = "<!-- <scripted>"'])
    assert.ok(page({ js }).includes(js))
  for (const css of ['a{content:"</style>"}', 'a{content:"</body>"}'])
    assert.throws(() => page({ css }), /Stylesheet contains/)
  assert.throws(() => page({ css: '/*<!--ENTRY-->*/' }), /already contains/)
  assert.throws(() => page({}, { before: '<!--ENTRY-->' }), /already contains/)
})

test('a failed Mac release check explains the mismatch', t => {
  const root = directory(t)
  writeFileSync(join(root, 'package.json'), '{"version":"1.2.0"}')
  // Stand in for the Mac tools. Failing codesign proves how far a run got.
  writeFileSync(join(root, 'plutil'), '#!/bin/sh\necho "$BUILT"\n', { mode: 0o755 })
  writeFileSync(join(root, 'codesign'), '#!/bin/sh\necho signature >&2\nexit 1\n', { mode: 0o755 })
  const script = fileURLToPath(new URL('../modules/native/release.sh', import.meta.url))
  function run(BUILT, GITHUB_REF_NAME) {
    const { status, stderr } = spawnSync('sh', [script, 'Orbit', 'Orbit.zip'], {
      cwd: root, encoding: 'utf8',
      env: { ...process.env, PATH: root + ':' + process.env.PATH, BUILT, GITHUB_REF_NAME },
    })
    assert.equal(status, 1)
    return stderr
  }
  assert.match(run('1.1.0', ''), /package\.json has 1\.2\.0, .* has 1\.1\.0/)
  assert.match(run('1.2.0', 'v1.3.0'), /expected v1\.2\.0, found v1\.3\.0/)
  assert.equal(run('1.2.0', 'v1.2.0'), 'signature\n')
  assert.equal(run('1.2.0', ''), 'signature\n')
})
