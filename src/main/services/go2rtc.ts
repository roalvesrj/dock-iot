import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import type { VideoEngineStatus } from '@shared/types'
import { GO2RTC_ASSET_SHA256, GO2RTC_DOWNLOAD_BASE } from '@shared/constants'
import { normalizeCameraSource } from '@shared/url'
import type { StoredDevice } from '../db/devices'
import type { SettingsRepository } from '../db/settings'
import { redactLogText } from './logger'

const MAX_GO2RTC_DOWNLOAD_BYTES = 25 * 1024 * 1024
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

export function redactSecrets(text: string): string {
  return redactLogText(text)
}

interface EngineEvents {
  onStatus: (status: VideoEngineStatus) => void
}

const MISSING_STATUS: VideoEngineStatus = {
  state: 'missing',
  path: null,
  version: null,
  apiPort: null,
  message: 'Motor de vídeo não instalado',
  downloading: false,
  downloadProgress: null
}

function executableName(): string {
  return process.platform === 'win32' ? 'go2rtc.exe' : 'go2rtc'
}

function downloadAsset(): string | null {
  const arch = process.arch
  if (process.platform === 'win32') {
    if (arch === 'x64') return 'go2rtc_win64.zip'
    if (arch === 'arm64') return 'go2rtc_win_arm64.zip'
    if (arch === 'ia32') return 'go2rtc_win32.zip'
    return null
  }
  if (process.platform === 'darwin') {
    if (arch === 'arm64') return 'go2rtc_mac_arm64.zip'
    if (arch === 'x64') return 'go2rtc_mac_amd64.zip'
    return null
  }
  if (process.platform === 'linux') {
    if (arch === 'x64') return 'go2rtc_linux_amd64'
    if (arch === 'arm64') return 'go2rtc_linux_arm64'
    if (arch === 'ia32') return 'go2rtc_linux_i386'
    if (arch === 'arm') return 'go2rtc_linux_arm'
    return null
  }
  return null
}

async function findFreePort(preferred: number, avoid: Set<number> = new Set()): Promise<number> {
  const tryPort = (port: number): Promise<boolean> =>
    new Promise((resolve) => {
      const server = createServer()
      server.unref()
      server.once('error', () => resolve(false))
      server.listen(port, '127.0.0.1', () => {
        server.close(() => resolve(true))
      })
    })

  for (let port = preferred; port < preferred + 40; port += 1) {
    if (avoid.has(port)) continue
    if (await tryPort(port)) return port
  }
  throw new Error('Não foi possível reservar uma porta local para o motor de vídeo')
}

function streamNameFor(deviceId: string): string {
  return `dockiot_${deviceId.replace(/[^a-zA-Z0-9]/g, '_')}`
}

function buildSourceUrl(device: StoredDevice): string | null {
  if (!device.streamUrl) return null

  try {
    const url = new URL(device.streamUrl)
    url.username = ''
    url.password = ''
    return url.toString()
  } catch {
    return device.streamUrl
  }
}

export class Go2rtcService {
  private status: VideoEngineStatus = { ...MISSING_STATUS }
  private process: ChildProcess | null = null
  private apiPort: number | null = null
  private webrtcPort: number | null = null
  private rtspPort: number | null = null
  private stopping = false
  private restartAttempts = 0
  private readonly logLines: string[] = []
  private readonly configuredStreams = new Set<string>()
  private startPromise: Promise<VideoEngineStatus> | null = null
  private readonly engineDir: string
  private readonly binDir: string
  private readonly logFile: string
  private manualPath: string | null

  constructor(
    private readonly userDataPath: string,
    private readonly settings: SettingsRepository,
    private readonly events: EngineEvents
  ) {
    this.engineDir = join(userDataPath, 'go2rtc')
    this.binDir = join(userDataPath, 'bin')
    this.logFile = join(userDataPath, 'logs', 'go2rtc.log')
    mkdirSync(this.engineDir, { recursive: true })
    mkdirSync(this.binDir, { recursive: true })

    this.manualPath = this.settings.get('engine.binaryPath')
    const path = this.locateBinary()
    if (path) {
      this.status = {
        ...MISSING_STATUS,
        state: 'idle',
        path,
        message: 'Motor instalado, pronto para iniciar'
      }
    }
  }

  getStatus(): VideoEngineStatus {
    return { ...this.status }
  }

  private emit(): void {
    this.events.onStatus(this.getStatus())
  }

  private setStatus(patch: Partial<VideoEngineStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit()
  }

  private locateBinary(): string | null {
    const candidates: string[] = []

    if (process.env.DOCKIOT_GO2RTC_PATH) candidates.push(process.env.DOCKIOT_GO2RTC_PATH)
    if (this.manualPath) candidates.push(this.manualPath)
    candidates.push(join(this.binDir, executableName()))
    candidates.push(join(process.resourcesPath, 'bin', executableName()))
    candidates.push(join(process.cwd(), 'resources', 'bin', executableName()))

    for (const candidate of candidates) {
      try {
        if (candidate && existsSync(candidate) && statSync(candidate).isFile()) return candidate
      } catch {
        // ignora candidatos inacessíveis
      }
    }

    return null
  }

  start(): Promise<VideoEngineStatus> {
    if (this.status.state === 'ready' && this.process) return Promise.resolve(this.getStatus())
    if (this.startPromise) return this.startPromise

    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  private async startInternal(): Promise<VideoEngineStatus> {
    const binary = this.locateBinary()
    if (!binary) {
      this.setStatus({
        ...MISSING_STATUS,
        downloading: this.status.downloading,
        downloadProgress: this.status.downloadProgress
      })
      return this.getStatus()
    }

    if (this.process) {
      this.stop()
    }

    this.stopping = false
    this.configuredStreams.clear()
    this.setStatus({
      state: 'starting',
      path: binary,
      version: this.status.version,
      message: 'Iniciando motor de vídeo'
    })

    try {
      this.apiPort = await findFreePort(19840)
      this.webrtcPort = await findFreePort(19841, new Set([this.apiPort]))
      this.rtspPort = await findFreePort(
        19842,
        new Set([this.apiPort, this.webrtcPort].filter((port): port is number => port !== null))
      )
      const configPath = this.writeConfig(this.apiPort, this.webrtcPort, this.rtspPort)

      mkdirSync(join(this.userDataPath, 'logs'), { recursive: true })
      try {
        if (existsSync(this.logFile) && statSync(this.logFile).size > 5 * 1024 * 1024) {
          rmSync(`${this.logFile}.1`, { force: true })
          renameSync(this.logFile, `${this.logFile}.1`)
        }
      } catch {
        // rotação é best effort
      }
      this.logLines.length = 0
      const logStream = createWriteStream(this.logFile, { flags: 'a', mode: 0o600 })
      let logStreamBroken = false
      logStream.on('error', () => {
        // Falha de log não pode derrubar o motor nem o app.
        logStreamBroken = true
      })
      if (!logStreamBroken) {
        logStream.write(`\n--- ${new Date().toISOString()} iniciando go2rtc ---\n`)
      }

      const child = spawn(binary, ['-config', configPath], {
        cwd: this.engineDir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      this.process = child

      let pendingLog = ''
      const appendLog = (text: string): void => {
        if (!logStreamBroken) {
          try {
            logStream.write(text)
          } catch {
            logStreamBroken = true
          }
        }
        this.logLines.push(text)
        while (this.logLines.length > 200) this.logLines.shift()
      }
      const flushLog = (force: boolean): void => {
        if (!pendingLog) return
        for (;;) {
          const cut = pendingLog.indexOf('\n')
          if (cut < 0) break
          appendLog(redactSecrets(pendingLog.slice(0, cut + 1)))
          pendingLog = pendingLog.slice(cut + 1)
        }
        if (!pendingLog) return
        // Linha sem quebra pode crescer sem limite; descarrega em blocos.
        if (pendingLog.length > 64_000) {
          appendLog(redactSecrets(pendingLog.slice(0, 64_000)))
          pendingLog = pendingLog.slice(64_000)
          return
        }
        if (force) {
          appendLog(redactSecrets(pendingLog))
          pendingLog = ''
        }
      }
      const capture = (chunk: Buffer): void => {
        // Redige por linha: credencial dividida entre chunks não escapa.
        pendingLog += chunk.toString('utf8')
        flushLog(false)
      }
      child.stdout?.on('data', capture)
      child.stderr?.on('data', capture)

      child.once('exit', (code) => {
        this.process = null
        this.configuredStreams.clear()
        this.apiPort = null
        this.rtspPort = null
        flushLog(true)
        logStream.end()
        if (logStreamBroken) logStream.destroy()
        if (this.stopping) return

        const detail = this.logLines.slice(-6).join('').trim()
        this.setStatus({
          state: 'error',
          version: null,
          apiPort: null,
          message: detail
            ? `Motor encerrado (${code}): ${detail}`
            : `Motor encerrado com código ${code}`
        })

        if (this.restartAttempts < 2) {
          this.restartAttempts += 1
          setTimeout(() => {
            void this.start()
          }, 1200)
        }
      })

      await this.waitForHealth()
      const version = await this.readVersion()
      this.restartAttempts = 0
      this.setStatus({
        state: 'ready',
        version,
        apiPort: this.apiPort,
        message: null
      })
    } catch (error) {
      this.process?.kill()
      this.process = null
      this.configuredStreams.clear()
      this.apiPort = null
      this.rtspPort = null
      this.setStatus({
        state: 'error',
        apiPort: null,
        message: error instanceof Error ? error.message : 'Falha ao iniciar o motor de vídeo'
      })
    }

    return this.getStatus()
  }

  private writeConfig(apiPort: number, webrtcPort: number, rtspPort: number): string {
    const configPath = join(this.engineDir, 'go2rtc.yaml')
    const config = [
      'log:',
      '  level: warning',
      'api:',
      `  listen: "127.0.0.1:${apiPort}"`,
      'rtsp:',
      `  listen: "127.0.0.1:${rtspPort}"`,
      'webrtc:',
      `  listen: "127.0.0.1:${webrtcPort}"`,
      '  filters:',
      '    loopback: true',
      ''
    ].join('\n')
    writeFileSync(configPath, config, { encoding: 'utf8', mode: 0o600 })
    return configPath
  }

  private async waitForHealth(): Promise<void> {
    if (!this.apiPort) throw new Error('Porta do motor indisponível')
    const deadline = Date.now() + 12_000

    while (Date.now() < deadline) {
      if (!this.process) throw new Error('O motor encerrou durante a inicialização')
      try {
        const response = await fetch(`http://127.0.0.1:${this.apiPort}/api`, {
          signal: AbortSignal.timeout(900)
        })
        if (response.ok) return
      } catch {
        // ainda iniciando
      }
      await new Promise((resolve) => setTimeout(resolve, 220))
    }

    throw new Error('O motor de vídeo não respondeu a tempo')
  }

  private async readVersion(): Promise<string | null> {
    if (!this.apiPort) return null
    try {
      const response = await fetch(`http://127.0.0.1:${this.apiPort}/api`, {
        signal: AbortSignal.timeout(1500)
      })
      if (!response.ok) return null
      const payload = (await response.json()) as { version?: string }
      return payload.version ?? null
    } catch {
      return null
    }
  }

  async ensureStream(device: StoredDevice, password: string | null): Promise<string> {
    if (this.status.state !== 'ready' || !this.apiPort) {
      await this.start()
    }
    if (this.status.state !== 'ready' || !this.apiPort) {
      throw new Error(this.status.message ?? 'Motor de vídeo indisponível')
    }

    let source = buildSourceUrl(device)
    if (!source) throw new Error('Dispositivo sem endereço de stream')

    if (device.username && password) {
      const url = new URL(source)
      url.username = device.username
      url.password = password
      source = url.toString()
    }

    const normalized = normalizeCameraSource(source)
    source = normalized.url

    const transcodeParams: string[] = []
    if (device.metadata.forceH264 === true) transcodeParams.push('video=h264')
    if (device.metadata.transcodeAudio === true) transcodeParams.push('audio=opus')
    if (transcodeParams.length) {
      source = `ffmpeg:${source}#${transcodeParams.join('#')}`
    }

    const name = streamNameFor(device.id)
    const endpoint = `http://127.0.0.1:${this.apiPort}/api/streams?src=${encodeURIComponent(source)}&name=${encodeURIComponent(name)}`

    const request = async (method: 'PUT' | 'PATCH'): Promise<Response> =>
      fetch(endpoint, { method, signal: AbortSignal.timeout(8000) })

    let response = await request(this.configuredStreams.has(name) ? 'PATCH' : 'PUT')

    if (!response.ok && this.configuredStreams.has(name)) {
      this.configuredStreams.delete(name)
      response = await request('PUT')
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(
        `O motor recusou o stream (${response.status})${text ? `: ${text.slice(0, 180)}` : ''}`
      )
    }

    this.configuredStreams.add(name)
    return name
  }

  async offer(deviceId: string, sdp: string): Promise<string> {
    if (this.status.state !== 'ready' || !this.apiPort) {
      throw new Error('Motor de vídeo indisponível')
    }

    const name = streamNameFor(deviceId)
    const response = await fetch(
      `http://127.0.0.1:${this.apiPort}/api/webrtc?src=${encodeURIComponent(name)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ type: 'offer', sdp }),
        signal: AbortSignal.timeout(20_000)
      }
    )

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(
        `WebRTC recusado (${response.status})${text ? `: ${text.slice(0, 180)}` : ''}`
      )
    }

    const payload = (await response.json()) as { sdp?: string; answer?: string }
    const answer = payload.sdp ?? payload.answer
    if (!answer) throw new Error('Resposta WebRTC inválida')
    return answer
  }

  async snapshot(deviceId: string): Promise<string | null> {
    if (this.status.state !== 'ready' || !this.apiPort) return null
    const name = streamNameFor(deviceId)

    try {
      const response = await fetch(
        `http://127.0.0.1:${this.apiPort}/api/frame.jpeg?src=${encodeURIComponent(name)}&width=960`,
        { signal: AbortSignal.timeout(12_000) }
      )
      if (!response.ok) return null
      const buffer = Buffer.from(await response.arrayBuffer())
      return `data:image/jpeg;base64,${buffer.toString('base64')}`
    } catch {
      return null
    }
  }

  async removeStream(deviceId: string): Promise<void> {
    const name = streamNameFor(deviceId)
    this.configuredStreams.delete(name)
    if (this.status.state !== 'ready' || !this.apiPort) return

    try {
      await fetch(`http://127.0.0.1:${this.apiPort}/api/streams?src=${encodeURIComponent(name)}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(4000)
      })
    } catch {
      // stream já pode ter sido removido
    }
  }

  async restart(): Promise<VideoEngineStatus> {
    this.stop()
    return this.start()
  }

  async setBinaryPath(path: string | null): Promise<VideoEngineStatus> {
    this.manualPath = path
    if (path) this.settings.set('engine.binaryPath', path)
    else this.settings.delete('engine.binaryPath')

    this.stop()
    this.status = { ...MISSING_STATUS, path }
    this.emit()
    return this.start()
  }

  async install(): Promise<VideoEngineStatus> {
    if (this.status.downloading) return this.getStatus()

    const asset = downloadAsset()
    if (!asset) {
      this.setStatus({
        state: 'error',
        message: 'Plataforma sem binário disponível para o motor de vídeo'
      })
      return this.getStatus()
    }

    this.setStatus({ downloading: true, downloadProgress: 0, message: 'Baixando motor de vídeo' })

    try {
      const expectedHash = GO2RTC_ASSET_SHA256[asset]
      if (!expectedHash) {
        throw new Error(`Sem checksum conhecido para ${asset}; instalação bloqueada`)
      }

      const response = await fetch(`${GO2RTC_DOWNLOAD_BASE}/${asset}`, {
        redirect: 'follow',
        signal: AbortSignal.timeout(120_000)
      })
      if (!response.ok || !response.body) {
        throw new Error(`Falha no download (${response.status})`)
      }

      const finalHost = new URL(response.url).hostname
      if (!ALLOWED_DOWNLOAD_HOSTS.has(finalHost)) {
        throw new Error(`Download redirecionado para host não permitido: ${finalHost}`)
      }

      const total = Number(response.headers.get('content-length') ?? 0)
      if (total > MAX_GO2RTC_DOWNLOAD_BYTES) {
        throw new Error('Pacote do motor de vídeo acima do limite permitido')
      }
      const chunks: Uint8Array[] = []
      const reader = response.body.getReader()
      let received = 0

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          received += value.byteLength
          if (received > MAX_GO2RTC_DOWNLOAD_BYTES) {
            throw new Error('Pacote do motor de vídeo acima do limite permitido')
          }
          chunks.push(value)
          if (total > 0) {
            this.setStatus({ downloadProgress: Math.min(0.99, received / total) })
          }
        }
      }

      const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
      const actualHash = createHash('sha256').update(buffer).digest('hex')
      if (actualHash !== expectedHash) {
        throw new Error('Checksum do motor de vídeo não confere; download descartado')
      }

      let binary: Buffer

      if (asset.endsWith('.zip')) {
        const zip = new AdmZip(buffer)
        const entry = zip
          .getEntries()
          .find((item) => !item.isDirectory && /go2rtc(\.exe)?$/i.test(item.entryName))
        if (!entry) throw new Error('Binário não encontrado no pacote baixado')
        binary = entry.getData()
      } else {
        binary = buffer
      }

      const destination = join(this.binDir, executableName())
      const temporary = `${destination}.download`
      writeFileSync(temporary, binary)
      rmSync(destination, { force: true })
      renameSync(temporary, destination)
      if (process.platform !== 'win32') chmodSync(destination, 0o755)

      this.manualPath = null
      this.settings.delete('engine.binaryPath')
      this.setStatus({
        downloading: false,
        downloadProgress: 1,
        path: destination,
        message: 'Motor instalado'
      })

      this.stop()
      return await this.start()
    } catch (error) {
      this.setStatus({
        downloading: false,
        downloadProgress: null,
        state: 'error',
        message: error instanceof Error ? error.message : 'Falha ao baixar o motor de vídeo'
      })
      return this.getStatus()
    }
  }

  stop(): void {
    this.stopping = true
    this.configuredStreams.clear()
    if (this.process) {
      this.process.kill()
      this.process = null
    }
    this.apiPort = null
    this.rtspPort = null
    if (this.status.state === 'ready' || this.status.state === 'starting') {
      this.setStatus({
        state: 'idle',
        version: null,
        apiPort: null,
        message: 'Motor de vídeo parado'
      })
    }
  }
}
