import { createSlider } from '../vmkit/web/slider.ts'
import { linkSlider, type SliderSource } from '../vmkit/web/linkedSlider.ts'

const controls = document.querySelector('#controls')!
const editor = document.querySelector('#edit')!
const play = document.querySelector<HTMLButtonElement>('#play')!
let amount: ReturnType<typeof createSlider> | undefined
let editing: SliderSource | undefined
let time = 0

// The host owns the signals. A real instrument can use audio, a sequencer,
// sensors or anything else that produces a position on a track.
function row(label: string, initial: number, sources: SliderSource[], wrap = false) {
  const unit = wrap ? '°' : '%'
  const max = wrap ? 360 : 100
  let value = initial
  const slider = createSlider({
    label, min: 0, max, value, defaultValue: initial, unit, format: n => n + unit,
    set(n) { value = n; paint() },
  })
  const group = document.createElement('div')
  group.className = 'row'
  group.append(slider.root)
  controls.append(group)
  function connect(): ReturnType<typeof linkSlider> {
    return linkSlider(slider.root, {
      sources, wrap,
      set(i, depth) {
        sources[i].depth = depth
        if (editing === sources[i]) amount?.refresh(depth)
        paint()
      },
      inspect(i) {
        amount?.destroy()
        editing = sources[i]
        amount = createSlider({
          label: editing.label + ' amount', value: editing.depth, defaultValue: 0,
          min: -100, max: 100, unit: '%', format: n => n + '%',
          set(depth) {
            sources[i].depth = depth
            links.setDepth(i, depth)
            paint()
          },
        })
        editor.replaceChildren(amount.root)
      },
      unlink(i) {
        amount?.destroy()
        editing = amount = undefined
        editor.replaceChildren()
        links.destroy()
        sources.splice(i, 1)
        links = connect()
        group.append(links.buttons)
        paint()
      },
    })
  }
  let links = connect()
  group.append(links.buttons)
  function paint() {
    let position = value / max
    sources.forEach(({ depth, bipolar }, index) => {
      const wave = Math.sin(time * (index ? 1.7 : 1.2) + index)
      position += depth / 100 * (bipolar ? wave : (1 + wave) / 2)
    })
    links.setLive(wrap && sources.length ? (position + 1) % 1 : position)
  }
  paint()
  return paint
}

const rows = [
  row('Width', 53, [
    { label: 'Rise', color: 'var(--warm)', depth: 21 },
    { label: 'Fall', color: 'var(--pink)', depth: -20 },
  ]),
  row('Light', 28, [
    { label: 'Pulse', color: 'var(--cool)', depth: 38 },
    { label: 'Rise', color: 'var(--warm)', depth: 15 },
  ]),
  row('Hue', 324, [{ label: 'Wave', color: 'var(--pink)', depth: 25, bipolar: true }], true),
]

let frame = 0
function tick(now: number) {
  time = now / 1000
  rows.forEach(paint => paint())
  frame = requestAnimationFrame(tick)
}
play.onclick = () => {
  if (frame) { cancelAnimationFrame(frame); frame = 0 }
  else frame = requestAnimationFrame(tick)
  play.textContent = frame ? 'Pause' : 'Play'
}
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play.click()
document.querySelector<HTMLSelectElement>('#theme')!.onchange = e => {
  document.documentElement.dataset.vm = (e.target as HTMLSelectElement).value
}
document.querySelector<HTMLButtonElement>('#reset')!.onclick = () => location.reload()
