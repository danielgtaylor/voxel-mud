import { grid, landscape, makeObjects, soil, tilt, gull } from './objects.js'

// A column is one world unit wide. i and j run along the two diagonals.
const mix = (a, b, t) => a + (b - a) * t
const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi)
const smooth = t => t * t * (3 - 2 * t)
const maxLift = plot => plot.size * (plot.compact ? .15 : .36)
const waterHeight = .72
const waterDrop = .66

function hash(i, j, seed) {
  let x = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801) ^ Math.imul(seed, 2798796415)
  x = Math.imul(x ^ x >>> 16, 0x7feb352d)
  x = Math.imul(x ^ x >>> 15, 0x846ca68b)
  return ((x ^ x >>> 16) >>> 0) / 4294967296
}

function noise(x, y, seed) {
  const i = Math.floor(x), j = Math.floor(y)
  const u = smooth(x - i), v = smooth(y - j)
  return mix(mix(hash(i, j, seed), hash(i + 1, j, seed), u),
    mix(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), u), v)
}

// Immutable, gently terraced riverbed. The centre is sheltered from the
// brightest banks, so changing the window size still frames the lettering.
function bed(i, j, u, v, seed) {
  const bank = Math.hypot((u - 0.5) * 2.1, (v - 0.47) * 1.84)
  const bend = noise(i * 0.064 + 29, j * 0.065 - 13, seed)
  const dunes = 0.5 + 0.5 * Math.sin(i * 0.23 + j * 0.085 + bend * 8.5)
  const ridges = noise(i / 8.3 + 3, j / 8.3 - 7, seed) * 2.7 + dunes * 1.75
  const level = .95 * noise(i / 2.8, j / 2.8, seed) + 0.23 * hash(i, j, seed + 9)
  const h = (ridges + level - 2.65) * (1.05 + bank * .68) + 2.45 * bank - 1.1
  return Math.round(clamp(h, -.82, 6.8) * 1.8) / 1.8
}

// Find a continuous path through the open ground. At each cross section,
// keep the cheapest way to reach each half-voxel lane. Looking ahead to the
// far bank prevents a bend from running into a tool on the next row.
function route(length, span, preferred, clearance) {
  const count = Math.floor(2 * span) + 1
  const rows = Math.ceil(length) + 1
  const from = new Uint16Array(rows * count)
  let cost = new Float64Array(count), next = new Float64Array(count)
  for (let r = 0; r < rows; r++) {
    const target = preferred(r / (rows - 1))
    next.fill(Infinity)
    let reachable = false
    for (let i = 4; i < count - 4; i++) {
      const x = i / 2
      const space = clearance(x, r)
      if (space < 2) continue
      // Penalize steep runs and narrow banks, but follow the seeded bends
      // wherever there is room for the full width of the water.
      let best = Infinity
      for (let j = i - 4; j <= i + 4; j++) {
        const value = cost[j] + (i - j) ** 2
        if (value >= best) continue
        best = value
        from[r * count + i] = j
      }
      if (best === Infinity) continue
      reachable = true
      next[i] = best + (x - target) ** 2 + 20 * Math.max(0, 3.5 - space) ** 2
    }
    if (!reachable) return null
    const swap = cost
    cost = next
    next = swap
  }
  const path = new Float64Array(rows)
  let lane = cost.indexOf(Math.min(...cost))
  for (let r = rows - 1; r >= 0; r--) {
    path[r] = lane / 2
    lane = from[r * count + lane]
  }
  return path
}

// Wrap the middle plot in two channels. With a second row the middle plot
// is Prism, so the inlet passes between the upper tools before dividing.
function fork(w, h, bounds, preferred, phase, clearance) {
  const [left, island, right] = [...bounds].sort((a, b) => a.x - b.x)
  const stacked = island.compact
  const split = stacked ? (left.bottom + island.top) / 2 : h * (.275 + .045 * Math.sin(phase))
  const join = Math.max(island.bottom + 4, h * (.835 + .04 * Math.cos(phase)))
  if (split + 1.5 > island.top || join > h - 2 || (stacked && left.top <= 3)) return null
  const startX = island.x + (stacked ? 0 : w * .055 * Math.cos(phase))
  const endX = island.x + w * .055 * Math.sin(phase)
  const approach = stacked ? left.top - 3 : split
  const ripple = stacked ? clamp(startX - left.x - left.half - 2, 0, 1.6) : 0
  const inlet = [], outlet = []
  for (let row = 0; row < split; row++) {
    const drift = smooth(clamp(row / approach, 0, 1))
    const x = mix(preferred(row / h), startX, drift) + ripple * drift * Math.sin((row - split) * .42)
    inlet.push({ x, row })
  }
  for (let row = Math.floor(join) + 1; row <= Math.ceil(h); row++) {
    const drift = smooth(clamp((row - join) / (h - join), 0, 1))
    outlet.push({ x: mix(endX, preferred(row / h), .65 * drift), row })
  }

  function arm(side, outer) {
    const inner = island.x + side * island.half
    const center = (inner + outer) / 2
    const swing = clamp(Math.abs(outer - inner) / 2 - 2, 0, 1.45)
    const bend = row => center + swing * Math.sin(row * .32 + phase + side)
    const points = [{ x: startX, row: split }]
    // Round the two corners with horizontal tangents at the junctions
    // and vertical tangents as the current turns past the island.
    const curve = stacked ? 3 : 2
    for (let i = 1; i < 12; i++) {
      const t = i / 12
      points.push({ x: mix(bend(island.top), startX, (1 - t) ** curve),
        row: mix(split, island.top, t ** curve) })
    }
    for (let row = island.top; row < island.bottom; row++) points.push({ x: bend(row), row })
    for (let i = 0; i < 12; i++) {
      const t = i / 12
      points.push({ x: mix(bend(island.bottom), endX, t * t),
        row: mix(join, island.bottom, (1 - t) ** 2) })
    }
    points.push({ x: endX, row: join })
    return points
  }
  const a = arm(-1, stacked ? 0 : left.x + left.half)
  const b = arm(1, stacked ? w : right.x - right.half)
  const paths = [[...inlet, ...a, ...outlet], b]
  // Keep the ordinary route if either bend would squeeze through a label.
  if (paths.some(path => path.some(({ x, row }) => clearance(x, row) < 1.5))) return null
  return paths
}

// Measure both the creek and the projected app silhouettes in ground units.
function creek({ width, height, unit, center, rise, seed, plots }) {
  const w = width / unit, h = height / (tilt * unit)
  const origin = (center - rise * soil) / (unit * tilt)
  // Invert the waterline projection so both banks clear the full label
  // even when only a few rows separate it from the next app.
  const waterRow = y => (y - (soil - waterHeight) * rise) / (1 + waterDrop * rise / height) / (unit * tilt)
  const bounds = plots.map(p => {
    const prism = p.id === 'prism'
    const travel = maxLift(p)
    // Reserve the object, its moving label and the full sweep of Prism's
    // light. Water sits lower than the app, so allow for the camera tilt.
    return {
      compact: p.compact,
      x: p.x / unit,
      half: Math.max(p.size * (prism ? 1.4 : 1), 50) / unit,
      top: waterRow(p.y - p.size * (prism ? 1.4 : .8) - travel),
      bottom: waterRow(p.y + .57 * p.size + 44 + .65 * travel),
    }
  })
  function clearance(x, row) {
    let distance = Infinity
    for (const b of bounds) {
      const dx = Math.max(0, Math.abs(x - b.x) - b.half)
      const dy = Math.max(0, b.top - row, row - b.bottom)
      distance = Math.min(distance, Math.max(dx, dy))
    }
    return distance
  }
  // Start and finish on either side, leaving dry corners for the pines.
  const reach = width < height ? .245 : .32
  const end = n => .5 + (hash(n, 1, seed) < .5 ? -1 : 1) * mix(.19, reach, hash(n, 2, seed))
  const inlet = end(0), outlet = end(1)
  const stagger = width < height * .92 ? .075 : 0
  const middleX = .5 + (plots.length >= 3 ? (hash(3, 1, seed) - .5) * .29 : 0)
  const phase = hash(2, 1, seed) * 2 * Math.PI
  const frequency = 14 + 10 * hash(2, 2, seed)
  function preferred(v) {
    const bend = (a, b) => smooth(clamp((v - a) / (b - a), 0, 1))
    const enter = bend(.18, .435), leave = bend(.67, .93)
    const middle = mix(middleX + stagger, middleX - stagger, bend(.47, .64))
    const u = mix(mix(inlet, middle, enter), outlet, leave)
    const amplitude = mix(.042, .012, enter - leave)
    return w * (u + amplitude * Math.sin(v * frequency + phase))
  }
  const tryFork = plots.length === 3 && hash(4, 1, seed) < .45
  let paths = tryFork ? fork(w, h, bounds, preferred, phase, clearance) : null
  let vertical = true
  if (!paths) {
    // On narrow phones the only open route may be across the foreground.
    const down = route(h, w, preferred, clearance)
    const path = down ?? route(w, h,
      u => h * (.85 + .085 * Math.sin(phase + u * frequency * .38)),
      (row, x) => clearance(x, row))
    if (!path) return { streams: [], length: 0, sample: () => ({ bank: 4 }) }
    vertical = !!down
    paths = [Array.from(path, (lane, n) => down ? { x: lane, row: n } : { x: n, row: lane })]
  }
  // Only the main stream extends offscreen. The second starts and stops
  // exactly at the junctions, including its moving foam.
  const axis = vertical ? 'row' : 'x'
  const main = paths[0]
  main.unshift({ ...main[0], [axis]: -12 })
  main.push({ ...main.at(-1), [axis]: main.at(-1)[axis] + 16 })
  // Index nearby segments once. The two arms can pass through the same
  // row, and a tight turn can have several short segments within one tile.
  const rows = new Map()
  const streams = paths.map(points => {
    let length = 0
    for (const [n, p] of points.entries()) {
      const prev = points[n - 1]
      if (prev) {
        const dx = p.x - prev.x, dy = p.row - prev.row
        const span = Math.hypot(dx, dy)
        const segment = { x: prev.x, y: prev.row, dx: dx / span, dy: dy / span, span, length }
        for (let r = Math.floor(prev[axis]) - 7; r <= Math.floor(p[axis]) + 7; r++) {
          if (!rows.has(r)) rows.set(r, [])
          rows.get(r).push(segment)
        }
        length += span
      }
      p.length = length
      p.i = (p.row - origin + p.x - w / 2) * Math.SQRT1_2
      p.j = (p.row - origin - p.x + w / 2) * Math.SQRT1_2
    }
    return { points, length }
  })
  const branch = paths[1]
  function sample(x, y) {
    let distance = Infinity, along = 0, across = 0
    const row = y / (unit * tilt)
    const nearby = rows.get(Math.floor(vertical ? row : x / unit))
    if (!nearby) return { bank: 4 }
    for (const segment of nearby) {
      const { dx, dy } = segment
      const u = x / unit - segment.x, v = row - segment.y
      const t = clamp(u * dx + v * dy, 0, segment.span)
      const d = (u - dx * t) ** 2 + (v - dy * t) ** 2
      if (d >= distance) continue
      distance = d
      along = segment.length + t
      across = dy * u - dx * v
    }
    const divided = branch && row > branch[0].row && row < branch.at(-1).row
    const radius = clamp(w * .042, 1.74, 2.1) * (divided ? .8 : 1) +
      .3 * Math.sin(along * .47 + phase) + .16 * Math.sin(along * .91)
    // A voxel extends half a diagonal beyond its center. Taper the outer
    // bank in tight bends so even the tile edges leave the silhouettes dry.
    const bank = Math.max(Math.sqrt(distance) - radius, .78 - clearance(x / unit, row))
    return { bank, along, across }
  }
  return { streams, sample, length: streams.reduce((total, s) => total + s.length, 0) }
}

// Scatter plants around these regions to frame the lettering and tools.
const gardens = [
  [.09, .25], [.205, .125], [.38, .068], [.71, .122],
  [.9, .275], [.817, .394], [.041, .535], [.161, .618],
  [.105, .846], [.277, .898], [.397, .903], [.653, .926],
  [.782, .895], [.896, .676], [.971, .49], [.973, .801],
]
const narrowGardens = [
  [.13, .14], [.4, .103], [.72, .172], [.93, .359],
  [.025, .505], [.95, .638], [.078, .70], [.34, .84],
  [.67, .828], [.93, .846],
]
// Projected trunk positions and crown heights as fractions of the viewport.
const pines = [
  [.065, .28, .128], [.14, .224, .183], [.947, .33, .163],
  [.065, .827, .155], [.863, .89, .194], [.939, .82, .125],
]
const narrowPines = [
  [.118, .117, .09], [.88, .397, .102], [.11, .815, .128], [.87, .85, .143],
]
const needles = [0x185547, 0x206c4d, 0x35834e, 0x54a053, 0x78bb56, 0x9cd356]
// Base, top, radius and palette offset for each tier of branches.
const branches = [
  [4.5, 6.05, 3.2, 0], [6, 7.5, 1.95, 1],
  [7.45, 9, 2.5, 1], [8.95, 10.4, 1.3, 2],
  [10.35, 11.85, 1.6, 2], [11.8, 12.95, 1.1, 3], [12.9, 14.2, 0, 4],
]
const petals = [0xffb51b, 0xff6250, 0xbd8afc, 0x4adcc4]
const sparks = [...petals, 0xb7d84d]
const droplets = [0x88ede6, 0x50becc, 0xc8fff3, 0x4597ab]
const basalt = [0x74787d, 0x949695, 0x62686e, 0xa5a597]
const maxParticles = 180
const maxWaves = 5
const threadSteps = 9
const formation = [0, -.31, .32]

// Pick open strips of sky above and below the tools, allowing for their
// full travel on a splash. A very short window may only fit one flight path.
function flyways({ width, height, plots }, { top = .3 * height, bottom = .9 * height } = {}) {
  let upper = .45 * height, lower = .6 * height
  let margin = Math.min(width / 4, height * .45)
  for (const plot of plots) {
    const lift = maxLift(plot)
    upper = Math.min(upper, plot.y - (plot.id === 'prism' ? 1.4 : .8) * plot.size - lift)
    lower = Math.max(lower, plot.y + .57 * plot.size + .65 * lift + (plot.id === 'prism' ? 34 : 46))
    margin = Math.min(margin, Math.min(plot.x, width - plot.x) - Math.max(52, 1.4 * plot.size))
  }
  const lanes = []
  for (const [a, b, edge] of [[lower, bottom, margin], [top, upper, 0]]) {
    if (b - a < 32) continue
    // Allow for the full wingspan, body bob and banking at the edge.
    const pixel = Math.min(6, width / 123, height / 150, (b - a) / 26)
    const turn = edge > 22 * pixel ? edge - 11 * pixel : 0
    lanes.push({ y: (a + b) / 2, sway: (b - a) / 2 - 11.5 * pixel, pixel, turn })
  }
  return lanes
}

// A pair or small flock crosses in loose formation. Each pass starts and
// ends offscreen, with a quiet interval before the next one.
function flight(mud) {
  const { time, width, seed, lanes } = mud
  if (!lanes.length) return []
  const duration = clamp(width / 100, 6, 15)
  const clock = time / duration + .46 + .11 * hash(0, 71, seed)
  const pass = Math.floor(clock / 1.5)
  const lane = lanes[pass % lanes.length]
  const dir = hash(pass, 72, seed) < .5 ? -1 : 1
  const phase = hash(pass, 73, seed) * 2 * Math.PI
  const birds = []
  const spacing = Math.min(.135, lane.pixel * 23 / width)
  const count = width < 560 || hash(pass, 74, seed) < .5 ? 2 : formation.length
  for (let n = 0; n < count; n++) {
    const t = time * (1 + .1 * n) + phase + n * .7
    const u = clock - pass * 1.5 - .12 - spacing * (n + .105 * Math.sin(t + n))
    if (u < -.1 || u > 1.1) continue
    const pixel = lane.pixel * (1 - .15 * hash(n, pass + 75, seed))
    const x = (dir > 0 ? u : 1 - u) * width
    const bend = phase + u * 8 + n * .4
    // Swoop in over the outer banks and level out before reaching a tool.
    const arc = lane.turn ? clamp(1 - Math.min(x, width - x) / lane.turn, 0, 1) : 0
    const y = lane.y + lane.sway * (.63 * Math.sin(bend) + formation[n]) - .32 * lane.turn * smooth(arc)
    // The derivative of that path gives the heading of the bill and tail.
    const slope = .63 * lane.sway * 8 * Math.cos(bend) / width +
      Math.sign(.5 - u) * 1.92 * arc * (1 - arc)
    birds.push({ x, y, pixel, dir, slope, t })
  }
  return birds
}

export class Mud {
  constructor(width, height, plots = [], seed = 0, sky) {
    this.width = width
    this.height = height
    this.seed = seed
    Object.assign(this, grid(width, height))
    this.time = 0
    this.particles = []
    this.waves = []
    this.plots = plots
    this.lanes = flyways(this, sky)
    this.birds = flight(this)
    const half = Math.ceil((width / this.dx + height / this.dy) / 4) + 24
    const n = this.size = half * 2 + 1
    const count = n * n
    this.rest = new Float32Array(count)
    this.offset = new Float32Array(count)
    this.speed = new Float32Array(count)
    this.surface = new Float32Array(count)
    this.shadows = new Float32Array(count)
    this.cells = []
    this.contacts = []
    this.details = []
    this.water = new Set()
    this.channel = creek(this)
    // Back to front ordering also lets the hit test stop on the first visible face.
    for (let row = -2 * half; row <= 2 * half; row++) {
      const y = this.center + row * this.dy
      if (y < -this.rise * 9 || y > height + this.rise * 15) continue
      for (let i = -half + 1; i < half; i++) {
        const j = row - i
        if (Math.abs(j) >= half) continue
        const x = width / 2 + (i - j) * this.dx
        if (x < -this.unit * 4 || x > width + this.unit * 4) continue
        const k = (i + half) * n + j + half
        const v = y - this.rise * soil
        const { bank, along, across } = this.channel.sample(x, v)
        const waterline = waterHeight - waterDrop * v / height
        const slope = bank < 0 ? 0 : .44 + bank * .26 + .24 * hash(i, j, seed + 81)
        const base = mix(waterline + slope, bed(i, j, x / width, y / height, seed),
          smooth(clamp(bank / 4, 0, 1)))
        const site = landscape(plots, x, v, base, this.unit)
        const ground = this.rest[k] = this.surface[k] = site.ground
        const rough = hash(i, j, seed + 5) - .5
        const shade = clamp((ground + 1) * .135 + rough * .21 + noise(i / 5, j / 5, seed) * .24, 0, 1)
        const cell = { i, j, k, x, y, ...site, phase: .24 * i - .32 * j, wet: 0,
          r: 79 + 118 * shade, g: 39 + 76 * shade, b: 26 + 40 * shade }
        this.cells.push(cell)
        if (cell.lot >= 0) {
          this.contacts.push(cell)
          const plot = plots[cell.lot]
          if (i === plot.i && j === plot.j) plot.cell = cell
        }
        const r = hash(i, j, seed + 42)
        if (bank < 0 && site.shelter < .8) {
          const shallows = Math.max(0, 1 + .54 * bank) + rough * .28
          cell.r = 30 + 47 * shallows
          cell.g = 110 + 53 * shallows
          cell.b = 135 + 32 * shallows
          cell.flow = { along, across, light: 0 }
          this.water.add(k)
          if (bank > -.55 && r < .16 && !site.shelter) this.stones(cell)
        } else if (!site.shelter && bank >= 0) {
          const cover = noise(i * .27 + 13, j * .27, seed) + .27 * rough + .23 * Math.max(0, 1 - bank / 3)
          if (cover > .81) {
            cell.r = 93 + 40 * shade
            cell.g = 121 + 42 * shade
            cell.b = 63 + 23 * shade
            if (r < .45) this.grass(cell, r)
          } else if (r < (bank < 1.45 ? .29 : .018)) {
            this.stones(cell)
          } else if (r < .035) {
            const scale = .13 + .27 * hash(i, j, seed + 12)
            this.detail(cell, -.18, .12, scale * .72, scale, scale, r < .022 ? 0xffb45d : 0x995837)
            this.detail(cell, .18, -.1, .11, .15, .13, 0xd69356)
          }
        }
      }
    }
    this.scatterPlants()
    // One instanced draw. Three vec4s per column, leaf or flying clod.
    this.objects = makeObjects(this, plots)
    // At most one in seven clods trails a thread. Reserve space for every
    // bird in the formation even if some are offscreen on the first frame.
    const capacity = this.cells.length + this.details.length + Math.ceil(this.channel.length) + maxParticles +
      Math.ceil(maxParticles / 7) * threadSteps + formation.length * 40
    this.data = new Float32Array(capacity * 12 + this.objects.length)
  }

  detail(cell, x, z, top, width, height, color, bend = top > .5 && width < .5 ? .075 * top : 0) {
    this.details.push({ cell, x, z, top, width, height, color, bend })
  }

  scatterPlants() {
    const { width, height, seed } = this
    const roots = []
    const grove = width < height ? narrowPines : pines
    const beds = width < height * .8 ? narrowGardens : gardens
    for (const [n, [u, v, size]] of grove.entries()) {
      const x = width * (u + .08 * (hash(n, 3, seed) - .5))
      const y = height * (v + .09 * (hash(n, 4, seed) - .5))
      const crown = Math.min(height * size, width * .19) * (.85 + .3 * hash(n, 5, seed))
      this.pine(x, y, crown, roots)
    }
    for (const [n, [u, v]] of beds.entries()) {
      const x = width * (u + .08 * (hash(n, 6, seed) - .5))
      const y = height * (v + .10 * (hash(n, 7, seed) - .5))
      const c = this.pick(x, y)
      if (!c || c.shelter || c.flow || c.pine) continue
      this.plant(c, Math.floor(hash(n, 8, seed) * (petals.length + 1)))
    }
  }

  pine(x, y, height, roots) {
    // A steep bank may hide a trunk. Find the closest exposed, dry top face.
    let root, best = (this.unit * 5) ** 2
    const inset = x > this.width / 2 ? clamp(this.width * .024, 16, 46) + 54 : this.rise * .7
    for (const c of this.cells) {
      if (c.flow || c.shelter || c.pine) continue
      const top = c.y - c.ground * this.rise
      const edge = Math.min(c.x, this.width - c.x)
      if (edge < height * .38 || edge > this.width * .21 || top < height + inset || top > this.height * .94) continue
      const d = (c.x - x) ** 2 + (top - y) ** 2
      if (d >= best || roots.some(r => Math.abs(r.x - c.x) < height * .5 && Math.abs(r.y - top) < height)) continue
      if (this.pick(c.x, top) !== c) continue
      root = c
      best = d
    }
    if (!root) return
    roots.push({ x: root.x, y: root.y - root.ground * this.rise })
    root.pine = true
    root.shade *= .56
    const s = height / (14.2 * this.rise)
    this.detail(root, 0, 0, 10 * s, 1.22 * s, 10.2 * s, 0x874423, 0)
    // Overlapping tiers of boughs, deepest green underneath. Each tier moves
    // as one piece, with a little more give toward the tip of the tree.
    for (const [base, top, radius, tone] of branches) {
      const reach = Math.floor(radius)
      const bend = .38 * s * (top / 14.2) ** 2
      for (let i = -reach; i <= reach; i++) {
        for (let j = -reach; j <= reach; j++) {
          if (i * i + j * j > radius * radius) continue
          const light = hash(root.i + i, root.j + j, this.seed + tone)
          const color = needles[tone + Math.floor(light * 2) + (i < j ? 1 : 0)]
          const drop = .05 * (i * i + j * j)
          this.detail(root, i * s, j * s, (top - drop) * s, s, (top - base) * s, color, bend)
        }
      }
    }
  }

  stones(c) {
    const size = .35 + .61 * hash(c.i, c.j, this.seed + 68)
    const color = basalt[Math.floor(hash(c.i, c.j, this.seed + 72) * basalt.length)]
    this.detail(c, -.08, -.1, size * .54, size, size * .58, color)
    this.detail(c, .32, .27, size * .24, size * .48, size * .26, 0xa5a8a2)
    if (size > .82) {
      this.detail(c, -.17, -.17, size * .74, size * .7, size * .27, color)
      this.detail(c, -.33, .36, .26, .36, .3, 0x6a716d)
    }
  }

  grass(c, seed) {
    const h = .32 + .86 * seed
    this.detail(c, -.2, .16, h * .69, .14, h * .72, 0xb8cd65)
    this.detail(c, -.07, -.13, h, .16, h * 1.04, 0x94bd5b)
    this.detail(c, .2, .08, h * .52, .18, h * .56, 0x6d973d)
  }

  plant(c, color) {
    const seed = hash(c.i, c.j, this.seed + 7)
    const flower = color < petals.length
    const h = flower ? 1.38 + seed * .67 : .64 + seed * .58
    const y = c.y - c.ground * this.rise
    if (Math.min(c.x, this.width - c.x) < this.dx || y < (h + .5) * this.rise || y > this.height) return
    c.r *= .71
    c.g *= .74
    c.b *= .68
    this.detail(c, 0, 0, h, .2, h + .08, 0x689336)
    this.detail(c, -.23, .12, h * .55, .36, .38, 0x8eb932)
    this.detail(c, .14, -.24, h * .72, .31, .34, 0xadcf46)
    this.detail(c, .15, .25, .31, .28, .36, 0x597628)
    if (!flower) return
    // A tiny four-petal blossom with a raised pollen block.
    for (const [a, b] of [[-.39, 0], [.39, 0], [0, -.39], [0, .39]]) {
      this.detail(c, a, b, h + .22, .45, .39, petals[color])
    }
    this.detail(c, 0, 0, h + .32, .36, .49, 0xffed92)
  }

  pick(x, y, surface = this.surface) {
    for (let a = this.cells.length - 1; a >= 0; --a) {
      const c = this.cells[a]
      const dx = Math.abs(x - c.x)
      if (dx > this.dx) continue
      const top = c.y - surface[c.k] * this.rise
      // The exposed side belongs to this cell up to its forward neighbour.
      if (y >= top - (this.dx - dx) * tilt) return c
    }
  }

  // A rising mound can put a nearer row under the pointer on every move.
  // Keep the visible heights and tool positions from the start of the drag.
  brushSnapshot() {
    return { surface: this.surface.slice(), plots: this.plots.map(p => ({ ...p })) }
  }

  // Hover follows the live surface. Drags use the same view for the entire stroke.
  brush(x, y, { surface, plots } = this) {
    for (const p of plots) {
      const dy = (y - p.y + p.lift * this.rise) / p.size
      const prism = p.id === 'prism'
      if (Math.abs(x - p.x) < p.size * (prism ? 1.175 : .96) &&
          dy > (prism ? -1.22 : -.76) && dy < .57) return p.cell
    }
    return this.pick(x, y, surface)
  }

  push(cell, strength, radius) {
    const n = this.size
    const reach = Math.ceil(radius * 3.6)
    for (let i = -reach; i <= reach; ++i) {
      for (let j = -reach; j <= reach; ++j) {
        const d = (i * i + j * j) / (2 * radius * radius)
        const k = cell.k + i * n + j
        // A depression with a raised rim. The kernel integrates to zero.
        this.speed[k] = clamp(this.speed[k] + strength * (d - 1) * Math.exp(-d), -68, 68)
      }
    }
  }

  stir(cell, distance, dragging, pressure = .5) {
    // The cursor cuts a wake. Dragging lifts a sticky ridge out of it.
    const strength = dragging ? -26 - 14 * pressure : 13
    this.push(cell, strength * distance, dragging ? 2.17 : 1.55)
  }

  // Sustained force draws a mound up under a stationary finger.
  pull(cell, charge, dt) {
    this.push(cell, -(125 + 325 * charge) * dt, 1.5 + charge)
  }

  splash(cell, charge = 0) {
    this.push(cell, 64 + charge * 30, 2.14 + charge)
    if (this.waves.length >= maxWaves) this.waves.shift()
    this.waves.push({ i: cell.i, j: cell.j, age: 0, charge })
    const list = this.particles
    const count = 44 + Math.round(32 * charge)
    if (list.length + count > maxParticles) list.splice(0, list.length + count - maxParticles)
    for (let a = 0; a < count; ++a) {
      const angle = Math.random() * Math.PI * 2
      const sticky = !cell.flow && a % 7 === 6
      const v = sticky ? 2 + Math.random() * 2 : (Math.random() * 8 + 2) * (1 + charge * .46)
      list.push({
        i: cell.i, j: cell.j, y: this.surface[cell.k] + .29,
        anchor: sticky ? cell : null, age: 0,
        di: Math.cos(angle) * v, dj: Math.sin(angle) * v, vy: 10 + Math.random() * 14 + 4 * charge,
        width: sticky ? .57 : .14 + .51 * Math.random(),
        color: cell.flow ? droplets[a % droplets.length] :
          sticky ? 0xe29555 : a % 4 === 0 ? sparks[a % sparks.length] : a % 2 ? 0xc57548 : 0x934c2a
      })
    }
  }

  // Fixed 120 Hz damped, spring-supported wave equation. Only the displacement
  // flows between cells. The riverbed itself never diffuses away.
  step(dt) {
    const { cells, size: n, speed, offset: f, surface, rest } = this
    for (let a = 0; a < cells.length; ++a) {
      const k = cells[a].k
      const lap = f[k - n] + f[k + n] + f[k - 1] + f[k + 1] - 4 * f[k]
      speed[k] += (141 * lap - 29 * f[k] - 5.8 * speed[k]) * dt
    }
    for (let a = 0; a < cells.length; ++a) {
      const { k } = cells[a]
      f[k] = clamp(f[k] + dt * speed[k], -5.3, 5.9)
      surface[k] = rest[k] + f[k]
    }
    const half = (n - 1) / 2
    for (let a = this.particles.length - 1; a >= 0; --a) {
      const p = this.particles[a]
      p.age += dt
      p.i += p.di * dt
      p.j += p.dj * dt
      if (p.anchor && p.age > .37) p.anchor = null
      p.vy -= (p.anchor ? 56 : 43) * dt
      p.y += p.vy * dt
      const k = (Math.round(p.i) + half) * n + Math.round(p.j) + half
      if (p.y < surface[k] || p.y < -6 || k < 0 || k >= surface.length) {
        if (p.vy < 0 && k >= 0 && k < surface.length) speed[k] += p.vy * p.width * .23
        this.particles.splice(a, 1)
      }
    }
    for (const wave of this.waves) wave.age += dt
    while (this.waves[0]?.age >= 1.35) this.waves.shift()
  }

  rideWaves(dt) {
    const n = this.size
    const height = k => this.surface[k] - this.rest[k]
    for (const plot of this.plots) {
      plot.hover = mix(plot.hover || 0, plot.active ? 1 : 0, 1 - Math.exp(-dt * 15))
      if (plot.id === 'rift') plot.beat = (plot.beat || 0) + dt * (2 + 2 * plot.hover)
      // Sample the crest under the object before leveling its footprint.
      // Spring travel is bounded so even a charged splash leaves a usable link.
      const k = plot.cell.k
      const level = .5 * height(k) + .125 * (height(k - 1) + height(k + 1) + height(k - n) + height(k + n))
      const limit = maxLift(plot) / this.rise
      const target = limit * Math.tanh(level / limit)
      const steps = Math.max(1, Math.ceil(dt * 120))
      const step = dt / steps
      for (let i = 0; i < steps; i++) {
        plot.velocity += (280 * (target - plot.lift) - 17 * plot.velocity) * step
        plot.lift += plot.velocity * step
      }
      plot.lift = clamp(plot.lift, -limit * .65, limit)
    }
    // Blend the edges of each moving object back into the free surface.
    for (const { k, lot, shelter } of this.contacts) {
      this.surface[k] = mix(this.surface[k], this.rest[k] + this.plots[lot].lift, shelter)
    }
  }

  tide(dt) {
    this.time += dt
    this.birds = flight(this)
    const t = this.time
    for (const wave of this.waves) wave.radius = wave.age * (15 + 6 * wave.charge)
    for (const c of this.cells) {
      const { k, phase, i, j } = c
      // Two crossing swells move the specular highlights even at rest.
      let h = .35 * Math.sin(phase + t * 1.06) + .24 * Math.sin(.41 * i + .21 * j - t * 1.47)
      if (c.flow) {
        const { along, across } = c.flow
        const wave = Math.sin(along * 1.3 - t * 4.4 + across * .63)
        const chop = Math.sin(along * 2.2 - t * 6.2 - across * 2.1)
        h = h * .34 + wave * .082 + chop * .039
        c.flow.light = .17 * wave + .12 * chop
      }
      c.wet = Math.min(1, Math.abs(this.offset[k]) * .35 + Math.abs(this.speed[k]) * .023)
      for (const wave of this.waves) {
        const d = Math.sqrt((i - wave.i) ** 2 + (j - wave.j) ** 2)
        const r = d - wave.radius
        if (Math.abs(r) > 4.5) continue
        // A travelling crown followed by a trough, separate from the slow
        // rebound of the spring field. The first click has an immediate kick.
        const pulse = Math.exp(-r * r * .42) * (1 - wave.age / 1.35)
        const power = pulse * Math.min(1, d / 3)
        h += (2.5 + wave.charge * 2) * power * (1 + r * .9)
        c.wet = Math.max(c.wet, power)
      }
      this.surface[k] = this.rest[k] + clamp(this.offset[k] + h, -6, 7)
    }
    if (this.plots.length) this.rideWaves(dt)
    this.objects.advance(dt)
  }

  // Each little train of foam travels at constant speed around the bends.
  // Sample the same moving surface as the rocks so it rides a splash too.
  packFoam(p) {
    for (const stream of this.channel.streams) p = this.packStream(p, stream)
    return p
  }

  packStream(p, { points, length }) {
    const half = (this.size - 1) / 2
    let index = 1
    for (let d = this.time * 3.4 % 4.8; d < length; d += 4.8) {
      const lane = Math.sin((d - this.time * 3.4) * .47) * .84
      for (let f = 0; f < 3; f++) {
        const pos = d + f * .31
        if (pos >= length) break
        while (points[index].length < pos) index++
        const a = points[index - 1], b = points[index]
        const span = b.length - a.length
        const offset = (lane + Math.sin(pos * .76) * .26) / span
        const i = mix(a.i, b.i, (pos - a.length) / span) + offset * (b.j - a.j)
        const j = mix(a.j, b.j, (pos - a.length) / span) - offset * (b.i - a.i)
        const k = (Math.round(i) + half) * this.size + Math.round(j) + half
        if (!this.water.has(k)) continue
        const width = (.11 + f * .066) * (.74 + .24 * Math.cos(d * 1.4 + lane))
        p = this.packCube(p, i, j, this.surface[k] + .045, width, .06, f === 2 ? 0xd3fffa : 0x80dada)
      }
    }
    return p
  }

  // A soft patch of shade on the ground plane follows each bird across
  // the terraces and water. Only visit the handful of tiles beneath it.
  shadeBirds() {
    const half = (this.size - 1) / 2
    this.shadows.fill(0)
    for (const { x, y, pixel } of this.birds) {
      const across = (x - this.width / 2 - 2 * pixel) / this.dx
      const along = (y + 12 * pixel + soil * this.rise - this.center) / this.dy
      const a = (along + across) / 2, b = (along - across) / 2
      const radius = Math.max(1.5, 12 * pixel / this.unit)
      for (let i = Math.ceil(a - radius); i <= a + radius; i++) {
        for (let j = Math.ceil(b - radius); j <= b + radius; j++) {
          const d = ((i - a) ** 2 + (j - b) ** 2) / (radius * radius)
          if (d < 1) this.shadows[(i + half) * this.size + j + half] += .32 * (1 - d) ** 2
        }
      }
    }
  }

  pack() {
    const { cells, surface: h, size: n, data } = this
    this.shadeBirds()
    let p = 0
    for (let a = 0; a < cells.length; a++) {
      const { i, j, k, r, g, b, wet, shade } = cells[a]
      const t = h[k]
      data[p++] = i
      data[p++] = j
      data[p++] = t
      data[p++] = 0 // Terrain walls terminate at their neighbors' exact heights.
      const light = (shade + .39 * wet + (cells[a].flow?.light || 0)) * (1 - this.shadows[k]) / 255
      data[p++] = r * light
      data[p++] = g * light
      data[p++] = b * light
      data[p++] = 1
      data[p++] = h[k - n]
      data[p++] = h[k - 1]
      data[p++] = h[k + n]
      data[p++] = h[k + 1]
    }
    p = this.packFoam(p)
    for (const d of this.details) {
      const sway = d.bend ? d.bend * Math.sin(this.time * 2 + d.cell.phase) : 0
      p = this.packCube(p, d.cell.i + d.x + sway, d.cell.j + d.z, h[d.cell.k] + d.top, d.width, d.height, d.color)
    }
    for (const d of this.particles) {
      // Stretch a tapering column between the lifted clod and its original
      // patch of mud. The neck pulls apart as the clod reaches its apex.
      if (d.anchor && d.age > 0) {
        const root = d.anchor
        const length = d.y - h[root.k]
        const pinch = smooth(clamp((d.age - .2) / .17, 0, 1))
        for (let j = 1; j <= threadSteps && length > .4; j++) {
          const t = j / threadSteps
          const width = (.29 + 1.28 * (t - .59) ** 2) * (1 - pinch)
          p = this.packCube(p, mix(root.i, d.i, t), mix(root.j, d.j, t),
            h[root.k] + t * length, width, length / threadSteps + .04, 0xc77843)
        }
      }
      const stretch = 1 + Math.abs(d.vy) * .062
      p = this.packCube(p, d.i, d.j, d.y, d.width / Math.sqrt(stretch), d.width * stretch, d.color)
    }
    p = this.objects.pack(data, p, this.time)
    for (const bird of this.birds) p = gull(this, p, bird)
    return p / 12
  }

  packCube(p, i, j, y, width, height, color) {
    // Thousands of cubes a frame. Avoid a temporary array for each one.
    const { data } = this
    data[p++] = i
    data[p++] = j
    data[p++] = y
    data[p++] = height
    data[p++] = (color >> 16) / 255
    data[p++] = ((color >> 8) & 255) / 255
    data[p++] = (color & 255) / 255
    data[p++] = width
    data[p++] = 0
    data[p++] = 0
    data[p++] = 0
    data[p++] = 0
    return p
  }
}
