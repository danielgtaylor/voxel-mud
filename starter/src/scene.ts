export const parameters = [
  { key: 'loops', label: 'Loops', min: 3, max: 36 },
  { key: 'width', label: 'Width', min: 5, max: 100 },
  { key: 'hue', label: 'Hue', min: 0, max: 359 },
] as const
export type Scene = Record<typeof parameters[number]['key'], number>
export const example: Scene = { loops: 13, width: 48, hue: 166 }

export function decode(text: string): Scene {
  const data = JSON.parse(text)
  if (data?.version !== 1 || !parameters.every(({ key, min, max }) =>
    Number.isInteger(data[key]) && data[key] >= min && data[key] <= max)) throw Error('Invalid project')
  return { loops: data.loops, width: data.width, hue: data.hue }
}
export function encode(scene: Scene) {
  return JSON.stringify({ version: 1, ...scene })
}

// Only validated numbers enter the SVG. Keep the export independent of the UI theme.
export function draw(scene: Scene) {
  const count = scene.loops * 6
  return Array.from({ length: count }, (_, i) => {
    const t = i / count
    const angle = t * 360
    const radius = 80 + scene.width * (0.6 + 0.38 * Math.cos(t * Math.PI * 2 * scene.loops))
    const hue = (scene.hue + 85 - 85 * Math.cos(t * Math.PI * 2)) % 360
    return '<ellipse cx="94" rx="' + radius + '" ry="' + (20 + scene.width) +
      '" transform="rotate(' + angle + ')" fill="none" stroke="hsl(' + hue + ',85%,60%)" stroke-width="2" opacity=".8"/>'
  }).join('')
}
