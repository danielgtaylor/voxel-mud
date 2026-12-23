import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { build } from 'vite'
import { inlinePage, singleEntry } from './vmkit/tools/standalone.mjs'
import { writeWorker } from './vmkit/tools/offline.mjs'

const { output } = await build({
  base: './',
  build: {
    write: false, target: 'es2022', modulePreload: false,
    assetsInlineLimit: () => true,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const notices = ['lucide', '@fontsource-variable/inter', '@fontsource-variable/space-grotesk']
  .map(name => name + '\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8')).join('\n\n')
const html = inlinePage(singleEntry(output), {
  before: '<pre hidden>' + notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</pre>',
})
const web = 'build/web/'
mkdirSync(web, { recursive: true })
writeFileSync('build/KitStudio.html', html)
writeFileSync('build/Notices.txt', notices)
writeFileSync(web + 'index.html', html.replace('</head>',
  '<link rel="manifest" href="./manifest.webmanifest"><link rel="icon" href="./icon.svg"></head>'))
writeFileSync(web + 'manifest.webmanifest', JSON.stringify({
  name: 'KitStudio', short_name: 'KitStudio', start_url: './', scope: './', display: 'standalone',
  background_color: '#101218', theme_color: '#191c24',
  icons: [{ src: './icon.svg', sizes: 'any', type: 'image/svg+xml' }],
}))
copyFileSync('icon.svg', web + 'icon.svg')
writeWorker(web, { prefix: 'vm-starter:', files: ['index.html', 'icon.svg', 'manifest.webmanifest'] })
