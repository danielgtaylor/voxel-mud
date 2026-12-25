import { beginGesture, dragPointer, fineTravel, touchAxis } from './controls.ts'

export interface SliderSource {
  label: string
  color: string
  /** Signed travel in percentage points of the track, from -100 to 100. */
  depth: number
  /** A bipolar source swings to both sides of the chosen value. */
  bipolar?: boolean
}

export interface LinkOptions {
  sources: readonly SliderSource[]
  wrap?: boolean
  before?: () => void
  /** Omit for a read-only overlay, e.g. in a separate source editor. */
  set?: (index: number, depth: number) => void
  inspect?: (index: number) => void
  unlink?: (index: number) => void
}

type Interval = [number, number]

// Keep offsets relative to the slider's --value. CSS handles movement of the
// base, including previews, undo and non-linear scales, without remeasuring.
function segments([low, high]: Interval, wrap: boolean): Interval[] {
  if (!wrap) return [[low, high]]
  if (high - low >= 100) return [[-100, 100]]
  const parts: Interval[] = [[low, high]]
  if (high > 0) parts.push([low - 100, high - 100])
  if (low < 0) parts.push([low + 100, high + 100])
  return parts
}

export function sliderRanges(sources: readonly Pick<SliderSource, 'depth' | 'bipolar'>[], wrap = false) {
  if (sources.length > 2) throw new RangeError('A slider accepts at most two sources')
  const offsets = sources.map(({ depth, bipolar }): Interval => {
    if (!depth) return [0, 0]
    const other = bipolar ? -depth : 0
    return [Math.min(depth, other), Math.max(depth, other)]
  })
  const [a, b] = offsets
  const stacked = !!b && Math.max(a[0], b[0]) < Math.min(a[1], b[1])
  return {
    bands: offsets.map(pair => segments(pair, wrap)),
    stacked,
    total: stacked ? segments([a[0] + b[0], a[1] + b[1]], wrap) : [],
    reverse: !!b && a[0] === 0 && a[1] > 0 && b[1] === 0 && b[0] < 0,
  }
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text = '') {
  const node = document.createElement(tag)
  node.className = name
  if (text) node.textContent = text
  return node
}

function depthValue(n: number) {
  if (!Number.isFinite(n)) throw new RangeError('Expected a finite source depth')
  return Math.max(-100, Math.min(100, n))
}

/** Attach to createSlider().root. The host decides where to mount buttons
 * and supplies the final live position. Callback indices always refer to the
 * original source order, even when the visual order changes. */
export function linkSlider(root: HTMLElement, options: LinkOptions) {
  const input = root.querySelector<HTMLInputElement>(':scope > input[type=range]')
  if (!input || !root.matches('.vm-slider')) throw Error('Expected a VoxelMud slider root')
  const disabled = () => destroyed || input.disabled
  const label = input.getAttribute('aria-label')
  if (root.matches('.vm-linked')) throw Error('Detach the previous links first')
  const sources = options.sources.map(source => ({ ...source, depth: depthValue(source.depth) }))
  if (sources.length > 2) throw new RangeError('A slider accepts at most two sources')
  const buttons = element('div', 'vm-sources')
  const live = element('span', 'vm-live')
  live.setAttribute('aria-hidden', 'true')
  live.hidden = true
  root.classList.add('vm-linked')
  if (sources.length) root.append(live)
  let destroyed = false
  let lastPosition = ''
  let held = -1
  let hover = -1
  let keyboard = -1
  let reverse = false

  // Only this transform changes on a playback frame. No input events, undo
  // checkpoints, text changes or writes to the saved parameter.
  function setLive(fraction?: number) {
    if (destroyed || !sources.length) return
    if (fraction === undefined || !Number.isFinite(fraction)) {
      live.hidden = true
      return
    }
    const next = Math.max(0, Math.min(1, fraction)).toFixed(4)
    if (lastPosition !== next) {
      live.style.transform = 'scaleX(' + next + ')'
      lastPosition = next
    }
    if (live.hidden) live.hidden = false
  }

  const strips: HTMLElement[] = []
  function strip(name: string, color?: string) {
    const parts = Array.from({ length: options.wrap ? 3 : 1 }, () => {
      const part = element('i', 'vm-travel ' + name)
      part.setAttribute('aria-hidden', 'true')
      if (color) part.style.setProperty('--vm-source', color)
      strips.push(part)
      root.append(part)
      return part
    })
    return (ranges: Interval[], stacked = false) => {
      parts.forEach((part, i) => {
        part.hidden = !ranges[i]
        if (part.hidden) return
        const [start, end] = ranges[i]
        part.classList.toggle('vm-stacked', stacked)
        part.style.left = 'clamp(0%, var(--value) + ' + start + '%, 100%)'
        part.style.right = 'clamp(0%, 100% - var(--value) - ' + end + '%, 100%)'
      })
    }
  }
  const total = sources.length === 2 ? strip('vm-total') : undefined
  const bands = sources.map((s, i) => strip('vm-band-' + i, s.color))

  function highlight() {
    const current = held >= 0 ? held : hover >= 0 ? hover : keyboard
    if (current < 0) delete root.dataset.vmSource
    else root.dataset.vmSource = String(current)
    chips.forEach(({ chip }, i) => chip.classList.toggle('vm-highlight', i === current))
  }

  function order() {
    if (held >= 0 || chips.length !== 2) return
    const first = chips[reverse ? 1 : 0].chip
    if (buttons.firstElementChild === first) return
    // Move the unfocused sibling so keyboard focus survives a sign change.
    if (first.contains(document.activeElement)) buttons.append(chips[reverse ? 0 : 1].chip)
    else buttons.prepend(first)
  }

  function draw() {
    const ranges = sliderRanges(sources, options.wrap)
    reverse = ranges.reverse
    order()
    total?.(ranges.total)
    bands.forEach((paint, i) => paint(ranges.bands[i], ranges.stacked && i === 1))
  }

  function setDepth(index: number, depth: number) {
    if (destroyed) return
    const source = sources[index]
    if (!source) throw new RangeError('Unknown slider source')
    source.depth = depthValue(depth)
    chips[index]?.paint()
    draw()
  }

  function sourceButton(source: SliderSource, i: number) {
    const chip = element('div', 'vm-source')
    chip.style.setProperty('--vm-source', source.color)
    const button = element('button', 'vm-amount')
    button.type = 'button'
    const amount = element('span', 'vm-depth')
    button.append(element('span', 'vm-source-name', source.label), amount)
    chip.append(button)
    buttons.append(chip)
    button.title = source.label + ' · Drag sideways to change amount' +
      (options.inspect ? ' · Tap for settings' : '')
    if (options.unlink && (sources.length === 1 || !options.inspect)) {
      const remove = element('button', 'vm-unlink')
      remove.type = 'button'
      remove.title = 'Unlink ' + source.label + ' from ' + label
      remove.setAttribute('aria-label', remove.title)
      remove.onclick = () => { if (!disabled()) options.unlink?.(i) }
      chip.append(remove)
    }
    function paint() {
      const text = (source.depth > 0 ? '+' : '') + source.depth + '%'
      amount.textContent = '↔ ' + text
      button.setAttribute('aria-label', 'Link ' + label + ' · ' + source.label + ' ' + text +
        '. Arrow keys change amount.' + (options.unlink ? ' Delete to unlink.' : ''))
    }
    paint()
    let dragged = false
    let begin = beginGesture(options.before)
    function edit(next: number) {
      const depth = depthValue(next)
      if (disabled() || depth === source.depth) return
      begin()
      setDepth(i, depth)
      options.set?.(i, depth)
    }
    chip.onpointerenter = e => {
      if (e.pointerType !== 'touch') { hover = i; highlight() }
    }
    chip.onpointerleave = () => {
      if (hover === i) hover = -1
      highlight()
    }
    button.onclick = e => {
      if (!disabled() && (!dragged || e.detail === 0)) options.inspect?.(i)
    }
    button.onpointerdown = down => {
      if (disabled() || held >= 0 || down.button !== 0) return
      held = i
      keyboard = -1
      highlight()
      dragged = false
      begin = beginGesture(options.before)
      const start = source.depth
      const mouse = down.pointerType === 'mouse'
      const travel = fineTravel(down.clientX, mouse && down.shiftKey, -100 - start, 100 - start)
      let axis: 'x' | 'y' | undefined
      dragPointer(button, down, (dx, dy, event) => {
        if (destroyed) return
        const moved = travel(event.clientX, mouse && event.shiftKey)
        axis ??= touchAxis(dx, dy, mouse ? 5 : 8)
        if (!axis) return
        dragged = true
        if (axis === 'x') edit(start + Math.round(moved))
      }, () => {
        if (destroyed) return
        held = -1
        order()
        highlight()
      })
    }
    button.onfocus = () => {
      if (button.matches(':focus-visible')) { keyboard = i; hover = -1; highlight() }
    }
    button.onblur = () => {
      if (keyboard === i) keyboard = -1
      highlight()
    }
    button.onkeydown = e => {
      if (disabled()) return
      if (options.unlink && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) options.unlink(i)
        return
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation()
      keyboard = i
      hover = -1
      highlight()
      if (!e.repeat) begin = beginGesture(options.before)
      edit(source.depth + (e.shiftKey ? 10 : 1) * (e.key === 'ArrowLeft' ? -1 : 1))
    }
    return { chip, paint }
  }

  const chips = options.set ? sources.map(sourceButton) : []
  draw()
  return {
    buttons, setDepth, setLive,
    destroy() {
      if (destroyed) return
      destroyed = true
      buttons.remove()
      live.remove()
      strips.forEach(part => part.remove())
      root.classList.remove('vm-linked')
      delete root.dataset.vmSource
    },
  }
}
