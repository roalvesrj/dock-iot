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

  for (const tab of ['devices', 'discovery', 'tuya', 'preferences', 'about']) {
    await settings.evaluate(async (next) => {
      await window.dockiot.settings.navigate({ tab: next })
    }, tab)
    await sleep(500)
    failed = (await audit(settings, `settings:${tab}`)) || failed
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
