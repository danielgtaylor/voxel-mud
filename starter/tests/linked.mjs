import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { build } from 'vite'
import { singleEntry, inlinePage } from '../vmkit/tools/standalone.mjs'

// Build the optional example separately. Its controls and signals never ship
// inside the drawing, the Mac app or the service worker.
export async function testLinkedSliders(browser) {
  const { output } = await build({
    base: './', logLevel: 'error',
    build: {
      write: false, target: 'es2022', modulePreload: false,
      rollupOptions: { input: 'examples/linked.html' },
    },
  })
  const file = new URL('../build/LinkedSliders.html', import.meta.url)
  writeFileSync(file, inlinePage(singleEntry(output)))
  const page = await browser.newPage({
    offline: true, hasTouch: true, reducedMotion: 'reduce', viewport: { width: 390, height: 760 },
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.goto(file.href)
  const row = page.locator('.row').first()
  const width = row.getByRole('slider')
  const names = () => row.locator('.vm-source-name').allTextContents()
  const rise = row.getByRole('button', { name: /Rise/ })
  const rail = row.locator('.vm-linked')
  const hue = page.locator('.row').last()
  const parts = locator => locator.evaluateAll(nodes => nodes.flatMap(e => {
    const box = e.getBoundingClientRect()
    if (!box.width) return []
    const base = e.parentElement.getBoundingClientRect()
    return [[box.left, box.right].map(x => Math.round((x - base.left) * 100 / base.width))]
  }).sort((a, b) => a[0] - b[0]))
  assert.equal(await page.locator('#play').textContent(), 'Play')
  assert.deepEqual(await names(), ['Fall', 'Rise'])
  assert.deepEqual(await parts(rail.locator('.vm-band-0')), [[53, 74]])
  assert.deepEqual(await parts(rail.locator('.vm-band-1')), [[33, 53]])
  assert.deepEqual(await parts(hue.locator('.vm-band-0')), [[0, 15], [65, 100]])
  assert.deepEqual(await parts(page.locator('.vm-total')), [[28, 81]])
  const guide = () => rail.evaluate(e => {
    const line = getComputedStyle(e, '::before')
    const base = parseFloat(getComputedStyle(e, '::after').width)
    if (line.content === 'none' || Math.abs(parseFloat(line.left) + .5 - base) > 1)
      throw Error('Guide detached from base')
    return Number(line.opacity)
  })
  const resting = await guide()
  assert.ok(resting > 0)
  const initialFill = (await rail.locator('.vm-live').boundingBox()).width
  await page.click('#play')
  await page.waitForFunction(initial =>
    Math.abs(document.querySelector('.vm-live').getBoundingClientRect().width - initial) > 2, initialFill)
  await page.click('#play')
  assert.equal(await width.inputValue(), '53')
  assert.equal(await rail.locator('output').textContent(), '53%')
  assert.equal(await guide(), resting)
  await rise.hover()
  assert.ok(await guide() > resting)
  await rise.click()
  const amount = page.getByRole('slider', { name: 'Rise amount' })
  const box = await rise.boundingBox()
  await page.mouse.move(box.x + 25, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x - 18, box.y + 20, { steps: 6 })
  assert.equal(await amount.inputValue(), '-22')
  assert.deepEqual(await names(), ['Fall', 'Rise'])
  await page.mouse.up()
  assert.deepEqual(await names(), ['Rise', 'Fall'])
  assert.deepEqual(await parts(rail.locator('.vm-total')), [[11, 53]])
  await page.mouse.move(0, 0)
  await rise.focus()
  for (let i = 0; i < 3; i++) await rise.press('Shift+ArrowRight')
  assert.deepEqual(await names(), ['Fall', 'Rise'])
  assert.ok(await rise.evaluate(e => e === document.activeElement))
  assert.equal(await amount.inputValue(), '8')
  await amount.press('End')
  assert.deepEqual(await parts(rail.locator('.vm-band-0')), [[53, 100]])
  await width.press('Enter')
  assert.equal(await rail.locator('.vm-live').isVisible(), false)
  const field = row.getByRole('textbox')
  await field.fill('30')
  await field.press('Enter')
  assert.deepEqual(await parts(rail.locator('.vm-band-1')), [[10, 30]])
  assert.ok(await guide() > 0)
  await page.emulateMedia({ forcedColors: 'active' })
  assert.equal(await guide(), 1)
  await page.emulateMedia({ forcedColors: 'none' })
  const touch = await page.context().newCDPSession(page)
  const wave = hue.locator('.vm-amount')
  const rect = await wave.boundingBox()
  async function swipe(dx, dy) {
    for (let i = 0; i <= 5; i++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: rect.x + 20 + i * dx, y: rect.y + 20 + i * dy }],
      })
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await swipe(1, -6)
  assert.match(await wave.textContent(), /\+25%/)
  await swipe(3, 0)
  assert.match(await wave.textContent(), /\+40%/)
  assert.deepEqual(await parts(hue.locator('.vm-band-0')), [[0, 30], [50, 100]])
  assert.equal(await hue.getByRole('slider').inputValue(), '324')
  // Shift slows a mouse drag to a quarter. Releasing it continues from there.
  const chip = await wave.boundingBox()
  const [cx, cy] = [chip.x + 20, chip.y + 20]
  await page.keyboard.down('Shift')
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 20, cy, { steps: 4 })
  assert.match(await wave.textContent(), /\+45%/)
  await page.keyboard.up('Shift')
  await page.mouse.move(cx + 30, cy, { steps: 2 })
  await page.mouse.up()
  assert.match(await wave.textContent(), /\+55%/)
  // Drag a source while another finger rests on a slider.
  const track = await rail.boundingBox()
  const rest = { x: track.x + 20, y: track.y + 20, id: 0 }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rest] })
  for (let i = 0; i <= 5; i++) await touch.send('Input.dispatchTouchEvent', {
    type: i ? 'touchMove' : 'touchStart', touchPoints: [rest, { x: cx + 40 - i * 6, y: cy, id: 1 }],
  })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  assert.ok(parseInt((await wave.textContent()).split('+')[1]) < 55, 'the second finger drags its source')
  assert.equal(await width.inputValue(), '30')
  await page.setViewportSize({ width: 320, height: 590 })
  for (const theme of ['drip', 'prism', 'rift']) {
    await page.selectOption('#theme', theme)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.vm-linked')].every(e => e.offsetHeight === 44)))
  }
  await rise.press('Delete')
  assert.deepEqual(await names(), ['Fall'])
  await row.getByRole('button', { name: /Unlink Fall/ }).click()
  assert.equal(await rail.locator('.vm-live, .vm-travel').count(), 0)
  assert.equal(await width.inputValue(), '30')
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Passed linked sliders, live fill, wraps, source edits, ordering, focus and unlink')
}
