// Run against the real bundled app in a disposable profile with no network.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { testLinkedSliders } from './linked.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 1100, height: 780 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await page.goto(new URL('../build/KitStudio.html', import.meta.url).href)
  const slider = page.getByRole('slider', { name: 'Loops' })
  const undo = page.getByRole('button', { name: 'Undo' })
  const redo = page.getByRole('button', { name: 'Redo' })
  const field = page.getByRole('textbox', { name: 'Loops' })
  const value = async expected => {
    assert.equal(await slider.inputValue(), String(expected))
    assert.equal(await slider.getAttribute('aria-valuetext'), String(expected))
    assert.equal(await page.locator('#parameters output').first().textContent(), String(expected))
  }
  const point = async fraction => {
    const { x, y, width, height } = await slider.boundingBox()
    return [x + fraction * width, y + height / 2]
  }
  await value(13)
  await page.mouse.dblclick(...await point(.3))
  await value(13)
  assert(await undo.isDisabled(), 'double-clicking the track should not commit the first click')
  await page.mouse.click(...await point(.95))
  await page.waitForTimeout(420)
  assert.equal(await field.inputValue(), '13')
  await field.fill('12cats')
  await field.press('Enter')
  assert.equal(await field.getAttribute('aria-invalid'), 'true')
  await field.press('Escape')
  await value(13)
  await page.mouse.dblclick(...await point(.95))
  await field.fill('21')
  await field.press('Enter')
  await value(21)
  await slider.press('F2')
  await field.fill('12')
  await field.press('Escape')
  await value(21)
  await undo.click()
  await value(13)
  await page.mouse.dblclick(...await point(.1))
  assert(await redo.isEnabled(), 'a no-op reset must preserve redo')
  await redo.click()
  await slider.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.down('ArrowRight')
  await page.keyboard.up('ArrowRight')
  await value(25)
  await undo.click()
  await value(21)
  await page.mouse.move(...await point(.3))
  await page.mouse.down()
  await page.mouse.move(...await point(.82), { steps: 8 })
  await page.mouse.up()
  await value(30)
  await undo.click()
  await value(21)
  await slider.press('Home')
  await value(3)
  await slider.press('End')
  await value(36)
  await slider.press('Backspace')
  await value(13)
  await slider.press('Enter')
  await field.fill('99')
  await page.locator('h1').click()
  await value(36)
  await page.mouse.click(...await point(.65), { button: 'right' })
  await value(13)
  await page.mouse.click(...await point(.5))
  await page.waitForTimeout(360)
  await value(20)
  await page.emulateMedia({ forcedColors: 'active' })
  assert(await page.locator('.vm-slider').first().evaluate(el => {
    const line = getComputedStyle(el.querySelector('.vm-caption'), '::after')
    return getComputedStyle(el).borderTopStyle === 'solid' &&
      line.borderLeftStyle === 'solid' && parseFloat(line.height) === el.clientHeight
  }), 'forced colors retain the control outline and full-height value line')
  await page.emulateMedia({ forcedColors: 'none' })
  await page.setViewportSize({ width: 375, height: 590 })
  for (const theme of ['drip', 'prism', 'rift']) {
    await page.selectOption('#theme', theme)
    assert(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.vm-slider')].every(s =>
        getComputedStyle(s).backgroundImage.includes('linear-gradient') &&
        getComputedStyle(s).backgroundSize.startsWith('1px 100%') &&
        s.querySelector('span').scrollWidth <= s.querySelector('span').clientWidth &&
        s.querySelector('input').offsetWidth === s.offsetWidth)))
  }
  const session = await page.context().newCDPSession(page)
  // A pen drifting sideways by four pixels during a vertical scroll must
  // not be treated like a mouse drag.
  await slider.scrollIntoViewIfNeeded()
  const [px, py] = await point(.25)
  for (const type of ['mousePressed', 'mouseMoved', 'mouseReleased']) {
    const start = type === 'mousePressed'
    await session.send('Input.dispatchMouseEvent', {
      type, pointerType: 'pen', button: 'left', buttons: type === 'mouseReleased' ? 0 : 1,
      x: px + (start ? 0 : 4), y: py - (start ? 0 : 24),
    })
  }
  await value(20)
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] })
  await page.locator('.vm-slider').first().dispatchEvent('contextmenu', { pointerType: 'touch' })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(340)
  await value(20)
  async function swipe(xStep, yStep, cancel = false) {
    await slider.scrollIntoViewIfNeeded()
    const [x, y] = await point(.35)
    for (let i = 0; i <= 6; i++) await session.send('Input.dispatchTouchEvent', {
      type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: x + xStep * i, y: y + yStep * i }],
    })
    await session.send('Input.dispatchTouchEvent', {
      type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [],
    })
  }
  await swipe(0, -12)
  await value(20)
  await page.waitForTimeout(300)
  await swipe(10, 0, true)
  await undo.click()
  await value(20)
  await swipe(15, 0)
  assert.ok(Number(await slider.inputValue()) > 20)
  await undo.click()
  await value(20)
  await slider.scrollIntoViewIfNeeded()
  for (let i = 0; i < 2; i++) await page.touchscreen.tap(...await point(.2))
  await value(13)
  assert.deepEqual(errors, [])
  console.log('Passed touch, drag, keyboard, direct entry, reset, undo and three themes')
  await testLinkedSliders(browser)
} finally {
  await browser.close()
}
