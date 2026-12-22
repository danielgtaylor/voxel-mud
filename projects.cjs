// Optional local checkouts for development routes and preview recording.
const { resolve } = require('node:path')

module.exports = {
  rift: resolve(__dirname, process.env.RIFT_DIR || '../synth2'),
  drip: resolve(__dirname, process.env.DRIP_DIR || '../drip'),
  prism: resolve(__dirname, process.env.PRISM_DIR || '../visualizer'),
  terrain: resolve(__dirname, process.env.TERRAIN_DIR || '../terrain-nodes'),
}
