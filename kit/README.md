# VoxelMud Kit

A small set of reusable parts for creative tools. The [design language](../design/README.md) describes the family. The [interaction checklist](../design/interactions.md) covers editing, recovery and release checks. The [starter](../starter/README.md) lets you try all three themes with the same editable drawing.

## Make an instrument

Run from the launcher checkout with Node 24. Use a new directory and a single app name starting with a capital letter, followed by letters or digits.

```sh
npm run kit:new -- ../orbit Orbit
cd ../orbit
npm ci
npm test
npm run dev
```

The generator copies the template, substitutes the name and installs the selected kit sources. It won't overwrite an existing directory. No Git operations or deployments happen during setup. Replace the example, icons and storage identifiers as appropriate. The generated README explains production builds, Mac verification and release triggers.

## Adopt selected files

Keep the canonical sources in [modules](modules/). Each consumer checks in the files it uses, so a fresh clone can build without this repo, a package registry for the kit, a symlink or a runtime service. Start with a project-root `vmkit.json` like this.

```json
{
  "files": ["theme.css", "web/controls.ts", "web/files.ts"]
}
```

From the launcher, refresh one checkout or audit several. These commands use explicit paths so they work with renamed checkout folders.

```sh
npm run kit:sync -- ../orbit
npm run kit:sync -- --check ../synth2 ../drip ../visualizer
```

Review the app diff and commit `vmkit.json`, `vmkit/versions.json` and the selected files together. The lock records SHA-256 digests. Sync validates the entire selection for a project before writing. If a local copy has changed, reconcile it with the canonical source first. Deselecting a file leaves it on disk for review. Remove it manually once imports are gone. Check mode reports drift without writing. The starter and workflows are copied once, so updating modules leaves local app and release configuration alone.

## Choose a boundary

| Files under vmkit/ | Shared behavior | App responsibility |
| --- | --- | --- |
| [theme.css](modules/theme.css) | Scoped roles for Rift, Drip and Prism | Set `data-vm`, provide fonts and compose the layout |
| [slider.css](modules/slider.css) + [web/slider.ts](modules/web/slider.ts) | Drip-style filled sliders with direct numeric entry, touch scrolling, keyboard operation, reset and undo grouping | Supply a label, bounds, units, format, initial and reset values and an edit callback |
| [linkedSlider.css](modules/linkedSlider.css) + [web/linkedSlider.ts](modules/web/linkedSlider.ts) | Prism’s always-visible guide, live fill, range lines and draggable source buttons | Map up to two sources, compute the live result and handle link settings, undo and removal |
| [web/controls.ts](modules/web/controls.ts) | Reversible linear, log and cubic scales, pressure normalization, touch intent, drag cleanup and one undo checkpoint | Set bounds, units, snap, pen response and history content |
| [web/files.ts](modules/web/files.ts) | Browser downloads, abortable data URL conversion, native save callback and share outcomes | Encode the project and choose when to offer another tap or download |
| [tools/standalone.mjs](modules/tools/standalone.mjs) | Validate a single Vite entry and inline script and stylesheet, optionally preserving a portable shell | Inline assets, workers and notices, set content policy and file format |
| [tools/offline.mjs](modules/tools/offline.mjs) + [tools/worker.js](modules/tools/worker.js) | Generate a scoped worker from final bytes, verify integrity, repair missing assets and remove old versions | Supply final public asset paths, stable prefix, separator and update policy |
| [tools/check.mjs](modules/tools/check.mjs) | Compare the selected files on disk with `vmkit.json` and `vmkit/versions.json` | Call `check(root)` from a test, as in the [starter](../starter/tests/kit.test.mjs) |
| [web/offline.ts](modules/web/offline.ts) | Confirm the active cache and report readiness or pending updates | Register only in production on a secure web origin and show status |
| [native/Recovery.swift](modules/native/Recovery.swift) | Allow two automatic reloads per rolling minute | Stop capture, prompt on the third failure and reset on manual retry |
| [native/package.sh](modules/native/package.sh) + [native/release.sh](modules/native/release.sh) | Compile a Mac host with recovery, sign locally, verify version, launch-test, ZIP and checksum | Prepare plist, icon, HTML, notices, permissions, bridge and smoke argument |

Call `beginGesture(checkpoint)` once at gesture start and call its return value just before each actual change. The kit slider already handles gesture grouping, keyboard input and vertical scrolling. Pass the app’s history callback as `before`. For positive log ranges pass a strictly positive minimum. `trackpadForce` maps click through deep click onto 0–1. A missing reading is distinct from zero. A native save callback returns false on cancellation. `shareFile` reports `done`, `cancelled`, `tap` or `download`. Preserve cancellation and ask for fresh activation when needed.

For offline use, call `writeWorker` last. Include index.html and public assets only. Serve those bytes unchanged, and serve index.html at its folder's address too: the worker saves the page from there, where the browser has just loaded it. Keep worker names, registration scopes and cache namespaces stable across upgrades. Updates normally wait for open clients to close. Rift opts into immediate activation for its self-contained page. `watchOffline` reports `preparing` until the worker confirms that every file is saved. After a lost connection it tries again when the page is back online or in view. It returns a cleanup function. See the [build](../starter/build.mjs) and [UI](../starter/src/main.ts) for complete calls.

## Add a slider

Select `theme.css`, `slider.css`, `web/controls.ts` and `web/slider.ts`. Import both stylesheets and set the theme on a parent. The controller owns the elements inside its root.

```ts
import { createSlider } from './vmkit/web/slider.ts'

const width = createSlider({
  label: 'Width', min: 5, max: 100, value: scene.width, defaultValue: 48,
  unit: '%', format: n => n + '%', before: checkpoint,
  set: n => { scene.width = n; render() },
})
panel.append(width.root)
```

Call `width.refresh(scene.width)` to reflect an undo or another editor without adding history. For a framework adapter, mount once into an empty element, call `update(options)` during layout and `destroy()` on unmount. Use `entry.show` and `entry.read` when display and storage units differ. The [interaction guide](../design/interactions.md) describes the gestures.

## Add linked sliders

New projects include the optional module. In an existing app, select `linkedSlider.css` and `web/linkedSlider.ts` in `vmkit.json` alongside the four standard slider files, then sync. Load the extra stylesheet after `slider.css`. Try the [working example](../starter/examples/linked.ts) at `/examples/linked.html` in a generated project.

Attach the overlay to a standard slider. Put the returned buttons beside it in a row with room for the source names. This example uses the width slider above and signals from 0 to 1.

```ts
import './vmkit/linkedSlider.css'
import { linkSlider } from './vmkit/web/linkedSlider.ts'

const sources = [
  { label: 'Rise', color: '#ffae86', depth: 21 },
  { label: 'Fall', color: '#e9afff', depth: -20 },
]
const links = linkSlider(width.root, {
  sources, before: checkpoint,
  set: (index, depth) => { sources[index].depth = depth },
})
panel.append(links.buttons)

function frame(rise: number, fall: number) {
  const base = (scene.width - 5) / (100 - 5)
  links.setLive(base + (rise * sources[0].depth + fall * sources[1].depth) / 100)
}
```

- `depth` is signed travel from −100 to 100 in percentage points of the track. Set `bipolar: true` on a source that moves in both directions. Set `wrap: true` on the overlay for cyclic ranges like hue. The app wraps the live value before passing it in.
- `setLive(position)` takes the final track position from 0 to 1. Use [`position`](modules/web/controls.ts) for log or cubic scales. Call `setLive()` to return the fill to the chosen value. Playback leaves the native input, accessible text and history alone.
- `set`, `inspect` and `unlink` receive the original source index, even if the buttons change order. Omit `set` for an overlay without buttons. Pass `before` to checkpoint once per edit. When both buttons have an inspector, offer Unlink there as Prism does. Delete and Backspace also call `unlink`.
- Call `links.setDepth(index, depth)` to reflect undo or another editor without firing callbacks. Call `links.destroy()` before replacing sources or destroying the underlying slider. Use the optional `vm-baseline` class on adjacent plain sliders for a matching bottom line.

## Smoke test a release

Before a release, build the app and open the result with [smoke.mjs](smoke.mjs). It needs Google Chrome and an existing `playwright-core`, such as the one a generated project installs. Set `PLAYWRIGHT_CORE` to that package's directory. Run these from the launcher.

```sh
export PLAYWRIGHT_CORE=../orbit/node_modules/playwright-core

# Rift, Drip and Prism
node kit/smoke.mjs ../synth2/dist-web 'button[aria-label="Play"]'
node kit/smoke.mjs ../drip/dist '.surface'
node kit/smoke.mjs ../visualizer/build/web 'button:visible'

# Generated starter, including one real edit
node kit/smoke.mjs ../orbit/build/web '#art' 'input[aria-label="Loops"]' '#undo:enabled'
```

The arguments are the built directory and a selector for something visible once the app is ready. The script serves the build on a temporary loopback port, blocks other hosts and uses a phone-sized touch screen. It fails on uncaught page errors, or if the ready element is missing or covered. If the build has a service worker, the script stops the server and checks again after an offline reload.

The touch on the ready element is intercepted before the app sees it, so checking a Play button won't start sound. To test a real response, add a selector to tap and one that becomes visible as a result. Choose a silent control and never one that plays audio or a preview. Chrome's output is muted as well. Without WebGPU, Drip and Prism show their fallbacks, so this doesn't replace a check on real hardware.

## Verify changes

Run `npm test` here. In a generated project, run `npm run build` then `npm run test:sliders` with Chrome installed to exercise the standalone file in an offline profile. CI also builds a freshly generated project and checks the Swift recovery policy on macOS. Before updating apps, sync into a working copy, run each consumer's tests and production build, then check offline reload and open/save on the target platforms. Rift uses Electron on desktop and its own tablet host. Drip and Prism share the Mac scripts with separate Swift bridges. Keep project schemas, storage transactions, editing history, rendering and audio engines with each instrument.
