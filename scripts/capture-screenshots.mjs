import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const rawLocale = process.env.DOCKIOT_SCREENSHOT_LOCALE ?? process.env.DOCKIOT_LOCALE ?? 'en'
const locale = /^pt(-|$)/i.test(rawLocale) ? 'pt-BR' : 'en'
const outDir = join(process.cwd(), 'docs', 'screenshots', locale)
const profile = join(process.cwd(), '.tmp', `screenshot-profile-${locale}`)

rmSync(profile, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
mkdirSync(profile, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: process.cwd(),
  env: {
    ...process.env,
    DOCKIOT_USER_DATA: profile,
    DOCKIOT_LOCALE: locale
  }
})

const consoleErrors = []
app.on('window', (page) => {
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))
})

async function waitForFonts(page) {
  await page.evaluate(() => document.fonts.ready)
}

async function findPage(role) {
  for (const page of app.windows()) {
    try {
      const actual = await page.evaluate(async () => (await window.dockiot.bootstrap()).role)
      if (actual === role) return page
    } catch {
      // página ainda carregando
    }
  }
  return null
}

async function findDeviceCategory(category) {
  for (const page of app.windows()) {
    try {
      const data = await page.evaluate(async () => {
        const bootstrap = await window.dockiot.bootstrap()
        return {
          role: bootstrap.role,
          category: bootstrap.device?.category ?? null,
          name: bootstrap.device?.name ?? null
        }
      })
      if (data.role === 'device' && data.category === category) return { page, name: data.name }
    } catch {
      // ignora
    }
  }
  return null
}

async function waitForRole(role, timeout = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const page = await findPage(role)
    if (page) return page
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Janela com papel ${role} não encontrada`)
}

const dock = await waitForRole('dock')
await dock.waitForLoadState('domcontentloaded')
await dock.waitForTimeout(1500)
await waitForFonts(dock)
await dock.screenshot({ path: join(outDir, 'dock.png'), omitBackground: true })

await dock.locator('.cat').first().click()
await dock.waitForTimeout(2600)

const devicePages = []
for (const page of app.windows()) {
  try {
    const data = await page.evaluate(async () => {
      const bootstrap = await window.dockiot.bootstrap()
      return { role: bootstrap.role, name: bootstrap.device?.name ?? null }
    })
    if (data.role === 'device' && data.name) devicePages.push({ page, name: data.name })
  } catch {
    // ignora
  }
}

for (const { page, name } of devicePages) {
  await page.waitForTimeout(1200)
  await waitForFonts(page)
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
  await page.screenshot({ path: join(outDir, `camera-${slug}.png`), omitBackground: true })
}

const entrada = devicePages.find((item) => item.name === 'Entrada')
if (entrada) {
  const pin = entrada.page.locator('.controls .ctl').first()
  await pin.click()
  await entrada.page.waitForTimeout(450)
  await entrada.page.mouse.move(470, 18)
  await entrada.page.waitForTimeout(300)
  await entrada.page.screenshot({
    path: join(outDir, 'camera-pinned.png'),
    omitBackground: true
  })
  await pin.click()
  await entrada.page.waitForTimeout(300)

  await dock.evaluate(() => window.dockiot.settings.update({ cameraWindowSize: 'small' }))
  await entrada.page.waitForTimeout(900)
  await entrada.page.mouse.move(180, 12)
  await entrada.page.waitForTimeout(200)
  await pin.click()
  await entrada.page.waitForTimeout(500)
  await entrada.page.mouse.move(180, 110)
  await entrada.page.waitForTimeout(300)
  await entrada.page.screenshot({
    path: join(outDir, 'camera-pequena.png'),
    omitBackground: true
  })
  await entrada.page.mouse.move(180, 12)
  await entrada.page.waitForTimeout(200)
  await pin.click()
  await entrada.page.waitForTimeout(300)
  await dock.evaluate(() => window.dockiot.settings.update({ cameraWindowSize: 'large' }))
  await entrada.page.waitForTimeout(900)

  await dock.evaluate(() => window.dockiot.events.test())
  await dock.waitForTimeout(1650)
  await entrada.page.screenshot({
    path: join(outDir, 'camera-motion.png'),
    omitBackground: true
  })
  await dock.screenshot({ path: join(outDir, 'dock-motion.png'), omitBackground: true })
  await dock.waitForTimeout(4800)
}

await dock.screenshot({ path: join(outDir, 'dock-active.png'), omitBackground: true })

await dock.locator('.cat').nth(1).click()
await dock.waitForTimeout(1200)
const sensor = await findDeviceCategory('sensor')
if (sensor) {
  await waitForFonts(sensor.page)
  await sensor.page.screenshot({ path: join(outDir, 'device-sensor.png'), omitBackground: true })
}

await dock.locator('.trailing .icon-btn').first().click()
const settings = await waitForRole('settings')
await settings.waitForLoadState('domcontentloaded')
await settings.waitForTimeout(1200)
await waitForFonts(settings)
await settings.screenshot({ path: join(outDir, 'settings-devices.png') })

const firstRow = settings.locator('.device-row').first()
await firstRow.hover()
await firstRow.getByTitle('Mais ações').click()
await settings.waitForTimeout(350)
await settings.screenshot({ path: join(outDir, 'settings-menu.png') })
await settings.keyboard.press('Escape')
await settings.waitForTimeout(250)

await settings.getByRole('button', { name: 'Preferências' }).click()
await settings.waitForTimeout(400)
await settings.screenshot({ path: join(outDir, 'settings-preferences.png') })

const eventsSection = settings.locator('.section', { hasText: 'Eventos' }).first()
await eventsSection.scrollIntoViewIfNeeded()
await settings.waitForTimeout(350)
await settings.screenshot({ path: join(outDir, 'settings-events.png') })

await settings.locator('.page-scroll').evaluate((element) => {
  element.scrollTop = element.scrollHeight
})
await settings.waitForTimeout(450)
await settings.screenshot({ path: join(outDir, 'settings-preferences-lower.png') })

await settings.getByRole('button', { name: 'Dispositivos' }).click()
await settings.waitForTimeout(300)
await settings.getByRole('button', { name: 'Adicionar' }).click()
await settings.waitForTimeout(350)
await settings.getByText('Câmera IP', { exact: true }).click()
await settings.waitForTimeout(600)
await settings.screenshot({ path: join(outDir, 'settings-add-camera.png') })
await settings.getByRole('button', { name: 'Cancelar' }).click()
await settings.waitForTimeout(300)

await settings.getByRole('button', { name: 'Sobre' }).click()
await settings.waitForTimeout(400)
await settings.screenshot({ path: join(outDir, 'settings-about.png') })

await settings.getByRole('button', { name: 'Integrações' }).click()
await settings.waitForTimeout(500)
await settings.screenshot({ path: join(outDir, 'settings-integrations.png') })

await settings.getByRole('button', { name: 'Descoberta' }).click()
await settings.waitForTimeout(400)
await settings.screenshot({ path: join(outDir, 'settings-discovery.png') })

await settings.evaluate(async () => {
  await window.dockiot.settings.update({ theme: 'graphite' })
})
await dock.waitForTimeout(500)
await dock.screenshot({ path: join(outDir, 'dock-graphite.png'), omitBackground: true })

await settings.evaluate(async () => {
  await window.dockiot.settings.update({ theme: 'midnight' })
})

console.log('Capturas salvas em', outDir)
console.log('Janelas:', devicePages.map((item) => item.name).join(', '))
if (consoleErrors.length) {
  console.log('Erros de console:')
  for (const error of consoleErrors) console.log(' -', error)
} else {
  console.log('Nenhum erro de console capturado.')
}

await app.close()
