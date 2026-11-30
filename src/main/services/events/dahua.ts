import { fetchWithDigest } from './digestHttp'
import { parseDahuaEvent, type ParsedCameraEvent } from './parse'

export interface DahuaEventSourceOptions {
  host: string
  port?: number
  username: string
  password: string
  onEvent: (event: ParsedCameraEvent) => void
  onError: (message: string) => void
}

const EVENT_CODES = [
  'VideoMotion',
  'CrossLineDetection',
  'CrossRegionDetection',
  'SmartMotionHuman',
  'SmartMotionVehicle',
  'AudioMutation',
  'AudioAnomaly'
]

const BOUNDARY = '--myboundary'
const HEARTBEAT_TIMEOUT_MS = 30_000
const MAX_STREAM_BUFFER_CHARS = 256 * 1024
const MAX_EVENT_PART_CHARS = 128 * 1024

export class DahuaEventSource {
  private controller: AbortController | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private stopped = false
  private connected = false
  private lastDataAt = 0
  private watchdog: NodeJS.Timeout | null = null
  private reportingError = false

  constructor(private readonly options: DahuaEventSourceOptions) {}

  async start(): Promise<boolean> {
    this.stopped = false
    const controller = new AbortController()
    this.controller = controller
    const port = this.options.port ?? 80
    const codes = encodeURIComponent(`[${EVENT_CODES.join(',')}]`)
    const url = `http://${this.options.host}:${port}/cgi-bin/eventManager.cgi?action=attach&codes=${codes}&heartbeat=5`

    try {
      const response = await fetchWithDigest(
        url,
        this.options.username,
        this.options.password,
        controller.signal
      )

      const contentType = response.headers.get('content-type') ?? ''
      if (!response.ok || !response.body || !contentType.toLowerCase().includes('multipart')) {
        await response.body?.cancel().catch(() => undefined)
        return false
      }

      this.connected = true
      this.lastDataAt = Date.now()
      void this.readLoop(response, controller.signal)
      this.startWatchdog()
      return true
    } catch {
      this.stop()
      return false
    }
  }

  stop(): void {
    this.stopped = true
    if (this.watchdog) clearInterval(this.watchdog)
    this.watchdog = null
    this.controller?.abort()
    this.controller = null
    void this.reader?.cancel().catch(() => undefined)
    this.reader = null
    this.connected = false
  }

  private startWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog)
    this.watchdog = setInterval(() => {
      if (this.stopped || !this.connected) return
      if (Date.now() - this.lastDataAt > HEARTBEAT_TIMEOUT_MS) {
        this.reportError('O stream de eventos Dahua parou de responder')
        this.stop()
      }
    }, 10_000)
    this.watchdog.unref?.()
  }

  private reportError(message: string): void {
    if (this.reportingError || this.stopped) return
    this.reportingError = true
    this.options.onError(message)
  }

  private async readLoop(response: Response, signal: AbortSignal): Promise<void> {
    if (!response.body) return
    const reader = response.body.getReader()
    this.reader = reader
    const decoder = new TextDecoder()
    let buffer = ''

    try {
      for (;;) {
        if (signal.aborted || this.stopped) break
        const { done, value } = await reader.read()
        if (done) break
        this.lastDataAt = Date.now()
        buffer += decoder.decode(value, { stream: true })

        for (;;) {
          const start = buffer.indexOf(BOUNDARY)
          if (start < 0) break
          if (start > 0) buffer = buffer.slice(start)
          const next = buffer.indexOf(BOUNDARY, BOUNDARY.length)
          if (next < 0) break
          const part = buffer.slice(BOUNDARY.length, next)
          buffer = buffer.slice(next)
          this.handlePart(part)
        }

        if (buffer.length > MAX_STREAM_BUFFER_CHARS) {
          this.reportError('O stream de eventos Dahua excedeu o limite de buffer')
          break
        }
      }
    } catch {
      if (!signal.aborted && !this.stopped) {
        this.reportError('Conexão com o stream de eventos Dahua foi interrompida')
      }
    } finally {
      this.connected = false
      void reader.cancel().catch(() => undefined)
    }
  }

  private handlePart(part: string): void {
    if (part.length > MAX_EVENT_PART_CHARS) return
    const separator = part.indexOf('\r\n\r\n')
    const bulk = separator >= 0 ? part.slice(separator + 4) : part
    const body = bulk.trim()
    if (!body || /^heartbeat$/i.test(body)) return

    const event = parseDahuaEvent(body)
    if (event) this.options.onEvent(event)
  }
}
