// Run by previews.mjs in a fresh desktop profile, without loading user projects.
const { app, BrowserWindow, session } = require('electron')
const { writeFileSync, linkSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const projects = require('./projects.cjs')

const directory = process.argv[2]
const duration = Number(process.argv[3])
const frames = Number(process.argv[4])
app.setPath('userData', resolve(directory))
app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.dock?.hide()

async function record() {
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false))
  const win = new BrowserWindow({
    width: 1280, height: 800, show: false, useContentSize: true,
    webPreferences: {
      offscreen: true, backgroundThrottling: false,
      preload: join(projects.rift, 'desktop/preload.cjs'),
    },
  })
  const contents = win.webContents
  contents.setFrameRate(30)
  contents.setAudioMuted(true)
  await win.loadFile(join(projects.rift, 'dist/index.html'))
  await contents.executeJavaScript('document.fonts.ready.then(() => true)')
  await wait(800)
  await contents.executeJavaScript(`new Promise((resolve, reject) => {
    document.querySelector('button[aria-label="Play"]').click()
    // Let the audio engine warm up, then start on the first downbeat after D.
    const timeout = setTimeout(() => reject(Error('Rift did not loop')), 16000)
    let playedD = false
    function check() {
      const pattern = document.querySelector('.pattern button.active')?.textContent
      if (pattern === 'D') playedD = true
      if (playedD && pattern === 'A' && document.querySelector('.numbers .now')?.textContent === '1') {
        clearTimeout(timeout)
        resolve(true)
      } else requestAnimationFrame(check)
    }
    check()
  })`, true)
  // Timestamp compositor frames so a slow capture cannot stretch the music.
  // The playhead changes one paint before it reaches the compositor.
  const frameMs = duration * 1000 / frames
  const start = performance.now() + frameMs
  const path = i => join(directory, i + '.jpg')
  let next = 0
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Rift capture stalled')), duration * 1000 + 3000)
    contents.on('paint', (_, dirty, image) => {
      const frame = Math.round((performance.now() - start) / frameMs)
      if (frame < next || next >= frames) return
      while (next && next < Math.min(frame, frames)) {
        linkSync(path(next - 1), path(next))
        next++
      }
      if (next < frames) writeFileSync(path(next++), image.toJPEG(93))
      if (next === frames) {
        clearTimeout(timer)
        resolve()
      }
    })
  })
  win.destroy()
}

app.whenReady().then(record).then(() => app.quit(), error => {
  console.error(error)
  app.exit(1)
})
