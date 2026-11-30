import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
const heading = `## [${pkg.version}]`
const start = changelog.indexOf(heading)

if (start < 0) {
  console.error(`Seção ${heading} não encontrada no CHANGELOG.md`)
  process.exit(1)
}

const rest = changelog.slice(start)
const next = rest.indexOf('\n## [', heading.length)
const body = (next < 0 ? rest : rest.slice(0, next)).trim()
writeFileSync(join(root, 'RELEASE_BODY.md'), `${body}\n`, 'utf8')
console.log(body)
