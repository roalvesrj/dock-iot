import { UPDATE_RELEASES_URL } from '@shared/constants'

/**
 * Erro de domínio: a release existe, mas não publicou instalador compatível
 * com o SO/arquitetura atual. Permite que a UI mostre "indisponível" em vez de
 * um erro genérico de rede.
 */
export class UnsupportedPlatformError extends Error {
  constructor(message = 'Não há instalador compatível com este sistema') {
    super(message)
    this.name = 'UnsupportedPlatformError'
  }
}

export interface UpdateAsset {
  name: string
  size: number
  url: string
}

export interface ParsedRelease {
  version: string
  name: string
  notes: string
  url: string
  publishedAt: string | null
  asset: UpdateAsset
  checksums: UpdateAsset | null
}

interface GitHubAsset {
  name?: unknown
  size?: unknown
  browser_download_url?: unknown
}

export interface GitHubReleasePayload {
  tag_name?: unknown
  name?: unknown
  body?: unknown
  html_url?: unknown
  published_at?: unknown
  draft?: unknown
  prerelease?: unknown
  assets?: unknown
}

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

const ARCH_ALIASES: Record<string, string[]> = {
  x64: ['x64', 'x86_64', 'amd64'],
  arm64: ['arm64', 'aarch64'],
  ia32: ['ia32', 'x86', 'i386', 'i686'],
  arm: ['armv7l', 'armv7', 'arm']
}

function normalizedArch(arch: string): string {
  return arch.toLowerCase()
}

function versionParts(value: string): { core: number[]; pre: string[] } {
  const normalized = value.trim().replace(/^v/i, '')
  const [corePart, prePart = ''] = normalized.split('-', 2)
  return {
    core: corePart.split('.').map((part) => Number.parseInt(part, 10) || 0),
    pre: prePart.split('.').filter(Boolean)
  }
}

export function normalizeVersion(value: string): string {
  return value.trim().replace(/^v/i, '')
}

const APPIMAGE_PATTERN = /\.appimage$/i

/**
 * O AppImage pode se substituir no lugar: baixamos, trocamos o arquivo em uso
 * (rename atômico) e relançamos. Fora do AppImage (deb/dev) o instalador é só
 * aberto pelo sistema.
 */
export function canSelfUpdateAppImage(
  platform: NodeJS.Platform,
  appImagePath: string | undefined,
  assetName: string
): boolean {
  return (
    platform === 'linux' &&
    typeof appImagePath === 'string' &&
    appImagePath.trim().length > 0 &&
    APPIMAGE_PATTERN.test(assetName)
  )
}

export function compareVersions(a: string, b: string): number {
  const left = versionParts(a)
  const right = versionParts(b)
  const length = Math.max(left.core.length, right.core.length)

  for (let index = 0; index < length; index += 1) {
    const difference = (left.core[index] ?? 0) - (right.core[index] ?? 0)
    if (difference !== 0) return difference > 0 ? 1 : -1
  }

  if (!left.pre.length && right.pre.length) return 1
  if (left.pre.length && !right.pre.length) return -1
  for (let index = 0; index < Math.max(left.pre.length, right.pre.length); index += 1) {
    const l = left.pre[index]
    const r = right.pre[index]
    if (l === undefined) return -1
    if (r === undefined) return 1
    const lNumber = /^\d+$/.test(l) ? Number(l) : null
    const rNumber = /^\d+$/.test(r) ? Number(r) : null
    if (lNumber !== null && rNumber !== null && lNumber !== rNumber) {
      return lNumber > rNumber ? 1 : -1
    }
    if (l !== r) return l > r ? 1 : -1
  }
  return 0
}

export function isAllowedDownloadUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.has(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

export function isAllowedReleaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'github.com'
  } catch {
    return false
  }
}

function assetMatchesArch(name: string, arch: string): boolean {
  const lower = name.toLowerCase()
  const normalized = normalizedArch(arch)
  if (normalized === 'arm') {
    return lower.includes('arm') && !lower.includes('arm64') && !lower.includes('aarch64')
  }
  if (normalized === 'ia32') {
    return (
      lower.includes('ia32') ||
      lower.includes('i386') ||
      lower.includes('i686') ||
      (lower.includes('x86') && !lower.includes('x86_64'))
    )
  }
  const aliases = ARCH_ALIASES[normalized] ?? [normalized]
  return aliases.some((alias) => lower.includes(alias))
}

function extensionScore(name: string, platform: NodeJS.Platform, preferAppImage: boolean): number {
  const lower = name.toLowerCase()
  if (lower.includes('sha256') || lower.endsWith('.blockmap')) return -1

  if (platform === 'win32') {
    if (lower.endsWith('.exe')) return 30
    if (lower.endsWith('.msi')) return 20
    return -1
  }
  if (platform === 'linux') {
    if (lower.endsWith('.appimage')) return preferAppImage ? 30 : 20
    if (lower.endsWith('.deb')) return preferAppImage ? 20 : 30
    return -1
  }
  if (platform === 'darwin') {
    if (lower.endsWith('.dmg')) return 30
    if (lower.endsWith('.zip')) return 20
    return -1
  }
  return -1
}

export function selectUpdateAsset(
  platform: NodeJS.Platform,
  arch: string,
  assets: UpdateAsset[],
  options: { preferAppImage?: boolean } = {}
): UpdateAsset | null {
  const scored = assets
    .map((asset) => {
      const base = extensionScore(asset.name, platform, options.preferAppImage ?? false)
      if (base < 0) return null
      return {
        asset,
        score: base + (assetMatchesArch(asset.name, arch) ? 5 : 0)
      }
    })
    .filter((item): item is { asset: UpdateAsset; score: number } => item !== null)
    .sort((a, b) => b.score - a.score)

  return scored[0]?.asset ?? null
}

function toAsset(value: GitHubAsset): UpdateAsset | null {
  if (
    typeof value.name !== 'string' ||
    typeof value.size !== 'number' ||
    typeof value.browser_download_url !== 'string'
  ) {
    return null
  }
  if (!isAllowedDownloadUrl(value.browser_download_url)) return null
  return {
    name: value.name,
    size: value.size,
    url: value.browser_download_url
  }
}

export function parseReleasePayload(
  payload: GitHubReleasePayload,
  platform: NodeJS.Platform,
  arch: string,
  options: { preferAppImage?: boolean } = {}
): ParsedRelease {
  if (!payload || typeof payload !== 'object') throw new Error('Resposta de atualização inválida')
  if (payload.draft === true || payload.prerelease === true) {
    throw new Error('A release mais recente ainda não está publicada')
  }
  const version = typeof payload.tag_name === 'string' ? normalizeVersion(payload.tag_name) : ''
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('A release não informou uma versão semântica válida')
  }
  const assets = Array.isArray(payload.assets)
    ? payload.assets
        .map((asset) => toAsset(asset as GitHubAsset))
        .filter((asset): asset is UpdateAsset => asset !== null)
    : []
  if (!assets.length) throw new Error('A release não possui instaladores disponíveis')

  const asset = selectUpdateAsset(platform, arch, assets, options)
  if (!asset) {
    throw new UnsupportedPlatformError()
  }
  const checksums = assets.find((item) => item.name.toLowerCase() === 'sha256sums.txt') ?? null
  const url =
    typeof payload.html_url === 'string' && isAllowedReleaseUrl(payload.html_url)
      ? payload.html_url
      : UPDATE_RELEASES_URL

  return {
    version,
    name: typeof payload.name === 'string' ? payload.name : `v${version}`,
    notes:
      typeof payload.body === 'string' && payload.body.trim()
        ? payload.body.slice(0, 50_000)
        : 'Sem notas de versão para esta release.',
    url,
    publishedAt: typeof payload.published_at === 'string' ? payload.published_at : null,
    asset,
    checksums
  }
}

export function parseChecksums(text: string): Map<string, string> {
  const result = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i)
    if (!match) continue
    result.set(match[2]!.trim(), match[1]!.toLowerCase())
  }
  return result
}
