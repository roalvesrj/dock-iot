/**
 * Auditoria de acessibilidade com axe-core nas janelas reais do app.
 * Requer build de produção em out/ (npm run build).
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

const root = process.cwd()
const workDir = join(root, '.tmp', 'a11y-verify')
const profile = join(workDir, 'profile')
rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function findRole(app, role) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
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

async function findDevice(app, deviceId) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const info = await page.evaluate(async () => {
          const bootstrap = await window.dockiot.bootstrap()
          return { role: bootstrap.role, deviceId: bootstrap.deviceId }
        })
        if (info.role === 'device' && info.deviceId === deviceId) return page
      } catch {
        // carregando
      }
    }
    await sleep(250)
  }
  return null
}

async function audit(page, label) {
  await page.evaluate(axeSource)
  const results = await page.evaluate(
    async (tags) => await window.axe.run(document, { runOnly: { type: 'tag', values: tags } }),
    TAGS
  )
  const relevant = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical'
  )
  if (relevant.length === 0) {
    console.log(`ok   ${label} (${results.violations.length} aviso(s) leve(s))`)
    return false
  }
  console.error(`FAIL ${label}`)
  for (const violation of relevant) {
    console.error(`  ${violation.impact} ${violation.id}: ${violation.help}`)
    for (const node of violation.nodes.slice(0, 5)) {
      console.error(`    ${node.target.join(' ')}`)
    }
  }
  return true
}

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, DOCKIOT_USER_DATA: profile }
})

let failed = false
try {
  const dock = await findRole(app, 'dock')
  if (!dock) throw new Error('Dock não abriu')
  await sleep(1500)
  failed = (await audit(dock, 'dock')) || failed

  await dock.evaluate(async () => {
    await window.dockiot.settings.open()
  })
  const settings = await findRole(app, 'settings')
  if (!settings) throw new Error('Configurações não abriram')
  await sleep(1000)

  for (const tab of ['devices', 'integrations', 'discovery', 'preferences', 'about']) {
    await settings.evaluate(async (next) => {
      await window.dockiot.settings.navigate({ tab: next })
    }, tab)
    await sleep(500)
    failed = (await audit(settings, `settings:${tab}`)) || failed
  }

  // Janelas de dispositivo que usam MediaPanel/StarlinkPanel não são abertas
  // pela navegação de configurações; cria fixtures privadas só neste perfil.
  const fixtures = await settings.evaluate(async () => {
    const media = await window.dockiot.devices.create({
      name: 'Auditoria Mídia',
      category: 'media',
      sourceType: 'samsung',
      host: '192.168.1.50',
      port: 8001,
      metadata: {
        smartTv: {
          provider: 'samsung',
          brand: 'Samsung',
          model: 'Q80',
          protocol: 'SSDP · Tizen',
          controllable: false
        }
      }
    })
    const starlink = await window.dockiot.devices.create({
      name: 'Auditoria Starlink',
      category: 'network',
      sourceType: 'starlink',
      host: '192.168.100.1',
      port: 9201
    })
    const api = await window.dockiot.devices.create({
      name: 'Auditoria API',
      category: 'network',
      sourceType: 'api',
      metadata: {
        api: {
          url: 'http://127.0.0.1:1/status',
          authType: 'none',
          fields: [
            { path: '/value', label: 'Valor', format: 'number' },
            { path: '/state', label: 'Estado', format: 'text' }
          ]
        }
      }
    })
    await window.dockiot.devices.open(media.id)
    await window.dockiot.devices.open(starlink.id)
    await window.dockiot.devices.open(api.id)
    const camera = (await window.dockiot.devices.list()).find(
      (device) => device.category === 'camera'
    )
    if (camera) await window.dockiot.devices.open(camera.id)
    return {
      media: media.id,
      starlink: starlink.id,
      api: api.id,
      camera: camera?.id ?? null
    }
  })

  for (const [label, id] of Object.entries(fixtures)) {
    if (!id) continue
    const page = await findDevice(app, id)
    if (!page) throw new Error(`Janela de dispositivo ${label} não abriu`)
    await sleep(1200)
    failed = (await audit(page, `device:${label}`)) || failed
  }
} finally {
  await app.close()
}

if (failed) {
  console.error('Acessibilidade: violações sérias encontradas.')
  process.exitCode = 1
} else {
  console.log('Acessibilidade: nenhuma violação séria ou crítica.')
}
