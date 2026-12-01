import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const requested = process.argv[2]
const locales = requested
  ? [requested === 'pt' || requested === 'pt-BR' ? 'pt-BR' : 'en']
  : ['en', 'pt-BR']
const root = process.cwd()

for (const locale of locales) {
  const env = { ...process.env, DOCKIOT_SCREENSHOT_LOCALE: locale }
  for (const script of ['capture-screenshots.mjs', 'compose-hero.mjs']) {
    const result = spawnSync(process.execPath, [join(root, 'scripts', script)], {
      stdio: 'inherit',
      env
    })
    if (result.status !== 0) process.exit(result.status ?? 1)
  }
}
