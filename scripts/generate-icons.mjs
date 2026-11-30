import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import pngToIco from 'png-to-ico'

const buildDir = join(process.cwd(), 'build')
const resourcesDir = join(process.cwd(), 'resources')
mkdirSync(buildDir, { recursive: true })
mkdirSync(resourcesDir, { recursive: true })

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="bg" x1="4" y1="2" x2="29" y2="31" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#5eead4"/>
      <stop offset="0.55" stop-color="#2dd4bf"/>
      <stop offset="1" stop-color="#0f8d97"/>
    </linearGradient>
    <radialGradient id="shine" cx="0.28" cy="0.16" r="0.7">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="32" height="32" rx="7.4" fill="url(#bg)"/>
  <rect x="0" y="0" width="32" height="32" rx="7.4" fill="url(#shine)"/>
  <rect x="0.4" y="0.4" width="31.2" height="31.2" rx="7.1" fill="none" stroke="#ffffff" stroke-opacity="0.24"/>
  <g fill="#06211e">
    <rect x="8" y="15" width="3" height="8" rx="1.5"/>
    <rect x="14.5" y="10.5" width="3" height="12.5" rx="1.5"/>
    <rect x="21" y="17" width="3" height="6" rx="1.5"/>
    <rect x="7" y="23.5" width="18" height="2.1" rx="1.05" opacity="0.84"/>
  </g>
  <circle cx="24.1" cy="9.2" r="1.7" fill="#ecfffb" opacity="0.95"/>
</svg>`

const svgBuffer = Buffer.from(svg)

await sharp(svgBuffer).resize(1024, 1024).png().toFile(join(buildDir, 'icon.png'))
await sharp(svgBuffer).resize(512, 512).png().toFile(join(resourcesDir, 'icon.png'))
await sharp(svgBuffer).resize(64, 64).png().toFile(join(buildDir, 'tray.png'))

// electron-builder instala os tamanhos de uma pasta de ícones. Com um único PNG
// ele instala só aquele tamanho, e a barra de tarefas do Linux pode cair no
// ícone genérico; por isso geramos o conjunto completo.
const iconSetDir = join(buildDir, 'icons')
rmSync(iconSetDir, { recursive: true, force: true })
mkdirSync(iconSetDir, { recursive: true })
for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  await sharp(svgBuffer)
    .resize(size, size)
    .png()
    .toFile(join(iconSetDir, `${size}x${size}.png`))
}

const icoSizes = [16, 24, 32, 48, 64, 128, 256]
const tempPaths = []

for (const size of icoSizes) {
  const path = join(buildDir, `icon-${size}.png`)
  await sharp(svgBuffer).resize(size, size).png().toFile(path)
  tempPaths.push(path)
}

const ico = await pngToIco(tempPaths)
writeFileSync(join(buildDir, 'icon.ico'), ico)

for (const path of tempPaths) rmSync(path, { force: true })

console.log('Ícones gerados em build/ e resources/')
console.log('build/icon.png', readFileSync(join(buildDir, 'icon.png')).length, 'bytes')
