import { createHash } from 'node:crypto'
import { chmodSync, createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { spawn } from 'node:child_process'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app, shell } from 'electron'
import { UPDATE_API_URL, UPDATE_CHECK_INTERVAL_MS, UPDATE_PHASE } from '@shared/constants'
import type { UpdateStatus } from '@shared/types'
import {
  compareVersions,
  isAllowedDownloadUrl,
  parseChecksums,
  parseReleasePayload,
  UnsupportedPlatformError,
  type ParsedRelease,
  type UpdateAsset
} from './updateAssets'
import { readBodyLimited } from './http'

const MAX_API_RESPONSE_BYTES = 1024 * 1024
const MAX_CHECKSUM_BYTES = 256 * 1024
const MAX_INSTALLER_BYTES = 300 * 1024 * 1024
const CHECK_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const DOWNLOAD_DIR = 'dockiot-updates'

interface UpdateServiceOptions {
  currentVersion: string
  onStatus: (status: UpdateStatus) => void
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
  apiUrl?: string
}

export class UpdateService {
  private status: UpdateStatus
  private latest: ParsedRelease | null = null
  private downloadedPath: string | null = null
  private checking = false
  private downloading = false
  private started = false
  private initialTimer: NodeJS.Timeout | null = null
  private intervalTimer: NodeJS.Timeout | null = null
  private lastProgressAt = 0

  constructor(private readonly options: UpdateServiceOptions) {
    this.status = {
      phase: UPDATE_PHASE.IDLE,
      currentVersion: options.currentVersion,
      latestVersion: null,
      releaseName: null,
      releaseNotes: null,
      releaseUrl: null,
      publishedAt: null,
      assetName: null,
      assetSize: null,
      downloadProgress: null,
      error: null,
      checkedAt: null
    }
  }

  start(): void {
    if (this.started) return
    // Em desenvolvimento não consulta o GitHub sozinho; o botão "Verificar"
    // continua disponível e testes podem usar DOCKIOT_UPDATE_API_URL.
    if (!app.isPackaged && !process.env.DOCKIOT_UPDATE_API_URL) return
    this.started = true
    this.initialTimer = setTimeout(() => {
      void this.check()
    }, 2500)
    this.initialTimer.unref?.()
    this.intervalTimer = setInterval(() => {
      void this.check()
    }, UPDATE_CHECK_INTERVAL_MS)
    this.intervalTimer.unref?.()
  }

  stop(): void {
    if (this.initialTimer) clearTimeout(this.initialTimer)
    if (this.intervalTimer) clearInterval(this.intervalTimer)
    this.initialTimer = null
    this.intervalTimer = null
    this.started = false
  }

  getStatus(): UpdateStatus {
    return { ...this.status }
  }

  async check(): Promise<UpdateStatus> {
    if (this.checking || this.downloading) return this.getStatus()
    this.checking = true
    this.setStatus({ phase: UPDATE_PHASE.CHECKING, error: null })

    try {
      const response = await fetch(this.options.apiUrl ?? UPDATE_API_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `DockIoT/${this.options.currentVersion}`
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
      })
      if (response.status >= 300 && response.status < 400) {
        throw new Error('O GitHub redirecionou a verificação de atualização')
      }
      if (!response.ok) throw new Error(`O GitHub respondeu ${response.status}`)

      const body = await readBodyLimited(
        response,
        MAX_API_RESPONSE_BYTES,
        'Resposta de atualização acima do limite'
      )
      const payload = JSON.parse(body.toString('utf8')) as Record<string, unknown>
      const release = parseReleasePayload(payload, process.platform, process.arch, {
        preferAppImage: Boolean(process.env.APPIMAGE)
      })

      this.latest = release
      this.downloadedPath = null
      const available = compareVersions(release.version, this.options.currentVersion) > 0
      this.setStatus({
        phase: available ? UPDATE_PHASE.AVAILABLE : UPDATE_PHASE.UP_TO_DATE,
        latestVersion: release.version,
        releaseName: release.name,
        releaseNotes: release.notes,
        releaseUrl: release.url,
        publishedAt: release.publishedAt,
        assetName: release.asset.name,
        assetSize: release.asset.size,
        downloadProgress: null,
        checkedAt: new Date().toISOString(),
        error: null
      })
    } catch (error) {
      const message = describeUpdateError(error)
      this.options.onLog?.('warn', `[update] ${message}`)
      if (error instanceof UnsupportedPlatformError) {
        this.setStatus({ phase: UPDATE_PHASE.UNSUPPORTED, error: message })
      } else if (
        this.latest &&
        compareVersions(this.latest.version, this.options.currentVersion) > 0
      ) {
        this.setStatus({ phase: UPDATE_PHASE.AVAILABLE, error: message })
      } else {
        this.setStatus({ phase: UPDATE_PHASE.ERROR, error: message })
      }
    } finally {
      this.checking = false
    }

    return this.getStatus()
  }

  async install(): Promise<UpdateStatus> {
    if (this.downloading) return this.getStatus()

    if (this.status.phase === UPDATE_PHASE.READY && this.downloadedPath) {
      const file = this.downloadedPath
      try {
        await openInstaller(file)
        return this.getStatus()
      } catch (error) {
        await rm(file, { force: true }).catch(() => undefined)
        this.downloadedPath = null
        this.setStatus({ phase: UPDATE_PHASE.ERROR, error: describeUpdateError(error) })
        return this.getStatus()
      }
    }

    if (!this.latest || this.status.phase !== UPDATE_PHASE.AVAILABLE) {
      const checked = await this.check()
      if (checked.phase !== UPDATE_PHASE.AVAILABLE) return checked
    }
    if (!this.latest) {
      this.setStatus({ phase: UPDATE_PHASE.ERROR, error: 'Nenhuma atualização disponível' })
      return this.getStatus()
    }

    this.downloading = true
    this.lastProgressAt = 0
    this.setStatus({
      phase: UPDATE_PHASE.DOWNLOADING,
      downloadProgress: 0,
      error: null
    })

    try {
      const release = this.latest
      const file = await this.downloadAsset(release.asset, release)
      this.downloadedPath = file
      this.setStatus({
        phase: UPDATE_PHASE.READY,
        downloadProgress: 1,
        error: null
      })
      this.options.onLog?.('info', `[update] instalador baixado em ${file}`)
      try {
        await openInstaller(file)
      } catch (error) {
        await rm(file, { force: true }).catch(() => undefined)
        this.downloadedPath = null
        throw error
      }
    } catch (error) {
      this.downloadedPath = null
      this.setStatus({ phase: UPDATE_PHASE.ERROR, error: describeUpdateError(error) })
    } finally {
      this.downloading = false
    }

    return this.getStatus()
  }

  private async downloadAsset(asset: UpdateAsset, release: ParsedRelease): Promise<string> {
    if (!isAllowedDownloadUrl(asset.url)) {
      throw new Error('O instalador aponta para um host não permitido')
    }

    const response = await fetch(asset.url, {
      headers: { 'User-Agent': `DockIoT/${this.options.currentVersion}` },
      redirect: 'follow',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    })
    if (!response.ok || !response.body) {
      throw new Error(`Falha ao baixar o instalador (${response.status})`)
    }
    if (!isAllowedDownloadUrl(response.url)) {
      throw new Error('O download foi redirecionado para um host não permitido')
    }

    const declared = Number(response.headers.get('content-length') ?? asset.size ?? 0)
    if (declared > MAX_INSTALLER_BYTES) {
      throw new Error('O instalador excede o limite de tamanho')
    }

    const directory = join(app.getPath('temp'), DOWNLOAD_DIR)
    await mkdir(directory, { recursive: true })
    const fileName = sanitizeFileName(asset.name)
    const file = join(directory, fileName)
    await rm(file, { force: true })

    const hash = createHash('sha256')
    let received = 0
    const transform = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        received += chunk.byteLength
        if (received > MAX_INSTALLER_BYTES) {
          callback(new Error('O instalador excede o limite de tamanho'))
          return
        }
        hash.update(chunk)
        const now = Date.now()
        if (now - this.lastProgressAt >= 250 || received === declared) {
          this.lastProgressAt = now
          this.setStatus({
            downloadProgress: declared > 0 ? Math.min(0.99, received / declared) : null
          })
        }
        callback(null, chunk)
      }
    })

    try {
      await pipeline(
        Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
        transform,
        createWriteStream(file, { mode: 0o600 })
      )
      await this.verifyChecksum(release, file, hash.digest('hex'))
      return file
    } catch (error) {
      // Download interrompido, acima do limite ou checksum divergente: não deixa
      // arquivo parcial no temp para não ser confundido com instalador válido.
      await rm(file, { force: true }).catch(() => undefined)
      throw error
    }
  }

  private async verifyChecksum(
    release: ParsedRelease,
    file: string,
    actualHash: string
  ): Promise<void> {
    if (!release.checksums) {
      throw new Error('A release não publicou SHA256SUMS.txt; instalação bloqueada')
    }

    const response = await fetch(release.checksums.url, {
      headers: { 'User-Agent': `DockIoT/${this.options.currentVersion}` },
      redirect: 'follow',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    })
    if (!response.ok) {
      throw new Error('Não foi possível baixar o checksum do instalador')
    }
    if (!isAllowedDownloadUrl(response.url)) {
      throw new Error('O checksum aponta para um host não permitido')
    }
    const body = await readBodyLimited(response, MAX_CHECKSUM_BYTES, 'Checksum acima do limite')
    const expected = parseChecksums(body.toString('utf8')).get(basename(file))
    if (!expected) {
      throw new Error('O checksum do instalador não foi publicado')
    }
    if (expected !== actualHash) {
      await rm(file, { force: true })
      throw new Error('O checksum do instalador não confere; download descartado')
    }
  }

  private setStatus(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch }
    this.options.onStatus(this.getStatus())
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = basename(name)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 160)
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'dockiot-update'
  return cleaned
}

function describeUpdateError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || /aborted|timed out/i.test(error.message)) {
      return 'Tempo esgotado ao verificar/baixar a atualização'
    }
    return error.message
  }
  return 'Falha ao verificar/baixar a atualização'
}

async function openInstaller(file: string): Promise<void> {
  if (process.platform === 'linux' && file.toLowerCase().endsWith('.appimage')) {
    chmodSync(file, 0o755)
    await new Promise<void>((resolve, reject) => {
      const child = spawn(file, [], { detached: true, stdio: 'ignore' })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
    return
  }

  const error = await shell.openPath(file)
  if (error) throw new Error(error)
}
