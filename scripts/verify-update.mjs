/**
 * Verifica o fluxo de atualização sem baixar instalador:
 * - API local simulando uma release mais nova
 * - dock destaca a atualização
 * - clique abre Configurações > Sobre com o modal e as notas
 */
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const root = process.cwd()
const workDir = join(root, '.tmp', 'update-verify')
const profile = join(workDir, 'profile')
rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

const release = {
  tag_name: 'v9.9.9',
  name: 'DockIoT 9.9.9',
  body: '## Novidades\n- Notas de teste\n- Correções importantes',
  html_url: 'https://github.com/roalvesrj/dock-iot/releases/tag/v9.9.9',
  published_at: '2026-11-30T12:00:00Z',
  draft: false,
  prerelease: false,
  assets: [
    {
      name: 'DockIoT-9.9.9-x64-setup.exe',
      size: 123456789,
      browser_download_url:
        'https://github.com/roalvesrj/dock-iot/releases/download/v9.9.9/DockIoT-9.9.9-x64-setup.exe'
    },
    {
      name: 'DockIoT-9.9.9-amd64.deb',
      size: 123456789,
      browser_download_url:
        'https://github.com/roalvesrj/dock-iot/releases/download/v9.9.9/DockIoT-9.9.9-amd64.deb'
    },
    {
      name: 'DockIoT-9.9.9-x86_64.AppImage',
      size: 123456789,
      browser_download_url:
        'https://github.com/roalvesrj/dock-iot/releases/download/v9.9.9/DockIoT-9.9.9-x86_64.AppImage'
    },
    {
      name: 'DockIoT-9.9.9-arm64.dmg',
      size: 123456789,
      browser_download_url:
        'https://github.com/roalvesrj/dock-iot/releases/download/v9.9.9/DockIoT-9.9.9-arm64.dmg'
    },
    {
      name: 'SHA256SUMS.txt',
      size: 128,
      browser_download_url:
        'https://github.com/roalvesrj/dock-iot/releases/download/v9.9.9/SHA256SUMS.txt'
    }
  ]
}

const server = createServer((request, response) => {
  if (request.url === '/releases/latest') {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(release))
    return
  }
  response.writeHead(404)
  response.end('not found')
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
const apiUrl = `http://127.0.0.1:${address.port}/releases/latest`

async function findRole(app, role, timeoutMs = 20000) {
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

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: {
    ...process.env,
    DOCKIOT_USER_DATA: profile,
    DOCKIOT_UPDATE_API_URL: apiUrl
  }
})

try {
  const dock = await findRole(app, 'dock')
  assert(dock, 'Dock não abriu')

  const status = await dock.evaluate(() => window.dockiot.updates.check())
  assert(status.phase === 'available', `Fase inesperada: ${status.phase}`)
  assert(status.latestVersion === '9.9.9', `Versão inesperada: ${status.latestVersion}`)

  await dock.locator('.update-pill').waitFor({ state: 'visible', timeout: 10000 })
  await dock.locator('.update-pill').click()

  const settings = await findRole(app, 'settings')
  assert(settings, 'Configurações não abriram')
  await settings.locator('.update-dialog').waitFor({ state: 'visible', timeout: 10000 })
  assert(
    (await settings.locator('.update-title').innerText()).includes('9.9.9'),
    'Modal não mostrou a versão mais recente'
  )
  assert(
    (await settings.locator('.release-body').innerText()).includes('Notas de teste'),
    'Modal não mostrou as notas da release'
  )
  assert(
    (await settings.locator('.update-note').innerText()).includes('9.9.9'),
    'Sobre não mostrou o informativo da versão'
  )

  await settings.evaluate(axeSource)
  const violations = await settings.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    })
    return result.violations
      .filter((item) => item.impact === 'serious' || item.impact === 'critical')
      .map((item) => `${item.id}: ${item.help}`)
  })
  assert(!violations.length, `Acessibilidade do modal: ${violations.join(' | ')}`)

  await settings.getByRole('button', { name: 'Fechar', exact: true }).first().click()
  await settings.locator('.update-dialog').waitFor({ state: 'hidden', timeout: 5000 })

  console.log('OK: dock destacou a atualização, modal abriu com notas e informativo do Sobre.')
} finally {
  await app.close()
  server.close()
}
