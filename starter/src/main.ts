import './style.css'
import { createElement, Undo2, Redo2 } from 'lucide'
import { watchOffline } from '../vmkit/web/offline.ts'
import { createSlider } from '../vmkit/web/slider.ts'
import { dataURL, saveFile } from '../vmkit/web/files.ts'
import { draw, decode, encode, example, parameters, type Scene } from './scene.ts'

const byId = (id: string) => document.getElementById(id)!
const art = byId('art')
const undo = byId('undo') as HTMLButtonElement
const redo = byId('redo') as HTMLButtonElement
const picker = byId('file') as HTMLInputElement
undo.append(createElement(Undo2))
redo.append(createElement(Redo2))
const status = byId('status')
function message(text: string, error = false) {
  status.classList.toggle('error', error)
  status.textContent = text
}

const host = window as Window & {
  webkit?: { messageHandlers?: { saveFile?: { postMessage(data: unknown): Promise<boolean> } } }
  flushDraft?: () => boolean
}
const bridge = host.webkit?.messageHandlers?.saveFile
const prefix = 'vm-starter.draft.'
const draft = prefix + crypto.getRandomValues(new Uint32Array(4)).join('-')
const drafts = byId('drafts') as HTMLSelectElement
const recent = () => Object.keys(localStorage).filter(key => key.startsWith(prefix))
  .map(key => ({ key, text: localStorage.getItem(key) ?? '' }))
  .sort((a, b) => b.text.localeCompare(a.text))
function listDrafts(items = recent()) {
  drafts.replaceChildren(new Option('Earlier drafts', ''))
  for (const { key, text } of items) {
    if (key === draft) continue
    const when = new Date(Number(text.split('|')[0]))
    drafts.add(new Option(when.toLocaleString(), key))
  }
  byId('drafts-row').hidden = drafts.length < 2
}
window.addEventListener('storage', e => { if (e.key?.startsWith(prefix)) listDrafts() })
let scene = example
let touched = false
try {
  const items = recent()
  listDrafts(items)
  for (const { text } of items) {
    try {
      scene = decode(text.slice(text.indexOf('|') + 1))
      message('Last draft')
      break
    } catch { message('Couldn’t read a draft. Original kept.', true) }
  }
} catch { message('Storage unavailable. Save a copy before closing.', true) }
host.flushDraft = () => {
  if (!touched) return true
  try {
    localStorage.setItem(draft, Date.now() + '|' + encode(scene))
    const items = recent()
    for (const item of items.slice(24)) localStorage.removeItem(item.key)
    listDrafts(items.slice(0, 24))
    message('Draft saved on this device')
    touched = false
    return true
  } catch {
    message('Draft unavailable. Save a copy before closing.', true)
    return false
  }
}
const past: Scene[] = [], future: Scene[] = []
function mark() {
  past.push(scene)
  if (past.length > 48) past.shift()
  future.length = 0
}
const refresh = parameters.map(({ key, label, min, max }) => {
  const slider = createSlider({
    label, min, max, value: scene[key], defaultValue: example[key],
    unit: key === 'hue' ? '°' : key === 'width' ? '%' : '',
    format: n => n + (key === 'hue' ? '°' : key === 'width' ? '%' : ''),
    before: mark,
    set: value => update({ ...scene, [key]: value }),
  })
  byId('parameters').append(slider.root)
  return () => slider.refresh(scene[key])
})

function render() {
  art.innerHTML = draw(scene)
  refresh.forEach(fn => fn())
  undo.disabled = !past.length
  redo.disabled = !future.length
}
let timer = 0
function update(next: Scene) {
  scene = next
  render()
  touched = true
  clearTimeout(timer)
  timer = window.setTimeout(host.flushDraft!, 180)
}
window.addEventListener('pagehide', host.flushDraft)
document.addEventListener('visibilitychange', () => { if (document.hidden) host.flushDraft!() })
undo.onclick = () => { if (past.length) { future.push(scene); update(past.pop()!) } }
redo.onclick = () => { if (future.length) { past.push(scene); update(future.pop()!) } }
byId('reset').onclick = () => {
  if (encode(scene) !== encode(example)) { mark(); update(example) }
}
drafts.onchange = () => {
  if (!drafts.value) return
  try {
    const text = localStorage.getItem(drafts.value)
    if (!text) throw Error()
    const next = decode(text.slice(text.indexOf('|') + 1))
    if (encode(scene) !== encode(next)) { mark(); update(next) }
  } catch { message('Couldn’t open that draft.', true) }
  drafts.value = ''
}
byId('theme').onchange = e => { document.documentElement.dataset.vm = (e.target as HTMLSelectElement).value }

async function save(image: boolean) {
  const file = new Blob([image ? art.outerHTML : encode(scene)], { type: image ? 'image/svg+xml' : 'application/json' })
  try {
    await saveFile(file, image ? 'KitStudio.svg' : 'KitStudio.json', bridge && (async (blob, name) =>
      bridge.postMessage({ name, data: (await dataURL(blob)).split(',')[1] })))
    message(bridge ? 'File saved' : 'Download started')
  } catch (error) {
    if (!(error instanceof Error && error.name === 'AbortError')) message('Couldn’t save the file.', true)
  }
}
byId('copy').onclick = () => void save(false)
byId('export').onclick = () => void save(true)
byId('open').onclick = () => picker.click()
picker.onchange = async () => {
  const file = picker.files?.[0]
  picker.value = ''
  if (!file) return
  const original = scene
  try {
    if (file.size > 65536) throw Error()
    const next = decode(await file.text())
    if (original !== scene) return message('The drawing changed. Open the file again.', true)
    mark()
    update(next)
  } catch { message('Choose a KitStudio project file.', true) }
}
document.addEventListener('keydown', e => {
  if ((!e.ctrlKey && !e.metaKey) || e.altKey || e.isComposing) return
  const key = e.key.toLowerCase()
  if (key !== 'z' && key !== 's') return
  e.preventDefault()
  if (key === 's') void save(false)
  else (e.shiftKey ? redo : undo).click()
})
render()
if (import.meta.env.PROD && location.protocol !== 'file:') {
  const labels = { preparing: 'Preparing offline access…', ready: 'Ready offline',
    update: 'Update ready · Reopen KitStudio', unavailable: 'Offline setup unavailable' }
  watchOffline('./offline.js', state => { byId('offline').textContent = labels[state] })
}
