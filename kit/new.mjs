import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sync } from './sync.mjs'

const template = fileURLToPath(new URL('../starter/', import.meta.url))

export function create(directory, name) {
  if (!/^[A-Z][A-Za-z0-9]{0,39}$/.test(name) || !directory)
    throw Error('Usage: npm run kit:new -- <new-directory> <AppName> (e.g. Orbit)')
  // Fail before touching an existing checkout, even if it looks empty.
  const dest = resolve(directory)
  if ((realpathSync(dirname(dest)) + sep).startsWith(realpathSync(template) + sep))
    throw Error('Create the project outside starter/')
  function copy(from, to) {
    mkdirSync(to)
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (['node_modules', 'build', 'vmkit', '.DS_Store'].includes(entry.name)) continue
      const source = join(from, entry.name)
      const path = join(to, entry.name)
      if (entry.isDirectory()) copy(source, path)
      else if (entry.isFile()) {
        const contents = readFileSync(source, 'utf8')
        writeFileSync(path, contents.replaceAll('vm-starter', name.toLowerCase()).replaceAll('KitStudio', name))
      }
    }
  }
  copy(template, dest)
  sync(dest)
  return dest
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , directory, name = ''] = process.argv
  console.log('Created', create(directory, name), '· run npm ci and npm run dev there.')
}
