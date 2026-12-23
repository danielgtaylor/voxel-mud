# VoxelMud

Run `npm run dev` from this folder and open [the local page](http://127.0.0.1:4781/). No install or build step is needed. To use a different port, run `node serve.mjs 4782`.

The [live launcher](https://voxelmud.com/) uses Cloudflare for HTTPS and GitHub Pages for hosting. The [Pages workflow](.github/workflows/pages.yml) tests pull requests and publishes the static site after tests pass on `main`.

## VoxelMud Kit

Start a new creative app with Node 24 and `npm run kit:new -- ../orbit Orbit`. Then run `npm ci` and `npm run dev` in the generated directory. The example includes editable artwork, the three themes, local drafts, undo, project files, SVG export, offline web and standalone builds, a Mac host and release workflows.

Read the [design language](design/README.md), [interaction conventions](design/interactions.md) and [kit guide](kit/README.md). Each app owns its selected copies of the [shared source](kit/modules/). Check them with `npm run kit:sync -- --check ../synth2 ../drip ../visualizer`. The launcher still runs without installing any dependencies.

## Try it

- Reload for a new creek, hills, trees, flowers and stones. Rift, Drip and Prism keep their places.
- Move to stir, drag to pull up the mud, or hold for about a second and release for a bigger splash. All three tools rise and settle with the surface. Splash in the creek for blue droplets.
- Sweep across Rift’s white and black keys to light up Prism. Turn on sound in the upper right to hear the notes. The spectrum also works with sound off.
- Click or tap an object or its label for a preview, description and launch link. Keyboard users can press **Tab** and **Enter**. Press **Esc** to close a dialog.
- Previews start muted. Use the speaker in Rift’s or Prism’s dialog to hear the loop. Each preview has a play/pause control. If the page is paused or the device prefers reduced motion, previews start as stills.

Without WebGL, the original icons still open the dialogs. Without JavaScript, the links open the apps directly.

## Project links

The launcher opens the published apps in new tabs. For development, the server also mounts optional local builds. The defaults below are relative to this folder. Set `RIFT_DIR`, `DRIP_DIR`, `PRISM_DIR` or `TERRAIN_DIR` to point [projects.cjs](projects.cjs) at a different checkout.

| Route | Local source | Landing page destination |
| --- | --- | --- |
| `/rift/` | `../synth2/dist-web/` | [Rift](https://rift.voxelmud.com/) |
| `/drip/` | `../drip/dist/` | [Drip](https://drip.voxelmud.com/) |
| `/prism/` | `../visualizer/build/web/` | [Prism](https://prism.voxelmud.com/) |
| `/terrain/` | `../terrain-nodes/public/` | Hidden |

Each project link in `index.html` supplies the primary web app URL in `href`. The dialog reads `data-source` for the [Rift](https://github.com/danielgtaylor/rift), [Drip](https://github.com/danielgtaylor/drip) and [Prism](https://github.com/danielgtaylor/voxelmud-prism) repositories and shows the `data-mac` download only on Mac.

The Mac buttons use GitHub’s latest release links. Keep the asset names [Rift-Apple-Silicon.zip](https://github.com/danielgtaylor/rift/releases/latest/download/Rift-Apple-Silicon.zip), [Drip-macOS.zip](https://github.com/danielgtaylor/drip/releases/latest/download/Drip-macOS.zip) and [Prism-Mac.zip](https://github.com/danielgtaylor/voxelmud-prism/releases/latest/download/Prism-Mac.zip) stable across releases. Drip requires Apple silicon and macOS 13 or later. See the [Drip release notes](https://github.com/danielgtaylor/drip/releases/latest) for the checksum and first-launch instructions.

Rift and Drip use their respective GitHub Pages deployments. Cloudflare has DNS-only CNAME records for `rift` and `drip`, both pointing to `danielgtaylor.github.io`. Each Pages site serves its own subdomain with HTTPS enforced. Browser projects stay with the origin where they were saved.

For a separate static host, copy `index.html`, `style.css`, `app.js`, `mud.js`, `objects.js`, `render.js`, `glass.js`, `prism.js` and `assets/`. No local app builds are needed. The local preview server supports byte ranges and sends cross-origin isolation headers for the terrain workers.

## Launcher HTTPS

Keep the apex A records and the `www` CNAME proxied in Cloudflare. The [Worker](worker.js) redirects HTTP and `www` to `https://voxelmud.com` and fetches files from the [default Pages URL](https://danielgtaylor.github.io/voxel-mud/) over HTTPS. Leave the launcher's GitHub Pages custom domain blank so Pages can serve those files without redirecting back to the Worker.

Site changes deploy automatically. For changes to `worker.js` or [its routes](wrangler.toml), run `npm test` and then `npx wrangler deploy` while signed in to the Cloudflare account for `voxelmud.com`. The routes cover only the apex and `www`.

## Art and previews

The homepage uses the [Clay wordmark](assets/voxelmud-clay.svg). The app icons appear in the dialogs. The 3D keyboard has individually animated keys, a scope and two knobs. Drip’s canvas samples the original icon in small blocks, leaving an uneven paper margin. Prism uses the [Refraction icon](assets/prism.png). Space Grotesk is bundled with its [license](assets/space-grotesk-license.txt).

The MP4 previews load when a dialog opens. Rift and Drip recordings use the actual app interfaces in temporary Electron profiles. Rift plays all four bars of Sunroof with audio from Rift’s offline export of the same preset.

In Liquid Gold, scripted pen strokes mix Cerulean Blue with Lemon Yellow on cold press paper. The tilt dial sends watercolor down to a palette knife ridge on the same layer. Drip’s zoom and lighting controls reveal the texture of the oil and metallic paint. The recording generates timed captions for the dialog.

Run `npm run previews` to regenerate the Rift and Drip clips, or `npm run previews -- drip` or `npm run previews -- rift` for one clip and poster. Recording uses Node 24+, FFmpeg and Electron from the Rift checkout. Rift needs its desktop build in `../synth2/dist/`. Drip needs the standalone studio bundled in `../drip/build/Drip.app/Contents/Resources/studio.html`.

Prism’s reel shows seven presets reacting to First Light. Update `assets/prism.mp4` and `assets/prism.jpg` together with [the caption times](assets/prism-cues.js), taken in seconds from the Prism build’s `Prism-Presets.json`.

## Simulation

`app.js` picks a landscape seed once per page load and reuses it on resize and WebGL recovery. Pass a fixed seed as the fourth argument to `new Mud(width, height, plots, seed)` to reproduce a scene at the same viewport size. The app layout is independent of the seed.

`mud.js` runs the height field and splash particles in fixed time steps. A winding channel shapes the banks, sets the direction of the ripples and carries foam downstream. `objects.js` generates the grid-aligned instruments and painting supplies. `render.js` draws the ground, creek, stones, plants, airborne cubes and tools as WebGL 2 instances in one pass.

`prism.js` follows Rift’s beat and key presses to animate the meter and spectrum without playing music or accessing the microphone. A second pass in `glass.js` samples the landscape behind the stepped glass and draws the waveform and seven colored beams.

The pines grow on exposed ground near the corners and move with their host cells. Neighboring columns share wall endpoints to keep the seams stable in motion. The renderer follows the display refresh rate and limits the drawing buffer to six million pixels.

Run `npm test` for tests of hit areas, key projection, terrain seams, trees, settling, particle lifetime and HTTPS routing.
