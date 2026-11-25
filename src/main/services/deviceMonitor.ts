import net from 'node:net'
import type { DeviceStatus, DeviceTelemetry } from '@shared/types'
import { EMPTY_STATUS } from '@shared/constants'
import { hostPortFromUrl } from '@shared/url'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import { buildDemoTelemetry } from '../demo'

interface MonitorEvents {
  onStatus: (deviceId: string, status: DeviceStatus) => void
  onTelemetry: (deviceId: string, telemetry: DeviceTelemetry) => void
}

interface ProbeResult {
  online: boolean
  latencyMs: number | null
  error: string | null
}

function probeTcp(host: string, port: number, timeoutMs = 2600): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const started = Date.now()
    let settled = false
    const socket = net.createConnection({ host, port })

    const finish = (result: ProbeResult): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(result)
    }

    socket.setTimeout(timeoutMs)
    socket.once('connect', () => {
      finish({ online: true, latencyMs: Math.max(1, Date.now() - started), error: null })
    })
    socket.once('timeout', () => {
      finish({ online: false, latencyMs: null, error: 'Tempo de resposta esgotado' })
    })
    socket.once('error', (error: NodeJS.ErrnoException) => {
      const message =
        error.code === 'ECONNREFUSED'
          ? 'Conexão recusada'
          : error.code === 'ENOTFOUND'
            ? 'Endereço não encontrado'
            : error.code === 'EHOSTUNREACH' || error.code === 'ENETUNREACH'
              ? 'Dispositivo inalcançável'
              : 'Sem resposta'
      finish({ online: false, latencyMs: null, error: message })
    })
  })
}

export async function testEndpoint(
  host: string,
  port: number
): Promise<{ ok: boolean; latencyMs: number | null; message: string }> {
  const result = await probeTcp(host, port, 3200)
  return {
    ok: result.online,
    latencyMs: result.latencyMs,
    message: result.online
      ? `Respondeu em ${result.latencyMs ?? 0} ms`
      : (result.error ?? 'Sem resposta')
  }
}

function endpointFor(device: StoredDevice): { host: string; port: number } | null {
  const fromUrl = hostPortFromUrl(device.streamUrl)
  const host = device.host ?? fromUrl?.host ?? null
  if (!host) return null

  const defaultPort = device.category === 'camera' ? 554 : device.category === 'network' ? 80 : 80

  return {
    host,
    port: device.port ?? fromUrl?.port ?? defaultPort
  }
}

export class DeviceMonitor {
  private readonly statuses = new Map<string, DeviceStatus>()
  private readonly telemetry = new Map<string, DeviceTelemetry>()
  private timer: NodeJS.Timeout | null = null
  private refreshing = false

  constructor(
    private readonly devices: DevicesRepository,
    private readonly events: MonitorEvents,
    private readonly intervalSec: () => number
  ) {}

  start(): void {
    if (this.timer) return
    void this.refreshAll()
    this.schedule()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  reschedule(): void {
    if (this.timer) this.schedule()
  }

  sync(): void {
    const known = new Set(this.devices.list().map((device) => device.id))
    for (const id of this.statuses.keys()) {
      if (!known.has(id)) this.statuses.delete(id)
    }
    for (const id of this.telemetry.keys()) {
      if (!known.has(id)) this.telemetry.delete(id)
    }
    void this.refreshAll()
  }

  getStatus(deviceId: string): DeviceStatus {
    return this.statuses.get(deviceId) ?? { ...EMPTY_STATUS }
  }

  getTelemetry(deviceId: string): DeviceTelemetry | null {
    return this.telemetry.get(deviceId) ?? null
  }

  setStreamState(deviceId: string, streamState: DeviceStatus['streamState']): void {
    const current = this.getStatus(deviceId)
    this.commitStatus(deviceId, { ...current, streamState })
  }

  setEventsState(
    deviceId: string,
    eventsState: DeviceStatus['eventsState'],
    eventsSource: DeviceStatus['eventsSource'],
    eventsError: string | null
  ): void {
    const current = this.getStatus(deviceId)
    this.commitStatus(deviceId, { ...current, eventsState, eventsSource, eventsError })
  }

  setLocalStatus(
    deviceId: string,
    online: boolean | null,
    error: string | null,
    latencyMs?: number | null
  ): void {
    const current = this.getStatus(deviceId)
    this.commitStatus(deviceId, {
      ...current,
      online,
      error,
      ...(latencyMs !== undefined ? { latencyMs: online ? latencyMs : null } : {}),
      lastSeenAt: online ? new Date().toISOString() : current.lastSeenAt
    })
  }

  setTelemetry(deviceId: string, telemetry: DeviceTelemetry): void {
    this.telemetry.set(deviceId, telemetry)
    this.events.onTelemetry(deviceId, telemetry)
  }

  refreshDevice(deviceId: string): void {
    const device = this.devices.get(deviceId)
    if (!device) return
    if (device.isDemo) {
      this.applyDemo(device)
      return
    }
    if (device.sourceType === 'tuya' || device.sourceType === 'roku') return
    if (device.sourceType === 'starlink') return
    if (device.sourceType === 'api' || device.sourceType === 'tuya-account') return
    void this.probe(device)
  }

  private schedule(): void {
    if (this.timer) clearInterval(this.timer)
    const seconds = Math.min(120, Math.max(5, this.intervalSec()))
    this.timer = setInterval(() => {
      void this.refreshAll()
    }, seconds * 1000)
  }

  private async refreshAll(): Promise<void> {
    if (this.refreshing) return
    this.refreshing = true

    try {
      const list = this.devices.list()
      const probes: Promise<void>[] = []

      for (const device of list) {
        if (device.isDemo) {
          this.applyDemo(device)
          continue
        }

        // Dispositivos Tuya têm o status controlado pelo TuyaLocalService:
        // a sonda TCP simples não valida a local key e filhos compartilham o IP do hub.
        if (device.sourceType === 'tuya') continue
        // Roku tem status/telemetria controlados pelo RokuService (ECP HTTP).
        if (device.sourceType === 'roku') continue
        // Starlink usa gRPC-Web local e o StarlinkService.
        if (device.sourceType === 'starlink') continue
        // API HTTP e conta Tuya têm status próprio.
        if (device.sourceType === 'api' || device.sourceType === 'tuya-account') continue

        const endpoint = endpointFor(device)
        if (!endpoint) {
          this.commitStatus(device.id, {
            ...this.getStatus(device.id),
            online: null,
            latencyMs: null,
            lastSeenAt: null,
            error: null
          })
          continue
        }

        probes.push(this.probe(device))
      }

      await Promise.allSettled(probes)
    } finally {
      this.refreshing = false
    }
  }

  private async probe(device: StoredDevice): Promise<void> {
    const endpoint = endpointFor(device)
    if (!endpoint) return

    const result = await probeTcp(endpoint.host, endpoint.port)
    const previous = this.getStatus(device.id)

    this.commitStatus(device.id, {
      ...previous,
      online: result.online,
      latencyMs: result.latencyMs,
      lastSeenAt: result.online ? new Date().toISOString() : previous.lastSeenAt,
      error: result.error
    })
  }

  private applyDemo(device: StoredDevice): void {
    const previous = this.getStatus(device.id)
    const baseLatency = 8 + (device.id.length % 9)

    this.commitStatus(device.id, {
      ...previous,
      online: true,
      latencyMs: Math.round(baseLatency + Math.random() * 6),
      lastSeenAt: new Date().toISOString(),
      error: null
    })

    const telemetry = buildDemoTelemetry(device.metadata)
    this.telemetry.set(device.id, telemetry)
    this.events.onTelemetry(device.id, telemetry)
  }

  private commitStatus(deviceId: string, status: DeviceStatus): void {
    const previous = this.statuses.get(deviceId)
    this.statuses.set(deviceId, status)

    const changed =
      !previous ||
      previous.online !== status.online ||
      previous.latencyMs !== status.latencyMs ||
      previous.error !== status.error ||
      previous.streamState !== status.streamState ||
      previous.eventsState !== status.eventsState ||
      previous.eventsSource !== status.eventsSource ||
      previous.eventsError !== status.eventsError

    if (changed) this.events.onStatus(deviceId, status)
  }
}
