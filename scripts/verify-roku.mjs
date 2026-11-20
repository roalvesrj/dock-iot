/**
 * Verificação da integração Roku (ECP) com um aparelho real.
 * Uso: ROKU_HOST=192.168.0.31 npm run verify:roku
 * Requer build de produção em out/ (npm run build).
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const host = process.env.ROKU_HOST?.trim()
if (!host) {
  console.error('Defina ROKU_HOST com o IP do Roku, por exemplo: ROKU_HOST=192.168.0.31')
  process.exit(1)
}

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const root = process.cwd()
const workDir = join(root, '.tmp', 'roku-verify')
const profile = join(workDir, 'profile')
rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function findRole(app, role, deviceId = null) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const data = await page.evaluate(async () => {
          const bootstrap = await window.dockiot.bootstrap()
          return { role: bootstrap.role, deviceId: bootstrap.device?.id ?? null }
        })
        if (data.role === role && (!deviceId || data.deviceId === deviceId)) return page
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

let failed = false
try {
  const dock = await findRole(app, 'dock')
  if (!dock) throw new Error('Dock não abriu')

  const device = await dock.evaluate(async (address) => {
    const created = await window.dockiot.devices.create({
      name: 'Roku',
      category: 'media',
      sourceType: 'roku',
      host: address,
      port: 8060
    })
    await window.dockiot.devices.open(created.id)
    return created
  }, host)

  const devicePage = await findRole(app, 'device', device.id)
  if (!devicePage) throw new Error('Janela do Roku não abriu')
  await sleep(1500)

  const info = await devicePage.evaluate(async (id) => {
    const result = await window.dockiot.roku.info(id)
    return {
      name: result.name,
      model: result.model,
      software: result.softwareVersion,
      mode: result.ecpMode,
      active: result.activeApp?.name ?? null
    }
  }, device.id)
  console.log('Roku:', JSON.stringify(info))
  console.log(
    'Painel:',
    (await devicePage.locator('.media-panel').count()) === 1 ? 'ok' : 'ausente'
  )

  const apps = await devicePage.evaluate(async (id) => {
    try {
      return { ok: true, count: (await window.dockiot.roku.apps(id)).length }
    } catch (error) {
      return { ok: false, message: error?.message ?? String(error) }
    }
  }, device.id)
  console.log('Apps:', JSON.stringify(apps))

  const key = await devicePage.evaluate(async (id) => {
    try {
      await window.dockiot.devices.command(id, { type: 'roku-key', key: 'Info' })
      return { ok: true }
    } catch (error) {
      return { ok: false, message: error?.message ?? String(error) }
    }
  }, device.id)
  console.log('Keypress:', JSON.stringify(key))

  if (info.mode === 'limited') {
    console.log('Modo Limited: controle bloqueado pelo Roku. Ative Network access = Default.')
  } else if (!key.ok) {
    failed = true
    console.error('Roku em modo Default, mas o keypress falhou.')
  }

  await devicePage.evaluate(axeSource)
  const violations = await devicePage.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    })
    return result.violations
      .filter((item) => item.impact === 'serious' || item.impact === 'critical')
      .map((item) => item.id)
  })
  console.log('A11y:', violations.length ? violations.join(', ') : 'ok')
  if (violations.length) failed = true
} finally {
  await app.close()
}

if (failed) process.exitCode = 1
