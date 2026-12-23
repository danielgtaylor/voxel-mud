# KitStudio

Open the editable Threads example. Drag the loops, width and hue sliders. Tap a number or press Enter to type. Double-tap the track or press Delete to reset. Try Undo, switch themes or restore the example. **Save a copy** writes editable JSON. **Export SVG** writes the picture. The last 24 edited sessions are kept in local browser storage when available. Use **Recover** to open an earlier draft. Save important work to a file before clearing site data or moving to another origin.

## Develop

This is a VoxelMud Kit template. If you found it inside the launcher, generate a project with `npm run kit:new -- ../orbit Orbit` from the launcher root first. In the generated checkout use Node 24 and run the following commands.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

After building, run `npm run test:sliders` with Google Chrome installed for a local offline browser test. Adapt the selectors and values in `tests/sliders.mjs` when you replace the example.

For Prism-style linked sliders, open `/examples/linked.html` on the development server. [The example](examples/linked.ts) shows opposing sources, overlapping ranges and a hue control that wraps. Drag a named source to change its amount or tap it for exact entry. The slider tests also produce a standalone `build/LinkedSliders.html`. The example stays separate from the drawing and its production builds.

The production build creates a standalone `build/KitStudio.html` and an installable site in `build/web/`. Preview the production output to test offline use. The development server skips service worker installation. Open a fresh tab after the ready indicator appears, disconnect and reload.

On macOS 13 or later with Xcode command line tools, `npm run mac` builds a locally signed WebKit host. `npm run release:mac` also checks the version and signature, runs the edit and undo smoke test, then writes `KitStudio-Mac.zip` and its checksum. This local command does not upload anything. A distributable, notarized build needs separate signing arrangements.

## Make it yours

- Replace the artwork in `src/scene.ts`, default values, copy, `icon.svg` and `mac/icon.swift`. Keep input validation and project round-trip tests. Adapt the Mac smoke test to your first edit.
- Choose your theme in `index.html`. Review display name, bundle identifier, minimum OS, version and release filenames. Use unique storage and cache names for a second product on the same origin.
- Review the included GitHub workflows before pushing. With Pages set to GitHub Actions, main publishes `build/web/`. Pushing a version tag matching both package.json and mac/Info.plist (for example `v0.1.0`) creates a GitHub release with the verified downloads.
- The files under `vmkit/` are selected by `vmkit.json`. Keep them and the lock file in source control. Update them from the VoxelMud launcher with `npm run kit:sync -- ../vm-starter` if your checkout is named `vm-starter`.
