import { Mud } from './mud.js'
import { renderer } from './render.js'
import { keyAt, layout, readIcon } from './objects.js'
import dripCues from './assets/drip-cues.js'
import prismCues from './assets/prism-cues.js'

const get = id => document.getElementById(id)
const canvas = get('mud')
const launcher = get('launcher')
const sound = get('sound')
const pause = get('pause')
const controls = document.querySelector('.controls')
const hint = document.querySelector('.hint')
const apps = [...launcher.querySelectorAll('.plot')]
const dialog = document.querySelector('dialog')
// iPadOS can report MacIntel when requesting desktop websites.
const isMac = /^Mac/i.test(navigator.userAgentData?.platform || navigator.platform) &&
  !(navigator.maxTouchPoints > 1)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

let audio
let audible = false
const notes = new Set()
function plop(x, key = -1) {
  // Visual accents follow the same gestures even with sound effects off.
  if (!paused) mud?.objects.score?.strike(x, key)
  tone(x, key)
}

function resumeAudio() {
  // An interruption can refuse this. The next tap tries again.
  return audio.resume().catch(() => {})
}

// Drop the tails of any notes so they can't sound when audio resumes.
function silence() {
  for (const envelope of notes) envelope.disconnect()
  notes.clear()
  audio?.suspend().catch(() => {})
}

function tone(x, key) {
  if (!audible || document.hidden) return
  // The clock stands still until audio is running. Notes scheduled now would
  // pile up and all play at once, so wake it and skip this one.
  if (audio.state !== 'running') {
    resumeAudio()
    return
  }
  const at = audio.currentTime
  const note = audio.createOscillator()
  const envelope = audio.createGain()
  if (key >= 0) {
    note.type = 'triangle'
    note.frequency.value = 261.63 * 2 ** (key / 12)
  } else {
    const pitch = 140 * 2 ** (x * 1.5)
    note.frequency.setValueAtTime(pitch * .65, at)
    note.frequency.exponentialRampToValueAtTime(pitch * 2.1, at + .048)
    note.frequency.exponentialRampToValueAtTime(pitch * .74, at + .2)
  }
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(.135, at + .009)
  envelope.gain.exponentialRampToValueAtTime(.0001, at + .21)
  note.connect(envelope).connect(audio.destination)
  notes.add(envelope)
  note.onended = () => notes.delete(envelope)
  note.start(at)
  note.stop(at + .22)
}

sound.hidden = !window.AudioContext
sound.addEventListener('click', () => {
  audio ??= new AudioContext()
  audible = !audible
  sound.setAttribute('aria-pressed', String(audible))
  sound.title = audible ? 'Mute sound effects' : 'Turn on sound effects'
  sound.classList.toggle('active', audible)
  if (audible) {
    if (!paused) mud?.objects.score?.strike(.5, -1)
    // Confirm with a note once audio starts, unless that took too long.
    const asked = performance.now()
    resumeAudio().then(() => {
      if (performance.now() - asked < 1000) tone(.5, -1)
    })
  } else silence()
})

let mud, scene, hover, animation, scale, icons, resizing
// Each finger, pen or mouse button held on the mud or a tool, by pointer id.
const contacts = new Map()
const maxContacts = 5
// Links whose latest gesture was a drag, hold or cancellation, not a tap.
const dragged = new Set()
let lastFrame = 0, elapsed = 0, energy = 0
let paused = reduced.matches
// Local previews can share a particular landscape. Normal visits always
// pick a new seed and keep it across resizes and WebGL recovery.
const previewSeed = ['localhost', '127.0.0.1'].includes(location.hostname) &&
  new URLSearchParams(location.search).get('seed')
const landscapeSeed = /^\d{1,10}$/.test(previewSeed) ? Number(previewSeed) >>> 0 : Math.floor(Math.random() * 2 ** 32)
const gl = canvas.getContext('webgl2', { antialias: true })

function paint() {
  scene.draw()
  for (const [i, plot] of mud.plots.entries()) {
    apps[i].style.setProperty('--shift-y', (-plot.lift * mud.rise).toFixed(2) + 'px')
  }
}

const preview = get('preview')
const listen = get('listen')
const playback = get('playback')
const caption = get('caption')

function controlLabel(button, active, title) {
  button.classList.toggle('active', active)
  button.title = title
  button.setAttribute('aria-label', title)
}
function updatePreview() {
  controlLabel(listen, !preview.muted, preview.muted ? 'Unmute preview' : 'Mute preview')
  controlLabel(playback, !preview.paused, preview.paused ? 'Play preview' : 'Pause preview')
}
function playPreview() {
  // A device may require a separate tap to play, even with the audio muted.
  preview.play().catch(updatePreview)
}
for (const type of ['play', 'pause', 'volumechange']) preview.addEventListener(type, updatePreview)
function captionPrism(index) {
  caption.textContent = prismCues[index][1]
  caption.dataset.position = (index + 1) + ' / ' + prismCues.length
}

function syncCaption() {
  if (playback.hidden || !dialog.open) return
  if (dialog.dataset.app === 'prism') {
    const index = prismCues.findLastIndex(([time]) => time <= preview.currentTime)
    if (index >= 0 && caption.textContent !== prismCues[index][1]) captionPrism(index)
  } else if (dialog.dataset.app === 'drip' && (!preview.paused || preview.currentTime)) {
    const cue = dripCues.findLast(([time]) => time <= preview.currentTime)
    if (cue && caption.textContent !== cue[1]) caption.textContent = cue[1]
  }
}
// Get frame-aligned updates at preset boundaries without subtitles over the art.
// Media events also handle seeking, looping and browsers without metadata tracks.
if (window.VTTCue && preview.addTextTrack) {
  const track = preview.addTextTrack('metadata', 'Prism presets')
  track.mode = 'hidden'
  prismCues.forEach(([start, name], i) => {
    const end = prismCues[i + 1]?.[0] ?? Number.MAX_SAFE_INTEGER
    track.addCue(new VTTCue(start, end, name))
  })
  track.addEventListener('cuechange', syncCaption)
}
for (const type of ['playing', 'timeupdate', 'seeked']) preview.addEventListener(type, syncCaption)
preview.addEventListener('error', () => {
  listen.hidden = playback.hidden = true
  delete caption.dataset.position
  caption.textContent = 'Preview unavailable'
})
listen.addEventListener('click', () => {
  preview.muted = !preview.muted
  if (!preview.muted && preview.paused) playPreview()
})
playback.addEventListener('click', () => {
  if (preview.paused) playPreview()
  else preview.pause()
})

function showPreview(app) {
  const id = app.dataset.app
  delete caption.dataset.position
  if (id === 'prism') captionPrism(0)
  else caption.textContent = app.dataset.caption
  listen.hidden = id === 'drip'
  playback.hidden = false
  preview.muted = true
  preview.poster = 'assets/' + id + '.jpg'
  preview.setAttribute('aria-label', {
    rift: 'Rift playing Sunroof, with live waveforms, sequencer, keyboard and effects',
    drip: 'Drip mixes blue and yellow watercolor into green. The wash runs down a tilted canvas into a ridge of oil. Moving light reveals brush grooves and metallic gold.',
    prism: 'Seven Prism presets reacting to First Light, from Hyperbloom to Breakaway',
  }[id])
  preview.src = 'assets/' + id + '.mp4'
  updatePreview()
  if (!paused) playPreview()
}

function lightKey(plot, key) {
  if (key >= 0 && key !== plot.key) plop(0, key)
  plot.key = key
}

// The keyboard lights one key at a time. Fall back to one still held.
function showKey(plot) {
  plot.key = [...contacts.values()].findLast(c => c.keys === plot && c.key >= 0)?.key ?? -1
}

function playKey(contact, key) {
  if (key === contact.key) return
  contact.key = key
  if (key >= 0) {
    plop(0, key)
    contact.keys.key = key
  } else showKey(contact.keys)
}

for (const [index, app] of apps.entries()) {
  app.draggable = false
  app.setAttribute('aria-haspopup', 'dialog')
  const highlight = () => {
    if (!mud) return
    mud.plots[index].active = app.matches(':hover, :focus-visible')
    energy = Math.max(energy, .45)
  }
  for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
    app.addEventListener(event, highlight)
  }
  if (app.dataset.app === 'rift') {
    app.addEventListener('pointermove', event => {
      if (!scene || paused || contacts.size || event.pointerType === 'touch') return
      const plot = mud.plots[index]
      lightKey(plot, keyAt(plot, event.clientX, event.clientY, mud.rise))
    })
    app.addEventListener('pointerleave', () => {
      if (mud) showKey(mud.plots[index])
    })
  }
  app.addEventListener('click', event => {
    // Keyboard activation has no detail and always opens the tool.
    if (event.detail && dragged.delete(app)) {
      event.preventDefault()
      return
    }
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const name = app.querySelector('strong').textContent
    dialog.dataset.app = app.dataset.app
    get('icon').src = app.querySelector('img').src
    get('name').textContent = name
    get('kind').textContent = app.dataset.kind
    get('description').textContent = app.dataset.description
    get('start').href = app.href
    get('start').querySelector('span').textContent = app.dataset.app === 'prism'
      ? 'Open Prism' : 'Start ' + name + ' on the web'
    for (const id of ['mac', 'source']) {
      const link = get(id)
      const url = app.dataset[id]
      link.hidden = !url || (id === 'mac' && !isMac)
      if (link.hidden) link.removeAttribute('href')
      else link.href = url
    }
    dialog.showModal()
    dialog.scrollTop = 0
    syncMotion()
    showPreview(app)
  })
}
get('close').addEventListener('click', () => dialog.close())
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close()
})
dialog.addEventListener('close', () => {
  // This event is queued, so another preview may have opened already.
  if (dialog.open) return
  preview.pause()
  preview.muted = true
  // Pausing alone keeps downloading the clip. Opening a preview sets it again.
  preview.removeAttribute('src')
  preview.load()
  syncMotion()
})

function draw(now) {
  animation = requestAnimationFrame(draw)
  // The first frame timestamp can precede performance.now() in syncMotion.
  const dt = Math.max(0, Math.min((now - lastFrame) / 1000, .065))
  // Even the idle swell moves thin edges across pixels. Follow display refresh.
  lastFrame = now
  for (const contact of contacts.values()) {
    if (contact.keys) continue
    if (contact.waiting && now - contact.began > 270) contact.waiting = false
    if (contact.waiting) continue
    contact.charge = Math.min(1, contact.charge + dt * .92)
    mud.pull(contact.cell, contact.charge, dt)
    energy = 6
  }
  if (energy) {
    elapsed += dt
    while (elapsed >= 1 / 120) {
      mud.step(1 / 120)
      elapsed -= 1 / 120
    }
    energy = Math.max(0, energy - dt)
  }
  mud.tide(dt)
  paint()
}

function syncMotion() {
  cancelAnimationFrame(animation)
  cancelContacts()
  pause.classList.toggle('active', paused)
  document.body.classList.toggle('paused', paused)
  pause.title = paused ? 'Resume motion' : 'Pause motion'
  pause.setAttribute('aria-label', pause.title)
  hint.hidden = !scene || paused
  if (scene && !paused && !document.hidden && !dialog.open) {
    lastFrame = performance.now()
    animation = requestAnimationFrame(draw)
  }
}

// Building the landscape is slow, so wait for the window to settle. Until
// then keep the old picture at its own size, still lined up with its links.
function resizeSoon() {
  if (scene) {
    canvas.style.width = mud.width + 'px'
    canvas.style.height = mud.height + 'px'
  }
  clearTimeout(resizing)
  resizing = setTimeout(resize, 120)
}

function resize() {
  clearTimeout(resizing)
  canvas.style.width = canvas.style.height = ''
  if (!gl || !icons || gl.isContextLost()) return
  const { clientWidth: width, clientHeight: height } = canvas
  if (!width || !height) return
  // Supersample low-density displays and keep native resolution on phones.
  const density = window.devicePixelRatio || 1
  const ratio = Math.min(density < 1.5 ? 2 : density, Math.sqrt(6_000_000 / (width * height)))
  if (scene && mud.width === width && mud.height === height && scale === ratio) return
  scene?.dispose()
  scene = undefined
  scale = ratio
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const plots = layout(width, height, apps.map(app => app.dataset.app))
  for (const [i, plot] of plots.entries()) {
    const app = apps[i]
    for (const key of ['x', 'y', 'size']) app.style.setProperty('--' + key, plot[key] + 'px')
    plot.icon = icons[i]
  }
  // Measure the type once per layout so the birds can fly between the labels.
  hint.hidden = false
  mud = new Mud(width, height, plots, landscapeSeed, {
    top: launcher.querySelector('p').getBoundingClientRect().bottom,
    bottom: Math.min(document.querySelector('.author').getBoundingClientRect().top,
      hint.getBoundingClientRect().top || height),
  })
  try {
    scene = renderer(gl, mud)
    mud.tide(0)
    paint()
    document.body.classList.add('ready')
    controls.hidden = false
    syncMotion()
  } catch (error) {
    console.warn('Could not start the mud simulation.', error)
    fallback()
  }
}

function fallback() {
  cancelAnimationFrame(animation)
  cancelContacts()
  scene = undefined
  controls.hidden = hint.hidden = true
  document.body.classList.remove('ready')
  // Only now is the still picture worth downloading.
  document.documentElement.classList.add('fallback')
}
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault()
  fallback()
})
canvas.addEventListener('webglcontextrestored', resize)
pause.addEventListener('click', () => {
  paused = !paused
  syncMotion()
})
reduced.addEventListener('change', () => {
  paused = reduced.matches
  if (paused) preview.pause()
  syncMotion()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    preview.pause()
    silence()
  } else if (audible) resumeAudio()
  syncMotion()
})
window.addEventListener('pagehide', () => {
  preview.pause()
  silence()
})
window.addEventListener('resize', resizeSoon)

// Only a tap may activate its link. When two fingers share a link, the last
// one lifted decides what happens to the click that follows.
function endContact(id, cancelled) {
  const contact = contacts.get(id)
  if (!contact) return
  contacts.delete(id)
  if (contact.link) {
    if (contact.waiting && !cancelled) dragged.delete(contact.link)
    else dragged.add(contact.link)
  }
  if (contact.keys) showKey(contact.keys)
  return contact
}

function cancelContacts() {
  for (const id of [...contacts.keys()]) endContact(id, true)
  hover = undefined
}

function pointerDown(event) {
  const target = event.currentTarget
  const link = target === canvas ? null : target
  endContact(event.pointerId, true)
  dragged.delete(link)
  if (!scene || paused || event.button !== 0 || contacts.size >= maxContacts ||
    event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const plot = link && mud.plots[apps.indexOf(link)]
  const cell = plot ? plot.cell : mud.brush(event.clientX, event.clientY)
  if (!cell) return
  // A tap still opens the app. Only a drag or deliberate hold takes over.
  target.setPointerCapture(event.pointerId)
  hover = undefined
  const contact = { link, last: event, waiting: !!link }
  contacts.set(event.pointerId, contact)
  // A drag starting on a key plays the keyboard. A tap still opens Rift.
  if (plot?.id === 'rift') {
    const key = keyAt(plot, event.clientX, event.clientY, mud.rise)
    if (key >= 0) {
      Object.assign(contact, { keys: plot, key: -1 })
      playKey(contact, key)
      return
    }
  }
  Object.assign(contact, { cell, snapshot: mud.brushSnapshot(), charge: 0, began: performance.now() })
  if (!link) mud.push(cell, -18, 1.65)
}

function pointerMove(event) {
  if (!scene || paused) return
  const contact = contacts.get(event.pointerId)
  // Only a mouse or pen can hover. Ignore fingers beyond the limit.
  if (!contact && (!event.isPrimary || event.pointerType === 'touch')) return
  const from = contact ? contact.last : hover
  if (contact?.keys) {
    if (Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > 7) contact.waiting = false
    playKey(contact, keyAt(contact.keys, event.clientX, event.clientY, mud.rise))
    return
  }
  if (contact?.waiting) {
    if (Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) < 7) return
    contact.waiting = false
  }
  if (contact) contact.last = event
  else hover = event
  if (!from || from.pointerId !== event.pointerId) return
  const dx = event.clientX - from.clientX, dy = event.clientY - from.clientY
  const distance = Math.hypot(dx, dy) / mud.unit
  if (!distance) return
  const steps = Math.min(18, Math.ceil(distance))
  for (let i = 1; i <= steps; ++i) {
    const cell = mud.brush(from.clientX + dx * i / steps, from.clientY + dy * i / steps, contact?.snapshot)
    if (!cell) continue
    if (contact) contact.cell = cell
    const strength = !contact && event.currentTarget !== canvas ? .22 : 1
    mud.stir(cell, strength * Math.min(1, distance / steps), !!contact, event.pressure)
  }
  energy = 6
}

function pointerUp(event) {
  const contact = endContact(event.pointerId, false)
  if (!scene || !contact || contact.keys || contact.waiting) return
  mud.splash(contact.cell, contact.charge)
  plop(Math.max(0, Math.min(1, event.clientX / mud.width)))
  energy = 6
}

for (const target of [canvas, ...apps]) {
  target.addEventListener('pointerdown', pointerDown)
  target.addEventListener('pointermove', pointerMove)
  target.addEventListener('pointerup', pointerUp)
  for (const type of ['pointerleave', 'pointercancel', 'lostpointercapture']) {
    target.addEventListener(type, event => {
      // A captured pointer can leave the target and still be held.
      if (type !== 'pointerleave') endContact(event.pointerId, true)
      if (hover?.pointerId === event.pointerId) hover = undefined
    })
  }
}

if (gl) {
  Promise.all(apps.map(app => app.dataset.app === 'drip' ? readIcon(app.querySelector('img')) : null))
    .then(result => {
      icons = result
      resize()
    })
    .catch(error => {
      console.warn('Could not build the voxel tools.', error)
      fallback()
    })
} else fallback()
