import { prism, signal } from './prism.js'

export const soil = .85
export const tilt = .54

export function grid(width, height) {
  const unit = Math.max(width / 51, height / 39, 14)
  const dx = Math.SQRT1_2 * unit
  const rise = unit * Math.sqrt(1 - tilt * tilt)
  return { unit, dx, dy: dx * tilt, rise, center: height / 2 + rise * 1.65 }
}

// Keep the physical objects and their accessible links on the same grid.
export function layout(width, height, ids) {
  const { dx, dy, center, rise } = grid(width, height)
  const count = ids.length
  const portrait = width < height * .92
  const columns = Math.min(count, Math.max(2, Math.round(width / height * 2.25)))
  const rows = Math.ceil(count / columns)
  const rowSpace = height * (portrait ? .48 : .52) / rows
  const available = rows === 1 ? rowSpace * (portrait ? .35 : .275) : Math.max(24, (rowSpace - 41 - 2 * dy) / 1.7)
  const size = Math.min(width * .39 / columns, available)
  const spacing = Math.min(width * .90 / columns, Math.max(90, size * 3.5))
  return ids.map((id, index) => {
    const row = Math.floor(index / columns)
    const n = Math.min(columns, count - row * columns)
    const side = index % columns - (n - 1) / 2
    const stagger = rows > 1 || n === 1 ? 0 : index % 2 ? 1 : -1
    const targetY = height * (portrait ? .555 : .557) + (row - (rows - 1) / 2) * rowSpace +
      stagger * size * (portrait ? .51 : .17)
    const origin = center - rise * soil
    const across = Math.round(side * spacing / dx)
    const along = 2 * Math.round(((targetY - origin) / dy + across) / 2) - across
    // Keep the anchors on the same grid. Prism's glass and light extend
    // well past its stand, so give the visualizer a smaller footprint.
    return { id, x: width / 2 + across * dx, y: origin + along * dy,
      i: (along + across) / 2, j: (along - across) / 2,
      lift: 0, velocity: 0, size: id === 'prism' ? size * .6 : size,
      angle: side > 0 ? Math.PI / 4 : -Math.PI / 4, compact: rows > 1 }
  })
}

// Draw above the treetops in the same isometric pass as the terrain.
// The body follows the flight tangent. Wings turn about the shoulders,
// with a delayed stroke at the tips and a rest between bursts of flapping.
export function gull(mud, p, { x, y, pixel, dir, slope, t }) {
  const z = 20
  const across = (x - mud.width / 2) / mud.dx
  const along = (y + z * mud.rise - mud.center) / mud.dy
  const scale = pixel / mud.unit
  const yaw = Math.atan(slope / tilt)
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const flap = smoothFlap(t)
  const bank = .18 * Math.sin(2.2 * t) - .5 * slope
  const beat = 15 * t
  const bob = .5 * Math.sin(2.6 * t) - .36 * Math.sin(beat) * flap
  function cube(forward, side, up, width, height, color) {
    const dx = dir * (c * forward - s * side) * scale * Math.SQRT1_2
    const dy = (s * forward + c * side) * scale * Math.SQRT1_2
    p = mud.packCube(p, (along + across) / 2 + dy + dx, (along - across) / 2 + dy - dx,
      z + (up + bob + height / 2) * scale, width * scale, height * scale, color)
  }
  cube(-1.65, 0, 0, 1.95, 1.55, 0xb3c5dc)
  cube(-.32, 0, 0, 2.66, 2.25, 0xfff7e1)
  cube(1, 0, .06, 2.45, 2.25, 0xfffcf0)
  cube(2.42, 0, .76, 2.2, 2.2, 0xfffdea)
  cube(4.06, 0, .53, 1.53, .94, 0xff9911)
  for (const side of [-1, 1]) {
    cube(2.83, side * 1.04, 1.14, .69, .74, 0x14182e)
    cube(-2.85, side * .52, .15, 1.36, .79, 0xf8f6ed)
    cube(-3.82, side * .84, .28, 1.18, .62, 0xe2e8f4)
    let reach = .92, lift = .4
    for (let k = 0; k < 7; k++) {
      const angle = .31 - .084 * k + .88 * flap * Math.sin(beat - .16 * k) + side * bank
      reach += Math.cos(angle) * 1.1
      lift += Math.sin(angle) * 1.1
      const sweep = .52 - k * k * .084
      cube(sweep, side * reach, lift, 1.6, 1.17,
        k < 2 ? 0xfffef0 : k < 5 ? 0xc4d5e6 : 0x434764)
      if (k < 5) cube(sweep - 1.3, side * reach, lift - .19, 1.4, .86,
        k < 3 ? 0xa2b4cf : 0x58607d)
    }
  }
  return p
}

function smoothFlap(t) {
  const a = Math.max(0, Math.min(1, .6 + 1.2 * Math.sin(2.45 * t)))
  return a * a * (3 - 2 * a)
}

// Average the pigment in linear light so the fine highlights survive at voxel scale.
export function mosaic(pixels, width, height, resolution = 36) {
  const result = []
  const n = resolution
  for (let y = 0; y < n; ++y) {
    for (let x = 0; x < n; ++x) {
      let r = 0, g = 0, b = 0, a = 0
      for (let j = Math.round(y * height / n); j < Math.round((y + 1) * height / n); j++) {
        for (let i = Math.round(x * width / n); i < Math.round((x + 1) * width / n); i++) {
          const k = (j * width + i) * 4
          const alpha = pixels[k + 3] / 255
          r += pixels[k] ** 2 * alpha
          g += pixels[k + 1] ** 2 * alpha
          b += pixels[k + 2] ** 2 * alpha
          a += alpha
        }
      }
      if (!a) continue
      const channel = v => Math.round(Math.max(0, Math.min(255, Math.sqrt(v / a) * 1.13 - 12)))
      r = channel(r)
      g = channel(g)
      b = channel(b)
      result.push({ x, y, color: r << 16 | g << 8 | b })
    }
  }
  return { tiles: result, n }
}

export async function readIcon(image) {
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 196
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0, 196, 196)
  return mosaic(ctx.getImageData(0, 0, 196, 196).data, 196, 196)
}

// Give each object a level contact patch and a soft shadow. The whole
// patch rides the height field so the small parts stay above the surface.
export function landscape(plots, x, y, ground, unit) {
  let shade = 1, shelter = 0, lot = -1, ceiling = Infinity
  for (let i = 0; i < plots.length; i++) {
    const plot = plots[i]
    const u = (x - plot.x) / plot.size, v = (y - plot.y) / (tilt * plot.size)
    const a = Math.abs(u + v) * Math.SQRT1_2, b = Math.abs(v - u) * Math.SQRT1_2
    // Leave one voxel of clearance, then let the banks climb more slowly
    // than the viewing angle so a high ridge can't hide the tool.
    const gap = (Math.max(a, b) - .77) * plot.size / unit
    ceiling = Math.min(ceiling, soil + .8 * Math.max(0, gap - 1))
    const d = Math.max(a, b) + .16 * Math.min(a, b) ** 2
    // Flatten the full half-cell under the smaller Prism stand so its
    // front corners don't ride two different terrain heights.
    const margin = plot.id === 'prism' ? .5 : .36
    const edge = .77 + unit * margin / plot.size - d
    const blend = Math.max(0, Math.min(1, 1 + edge * 1.6))
    if (blend <= shelter) continue
    lot = i
    shelter = blend
    shade = 1 - .46 * Math.min(1, Math.max(0, (.96 - d) * 3))
  }
  return { ground: Math.min(ceiling, ground + (soil - ground) * shelter), shade, shelter, lot }
}

// Round controls made from three stepped cuboids.
function disc(box, x, z, y, diameter, height, color) {
  for (const [w,d] of [[1,.52],[.82,.82],[.52,1]]) {
    box(x, z, y, diameter*w, diameter*d, height, color)
  }
}

const whites = [0, 2, 4, 5, 7, 9, 11]
const sharps = [1, 2, 4, 5, 6] // Positions between consecutive white keys.
const melody = [5, 9, 5, 4, 0, 4, 7, 11]

// Undo the projection at both key heights. The raised black keys are
// closer to the camera, so they get first pick. Return semitones above C.
export function keyAt(plot, x, y, rise) {
  const u = (x - plot.x) / plot.size
  const v = ((y - plot.y + plot.lift * rise) / plot.size + .232 * Math.sqrt(1 - tilt ** 2)) / tilt
  const across = (u - v) * Math.SQRT1_2
  const depth = (u + v) * Math.SQRT1_2
  const delta = (.298 - .232) * Math.sqrt(1 - tilt ** 2) * Math.SQRT1_2 / tilt
  if (depth + delta > -.11 && depth + delta < .222) {
    for (const i of sharps) {
      if (Math.abs(across - delta - (i - 3.5) * .192) <= .055) return whites[i] - 1
    }
  }
  if (depth < -.11 || depth > .50 || Math.abs(across) >= .672) return -1
  return whites[Math.floor(across / .192 + 3.5)]
}

function keyboard(box) {
  // A deep indigo shell, violet face plate, and a recessed key bed.
  box(.021,.023,0,1.49,1.066,.012,0x30120f)
  box(0,0,.008,1.455,1.04,.087,0x24214f)
  box(0,0,.082,1.473,1.055,.047,0x5242af)
  box(0,0,.125,1.45,1.04,.024,0x7a56dc)
  box(0,.182,.144,1.374,.636,.014,0x100f32)
  box(-.703,0,.14,.04,1.035,.03,0x9c9bff)
  box(.703,0,.14,.04,1.035,.03,0xbc7df7)
  const keys = []
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * .192
    const base = box(x,.198,.148,.179,.57,.062,0xa9a8d4)
    const cap = box(x,.188,.20,.178,.559,.032,i===3 ? 0x08e2cb : 0xebeafd)
    keys[whites[i]] = { base, cap }
  }
  for (const i of sharps) {
    const x = (i - 3.5) * .192
    const base = box(x,.054,.232,.11,.337,.055,0x0c102a)
    const cap = box(x,.047,.28,.092,.315,.018,0x262944)
    keys[whites[i] - 1] = { base, cap, dark: true }
  }
  // A lit oscilloscope, two color knobs and a short row of LEDs.
  box(-.321,-.316,.146,.67,.288,.037,0x302066)
  box(-.321,-.316,.181,.632,.255,.018,0x0b1433)
  const wave = []
  for (let i = 0; i < 30; i++) {
    wave.push(box(-.606+i*.0197,-.316,.198,.021,.035,.009,0x31ffe7,.6))
  }
  for (const [x, color] of [[.19,0xf03598],[.511,0xffa41c]]) {
    disc(box,x,-.319,.147,.268,.035,0x30205e)
    disc(box,x,-.319,.177,.209,.068,color)
    box(x+(x>.3?.029:-.029),-.369,.245,.034,.08,.011,0x18163c)
  }
  for (let i=0;i<8;i++) box(-.588+i*.076,-.14,.156,.037,.021,.012,i%3?0xf6cdff:0x37ffe8)
  return (buffer, p, time, hover, size, selected, beat) => {
    const note = selected >= 0 ? selected : melody[Math.floor(beat) % melody.length]
    const { base, cap, dark } = keys[note]
    const hit = selected >= 0 ? 1 : Math.exp(-4 * (beat % 1))
    buffer[p+base+2] -= .035 * size * hit
    buffer[p+cap+2] -= .035 * size * hit
    if (dark) {
      buffer[p+cap+4] += hit * .78
      buffer[p+cap+6] += hit * .35
    } else {
      buffer[p+cap+4] *= 1 - hit * .9
      buffer[p+cap+5] += hit * .23
    }
    for (let i=0; i<wave.length; i++) {
      const phase = i / wave.length
      const z = Math.sin(phase * 8.6 - time * 4) * Math.sin(Math.PI * phase) * (.063 + .032 * hit)
      // The local depth axis of the left-hand keyboard is the grid i axis.
      buffer[p+wave[i]] += z * size
      buffer[p+wave[i]+8] += z * size
    }
  }
}

function painting(box, icon) {
  const x0 = -.095, z0 = .08
  const w = 1.135
  // Linen edges, a clean margin and uneven, unpainted gaps around the wash.
  box(x0+.012,z0+.016,0,w+.018,w+.022,.011,0x361811)
  box(x0,z0,.009,w,w,.066,0xc39060)
  box(x0,z0,.074,w,w,.025,0xffedca)
  box(x0,z0,.099,w-.045,w-.045,.006,0xfff4dc)
  const side = 1.002 / icon.n
  const stride = icon.n + 1
  const heights = new Float32Array(stride * stride)
  for (const { x, y, color } of icon.tiles) {
    const edge = Math.min(x, icon.n-1-x, y, icon.n-1-y)
    const dry = Math.sin(x*.87 + y*.42) * .55 + Math.cos(x*.34 - y*1.1) * .5
    if (edge < dry + .45 || (x < 5 && y < 8-x && dry > -.45)) continue
    heights[y * stride + x] = .008 + ((color >> 16) / 255) * .012
  }
  for (const { x, y, color } of icon.tiles) {
    const k = y * stride + x, height = heights[k]
    if (!height) continue
    // Hide internal faces so dark slivers can't show between paint tiles.
    box(x0+(x+.5)*side-.501,z0+(y+.5)*side-.501,.104,side,side,height,color,0,
      Math.max(0, height - heights[k+1]), Math.max(0, height - heights[k+stride]))
  }
  // Three open paint pots with silver lips, colored paint and a few spills.
  for (const [i, color] of [0x06cde5,0xffad08,0xf73683].entries()) {
    const x = -.51 + .31*i, z = -.666 + (i===1 ? -.052 : .026)
    disc(box,x,z,0,.25,.014,0x361712)
    disc(box,x,z,.012,.213,.167,color)
    disc(box,x,z,.167,.249,.038,0xc6c6df)
    disc(box,x,z,.205,.2,.008,0x41213b)
    disc(box,x,z,.213,.16,.004,color)
    box(x-.027,z-.03,.216,.069,.023,.006,0xfff3df)
    box(x+.117,z+.048,0,.084,.071,.019,color)
    box(x+.18,z+.021,0,.037,.041,.013,color)
  }
  // A lacquered handle and a gold ferrule ending in pink-tipped bristles.
  const brush = box(.647,.205,.002,.098,.893,.021,0x321726)
  box(.645,.236,.022,.087,.85,.073,0x1659d8)
  box(.634,.226,.094,.032,.79,.006,0x65e2ff)
  box(.645,.66,.024,.098,.066,.077,0xff9b22)
  box(.639,-.254,.018,.131,.226,.09,0xd99635)
  box(.625,-.254,.106,.101,.155,.009,0xffe099)
  box(.625,-.426,.017,.18,.169,.093,0xffb45c)
  box(.625,-.519,.019,.159,.13,.087,0xf0446e)
  box(.625,-.603,.031,.082,.091,.063,0xff3496)
  box(.625,-.663,.036,.04,.049,.046,0xff3496)
  box(.625,-.71,0,.098,.098,.011,0xec287b)
  box(.546,-.728,0,.12,.092,.011,0xf23964)
  box(.436,-.676,0,.054,.054,.012,0xef2791)
  return (buffer,p,time,hover,size) => {
    const lift = size * hover * (.05+.034*Math.sin(5*time))
    for (let a = 1; a <= 9; a++) buffer[p+brush+a*12+2] += lift
  }
}

export function makeObjects(mud, plots) {
  const data = []
  const objects = []
  const rift = plots.find(plot => plot.id === 'rift')
  const score = plots.some(plot => plot.id === 'prism') ? signal(melody) : null
  for (const plot of plots) {
    const size = plot.size / mud.unit
    const start = data.length
    // Both tool orientations line up with the grid. Pack the two endpoints
    // directly so adjacent voxels project the same edge to the same subpixel.
    // Prism's meter faces forward even when it sits alone on a second row.
    const dir = plot.id === 'prism' ? 1 : Math.sign(plot.angle)
    function box(x,z,bottom,w,depth,h,color,light=0,wallI=h,wallJ=h) {
      const a = data.length
      const i = plot.i + (dir < 0 ? z : x) * size
      const j = plot.j + (dir < 0 ? -x : z) * size
      const di = (dir < 0 ? depth : w) * size * .5
      const dj = (dir < 0 ? w : depth) * size * .5
      data.push(i-di,j-dj,soil+(bottom+h)*size,wallI*size,(color>>16)/255,(color>>8&255)/255,
        (color&255)/255,-w*size,i+di,j+dj,dir*wallJ*size,light)
      return a
    }
    const animate = plot.id === 'rift' ? keyboard(box)
      : plot.id === 'prism' ? prism(box, score)
      : painting(box, plot.icon)
    objects.push({ start, end:data.length, plot, size, animate })
  }
  const instances = new Float32Array(data)
  return {
    length: instances.length,
    score,
    advance(dt) {
      score?.advance(dt, rift)
    },
    pack(buffer,p,time) {
      buffer.set(instances,p)
      for (const { start,end,plot,size,animate } of objects) {
        const hover = plot.hover || 0
        for (let a=start; a<end; a+=12) {
          buffer[p+a+2] += plot.lift
          buffer[p+a+11] += hover * .25
        }
        animate(buffer,p,time,hover,size,plot.key,plot.beat || 0)
      }
      return p + instances.length
    },
  }
}
