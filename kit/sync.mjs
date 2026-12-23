// Each checkout owns a small, reviewable subset of the kit. No install hook,
// symlink or runtime dependency on the launcher or another checkout.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('modules/', import.meta.url))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
export function sync(project, check = false) {
  const root = resolve(project)
  const dest = join(root, 'vmkit')
  const config = join(root, 'vmkit.json')
  const { files } = JSON.parse(readFileSync(config, 'utf8'))
  const lock = join(dest, 'versions.json')
  for (const path of [dest, lock]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Symlink: ' + path)
  }
  const prior = existsSync(lock) ? JSON.parse(readFileSync(lock, 'utf8')) : {}
  const next = {}
  const writes = []
  if (!Array.isArray(files) || !files.length) throw Error('Select modules in vmkit.json')
  for (const file of files.toSorted()) {
    if (typeof file !== 'string' || !/^(?:[a-z]+\/)*[a-zA-Z][\w.-]*$/.test(file)) throw Error('Invalid module path: ' + file)
    let path = dest
    for (const part of file.split('/')) {
      path = join(path, part)
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Symlink: ' + path)
    }
    const bytes = readFileSync(join(source, file))
    next[file] = hash(bytes)
    const current = existsSync(path) && hash(readFileSync(path))
    if (current === next[file]) continue
    if (current && current !== prior[file]) throw Error('Locally modified module: ' + file)
    writes.push([path, bytes])
  }
  if (JSON.stringify(prior) !== JSON.stringify(next)) writes.push([lock, JSON.stringify(next, null, 2) + '\n'])
  if (check && writes.length) throw Error('Outdated kit: ' + writes.map(([path]) => path).join(', '))
  for (const [path, bytes] of writes) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
  }
  for (const path of Object.keys(prior)) {
    if (!next[path]) console.warn('Unselected module left in place for review:', path)
  }
  return writes.length
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const projects = process.argv.slice(2).filter(arg => arg !== '--check')
  if (!projects.length) throw Error('Usage: node kit/sync.mjs [--check] <project> ...')
  for (const project of projects) console.log(project, sync(project, process.argv.includes('--check')), 'files updated')
}
