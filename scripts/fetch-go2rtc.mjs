import { chmodSync, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import AdmZip from 'adm-zip'

const platform = process.platform
const arch = process.arch

function assetName() {
  if (platform === 'win32') {
    if (arch === 'x64') return 'go2rtc_win64.zip'
    if (arch === 'arm64') return 'go2rtc_win_arm64.zip'
    if (arch === 'ia32') return 'go2rtc_win32.zip'
  }
  if (platform === 'darwin') {
    if (arch === 'arm64') return 'go2rtc_mac_arm64.zip'
    if (arch === 'x64') return 'go2rtc_mac_amd64.zip'
  }
  if (platform === 'linux') {
    if (arch === 'x64') return 'go2rtc_linux_amd64'
    if (arch === 'arm64') return 'go2rtc_linux_arm64'
    if (arch === 'ia32') return 'go2rtc_linux_i386'
    if (arch === 'arm') return 'go2rtc_linux_arm'
  }
  return null
}

const asset = assetName()
if (!asset) {
  console.error(`Sem binário do go2rtc para ${platform}/${arch}`)
  process.exit(1)
}

const targetDir = join(process.cwd(), 'resources', 'bin')
const binaryName = platform === 'win32' ? 'go2rtc.exe' : 'go2rtc'
const target = join(targetDir, binaryName)
mkdirSync(targetDir, { recursive: true })

if (existsSync(target)) {
  console.log(`go2rtc já existe em ${target}`)
  process.exit(0)
}

const url = `https://github.com/AlexxIT/go2rtc/releases/latest/download/${asset}`
console.log(`Baixando ${url}`)

const response = await fetch(url, { redirect: 'follow' })
if (!response.ok || !response.body) {
  console.error(`Download falhou: HTTP ${response.status}`)
  process.exit(1)
}

const tempDownload = join(targetDir, `${asset}.download`)
await pipeline(Readable.fromWeb(response.body), createWriteStream(tempDownload))

if (asset.endsWith('.zip')) {
  const zip = new AdmZip(tempDownload)
  const entry = zip.getEntries().find((item) => !item.isDirectory && /go2rtc(\.exe)?$/i.test(item.entryName))
  if (!entry) {
    console.error('Binário não encontrado no zip')
    process.exit(1)
  }
  writeFileSync(target, entry.getData())
  rmSync(tempDownload, { force: true })
} else {
  renameSync(tempDownload, target)
}

if (platform !== 'win32') chmodSync(target, 0o755)
console.log(`go2rtc instalado em ${target}`)
