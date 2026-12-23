# VoxelMud design language

Give people an instrument they can play immediately. A first visit should answer three questions through the work itself. What can I change? What happened when I touched it? Can I get back to where I started?

## The first minute

1. Open on a finished, editable example. Rift offers a groove, Drip a painting and Prism a scene. A new instrument should demonstrate its distinctive behavior on the first gesture. Start sound and request access to sensors or media only after an explicit action.
2. Keep the work visible while editing it. Put a few expressive controls within reach. Reveal precision controls beside the object they affect. Provide a blank starting point and an obvious route back to the examples.
3. Let the first change create a personal draft. Preserve the original, allow undo and make the difference between an editable copy and a finished export clear. State where the work is saved. Include a recovery path when storage fails.

## Visual vocabulary

Import [theme.css](../kit/modules/theme.css) and set `data-vm` on the document element or a local container. Each role is a CSS custom property. The file makes no global changes to layout, typography or input behavior. The [starter](../starter/) is a working example. A new instrument can override the roles within its own scope.

| Theme | Role of the surrounding UI | Accent | Surface |
| --- | --- | --- | --- |
| rift | Dense instrument with stable panels and visible modulation | Aqua #51ead0 | Graphite #191c24 |
| drip | Neutral studio for judging color, with tools around paper | Blue #326ad9 | Porcelain #fdfdfc |
| prism | Controls float above a full-bleed performance | Lime #ccfc72 | Midnight #191924eb |

Use `--vm-canvas` under the work, `--vm-panel` for groups and `--vm-control` for handles or wells. Use `--vm-ink` for essential labels and `--vm-muted` for secondary details. Pair accent fills with `--vm-on-accent`. Keep selection distinct from destructive actions. On variable imagery, put text on a sufficiently opaque backing and check it against white and black frames. Use shape or text as well as color.

- Set titles in Space Grotesk and editing text in Inter where available. Use system fallbacks, local font files and tabular figures for values. Keep units visible. Prefer sentence case and ordinary verbs.
- Build on a four-pixel spacing unit. Leave more space between groups than within them. Use the theme radii and 18–20 px Lucide line icons at roughly 1.9 stroke width. Include an accessible name for each icon button.
- Keep project identity beside the title menu, undo near the edit, and export easy to find. In compact layouts preserve the primary gesture area and move advanced tools into drawers. Allow for safe areas and both orientations. Avoid hover-only explanations.
- Put a steady marker at the saved setting. Draw a separate live indicator when modulation changes the result. A moving meter should never move the target under the user's finger.
- Use short feedback transitions. Respect reduced motion, offer a still view and let people pause continuous movement. Timing of music and simulations belongs to the instrument.

## Identity and release assets

Choose a short name and a recognizable object or gesture. Make a square 1024 px icon master with a strong silhouette that still reads at 16 px. Leave the web master square. The Mac icon uses the central 824 px with a rounded mask and a subtle shadow. Reserve the clay VoxelMud wordmark for the launcher. Keep original artwork, font notices, icon licenses and generation instructions together.

Capture an actual editable example at desktop and phone sizes. Use a muted-by-default H.264 preview, still poster, plain-language description and optional time-coded captions in seconds. Verify play, pause and keyboard access. Keep the public app origin and Mac ZIP name stable. Browser libraries live on the origin where they were created. When a host moves, explain how to export from the old origin and open a copy on the new one.

See [interaction conventions and acceptance checks](interactions.md).
