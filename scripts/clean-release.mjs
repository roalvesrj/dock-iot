import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const target = process.argv[2] ?? 'all'
const dryRun = process.argv.includes('--dry-run')
const allowed = new Set(['win', 'linux', 'all'])

if (!allowed.has(target)) {
  console.error(`Alvo inválido: ${target}. Use win, linux ou all.`)
  process.exit(1)
}

const root = process.cwd()
const release = join(root, 'release')
const linux = join(release, 'linux')

const windowsPatterns = [/^DockIoT-.*-setup\.exe$/, /^DockIoT-.*-setup\.exe\.blockmap$/]
const linuxPatterns = [/^DockIoT-.*\.(AppImage|deb)$/]
const hashPatterns = [/^SHA256SUMS-.*\.txt$/]

function clean(directory, patterns) {
  if (!existsSync(directory)) return 0
  let removed = 0
  for (const name of readdirSync(directory)) {
    if (!patterns.some((pattern) => pattern.test(name))) continue
    if (!dryRun) rmSync(join(directory, name), { force: true })
    removed += 1
  }
  return removed
}

let removed = 0
if (target === 'win' || target === 'all') {
  removed += clean(release, [...windowsPatterns, ...hashPatterns])
}
if (target === 'linux' || target === 'all') {
  removed += clean(linux, linuxPatterns)
}

console.log(
  `${dryRun ? '[dry-run] ' : ''}Release limpa (${target}): ${removed} arquivo(s) ${dryRun ? 'seriam removidos' : 'removidos'}.`
)
