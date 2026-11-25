/**
 * Verificação temporária do recurso de eventos:
 * - alerta de teste marca a janela da câmera com borda animada
 * - dock pulsa na categoria
 * - estado volta ao normal após o hold
 * - preferências de som persistem
 * - opcional: assinatura Dahua real via DOCKIOT_SALA_* / DOCKIOT_CORREDOR_*
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const root = process.cwd()
const workDir = join(root, '.tmp', 'events-verify')
const profile = join(workDir, 'profile')
rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function findRole(app, role, timeoutMs = 15000) {
  const attempts = Math.ceil(timeoutMs / 250)
  for (let attempt = 0; attempt < attempts; attempt += 1) {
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

async function findDevice(app, name, timeoutMs = 15000) {
  const attempts = Math.ceil(timeoutMs / 250)
  for (let attempt = 0; attempt < attempts; attempt += 1) {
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

async function waitForStatus(dock, deviceId, predicate, timeoutMs = 25000) {
  const attempts = Math.ceil(timeoutMs / 500)
  let last = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const devices = await dock.evaluate(() => window.dockiot.devices.list())
    last = devices.find((device) => device.id === deviceId) ?? null
    if (last && predicate(last)) return last
    await sleep(500)
  }
  return last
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

  await dock.evaluate(() => {
    window.__oscillatorCount = 0
    const Context = window.AudioContext
    const original = Context.prototype.createOscillator
    Context.prototype.createOscillator = function (...args) {
      window.__oscillatorCount += 1
      return original.apply(this, args)
    }
  })

  await dock.evaluate(async () => {
    await window.dockiot.settings.update({
      categoryAlerts: {
        camera: { notify: false, sound: 'soft' },
        sensor: { notify: false, sound: 'off' },
        lighting: { notify: false, sound: 'off' },
        climate: { notify: false, sound: 'off' },
        network: { notify: false, sound: 'off' },
        media: { notify: false, sound: 'off' }
      },
      eventSoundVolume: 0.7
    })
    const device = await window.dockiot.devices.create({
      name: 'Evento Demo',
      category: 'camera',
      sourceType: 'demo',
      metadata: { demoVariant: 'entrada' }
    })
    await window.dockiot.devices.open(device.id)
  })

  const device = await findDevice(app, 'Evento Demo')
  assert(device, 'Janela da câmera de teste não abriu')
  await sleep(1400)

  assert(
    (await device.locator('.motion-frame.is-active').count()) === 0,
    'Borda não deveria estar ativa antes do evento'
  )

  const triggered = await dock.evaluate(() => window.dockiot.events.test())
  assert(triggered === true, 'events.test não disparou o alerta')

  await device.locator('.motion-frame.is-active').waitFor({ timeout: 4000 })
  await device.locator('.motion-pill').waitFor({ timeout: 4000 })
  const pill = (await device.locator('.motion-pill').innerText()).trim()
  assert(/Movimento/i.test(pill), `Pílula de evento inesperada: ${pill}`)

  const pillLayout = await device.evaluate(() => {
    const meta = document.querySelector('.feed-meta')
    const element = meta?.querySelector('.motion-pill')
    return {
      isLast: Boolean(meta && element && meta.lastElementChild === element),
      hasIcon: Boolean(element?.querySelector('svg'))
    }
  })
  assert(pillLayout.isLast, 'Pílula de movimento deveria ser o último item da barra')
  assert(pillLayout.hasIcon, 'Pílula de movimento deveria usar um ícone')

  const frameStyle = await device.evaluate(() => {
    const frame = document.querySelector('.motion-frame.is-active')
    if (!frame) return null
    const pseudo = getComputedStyle(frame, '::before')
    return {
      animationName: pseudo.animationName,
      padding: pseudo.paddingTop,
      background: pseudo.backgroundImage.slice(0, 80),
      zIndex: getComputedStyle(frame).zIndex
    }
  })

  assert(frameStyle, 'Borda animada não encontrada')
  assert(
    frameStyle.animationName.startsWith('motion-walk'),
    `Animação inesperada: ${frameStyle.animationName}`
  )
  assert(frameStyle.padding === '1.6px', `Borda deveria ser fina; padding=${frameStyle.padding}`)
  assert(
    frameStyle.zIndex === '4',
    `Borda deveria ficar acima da barra inferior; z=${frameStyle.zIndex}`
  )
  assert(
    frameStyle.background.includes('conic-gradient') || frameStyle.background.includes('conic'),
    `Borda deveria usar gradiente cônico; recebido=${frameStyle.background}`
  )

  const categoryMotion = await dock.locator('.cat.is-motion').count()
  assert(categoryMotion >= 1, 'Categoria do dock não entrou em estado de movimento')

  const oscillators = await dock.evaluate(() => window.__oscillatorCount)
  assert(oscillators > 0, 'Som de alerta não criou osciladores no dock')

  await sleep(7200)
  assert(
    (await device.locator('.motion-frame.is-active').count()) === 0,
    'Borda não voltou ao normal após o hold'
  )
  assert(
    (await dock.locator('.cat.is-motion').count()) === 0,
    'Categoria do dock continuou em movimento após o hold'
  )

  await dock.evaluate(async () => {
    const settings = await window.dockiot.settings.get()
    await window.dockiot.settings.update({
      categoryAlerts: {
        ...settings.categoryAlerts,
        camera: { ...settings.categoryAlerts.camera, sound: 'off' }
      }
    })
  })
  const beforeSilent = await dock.evaluate(() => window.__oscillatorCount)
  await dock.evaluate(() => window.dockiot.events.test())
  await sleep(700)
  const afterSilent = await dock.evaluate(() => window.__oscillatorCount)
  assert(afterSilent === beforeSilent, 'Som tocou mesmo com camera.sound=off')
  await dock.evaluate(async () => {
    const settings = await window.dockiot.settings.get()
    await window.dockiot.settings.update({
      categoryAlerts: {
        ...settings.categoryAlerts,
        camera: { ...settings.categoryAlerts.camera, sound: 'soft' }
      }
    })
  })

  const settings = await dock.evaluate(() => window.dockiot.settings.get())
  assert(
    settings.categoryAlerts.camera.sound === 'soft',
    `Som da categoria não persistiu: ${settings.categoryAlerts.camera.sound}`
  )
  assert(
    Math.abs(settings.eventSoundVolume - 0.7) < 0.001,
    `Volume não persistiu: ${settings.eventSoundVolume}`
  )

  await dock.evaluate(async () => {
    const current = await window.dockiot.settings.get()
    await window.dockiot.settings.update({
      categoryAlerts: {
        ...current.categoryAlerts,
        camera: { ...current.categoryAlerts.camera, notify: true }
      }
    })
  })
  const notifySettings = await dock.evaluate(() => window.dockiot.settings.get())
  assert(
    notifySettings.categoryAlerts.camera.notify === true,
    'Notificação por categoria não persistiu'
  )
  await dock.evaluate(async () => {
    const current = await window.dockiot.settings.get()
    await window.dockiot.settings.update({
      categoryAlerts: {
        ...current.categoryAlerts,
        camera: { ...current.categoryAlerts.camera, notify: false }
      }
    })
  })

  const fallbackId = await dock.evaluate(async () => {
    const device = await window.dockiot.devices.create({
      name: 'Fallback Vídeo',
      category: 'camera',
      sourceType: 'demo',
      metadata: { demoVariant: 'jardim' }
    })
    await window.dockiot.devices.open(device.id)
    return device.id
  })
  const fallbackWindow = await findDevice(app, 'Fallback Vídeo')
  assert(fallbackWindow, 'Janela de fallback não abriu')
  await sleep(900)

  await dock.evaluate(async (id) => {
    await window.dockiot.events.reportVideoMotion(id, true)
  }, fallbackId)
  await fallbackWindow.locator('.motion-frame.is-active').waitFor({ timeout: 4000 })
  const fallbackStatus = await waitForStatus(
    dock,
    fallbackId,
    (item) => item.status.eventsState === 'video',
    5000
  )
  assert(
    fallbackStatus?.status.eventsState === 'video',
    `Fallback de vídeo não atualizou o status: ${fallbackStatus?.status.eventsState}`
  )

  const realResults = []
  const targets = [
    {
      name: 'Sala Eventos',
      host: process.env.DOCKIOT_SALA_HOST,
      user: process.env.DOCKIOT_SALA_USER,
      pass: process.env.DOCKIOT_SALA_PASS
    },
    {
      name: 'Corredor Eventos',
      host: process.env.DOCKIOT_CORREDOR_HOST,
      user: process.env.DOCKIOT_CORREDOR_USER,
      pass: process.env.DOCKIOT_CORREDOR_PASS
    }
  ].filter((target) => target.host && target.user && target.pass)

  for (const target of targets) {
    const created = await dock.evaluate(
      async (input) => {
        const device = await window.dockiot.devices.create(input)
        return device.id
      },
      {
        name: target.name,
        category: 'camera',
        sourceType: 'rtsp',
        streamUrl: `rtsp://${target.host}:554/cam/realmonitor?channel=1&subtype=0`,
        host: target.host,
        port: 80,
        username: target.user,
        password: target.pass
      }
    )

    const status = await waitForStatus(
      dock,
      created,
      (item) => item.status.eventsState === 'subscribed' || item.status.eventsState === 'error'
    )
    assert(status, `Sem status para ${target.name}`)
    assert(
      status.status.eventsState === 'subscribed' && status.status.eventsSource === 'dahua',
      `${target.name} não assinou eventos Dahua: ${JSON.stringify(status.status)}`
    )

    realResults.push({
      name: target.name,
      state: status.status.eventsState,
      source: status.status.eventsSource
    })
    await dock.evaluate(async (id) => window.dockiot.devices.remove(id), created)
  }

  console.log('OK: borda animada, pílula, categoria, hold, som e notificação por categoria.')
  console.log(JSON.stringify({ frameStyle, realResults }, null, 2))
} finally {
  await app.close().catch(() => undefined)
}
