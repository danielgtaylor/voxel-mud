import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Mud } from './mud.js'
import { grid, gull, keyAt, layout, mosaic, soil, tilt } from './objects.js'

test('all viewport edges have pickable mud, including phone and landscape sizes', () => {
  for (const [w, h] of [[320, 568], [390, 844], [844, 390], [1280, 800], [3840, 1080]]) {
    const m = new Mud(w, h)
    const picked = []
    for (let n = 0; n <= 10; n++) {
      for (const y of [0, h, h * n / 10]) {
        for (const x of [0, w, w * n / 10]) {
          const cell = m.pick(x, y)
          assert.ok(cell, 'uncovered point ' + x + ', ' + y)
          picked.push(cell)
          assert.ok(Math.abs(x - cell.x) <= m.dx)
          assert.ok(y >= cell.y - m.rise * m.surface[cell.k] - m.dy - 1e-5)
        }
      }
    }
    for (const c of picked) m.splash(c)
    for (let n = 0; n < 16; ++n) m.step(1 / 120)
    assert.ok(m.particles.length <= 180)
    assert.ok(m.pack() * 12 <= m.data.length)
    assert.ok(m.data.every(Number.isFinite))
  }
})

test('stirring displaces mud into a rim and motion dissipates', () => {
  const m = new Mud(460, 440)
  const cell = m.pick(226, 218)
  m.push(cell, 18, 1.7)
  m.step(1 / 120)
  assert.ok(m.offset[cell.k] < 0)
  assert.ok(m.offset[cell.k + 3] > 0)
  assert.ok(Math.abs(m.offset.reduce((a, b) => a + b)) < .01)
  for (let n = 0; n < 420; ++n) m.step(1 / 120)
  assert.ok(m.offset.every(v => Math.abs(v) < .001))
})

test('clods follow a ballistic arc, land and leave no unbounded motion', () => {
  const m = new Mud(780, 600)
  const cell = m.pick(342, 319)
  m.splash(cell)
  const p = m.particles[0]
  const start = p.y
  m.step(1 / 120)
  assert.ok(p.y > start)
  assert.ok(m.pack() >= m.cells.length + m.details.length + m.particles.length)
  for (let n = 0; n < 480; ++n) m.step(1 / 120)
  assert.equal(m.particles.length, 0)
  assert.ok(m.offset.every(v => Math.abs(v) < .001))
})

test('the icon sampler keeps bright colors and cuts out transparent tiles', () => {
  const pixels = new Uint8ClampedArray(56 * 56 * 4)
  for (let y = 10; y < 12; y++) {
    for (let x = 20; x < 22; x++) pixels.set([0, 255, 255, 255], (y * 56 + x) * 4)
  }
  const { tiles } = mosaic(pixels, 56, 56, 28)
  assert.equal(tiles.length, 1)
  assert.equal(tiles[0].x, 10)
  assert.equal(tiles[0].y, 5)
  assert.equal(tiles[0].color, 0x00ffff)
})

test('two to six objects fit in the viewport with separate hit areas', () => {
  for (const [w,h] of [[320,568], [390,844], [768,1024], [844,390], [1280,800], [1920,1080]]) {
    for (let n = 2; n <= 6; n++) {
      const plots = layout(w, h, Array(n).fill('tool'))
      assert.equal(plots.length, n)
      for (const [i, a] of plots.entries()) {
        assert.ok(a.x >= .96 * a.size && a.x <= w - .96 * a.size)
        assert.ok(a.y - a.size * .76 > 0 && a.y + a.size * .57 + 35 < h)
        for (const b of plots.slice(i + 1)) {
          assert.ok(Math.abs(b.x - a.x) > a.size * 1.92 ||
            Math.abs(b.y - a.y) > a.size * 1.33 + 34, 'overlap at ' + [w,h,n])
        }
      }
    }
  }
})

test('all three tools use the original Prism scale', () => {
  for (const [w, h, size] of [[320,568,30], [390,844,46], [768,1024,65], [844,390,33], [1280,720,62]]) {
    const [rift, drip, prism] = layout(w, h, ['rift', 'drip', 'prism'])
    assert.equal(Math.round(prism.size), size)
    assert.equal(rift.size, prism.size)
    assert.equal(drip.size, prism.size)
  }
})

function scene(w, h, seed, count = 2, sky) {
  const plots = layout(w, h, ['rift', 'drip', 'prism'].slice(0, count))
  plots[1].icon = mosaic(new Uint8ClampedArray(196 * 196 * 4).fill(255), 196, 196)
  return new Mud(w, h, plots, seed, sky)
}

test('a seed rebuilds the same landscape and changing it leaves the apps in place', () => {
  const anchors = mud => mud.plots.map(({ id, x, y, i, j, size, angle }) => [id, x, y, i, j, size, angle])
  const trees = mud => mud.cells.filter(c => c.pine).map(c => c.k)
  for (const [w, h] of [[390, 844], [1280, 720]]) {
    const first = scene(w, h, 123, 3)
    const next = scene(w, h, 456, 3)
    const rebuilt = scene(w, h, 123, 3)
    assert.equal(first.pack(), rebuilt.pack())
    assert.deepEqual(first.data, rebuilt.data)
    assert.notDeepEqual(first.rest, next.rest)
    assert.notDeepEqual(first.water, next.water)
    assert.notDeepEqual(trees(first), trees(next))
    assert.deepEqual(anchors(first), anchors(next))
  }
})

test('gulls and shadows follow the scene clock and leave the ground interactive', () => {
  const mud = scene(1280, 720, 123, 3)
  mud.tide(0)
  assert.ok(mud.birds.length >= 2)
  const [bird] = mud.birds
  const ground = mud.pick(bird.x, bird.y)
  assert.ok(ground && mud.cells.includes(ground))
  const first = mud.data.slice(0, mud.pack() * 12)
  const shadows = mud.shadows.slice()
  assert.ok(shadows.some(value => value > 0))
  mud.tide(0)
  assert.deepEqual(mud.data.slice(0, mud.pack() * 12), first)
  mud.tide(.25)
  assert.ok((mud.birds[0].x - bird.x) * bird.dir > 0)
  assert.ok(mud.pack() * 12 <= mud.data.length)
  assert.notDeepEqual(mud.shadows, shadows)
})

test('both flight paths keep even the wingtips clear of the launcher', () => {
  for (const [w, h, top, bottom] of [[320,568,155,485], [390,844,230,760],
    [768,1024,295,930], [844,390,95,336], [1280,720,204,645]]) {
    // This formation banks close to the Prism label on the narrow phone.
    const mud = scene(w, h, 0x406d39a, 3, { top, bottom })
    let crossings = 0, clear = false
    for (let frame = 0; frame < 160; frame++) {
      mud.tide(.21)
      if (!mud.birds.length) clear = true
      for (const bird of mud.birds) {
        crossings++
        const length = gull(mud, 0, bird)
        assert.ok(length <= 40 * 12)
        for (let p = 0; p < length; p += 12) {
          const [i, j, z, depth] = mud.data.subarray(p, p + 4)
          const side = mud.data[p + 7]
          const x = w / 2 + (i - j) * mud.dx
          const y = mud.center + (i + j) * mud.dy - z * mud.rise
          const above = y - side * mud.dy, below = y + side * mud.dy + depth * mud.rise
          assert.ok(above >= top && below <= bottom, 'over text at ' + [w, h, frame])
          for (const plot of mud.plots) {
            const prism = plot.id === 'prism'
            if (Math.abs(x - plot.x) > Math.max(50, plot.size * (prism ? 1.32 : 1)) + side * mud.dx) continue
            const lift = plot.size * (plot.compact ? .15 : .36)
            assert.ok(below < plot.y - plot.size * (prism ? 1.32 : .76) - lift ||
              above > plot.y + .57 * plot.size + .65 * lift + (prism ? 34 : 46),
              'over ' + plot.id + ' at ' + [w, h, frame])
          }
        }
      }
    }
    assert.ok(crossings && clear, 'expected flocks with breaks between them')
  }
})

test('the Prism glass, incoming wave and meter follow their plot across layouts', () => {
  for (const [width, height] of [[320,568], [390,844], [844,390], [768,1024], [1280,720]]) {
    const mud = scene(width, height, 32, 3)
    const p = mud.plots[2]
    assert.equal(p.cell.i, p.i)
    assert.equal(p.cell.j, p.j)
    assert.ok(p.x - 1.175 * p.size > 0 && p.x + 1.175 * p.size < width)
    assert.ok(p.y - 1.22 * p.size > 0 && p.y + .57 * p.size + 35 < height)
    mud.splash(p.cell, 1)
    for (let frame = 0; frame < 20; frame++) {
      mud.step(1 / 120)
      mud.tide(1 / 120)
      const y = p.y - mud.rise * p.lift
      assert.equal(mud.brush(p.x, y - p.size * 1.1), p.cell)
      assert.equal(mud.brush(p.x - p.size * 1.1, y - p.size * .59), p.cell)
      assert.equal(mud.brush(p.x, y + p.size * .36), p.cell)
    }
    assert.ok(mud.pack() * 12 <= mud.data.length)
    assert.ok(mud.data.every(Number.isFinite))
  }
})

test('silent Rift strikes travel through the spectrum to the seven meter bars', () => {
  const mud = scene(1280, 720, 22, 3)
  const [rift] = mud.plots
  const { score } = mud.objects
  const history = score.history.slice()
  mud.tide(0)
  assert.deepEqual(score.history, history)
  for (const note of [0, 11]) {
    rift.key = note
    score.strike(0, note)
    mud.tide(1 / 60)
    const front = score.history.slice(0, 12)
    assert.equal(front[10], 1)
    assert.equal(front[11], note / 11)
    for (let i = 0; i < 7; i++) mud.tide(1 / 60)
    assert.deepEqual(score.history.slice(7 * 12, 8 * 12), front)
    // The meter eases between notes, so test dominance after the attack.
    const [bass, , , , , , treble] = score.history
    assert.ok(note === 0 ? bass > treble : treble > bass)
    assert.ok(score.bounce > 0)
  }
  rift.key = -1
  mud.tide(.5)
  assert.ok(score.history[10] < .2)
  assert.ok(score.history.every(Number.isFinite))
})

test('Prism propagates the same waveform at 60 and 120 Hz', () => {
  function sample(hz) {
    const mud = scene(390, 844, 7, 3)
    const { score } = mud.objects
    score.strike(0, 4)
    for (let i = 0; i < hz / 4; i++) mud.tide(1 / hz)
    return score.history
  }
  assert.deepEqual(sample(60), sample(120))
})

function* landscapes(sizes, counts = [2]) {
  // All four combinations of creek ends, plus a flooded corner and a high bank.
  for (const [w, h] of sizes) {
    for (const count of counts) {
      for (const seed of [0, 1, 2, 3, 0x6a99b4ac, 0xcc623af3]) yield scene(w, h, seed, count)
    }
  }
}

test('pines stay on dry ground in all four corners and sway by tier', () => {
  const sizes = [[320, 568], [390, 844], [768, 1024], [844, 390], [1280, 800], [1920, 1080]]
  for (const mud of landscapes(sizes)) {
    const { width: w, height: h } = mud
    const roots = mud.cells.filter(c => c.pine)
    const corners = new Set()
    for (const c of roots) {
      assert.ok(!c.shelter && !c.flow)
      assert.ok(c.x < w * .21 || c.x > w * .79)
      const y = c.y - c.ground * mud.rise
      corners.add(Number(c.x > w / 2) + 2 * Number(y > h / 2))
      const tree = mud.details.filter(d => d.cell === c)
      const tip = Math.max(...tree.map(d => d.top))
      assert.ok(y - tip * mud.rise > 0)
      assert.ok(tree.some(d => d.bend > 0))
      assert.ok(new Set(tree.map(d => d.bend)).size < tree.length / 2)
    }
    assert.equal(corners.size, 4)
  }
})

test('terrain wall endpoints use the exact next roof height during a splash', () => {
  const mud = scene(720, 540)
  mud.splash(mud.pick(360, 270), 1)
  for (let frame = 0; frame < 14; frame++) {
    mud.step(1 / 120)
    mud.tide(1 / 120)
    mud.pack()
    for (const [i, c] of mud.cells.entries()) {
      const p = 12 * i
      assert.equal(mud.data[p+2], mud.surface[c.k])
      assert.equal(mud.data[p+10], mud.surface[c.k + mud.size])
      assert.equal(mud.data[p+11], mud.surface[c.k + 1])
    }
  }
})

test('adjacent flat paint tiles share edges and have no internal side walls', () => {
  const mud = scene(1280, 800)
  const buf = new Float32Array(mud.objects.length)
  mud.objects.pack(buf, 0, 1)
  const canvas = mud.plots[1]
  const width = Math.fround(-1.002 / canvas.icon.n * (canvas.size / mud.unit))
  const tile = new Map()
  for (let p = 0; p < buf.length; p += 12) {
    if (buf[p+7] === width) tile.set([buf[p], buf[p+1]].join(), p)
  }
  assert.ok(tile.size > 1000)
  for (const p of tile.values()) {
    const right = tile.has([buf[p+8], buf[p+1]].join())
    const front = tile.has([buf[p], buf[p+9]].join())
    assert.equal(buf[p+3] === 0, right)
    assert.equal(buf[p+10] === 0, front)
  }
})

test('the tools sit on the voxel grid and keys track the projected keyboard', () => {
  for (const [w, h] of [[390,844], [844,390], [1280,800], [1920,1080]]) {
    const mud = scene(w, h)
    const { dx, dy, center, rise } = grid(w, h)
    for (const p of mud.plots) {
      assert.equal(p.cell.i, p.i)
      assert.equal(p.cell.j, p.j)
      assert.ok(Math.abs((p.x - w / 2) / dx - (p.i - p.j)) < 1e-6)
      assert.ok(Math.abs((p.y - center + rise * soil) / dy - (p.i + p.j)) < 1e-6)
      assert.equal(Math.abs(p.angle), Math.PI / 4)
      assert.equal(mud.brush(p.x, p.y), p.cell)
    }
    const p = mud.plots[0]
    for (const lift of [-.5, 0, .5]) {
      p.lift = lift
      for (let i = 0; i < 7; i++) {
        const x = (i - 3) * .192, z = .32
        const u = p.x + (x + z) * p.size * Math.SQRT1_2
        const v = p.y + (z - x) * p.size * Math.SQRT1_2 * tilt - (lift + .232 * p.size / mud.unit) * rise
        assert.equal(keyAt(p, u, v, rise), [0, 2, 4, 5, 7, 9, 11][i])
      }
      for (const [i, note] of [[1,1],[2,3],[4,6],[5,8],[6,10]]) {
        const x = (i - 3.5) * .192, z = .05
        const u = p.x + (x + z) * p.size * Math.SQRT1_2
        const v = p.y + (z - x) * p.size * Math.SQRT1_2 * tilt - (lift + .298 * p.size / mud.unit) * rise
        assert.equal(keyAt(p, u, v, rise), note)
      }
    }
    assert.equal(keyAt(p, 0, 0, rise), -1)
  }
})

test('an upward drag keeps moving up the original surface as the mound rises', () => {
  const mud = scene(1280, 800)
  mud.tide(0)
  const x = 215, y = 510
  const end = mud.brush(x, y - 60)
  const start = mud.brush(x, y)
  const snapshot = mud.brushSnapshot()
  let cell = start
  mud.push(cell, -18, 1.65)
  // Hold for a quarter second, then drag up one pixel per frame.
  for (let frame = 1; frame <= 75; frame++) {
    if (frame > 15) {
      const next = mud.brush(x, y - (frame - 15), snapshot)
      assert.ok(next.y <= cell.y, 'drag reversed at frame ' + frame)
      cell = next
      mud.stir(cell, 1 / mud.unit, true)
    }
    mud.pull(cell, frame * .92 / 60, 1 / 60)
    mud.step(1 / 120)
    mud.step(1 / 120)
    mud.tide(1 / 60)
  }
  assert.ok(cell.y < start.y)
  assert.equal(cell, end)
  assert.ok(mud.offset[cell.k] > 0)
})

test('holding raises a mound, then sends a stronger wave farther than a tap', () => {
  const m = new Mud(780, 600)
  const c = m.pick(260, 300)
  assert.ok(!c.flow)
  for (let i = 0; i < 120; ++i) {
    m.pull(c, i / 120, 1 / 120)
    m.step(1 / 120)
  }
  assert.ok(m.offset[c.k] > 3)
  m.splash(c, 1)
  const tap = new Mud(780, 600)
  tap.splash(tap.pick(260, 300))
  assert.ok(m.particles.length > tap.particles.length)
  for (const field of [m, tap]) {
    for (let i = 0; i < 25; ++i) field.step(1 / 120)
    assert.ok(field.particles.some(p => p.anchor))
    assert.ok(field.pack() > field.cells.length + field.details.length + field.particles.length)
    for (let i = 25; i < 60; ++i) field.step(1 / 120)
    assert.ok(field.particles.every(p => !p.anchor))
    field.tide(.5)
  }
  assert.ok(m.surface[c.k + 11] > tap.surface[c.k + 11] + 1)
})

test('the creek stays connected from edge to edge around two or three apps', () => {
  const sizes = [[280, 278], [320, 568], [390, 844], [768, 1024], [844, 390],
    [1024, 768], [1024, 900], [1280, 800], [1920, 1080], [3840, 1080]]
  for (const mud of landscapes(sizes, [2, 3])) {
    const { width: w, height: h, seed } = mud
    const wet = mud.cells.filter(c => c.flow)
    const down = wet.some(c => c.y < 0) && wet.some(c => c.y > h)
    const across = wet.some(c => c.x < 0) && wet.some(c => c.x > w)
    assert.ok(down || across, 'incomplete creek at ' + [w, h, seed])
    if (w >= 1280) assert.ok(down, 'expected a top-to-bottom path on desktop')
    const connected = new Set([wet[0].k])
    for (const k of connected) {
      for (const d of [1, -1, mud.size, -mud.size]) {
        if (mud.water.has(k + d)) connected.add(k + d)
      }
    }
    assert.equal(connected.size, wet.length, 'disconnected water at ' + [w, h, seed])
    // The foam follows the centerline. Check that it never cuts over land.
    const offset = (mud.size - 1) / 2
    for (const p of mud.channel.streams.flatMap(stream => stream.points)) {
      if (p.x < 0 || p.x * mud.unit > w || p.row < 0 || p.row * mud.unit * tilt > h) continue
      const k = (Math.round(p.i) + offset) * mud.size + Math.round(p.j) + offset
      assert.ok(mud.water.has(k), 'dry centerline at ' + [w, h, seed, p.x, p.row])
    }
    for (const plot of mud.plots) {
      assert.ok(!mud.water.has(plot.cell.k))
      // Check the full on-screen tile, including the projected height of the
      // water, against each tool, its label and Prism's taller glass.
      const prism = plot.id === 'prism'
      const lift = plot.size * (plot.compact ? .15 : .36)
      const half = Math.max(plot.size * (prism ? 1.32 : .96), 50)
      const top = plot.y - plot.size * (prism ? 1.32 : .76) - lift
      const bottom = plot.y + .57 * plot.size + 44 + .65 * lift
      for (const c of wet) {
        if (Math.abs(c.x - plot.x) >= half + mud.dx) continue
        const y = c.y - c.ground * mud.rise
        assert.ok(y + mud.dy <= top || y - mud.dy >= bottom,
          'water at ' + [w, h, seed, plot.id, c.i, c.j])
      }
      // Trace the front edges of the footprint without the app hit-test override.
      for (const u of [-.8, -.6, -.3, 0, .3, .6, .8]) {
        const x = plot.x + u * plot.size
        const y = plot.y + (.9 - Math.abs(u)) * plot.size * tilt
        assert.equal(mud.pick(x, y).shelter, 1, 'hidden tool at ' + [w, h, seed])
      }
    }
  }
})

test('some landscapes divide around the middle tool and carry foam down both arms', () => {
  for (const [w, h] of [[320,568], [390,844], [768,1024], [844,390], [1280,720], [1920,1080]]) {
    const single = scene(w, h, 1, 3)
    const mud = scene(w, h, 2, 3)
    assert.equal(single.channel.streams.length, 1)
    assert.equal(mud.channel.streams.length, 2)
    const [main, branch] = mud.channel.streams
    const [left, island, right] = [...mud.plots].sort((a, b) => a.x - b.x)
    for (const junction of [branch.points[0], branch.points.at(-1)]) {
      assert.ok(main.points.some(p => p.x === junction.x && p.row === junction.row))
    }
    const atHeight = (stream, plot) => stream.points.reduce((best, p) =>
      Math.abs(p.i + p.j - plot.i - plot.j) < Math.abs(best.i + best.j - plot.i - plot.j) ? p : best).x * mud.unit
    const a = atHeight(main, island), b = atHeight(branch, island)
    assert.ok(a < island.x && island.x < b)
    if (island.compact) {
      const inlet = atHeight(main, left)
      assert.ok(left.x < inlet && inlet < right.x)
    } else {
      assert.ok(left.x < a && b < right.x)
    }
    mud.tide(.2)
    assert.ok(mud.packStream(0, main) > 0)
    assert.ok(mud.packStream(0, branch) > 0)
    assert.ok(mud.pack() * 12 <= mud.data.length && mud.data.every(Number.isFinite))
  }
})

test('foam drifts with the clock and a creek splash throws free droplets', () => {
  const mud = scene(1280, 800)
  const c = mud.pick(640, 400)
  assert.ok(c.flow)
  const foam = () => mud.data.slice(0, mud.packFoam(0))
  mud.tide(0)
  const paused = foam()
  assert.ok(paused.length > 0)
  mud.tide(0)
  assert.deepEqual(foam(), paused)
  mud.tide(.35)
  assert.notDeepEqual(foam(), paused)
  mud.splash(c)
  assert.ok(mud.particles.length > 0)
  assert.ok(mud.particles.every(p => !p.anchor && (p.color & 255) > (p.color >> 16)))
  mud.step(1 / 120)
  assert.ok(mud.offset[c.k] < 0)
  assert.ok(mud.pack() * 12 <= mud.data.length)
})

test('both tools ride the surface, stay selectable, and settle after a pull', () => {
  for (const [width, height] of [[390, 844], [1280, 800]]) {
    const mud = scene(width, height)
    for (const tool of mud.plots) {
      const above = tool.y - tool.size * .86
      const ground = mud.brush(tool.x, above)
      const snapshot = mud.brushSnapshot()
      assert.notEqual(ground, tool.cell)
      for (let frame = 0; frame < 65; frame++) {
        mud.pull(tool.cell, 1, 1 / 60)
        mud.step(1 / 120)
        mud.step(1 / 120)
        mud.tide(1 / 60)
      }
      const rise = tool.lift * mud.rise
      assert.ok(rise > .23 * tool.size && rise <= .361 * tool.size)
      assert.ok(Math.abs(mud.surface[tool.cell.k] - soil - tool.lift) < .0001)
      assert.equal(mud.brush(tool.x, tool.y - rise - tool.size * .2), tool.cell)
      assert.equal(mud.brush(tool.x, above), tool.cell)
      assert.equal(mud.brush(tool.x, above, snapshot), ground)
      mud.splash(tool.cell, 1)
      for (let i = 0; i < 180; i++) {
        mud.step(1 / 120)
        mud.step(1 / 120)
        mud.tide(1 / 60)
        if (i % 10 === 0) {
          assert.ok(mud.pack() * 12 <= mud.data.length)
          assert.ok(mud.data.every(Number.isFinite))
        }
      }
      assert.ok(Math.abs(tool.lift) < .6)
    }
  }
})

test('hover animates the keys and brush without accumulating drift', () => {
  const mud = scene(1280, 800)
  const pack = () => {
    const buffer = new Float32Array(mud.objects.length)
    assert.equal(mud.objects.pack(buffer, 0, 1), buffer.length)
    return buffer
  }
  const rest = pack()
  mud.plots[0].key = 4
  const pressed = pack()
  assert.notDeepEqual(pressed, rest)
  mud.plots[1].hover = 1
  assert.notDeepEqual(pack(), pressed)
  mud.plots[0].key = -1
  mud.plots[1].hover = 0
  assert.deepEqual(pack(), rest)
})

test('a packed cube overwrites its whole slot and nothing else', () => {
  const mud = new Mud(320, 568)
  mud.data.fill(9)
  assert.equal(mud.packCube(12, 1, 2, 3, .5, .25, 0xff3300), 24)
  assert.deepEqual([...mud.data.subarray(11, 25)], [9, 1, 2, 3, .25, 1, Math.fround(.2), 0, .5, 0, 0, 0, 0, 9])
})

// Just enough of a browser to drive the launcher's own event handlers.
let launches = 0
async function launch(t, { webgl = true } = {}) {
  class Node extends EventTarget {
    dataset = {}
    style = { setProperty() {} }
    names = new Set()
    children = {}
    clientWidth = 1280
    clientHeight = 720
    paused = true
    loads = 0
    classList = {
      add: name => this.names.add(name),
      remove: name => this.names.delete(name),
      toggle: (name, on) => on ? this.names.add(name) : this.names.delete(name),
    }
    querySelector(name) { return this.children[name] ??= new Node() }
    querySelectorAll() { return apps }
    getBoundingClientRect() { return { top: 0, bottom: 0 } }
    matches() { return false }
    setAttribute(name, value) { this[name] = value }
    removeAttribute(name) { delete this[name] }
    setPointerCapture() {}
    async decode() {}
    async play() { this.paused = false }
    pause() { this.paused = true }
    load() { this.loads++ }
    showModal() { this.open = true }
    close() {
      this.open = false
      this.dispatchEvent(new Event('close'))
    }
    getContext(type) {
      if (type === '2d') return { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(196 * 196 * 4).fill(255) }) }
      return webgl ? gl : null
    }
  }
  const gl = new Proxy({}, { get: (_, name) => () => name !== 'isContextLost' })
  const apps = ['rift', 'drip', 'prism'].map(app => Object.assign(new Node(), { dataset: { app }, href: app }))
  const page = new Node()
  const get = id => page.querySelector(id)
  const document = Object.assign(new EventTarget(), {
    hidden: false, body: new Node(), documentElement: new Node(), getElementById: get, querySelector: get,
    createElement: () => new Node(),
  })
  const notes = []
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
  const audio = { state: 'suspended', resumes: 0 }
  class AudioContext {
    currentTime = 0
    get state() { return audio.state }
    async resume() {
      audio.resumes++
      if (audio.state !== 'interrupted') audio.state = 'running'
    }
    async suspend() { audio.state = 'suspended' }
    createOscillator() {
      const note = { frequency: { ...param }, connect: node => node, start() {}, stop() {} }
      notes.push(note)
      return note
    }
    createGain() { return { gain: param, connect: node => node, disconnect() {} } }
  }
  const window = Object.assign(new EventTarget(), { AudioContext, devicePixelRatio: 1 })
  const globals = {
    document, window, AudioContext, location: { hostname: 'test', search: '' },
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    navigator: { platform: 'test', maxTouchPoints: 5 },
  }
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name])
  }
  const settle = () => new Promise(setImmediate)
  // A new query gives each test its own launcher state.
  await import('./app.js?launch=' + ++launches)
  await settle()
  const send = (target, type, values) => {
    const event = Object.assign(new Event(type, { cancelable: true }), values)
    target.dispatchEvent(event)
    return event
  }
  const touch = (target, type, pointerId, [clientX, clientY]) => send(target, type,
    { pointerId, clientX, clientY, button: 0, pointerType: 'touch', isPrimary: pointerId === 1, pressure: .5 })
  const click = target => send(target, 'click', { detail: 1 })
  return { apps, get, document, window, notes, audio, settle, send, touch, click }
}

// Points at the front of the seven white keys.
function whiteKey(n) {
  const [rift] = layout(1280, 720, ['rift', 'drip', 'prism'])
  const { unit, rise } = grid(1280, 720)
  const x = (n - 3) * .192, z = .32
  return [rift.x + (x + z) * rift.size * Math.SQRT1_2,
    rift.y + (z - x) * rift.size * Math.SQRT1_2 * tilt - .232 * rift.size / unit * rise]
}

test('fingers play independently and only a tap opens its tool', async t => {
  const { apps: [rift], get, notes, settle, touch, click } = await launch(t)
  const mud = get('mud'), dialog = get('dialog')
  click(get('sound'))
  await settle()
  assert.equal(notes.length, 1)
  notes.length = 0
  // Rest a thumb on the mud, sweep with one finger and tap with another.
  touch(mud, 'pointerdown', 1, [90, 650])
  touch(rift, 'pointerdown', 2, whiteKey(0))
  assert.equal(notes.length, 1)
  touch(rift, 'pointermove', 2, whiteKey(2))
  assert.equal(notes.length, 2)
  touch(rift, 'pointerdown', 3, whiteKey(5))
  touch(rift, 'pointermove', 2, whiteKey(2))
  assert.equal(notes.length, 3, 'a held key must not repeat')
  touch(rift, 'pointerup', 2, whiteKey(2))
  assert.ok(click(rift).defaultPrevented)
  assert.ok(!dialog.open, 'a sweep must not open the tool')
  touch(rift, 'pointercancel', 3, whiteKey(5))
  click(rift)
  assert.ok(!dialog.open, 'a cancelled touch must not open the tool')
  touch(mud, 'pointerup', 1, [90, 650])
  assert.equal(notes.length, 4)
  touch(rift, 'pointerdown', 4, whiteKey(1))
  touch(rift, 'pointerup', 4, whiteKey(1))
  click(rift)
  assert.ok(dialog.open)
})

test('no more than five touches are tracked', async t => {
  const { get, notes, settle, touch, click } = await launch(t)
  click(get('sound'))
  await settle()
  notes.length = 0
  for (const type of ['pointerdown', 'pointerup']) {
    for (let id = 1; id <= 7; id++) touch(get('mud'), type, id, [60 + 20 * id, 650])
  }
  assert.equal(notes.length, 5)
})

test('interrupted or hidden audio never queues notes', async t => {
  const { get, document, notes, audio, settle, send, touch, click } = await launch(t)
  const tap = () => {
    for (const type of ['pointerdown', 'pointerup']) touch(get('mud'), type, 1, [90, 650])
  }
  click(get('sound'))
  await settle()
  notes.length = 0
  audio.state = 'interrupted'
  const { resumes } = audio
  for (let n = 0; n < 5; n++) tap()
  assert.equal(notes.length, 0)
  assert.equal(audio.resumes, resumes + 5)
  audio.state = 'suspended'
  tap()
  assert.equal(notes.length, 0)
  tap()
  assert.equal(notes.length, 1)
  document.hidden = true
  send(document, 'visibilitychange')
  assert.equal(audio.state, 'suspended')
  document.hidden = false
  send(document, 'visibilitychange')
  assert.equal(audio.state, 'running')
  assert.equal(notes.length, 1)
})

test('a burst of resizes rebuilds once and keeps the old hit regions until then', async t => {
  const { get, window, send } = await launch(t)
  const mud = get('mud')
  const sizes = []
  let current = mud.width
  assert.equal(current, 2560)
  Object.defineProperty(mud, 'width', { get: () => current, set: value => sizes.push(current = value) })
  for (let width = 1270; width >= 1000; width -= 10) {
    mud.clientWidth = width
    send(window, 'resize')
  }
  assert.deepEqual(sizes, [])
  assert.equal(mud.style.width, '1280px')
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.deepEqual(sizes, [2000])
  assert.equal(mud.style.width, '')
  // WebGL recovery skips the wait.
  send(mud, 'webglcontextlost')
  mud.clientWidth = 900
  send(mud, 'webglcontextrestored')
  assert.equal(mud.width, 1800)
})

test('closing a preview releases the clip and reopening loads it again', async t => {
  const { apps: [, drip], get, click } = await launch(t)
  const preview = get('preview')
  for (let n = 1; n <= 2; n++) {
    click(drip)
    assert.equal(preview.src, 'assets/drip.mp4')
    assert.ok(!preview.paused)
    click(get('close'))
    assert.equal(preview.src, undefined)
    assert.equal(preview.loads, n)
    assert.ok(preview.paused)
  }
})

test('a browser without WebGL shows the still riverbed', async t => {
  const { document } = await launch(t, { webgl: false })
  assert.ok(document.documentElement.names.has('fallback'))
})

test('a working launcher never asks for the still riverbed', async t => {
  const { document } = await launch(t)
  assert.ok(document.body.names.has('ready'))
  assert.ok(!document.documentElement.names.has('fallback'))
  const read = name => readFile(new URL(name, import.meta.url), 'utf8')
  const css = (await read('style.css')).split('\n').filter(line => line.includes('riverbed.png'))
  assert.equal(css.length, 1)
  assert.ok(css[0].startsWith('.fallback '))
  const html = (await read('index.html')).replace(/<noscript>.*?<\/noscript>/gs, '')
  assert.ok(!html.includes('riverbed.png'))
})
