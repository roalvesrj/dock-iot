import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const root = process.cwd()
const rawLocale = process.env.DOCKIOT_SCREENSHOT_LOCALE ?? 'en'
const locale = /^pt(-|$)/i.test(rawLocale) ? 'pt-BR' : 'en'
const shots = join(root, 'docs', 'screenshots', locale)
const mockup = join(root, 'docs', 'Mockup.png')
const width = 1672
const height = 720

const backgroundSource = existsSync(mockup)
  ? await sharp(mockup)
      .resize(1672, 941)
      .extract({ left: 0, top: 0, width, height })
      .blur(26)
      .modulate({ brightness: 0.55, saturation: 0.85 })
      .png()
      .toBuffer()
  : await sharp({
      create: { width, height, channels: 4, background: '#071018' }
    })
      .png()
      .toBuffer()

const overlay = Buffer.from(
  `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="top" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#03070c" stop-opacity="0.55"/>
        <stop offset="0.45" stop-color="#03070c" stop-opacity="0.18"/>
        <stop offset="1" stop-color="#03070c" stop-opacity="0.72"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.5" cy="0.18" r="0.55">
        <stop offset="0" stop-color="#2dd4bf" stop-opacity="0.10"/>
        <stop offset="1" stop-color="#2dd4bf" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#glow)"/>
    <rect width="${width}" height="${height}" fill="url(#top)"/>
  </svg>`
)

const layers = []
const dockPath = join(shots, 'dock-active.png')
if (existsSync(dockPath)) {
  const dockMeta = await sharp(dockPath).metadata()
  const dockWidth = dockMeta.width ?? 480
  layers.push({ input: dockPath, left: Math.round((width - dockWidth) / 2), top: 74 })
}

const cameraFiles = ['camera-entrada.png', 'camera-jardim.png', 'camera-sala.png']
const cameraWidth = 502
const cameraHeight = Math.round((416 / 540) * cameraWidth)
const positions = [51, 585, 1119]

for (const [index, file] of cameraFiles.entries()) {
  const path = join(shots, file)
  if (!existsSync(path)) continue
  const resized = await sharp(path).resize(cameraWidth, cameraHeight).png().toBuffer()
  layers.push({ input: resized, left: positions[index], top: 186 })
}

mkdirSync(shots, { recursive: true })

await sharp(backgroundSource)
  .composite([{ input: overlay }, ...layers])
  .png()
  .toFile(join(shots, 'hero.png'))

console.log(`Hero composta em docs/screenshots/${locale}/hero.png`)
