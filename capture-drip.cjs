// Record the studio bundled with Drip.app in an isolated offscreen window.
// The same pen event path as Drip's Mac smoke test drives the actual brushes.
const { app, BrowserWindow, session } = require('electron')
const { writeFileSync, linkSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const projects = require('./projects.cjs')

const directory = resolve(process.argv[2])
app.setPath('userData', directory)
app.dock?.hide()

async function paint() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const get = selector => {
    const node = document.querySelector(selector)
    if (!node) throw Error('Drip control missing: ' + selector)
    return node
  }
  const label = name => get('[aria-label="' + name + '"]')
  const click = async name => {
    label(name).click()
    await frame()
  }
  const adjust = (name, value) => {
    const input = get('input[aria-label="' + name + '"]')
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const pen = (node, type, clientX, clientY, pressure = .8) => {
    // Synthetic pointers have no OS capture. Each sample goes to this target.
    node.setPointerCapture = () => {}
    node.dispatchEvent(new PointerEvent(type, { clientX, clientY, pressure,
      bubbles: true, pointerId: 1, pointerType: 'pen', isPrimary: true,
      buttons: type === 'pointerup' ? 0 : 1 }))
  }
  async function animate(ms, step) {
    const start = performance.now()
    for (;;) {
      const t = Math.min(1, (performance.now() - start) / ms)
      step(t)
      if (t === 1) break
      await frame()
    }
  }
  async function stroke(ms, points) {
    const target = get('.surface')
    const r = get('.art').getBoundingClientRect()
    const sample = (event, [x, y, p]) => pen(target, event, r.left + x * r.width / 840,
      r.top + y * r.height / 620, p)
    // Cubic path and pressure samples stay dense even during an expensive frame.
    sample('pointerdown', points[0])
    let prev = 0
    await animate(ms, t => {
      const end = Math.round(t * 128)
      while (prev < end) {
        const s = ++prev / 128, q = 1 - s
        const [a,b,c,d] = points
        sample('pointermove', a.map((v,i) =>
          q*q*q*v + 3*q*q*s*b[i] + 3*q*s*s*c[i] + s*s*s*d[i]))
      }
    })
    sample('pointerup', points[3])
    await frame()
  }
  const brush = async name => {
    get('.brush-select button').click()
    await frame()
    const item = [...document.querySelectorAll('.panel-brush button')].find(b=>b.textContent.trim() === name)
    if (!item) throw Error('Missing brush ' + name)
    item.click()
    await frame()
  }
  const clean = async () => {
    await click('Brush settings')
    const toggle = get('.dirty-brush .toggle')
    if (toggle.getAttribute('aria-checked') === 'true') toggle.click()
    await click('Close')
  }
  const dial = async (ms, point) => {
    const el = get('.dial')
    const r = el.getBoundingClientRect()
    await animate(ms, t => {
      const [x,y] = point(t)
      pen(el, 'pointerdown', r.x + (.5 + x * .5) * r.width, r.y + (.5 + y * .5) * r.height)
    })
  }

  const zoom = async (ms, factor) => {
    let previous = 0
    await animate(ms, t => {
      const f = t*t*(3-2*t)
      get('.surface').dispatchEvent(new WheelEvent('wheel', { bubbles:true, cancelable:true,
        clientX:512, clientY:505, ctrlKey:true, deltaY:-(f-previous)*Math.log(factor)/.013 }))
      previous = f
    })
  }
  const start = performance.now()
  const cues = []
  const mark = name => cues.push([Math.round((performance.now()-start)*.024), name])
  await clean()
  get('.segments button:last-child').click()
  await frame()
  await clean()
  get('.segments button:first-child').click()
  await frame()
  await click('Cerulean Blue')
  adjust('Size', 142)
  adjust('Water', 95)
  adjust('Pigment', 92)
  await frame()
  await sleep(380)
  mark('mix')
  await stroke(970, [[66,255,.04],[200,42,1],[300,82,1],[535,177,.53]])
  await sleep(130)
  await click('Lemon Yellow')
  await stroke(1000, [[766,60,.04],[673,196,1],[469,184,.99],[309,112,.25]])
  await sleep(480)

  mark('knife')
  get('.segments button:last-child').click()
  await frame()
  await click('Ultramarine')
  await click('Modeling paste')
  await click('Flexible knife')
  adjust('Size', 102)
  adjust('Load', 96)
  adjust('Roll', -72)
  await frame()
  await stroke(1040, [[70,294,.04],[310,606,1],[504,127,.97],[761,284,.04]])
  await sleep(170)
  mark('water')
  await click('Canvas tilt')
  await dial(720, t => [-.113 * t, .767 * t * (2 - t)])
  await sleep(230)
  await click('Close')
  await sleep(2160)

  mark('oil')
  await click('Carmine')
  await click('Impasto')
  await brush('Flat')
  adjust('Size', 158)
  adjust('Thickness', 97)
  adjust('Load', 95)
  await frame()
  await stroke(940, [[744,223,.03],[532,249,.96],[344,607,1],[77,399,.03]])
  await click('Cadmium Orange')
  adjust('Size', 84)
  await frame()
  await stroke(780, [[124,417,.08],[364,670,.98],[557,388,1],[719,330,.04]])
  mark('gold')
  await click('Choose color')
  await sleep(260)
  await click('Antique Gold')
  adjust('Hex color', '#ffb821')
  await click('Close')
  await brush('Paint tube')
  adjust('Size', 152)
  await frame()
  await stroke(970, [[86,495,.02],[424,598,1],[626,114,1],[715,316,.01]])
  adjust('Size', 44)
  await frame()
  await stroke(550, [[738,344,.08],[723,112,.92],[485,364,.86],[348,426,.02]])
  await brush('Splatter')
  adjust('Size', 85)
  await frame()
  await stroke(290, [[138,524,.24],[196,534,.24],[343,481,.29],[416,489,.16]])
  await sleep(130)
  mark('light')
  await zoom(740,2.42)
  await click('Lighting')
  await sleep(170)
  await dial(3430, t => {
    const theta = -2.3 + 2 * Math.PI * t
    const radius = .68 + .24 * Math.sin(4 * Math.PI * t)
    return [Math.cos(theta) * radius, Math.sin(theta) * radius]
  })
  await click('Close')
  await zoom(710,1/2.42)
  await sleep(520)
  return cues
}

async function record() {
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false))
  const win = new BrowserWindow({ width:1120, height:792, show:false, useContentSize:true,
    webPreferences:{ offscreen:true, backgroundThrottling:false } })
  const contents = win.webContents
  contents.setFrameRate(30)
  contents.on('console-message', e => {
    if (e.level === 'error') console.error(e.message.slice(0, 360))
  })
  await win.loadFile(join(projects.drip, 'build/Drip.app/Contents/Resources/studio.html'))
  const run = js => contents.executeJavaScript(js, true)
  await run('document.fonts.ready.then(() => true)')
  await wait(1200)
  const blank = {
    version:1, spec:{ name:'Liquid Gold', width:840, height:620, paper:'cold', sample:false },
    tilt:{ x:0, y:0 }, speed:1, selection:1, log:[],
    light:{ x:-.5, y:-.56, reflection:91, shadow:71, depth:73, environment:'studio', polish:84 },
    water:{ drips:true, dripSize:53, dripLength:55, drying:53, diffusion:49, edge:59 },
  }
  await run('window.dispatchEvent(new CustomEvent("drip-open",{detail:' + JSON.stringify(JSON.stringify(blank)) + '}))')
  await wait(950)
  if (!await run('document.body.innerText.includes("Liquid Gold")')) throw Error('Could not load blank sheet')

  const file = i => join(directory, 'drip-' + i + '.jpg')
  let next = 0, written = 0
  const start = performance.now()
  contents.on('paint', (_, dirty, image) => {
    const frame = Math.round((performance.now() - start) * .024)
    if (frame < next) return
    while (next && next < frame) {
      linkSync(file(next - 1), file(next))
      next++
    }
    writeFileSync(file(next++), image.toJPEG(94))
    written++
  })
  const cues = await run('(' + paint.toString() + ')()')
  console.log(cues)
  writeFileSync(join(directory, 'timing.json'), JSON.stringify(cues))
  win.destroy()
  console.log('Drip capture', written, 'updates in', next, 'frames')
}

app.whenReady().then(record).then(() => app.quit(), error => {
  console.error(error)
  app.exit(1)
})
