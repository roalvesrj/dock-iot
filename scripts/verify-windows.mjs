/**
 * Regressão de janelas e dock:
 * - dock compacto, auto-dimensionado e sem overflow
 * - alternância labels compacto/expandido
 * - maximizar -> restaurar
 * - tela cheia -> Esc -> restaurar
 * - fechar maximizado e reabrir no tamanho compacto
 *
 * Requer build de produção em out/ (npm run build).
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const root = process.cwd()
const workDir = join(root, '.tmp', 'windows-verify')
const profile = join(workDir, 'profile')
rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function findRole(app, role) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const actual = await page.evaluate(async () => (await window.dockiot.bootstrap()).role)
        if (actual === role) return page
      } catch {
        // carregando
      }
    }
    await sleep(250)
  }
  return null
}

async function findDevice(app, name) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const data = await page.evaluate(async () => {
          const bootstrap = await window.dockiot.bootstrap()
          return { role: bootstrap.role, name: bootstrap.device?.name ?? null }
        })
        if (data.role === 'device' && data.name === name) return page
      } catch {
        // carregando
      }
    }
    await sleep(250)
  }
  return null
}

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, DOCKIOT_USER_DATA: profile }
})

try {
  const dock = await findRole(app, 'dock')
  assert(dock, 'Dock não abriu')
  await sleep(1200)

  const dockState = () =>
    app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((item) =>
        item.webContents.getURL().includes('#dock')
      )
      return window ? window.getBounds() : null
    })

  const dockLayout = () =>
    dock.evaluate(() => {
      const element = document.querySelector('.dock')
      return {
        width: element?.offsetWidth ?? 0,
        height: element?.offsetHeight ?? 0,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight
      }
    })

  const expanded = await dockLayout()
  const expandedBounds = await dockState()
  assert(expanded.height <= 70, `Dock deveria ser fino; altura=${expanded.height}`)
  assert(
    expanded.scrollHeight <= expanded.clientHeight && expanded.scrollWidth <= expanded.clientWidth,
    'Dock não deveria ter overflow/rolagem'
  )
  assert(
    expandedBounds && Math.abs(expandedBounds.height - expanded.height) <= 1,
    'Janela do dock não corresponde ao conteúdo'
  )

  await dock.evaluate(() => window.dockiot.settings.open())
  const settings = await findRole(app, 'settings')
  assert(settings, 'Configurações não abriram')
  await settings.evaluate(() => window.dockiot.settings.update({ showCategoryLabels: false }))
  await sleep(700)
  const compactBounds = await dockState()
  assert(compactBounds, 'Dock não respondeu')
  assert(
    compactBounds.width < expandedBounds.width - 20,
    'Dock sem labels deveria ficar mais estreito'
  )

  await settings.evaluate(() => window.dockiot.settings.update({ showCategoryLabels: true }))
  await sleep(700)
  const restoredDock = await dockState()
  assert(
    restoredDock && Math.abs(restoredDock.width - expandedBounds.width) <= 2,
    'Dock não voltou à largura expandida'
  )

  await dock.evaluate(async () => {
    const device = await window.dockiot.devices.create({
      name: 'Window Verify',
      category: 'camera',
      sourceType: 'demo',
      metadata: { demoVariant: 'entrada' }
    })
    await window.dockiot.devices.open(device.id)
  })

  const device = await findDevice(app, 'Window Verify')
  assert(device, 'Janela de câmera não abriu')
  await sleep(1200)

  const deviceState = () =>
    app.evaluate(({ BrowserWindow, screen }) => {
      const window = BrowserWindow.getAllWindows().find((item) =>
        item.webContents.getURL().includes('#device')
      )
      if (!window) return null
      const display = screen.getDisplayMatching(window.getBounds())
      return {
        bounds: window.getBounds(),
        workArea: display.workArea,
        display: display.bounds,
        fullscreen: window.isFullScreen(),
        maximized: window.isMaximized()
      }
    })

  const normal = await deviceState()
  assert(normal, 'Janela de câmera não encontrada no main')
  assert(normal.bounds.width === 540 && normal.bounds.height === 416, 'Tamanho inicial inesperado')

  await device.getByTitle('Maximizar janela').click()
  await sleep(450)
  const maximized = await deviceState()
  assert(
    maximized.bounds.width === maximized.workArea.width &&
      maximized.bounds.height === maximized.workArea.height,
    'Maximizar não ocupou a área de trabalho'
  )

  await device.getByTitle('Restaurar janela').click()
  await sleep(450)
  const unmaximized = await deviceState()
  assert(
    unmaximized.bounds.width === normal.bounds.width &&
      unmaximized.bounds.height === normal.bounds.height,
    'Restaurar não voltou ao tamanho compacto'
  )

  await device.getByTitle('Tela cheia').click()
  await sleep(800)
  const fullscreen = await deviceState()
  assert(
    fullscreen.bounds.width >= fullscreen.display.width - 2 &&
      fullscreen.bounds.height >= fullscreen.display.height - 2,
    'Tela cheia não cobriu o monitor'
  )

  await device.keyboard.press('Escape')
  await sleep(800)
  const unfullscreen = await deviceState()
  assert(
    unfullscreen.bounds.width === normal.bounds.width &&
      unfullscreen.bounds.height === normal.bounds.height,
    'Esc não restaurou o tamanho compacto'
  )

  await device.getByTitle('Maximizar janela').click()
  await sleep(450)
  const deviceId = await device.evaluate(async () => (await window.dockiot.bootstrap()).deviceId)
  await dock.evaluate(async (id) => window.dockiot.devices.close(id), deviceId)
  await sleep(700)
  await dock.evaluate(async (id) => window.dockiot.devices.open(id), deviceId)
  await sleep(1400)

  const reopened = await deviceState()
  assert(
    reopened.bounds.width === normal.bounds.width &&
      reopened.bounds.height === normal.bounds.height,
    'Reabrir após fechar maximizado não voltou ao tamanho compacto'
  )

  await dock.locator('.cat').first().click()
  await sleep(1800)

  const allDeviceStates = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((window) => window.webContents.getURL().includes('#device'))
        .map((window) => ({
          bounds: window.getBounds(),
          max: window.isMaximized(),
          full: window.isFullScreen()
        }))
    )

  let cameraWindows = await allDeviceStates()
  assert(cameraWindows.length >= 3, 'Categoria de câmeras não abriu todas as janelas')
  assert(
    cameraWindows.every(
      (item) => item.bounds.width === 540 && item.bounds.height === 416 && !item.max && !item.full
    ),
    'Clique em Câmeras não padronizou todas as janelas em 540×416'
  )

  await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows().filter((window) =>
      window.webContents.getURL().includes('#device')
    )
    windows[0]?.setBounds({ x: 50, y: 50, width: 800, height: 500 })
  })
  await sleep(500)
  await dock.locator('.cat').first().click()
  await sleep(1500)

  cameraWindows = await allDeviceStates()
  assert(
    cameraWindows.every(
      (item) => item.bounds.width === 540 && item.bounds.height === 416 && !item.max && !item.full
    ),
    'Clique em Câmeras não normalizou uma janela redimensionada/maximizada'
  )

  const entrada = await findDevice(app, 'Entrada')
  assert(entrada, 'Câmera Entrada não encontrada para o teste de pin')
  const pin = entrada.locator('.controls .ctl').first()
  await pin.click()
  await entrada.waitForTimeout(400)
  await entrada.mouse.move(270, 300)
  await entrada.waitForTimeout(300)

  const pinnedState = await entrada.evaluate(() => {
    const windowEl = document.querySelector('.device-window')
    const chrome = document.querySelector('.chrome')
    const controls = document.querySelector('.controls')
    const feedBar = document.querySelector('.feed-bar')
    const feedMeta = document.querySelector('.feed-meta')
    const actions = document.querySelector('.feed-actions')
    const name = document.querySelector('.name')
    const location = document.querySelector('.location')
    const image = document.querySelector('.demo-image')
    return {
      pinned: windowEl?.classList.contains('is-pinned-overlay') ?? false,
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
  assert(pinnedState.pinned, 'Pin não aplicou o modo overlay')
  assert(
    pinnedState.chromeOpacity === '1',
    `Chrome deveria ficar visível: ${pinnedState.chromeOpacity}`
  )
  assert(
    pinnedState.controlsOpacity === '0',
    `Controles deveriam ficar ocultos sem hover: ${pinnedState.controlsOpacity}`
  )
  assert(
    pinnedState.feedBackground === 'none',
    `Barra inferior deveria estar sem fundo: ${pinnedState.feedBackground}`
  )
  assert(
    pinnedState.feedMetaBackground !== 'rgba(0, 0, 0, 0)',
    `Status deveria ter fundo translúcido: ${pinnedState.feedMetaBackground}`
  )
  assert(
    pinnedState.nameBackground !== 'rgba(0, 0, 0, 0)' &&
      pinnedState.locationBackground !== 'rgba(0, 0, 0, 0)',
    'Nome/local deveriam ter fundo translúcido'
  )
  assert(
    pinnedState.actionsOpacity === '0',
    `Ações deveriam estar ocultas: ${pinnedState.actionsOpacity}`
  )
  assert(
    pinnedState.objectFit === 'contain',
    `Imagem pinada deveria manter o enquadramento: ${pinnedState.objectFit}`
  )

  const pinnedBounds = await entrada.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  const pinnedAspect = pinnedBounds.width / pinnedBounds.height
  assert(
    Math.abs(pinnedAspect - 1116 / 702) < 0.04,
    `Janela pinada deveria assumir a proporção da câmera: ${pinnedBounds.width}×${pinnedBounds.height}`
  )

  await entrada.mouse.move(270, 12)
  await entrada.waitForTimeout(350)
  const hoverControlsOpacity = await entrada.evaluate(
    () => getComputedStyle(document.querySelector('.controls')).opacity
  )
  assert(
    hoverControlsOpacity === '1',
    `Controles deveriam aparecer no hover: ${hoverControlsOpacity}`
  )

  await pin.click()
  await entrada.waitForTimeout(300)

  const restoredPinnedBounds = await entrada.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  assert(
    restoredPinnedBounds.width === 540 && restoredPinnedBounds.height === 416,
    'Despinar deveria restaurar o tamanho normal'
  )

  await dock.evaluate(() => window.dockiot.settings.update({ cameraWindowSize: 'small' }))
  await sleep(900)

  let smallWindows = await allDeviceStates()
  assert(smallWindows.length >= 3, 'Janelas de câmera sumiram ao mudar o tamanho')
  assert(
    smallWindows.every(
      (item) => item.bounds.width === 360 && item.bounds.height === 280 && !item.max && !item.full
    ),
    'Tamanho pequeno não normalizou as câmeras para 360×280'
  )

  const smallEntrada = await findDevice(app, 'Entrada')
  assert(smallEntrada, 'Câmera Entrada não encontrada no tamanho pequeno')
  const smallPin = smallEntrada.locator('.controls .ctl').first()
  await smallEntrada.mouse.move(180, 12)
  await smallEntrada.waitForTimeout(200)
  await smallPin.click()
  await smallEntrada.waitForTimeout(400)
  await smallEntrada.mouse.move(180, 140)
  await smallEntrada.waitForTimeout(300)

  const smallPinned = await smallEntrada.evaluate(() => {
    const image = document.querySelector('.demo-image')
    return {
      objectFit: image ? getComputedStyle(image).objectFit : null,
      chromeOpacity: getComputedStyle(document.querySelector('.chrome')).opacity
    }
  })
  assert(
    smallPinned.objectFit === 'contain',
    `Pequeno deveria usar contain: ${smallPinned.objectFit}`
  )
  assert(smallPinned.chromeOpacity === '1', 'Chips deveriam continuar visíveis no pequeno')

  await smallEntrada.mouse.move(180, 12)
  await smallEntrada.waitForTimeout(200)
  await smallPin.click()
  await smallEntrada.waitForTimeout(300)

  await dock.evaluate(() => window.dockiot.settings.update({ cameraWindowSize: 'large' }))
  await sleep(900)
  smallWindows = await allDeviceStates()
  assert(
    smallWindows.every((item) => item.bounds.width === 540 && item.bounds.height === 416),
    'Tamanho grande não restaurou as câmeras para 540×416'
  )

  console.log(
    'OK: dock compacto, labels, maximizar/restaurar, tela cheia/Esc, reabertura, tamanho uniforme, pin overlay e tamanhos grande/pequeno.'
  )
  console.log(
    JSON.stringify(
      {
        dock: { expanded: expandedBounds, compact: compactBounds, restored: restoredDock },
        normal: normal.bounds,
        maximized: maximized.bounds,
        fullscreen: fullscreen.bounds,
        reopened: reopened.bounds
      },
      null,
      2
    )
  )
} finally {
  await app.close().catch(() => undefined)
}
