/**
 * Smoke test do app empacotado (Windows ou Linux).
 *
 * Windows: npm run dist:win && npm run verify:packaged
 * Linux:   npm run dist:linux:wsl && DOCKIOT_EXECUTABLE=... npm run verify:packaged
 *
 * O caminho do executável pode ser definido em DOCKIOT_EXECUTABLE.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const root = process.cwd()
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const defaultExecutable =
  process.platform === 'win32'
    ? join(root, 'release', 'win-unpacked', 'DockIoT.exe')
    : join(root, 'release', 'linux-unpacked', 'dockiot')
const configuredExecutable = process.env.DOCKIOT_EXECUTABLE
const executablePath = configuredExecutable
  ? isAbsolute(configuredExecutable)
    ? configuredExecutable
    : resolve(root, configuredExecutable)
  : defaultExecutable
const workDir = join(root, '.tmp', 'packaged-smoke')
const profile = join(workDir, 'profile')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

if (!existsSync(executablePath)) {
  console.error(`Executável empacotado não encontrado: ${executablePath}`)
  process.exit(1)
}

rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const app = await electron.launch({
  executablePath,
  args: [],
  env: { ...process.env, DOCKIOT_USER_DATA: profile }
})

try {
  const packaged = await app.evaluate(({ app }) => app.isPackaged)
  assert(packaged, 'App empacotado não reportou isPackaged=true')

  let dock = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const role = await page.evaluate(async () => (await window.dockiot.bootstrap()).role)
        if (role === 'dock') dock = page
      } catch {
        // carregando
      }
    }
    if (dock) break
    await sleep(250)
  }
  assert(dock, 'Dock do app empacotado não abriu')

  const actualVersion = await dock.evaluate(async () => (await window.dockiot.bootstrap()).version)
  assert(actualVersion === version, `Versão inesperada: ${actualVersion} (esperada ${version})`)

  const tuya = await dock.evaluate(async () => {
    const status = await window.dockiot.tuya.status()
    return { state: status.state, sync: typeof window.dockiot.tuya.sync }
  })
  assert(tuya.sync === 'function', 'API Tuya ausente no pacote')
  assert(
    tuya.state === 'disabled' || tuya.state === 'authenticated',
    `Estado Tuya inesperado no pacote: ${tuya.state}`
  )

  const alerts = await dock.evaluate(
    async () => (await window.dockiot.settings.get()).categoryAlerts
  )
  assert(
    alerts?.camera && alerts?.sensor && alerts?.lighting && alerts?.climate && alerts?.network,
    'Configuração de alertas por categoria ausente no pacote'
  )

  await dock.evaluate(async () => {
    const device = await window.dockiot.devices.create({
      name: 'Pacote Smoke',
      category: 'camera',
      sourceType: 'demo',
      metadata: { demoVariant: 'entrada' }
    })
    await window.dockiot.devices.open(device.id)
  })

  let device = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const data = await page.evaluate(async () => {
          const boot = await window.dockiot.bootstrap()
          return { role: boot.role, name: boot.device?.name ?? null }
        })
        if (data.role === 'device' && data.name === 'Pacote Smoke') device = page
      } catch {
        // carregando
      }
    }
    if (device) break
    await sleep(250)
  }
  assert(device, 'Janela de câmera do app empacotado não abriu')
  await sleep(1400)

  const triggered = await dock.evaluate(() => window.dockiot.events.test())
  assert(triggered, 'Alerta de evento não disparou no app empacotado')
  await device.locator('.motion-frame.is-active').waitFor({ timeout: 4000 })
  await device.locator('.motion-pill').waitFor({ timeout: 4000 })

  const pin = device.locator('.controls .ctl').first()
  await pin.click()
  await sleep(450)
  await device.mouse.move(270, 300)
  await sleep(350)

  const pinned = await device.evaluate(() => {
    const chrome = document.querySelector('.chrome')
    const controls = document.querySelector('.controls')
    const feedBar = document.querySelector('.feed-bar')
    const feedMeta = document.querySelector('.feed-meta')
    const actions = document.querySelector('.feed-actions')
    const name = document.querySelector('.name')
    const location = document.querySelector('.location')
    const image = document.querySelector('.demo-image')
    return {
      chromeOpacity: chrome ? getComputedStyle(chrome).opacity : null,
      controlsOpacity: controls ? getComputedStyle(controls).opacity : null,
      feedBackground: feedBar ? getComputedStyle(feedBar).backgroundImage : null,
      feedMetaBackground: feedMeta ? getComputedStyle(feedMeta).backgroundColor : null,
      actionsOpacity: actions ? getComputedStyle(actions).opacity : null,
      nameBackground: name ? getComputedStyle(name).backgroundColor : null,
      locationBackground: location ? getComputedStyle(location).backgroundColor : null,
      objectFit: image ? getComputedStyle(image).objectFit : null
    }
  })

  assert(pinned.chromeOpacity === '1', `Chrome deveria ficar visível: ${pinned.chromeOpacity}`)
  assert(
    pinned.controlsOpacity === '0',
    `Controles deveriam ficar ocultos sem hover: ${pinned.controlsOpacity}`
  )
  assert(pinned.feedBackground === 'none', `Barra inferior com fundo: ${pinned.feedBackground}`)
  assert(
    pinned.feedMetaBackground !== 'rgba(0, 0, 0, 0)',
    `Status sem fundo translúcido: ${pinned.feedMetaBackground}`
  )
  assert(
    pinned.nameBackground !== 'rgba(0, 0, 0, 0)' &&
      pinned.locationBackground !== 'rgba(0, 0, 0, 0)',
    'Nome/local sem fundo translúcido'
  )
  assert(pinned.actionsOpacity === '0', `Ações visíveis no pinado: ${pinned.actionsOpacity}`)
  assert(pinned.objectFit === 'contain', `Imagem não mantém o enquadramento: ${pinned.objectFit}`)

  await device.mouse.move(270, 12)
  await sleep(300)
  await pin.click()
  await sleep(300)

  await dock.evaluate(() => window.dockiot.settings.update({ cameraWindowSize: 'small' }))
  await sleep(900)
  const smallSize = await device.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  assert(
    smallSize.width === 360 && smallSize.height === 280,
    `Tamanho pequeno não aplicado no pacote: ${smallSize.width}×${smallSize.height}`
  )

  await dock.evaluate(() => window.dockiot.settings.update({ cameraWindowSize: 'large' }))
  await sleep(900)
  const largeSize = await device.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  assert(
    largeSize.width === 540 && largeSize.height === 416,
    `Tamanho grande não restaurado no pacote: ${largeSize.width}×${largeSize.height}`
  )

  console.log(
    `OK: app empacotado ${version} abriu, criou janela, disparou evento e validou pinado + tamanhos.`
  )
} finally {
  await app.close().catch(() => undefined)
}
