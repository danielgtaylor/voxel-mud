import { Mud } from './mud.js'
import { renderer } from './render.js'
import { keyAt, layout, readIcon } from './objects.js'
import dripCues from './assets/drip-cues.js'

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
function plop(x, key = -1) {
  if (!audible) return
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
    audio.resume()
    plop(.5)
  } else audio.suspend()
})

let mud, scene, last, press, animation, scale, icons, draggedLink
let lastFrame = 0, elapsed = 0, energy = 0
let paused = reduced.matches
// Reuse this landscape when the canvas resizes or WebGL is restored.
const landscapeSeed = Math.floor(Math.random() * 2 ** 32)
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
function captionDrip() {
  if (dialog.dataset.app !== 'drip' || playback.hidden || (preview.paused && !preview.currentTime)) return
  const cue = dripCues.findLast(([time]) => time <= preview.currentTime)
  const caption = get('caption')
  if (cue && caption.textContent !== cue[1]) caption.textContent = cue[1]
}
preview.addEventListener('playing', captionDrip)
preview.addEventListener('timeupdate', captionDrip)
preview.addEventListener('error', () => {
  listen.hidden = playback.hidden = true
  get('caption').textContent = 'Preview unavailable'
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
  const music = id === 'rift'
  get('caption').textContent = app.dataset.caption
  listen.hidden = !music
  playback.hidden = false
  preview.muted = true
  preview.poster = 'assets/' + id + '.jpg'
  preview.setAttribute('aria-label', music ?
    'Rift playing Sunroof, with live waveforms, sequencer, keyboard and effects' :
    'Drip mixes blue and yellow watercolor into green. The wash runs down a tilted canvas into a ridge of oil. Moving light reveals brush grooves and metallic gold.')
  preview.src = 'assets/' + id + '.mp4'
  updatePreview()
  if (!paused) playPreview()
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
      if (!scene || paused || press) return
      const plot = mud.plots[index]
      const key = keyAt(plot, event.clientX, event.clientY, mud.rise)
      if (key >= 0 && key !== plot.key) plop(0, key)
      plot.key = key
    })
    app.addEventListener('pointerleave', () => {
      if (mud) mud.plots[index].key = -1
    })
  }
  app.addEventListener('click', event => {
    if (draggedLink === app && event.detail) {
      event.preventDefault()
      draggedLink = undefined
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
    get('start').querySelector('span').textContent = 'Start ' + name + ' on the web'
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
  preview.pause()
  preview.muted = true
  syncMotion()
})

function draw(now) {
  animation = requestAnimationFrame(draw)
  // The first frame timestamp can precede performance.now() in syncMotion.
  const dt = Math.max(0, Math.min((now - lastFrame) / 1000, .065))
  // Even the idle swell moves thin edges across pixels. Follow display refresh.
  lastFrame = now
  if (press?.waiting && now - press.began > 270) press.waiting = false
  if (press && !press.waiting) {
    press.charge = Math.min(1, press.charge + dt * .92)
    mud.pull(press.cell, press.charge, dt)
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
  press = last = undefined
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

function resize() {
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
  const plots = layout(width, height, apps.length)
  for (const [i, plot] of plots.entries()) {
    const app = apps[i]
    app.classList.toggle('compact', plot.compact)
    for (const key of ['x', 'y', 'size']) app.style.setProperty('--' + key, plot[key] + 'px')
    plot.icon = icons[i]
    plot.id = app.dataset.app
  }
  mud = new Mud(width, height, plots, landscapeSeed)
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
  scene = undefined
  controls.hidden = hint.hidden = true
  document.body.classList.remove('ready')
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
  if (document.hidden) preview.pause()
  syncMotion()
})
window.addEventListener('pagehide', () => preview.pause())
window.addEventListener('resize', resize)

function pointerDown(event) {
  draggedLink = undefined
  if (!scene || paused || event.button !== 0 || !event.isPrimary ||
    event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const target = event.currentTarget
  const link = target === canvas ? null : target
  const cell = link ? mud.plots[apps.indexOf(link)].cell : mud.brush(event.clientX, event.clientY)
  if (!cell) return
  // A tap still opens the app. Only a drag or deliberate hold takes over.
  target.setPointerCapture(event.pointerId)
  press = { id: event.pointerId, cell, snapshot: mud.brushSnapshot(),
    charge: 0, link, waiting: !!link, began: performance.now() }
  last = event
  if (!link) mud.push(cell, -18, 1.65)
}

function pointerMove(event) {
  if (!scene || paused || !event.isPrimary) return
  const from = last
  if (press?.waiting && from) {
    if (Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) < 7) return
    press.waiting = false
  }
  last = event
  if (!from || from.pointerId !== event.pointerId) return
  const dx = event.clientX - from.clientX, dy = event.clientY - from.clientY
  const distance = Math.hypot(dx, dy) / mud.unit
  if (!distance) return
  const steps = Math.min(18, Math.ceil(distance))
  for (let i = 1; i <= steps; ++i) {
    const cell = mud.brush(from.clientX + dx * i / steps, from.clientY + dy * i / steps, press?.snapshot)
    if (!cell) continue
    if (press) press.cell = cell
    const strength = !press && event.currentTarget !== canvas ? .22 : 1
    mud.stir(cell, strength * Math.min(1, distance / steps), !!press, event.pressure)
  }
  energy = 6
}

function pointerUp(event) {
  if (!scene || !press || press.id !== event.pointerId) return
  if (!press.waiting) {
    draggedLink = press.link
    mud.splash(press.cell, press.charge)
    plop(Math.max(0, Math.min(1, event.clientX / mud.width)))
    energy = 6
  }
  press = last = undefined
}

for (const target of [canvas, ...apps]) {
  target.addEventListener('pointerdown', pointerDown)
  target.addEventListener('pointermove', pointerMove)
  target.addEventListener('pointerup', pointerUp)
  for (const type of ['pointerleave', 'pointercancel', 'lostpointercapture']) {
    target.addEventListener(type, event => {
      if (press?.id === event.pointerId && type !== 'pointerleave') press = undefined
      if (last?.pointerId === event.pointerId) last = undefined
    })
  }
}

if (gl) {
  Promise.all(apps.map(app => app.dataset.app === 'rift' ? null : readIcon(app.querySelector('img'))))
    .then(result => {
      icons = result
      resize()
    })
    .catch(error => {
      console.warn('Could not build the voxel tools.', error)
      fallback()
    })
} else fallback()
