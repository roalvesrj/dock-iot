import net from 'node:net'
import os from 'node:os'
import { XMLParser } from 'fast-xml-parser'
import { ROKU_ECP_PORT } from '@shared/constants'
import { ROKU_KEYS } from '@shared/types'
import type {
  DeviceTelemetry,
  RokuApp,
  RokuDeviceInfo,
  RokuDiscoveryResult,
  RokuKey,
  RokuProbeResult
} from '@shared/types'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import { readBodyLimited } from './http'
import { isPrivateHost } from './tuyaNet'

const POLL_INTERVAL_MS = 6000
const REQUEST_TIMEOUT_MS = 3000
const MAX_RESPONSE_BYTES = 512 * 1024

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false
})

type XmlNode = Record<string, unknown>

export class RokuLimitedModeError extends Error {
  constructor() {
    super(
      'O Roku está em modo Limited. Ative Settings → System → Advanced system settings → ' +
        'Control by mobile apps → Network access → Default para liberar o controle remoto.'
    )
    this.name = 'RokuLimitedModeError'
  }
}

export function describeRokuError(error: unknown): string {
  if (error instanceof RokuLimitedModeError) return error.message
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'Tempo esgotado ao falar com o Roku'
    }
    if (/fetch failed|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/i.test(error.message)) {
      return 'Roku não respondeu na rede local'
    }
    return error.message
  }
  return 'Falha ao falar com o Roku'
}

function textOf(node: XmlNode | undefined, key: string): string | null {
  if (!node) return null
  const value = node[key]
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') {
    const text = (value as XmlNode)['#text']
    if (typeof text === 'string') return text.trim() || null
    if (typeof text === 'number') return String(text)
  }
  return null
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

function parseApp(value: unknown): RokuApp | null {
  if (!value || typeof value !== 'object') return null
  const node = value as XmlNode
  const id = textOf(node, '@_id')
  const name = textOf(node, '#text')
  if (!id || !name) return null
  return { id, name, version: textOf(node, '@_version') }
}

export function parseRokuDeviceInfo(xml: string): RokuDeviceInfo {
  const document = parser.parse(xml) as XmlNode
  const info = (document['device-info'] ?? document['deviceInfo'] ?? document) as XmlNode
  return {
    name:
      textOf(info, 'friendly-device-name') ??
      textOf(info, 'user-device-name') ??
      textOf(info, 'default-device-name') ??
      'Roku',
    model: textOf(info, 'model-name') ?? 'Roku',
    modelNumber: textOf(info, 'model-number'),
    softwareVersion: textOf(info, 'software-version'),
    resolution: textOf(info, 'ui-resolution'),
    isTv: textOf(info, 'is-tv') === 'true',
    ecpMode: textOf(info, 'ecp-setting-mode'),
    powerMode: textOf(info, 'power-mode'),
    networkType: textOf(info, 'network-type'),
    networkName: textOf(info, 'network-name'),
    activeApp: null,
    latencyMs: null
  }
}

export function parseRokuActiveApp(xml: string): RokuApp | null {
  const document = parser.parse(xml) as XmlNode
  const active = document['active-app'] as XmlNode | undefined
  return parseApp(active?.app)
}

export function parseRokuApps(xml: string): RokuApp[] {
  const document = parser.parse(xml) as XmlNode
  const apps = document.apps as XmlNode | undefined
  return asArray(apps?.app)
    .map((item) => parseApp(item))
    .filter((item): item is RokuApp => item !== null)
}

interface RokuServiceOptions {
  devices: DevicesRepository
  onStatus: (
    deviceId: string,
    online: boolean | null,
    error: string | null,
    latencyMs?: number | null
  ) => void
  onTelemetry: (deviceId: string, telemetry: DeviceTelemetry) => void
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
  appVersion?: string
}

interface RokuGroup {
  device: StoredDevice
  timer: NodeJS.Timeout | null
  polling: boolean
  stopped: boolean
  failures: number
}

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
}

function intToIp(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}

function assertLocalHost(host: string): void {
  const value = host.trim()
  if (!value) throw new Error('Endereço do Roku não informado')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    if (!isPrivateHost(value)) throw new Error('O Roku precisa estar em uma rede local privada')
    return
  }
  if (value.includes(':')) throw new Error('Use o endereço IPv4 local do Roku')
  if (value.includes('..') || !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(value)) {
    throw new Error('Endereço do Roku inválido')
  }
  if (value.includes('.') && !/\.local$/i.test(value)) {
    throw new Error('Use o IP local ou um nome .local do Roku')
  }
}

function isVirtualInterface(name: string): boolean {
  return /vEthernet|WSL|Loopback|VirtualBox|VMware|Hyper-V|Docker|Tailscale|ZeroTier/i.test(name)
}

function localPrivateHosts(): string[] {
  const hosts = new Set<string>()
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    if (isVirtualInterface(name)) continue
    for (const address of addresses ?? []) {
      if (address.family !== 'IPv4' || address.internal) continue
      if (!isPrivateHost(address.address)) continue
      const ip = ipToInt(address.address)
      const mask = ipToInt(address.netmask)
      let start = ip & mask
      let end = start | (~mask >>> 0)
      if (end - start > 254) {
        start = ip & 0xffffff00
        end = start | 0xff
      }
      for (let value = start + 1; value < end && hosts.size < 512; value += 1) {
        hosts.add(intToIp(value))
      }
    }
  }
  return [...hosts]
}

function probeTcp(host: string, port: number, timeoutMs = 450): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port })
    let done = false
    const finish = (ok: boolean): void => {
      if (done) return
      done = true
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let index = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const current = index
      index += 1
      if (current >= items.length) return
      results[current] = await fn(items[current])
    }
  })
  await Promise.all(workers)
  return results
}

export class RokuService {
  private readonly groups = new Map<string, RokuGroup>()
  private stopped = true

  constructor(private readonly options: RokuServiceOptions) {}

  start(): void {
    this.stopped = false
    this.sync()
  }

  stop(): void {
    this.stopped = true
    for (const group of this.groups.values()) this.stopGroup(group)
    this.groups.clear()
  }

  sync(): void {
    if (this.stopped) return
    const devices = this.options.devices.list().filter((device) => device.sourceType === 'roku')
    const ids = new Set(devices.map((device) => device.id))

    for (const device of devices) {
      const existing = this.groups.get(device.id)
      if (existing) {
        existing.device = device
        continue
      }
      const group: RokuGroup = { device, timer: null, polling: false, stopped: false, failures: 0 }
      this.groups.set(device.id, group)
      this.schedule(group, 0)
    }

    for (const [id, group] of this.groups) {
      if (ids.has(id)) continue
      this.stopGroup(group)
      this.groups.delete(id)
    }
  }

  async info(deviceId: string): Promise<RokuDeviceInfo> {
    const { host, port } = this.endpoint(deviceId)
    const started = Date.now()
    const info = await this.fetchDeviceInfo(host, port)
    const active = await this.fetchActiveApp(host, port).catch(() => null)
    return { ...info, activeApp: active, latencyMs: Date.now() - started }
  }

  async apps(deviceId: string): Promise<RokuApp[]> {
    const { host, port } = this.endpoint(deviceId)
    return parseRokuApps(await this.request(host, port, '/query/apps'))
  }

  async keypress(deviceId: string, key: RokuKey): Promise<void> {
    if (!(ROKU_KEYS as readonly string[]).includes(key)) {
      throw new Error('Tecla do Roku não suportada')
    }
    const { host, port } = this.endpoint(deviceId)
    try {
      await this.request(host, port, `/keypress/${encodeURIComponent(key)}`, { method: 'POST' })
    } catch (error) {
      this.options.onLog?.('warn', `[roku] keypress ${key} em ${host}: ${describeRokuError(error)}`)
      throw error
    }
    this.refreshSoon(deviceId)
  }

  async launch(deviceId: string, appId: string): Promise<void> {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(appId)) {
      throw new Error('Identificador de app do Roku inválido')
    }
    const { host, port } = this.endpoint(deviceId)
    try {
      await this.request(host, port, `/launch/${encodeURIComponent(appId)}`, { method: 'POST' })
    } catch (error) {
      this.options.onLog?.('warn', `[roku] launch ${appId} em ${host}: ${describeRokuError(error)}`)
      throw error
    }
    this.refreshSoon(deviceId)
  }

  async probeDevice(deviceId: string): Promise<RokuProbeResult> {
    const { host, port } = this.endpoint(deviceId)
    return this.probeHost(host, port)
  }

  async probeHost(host: string, port = ROKU_ECP_PORT): Promise<RokuProbeResult> {
    const started = Date.now()
    try {
      const info = await this.fetchDeviceInfo(host, port)
      const latencyMs = Date.now() - started
      const mode = info.ecpMode === 'limited' ? 'modo Limited' : 'pronto para controle'
      return {
        ok: true,
        message: `${info.model} · ${mode}`,
        info: { ...info, latencyMs },
        latencyMs
      }
    } catch (error) {
      return { ok: false, message: describeRokuError(error), info: null, latencyMs: null }
    }
  }

  async discover(signal?: AbortSignal): Promise<RokuDiscoveryResult[]> {
    const candidates = localPrivateHosts()
    const results = await mapLimit(candidates, 32, async (host) => {
      if (signal?.aborted) return null
      if (!(await probeTcp(host, ROKU_ECP_PORT))) return null
      if (signal?.aborted) return null
      const probe = await this.probeHost(host, ROKU_ECP_PORT)
      if (!probe.ok || !probe.info) return null
      return { host, port: ROKU_ECP_PORT, info: probe.info }
    })
    return results
      .filter((item): item is RokuDiscoveryResult => item !== null)
      .sort((a, b) => a.info.name.localeCompare(b.info.name))
  }

  private endpoint(deviceId: string): { host: string; port: number } {
    const device = this.options.devices.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')
    if (device.sourceType !== 'roku') throw new Error('Este dispositivo não é um Roku')
    const host = device.host?.trim()
    if (!host) throw new Error('Endereço do Roku não informado')
    return { host, port: device.port ?? ROKU_ECP_PORT }
  }

  private refreshSoon(deviceId: string): void {
    const group = this.groups.get(deviceId)
    if (!group) return
    const timer = setTimeout(() => void this.pollGroup(group), 350)
    timer.unref?.()
  }

  private schedule(group: RokuGroup, delay: number): void {
    if (group.stopped || this.stopped) return
    if (group.timer) clearTimeout(group.timer)
    group.timer = setTimeout(() => {
      group.timer = null
      void this.pollGroup(group)
    }, delay)
    group.timer.unref?.()
  }

  private async pollGroup(group: RokuGroup): Promise<void> {
    if (group.stopped || this.stopped || group.polling) return
    group.polling = true
    const device = group.device
    const host = device.host?.trim()
    const port = device.port ?? ROKU_ECP_PORT

    try {
      if (!host) {
        this.options.onStatus(device.id, false, 'Endereço do Roku não informado')
        return
      }

      const started = Date.now()
      const info = await this.fetchDeviceInfo(host, port)
      const latencyMs = Date.now() - started
      const active = await this.fetchActiveApp(host, port).catch(() => null)

      group.failures = 0
      this.options.onStatus(device.id, true, null, latencyMs)
      this.options.onTelemetry(device.id, {
        values: {
          rokuApp: active?.name ?? 'Tela inicial',
          rokuAppId: active?.id ?? '',
          rokuPower: info.powerMode ?? '',
          rokuModel: info.model,
          rokuSoftware: info.softwareVersion ?? '',
          rokuMode: info.ecpMode ?? ''
        },
        updatedAt: new Date().toISOString()
      })
    } catch (error) {
      group.failures += 1
      const message = describeRokuError(error)
      this.options.onStatus(device.id, false, message)
      this.options.onLog?.('warn', `[roku] poll ${device.host ?? '?'}: ${message}`)
    } finally {
      group.polling = false
      const backoff =
        group.failures > 0
          ? Math.min(30_000, POLL_INTERVAL_MS * 2 ** group.failures)
          : POLL_INTERVAL_MS
      this.schedule(group, backoff)
    }
  }

  private stopGroup(group: RokuGroup): void {
    group.stopped = true
    if (group.timer) clearTimeout(group.timer)
    group.timer = null
  }

  private async fetchDeviceInfo(host: string, port: number): Promise<RokuDeviceInfo> {
    return parseRokuDeviceInfo(await this.request(host, port, '/query/device-info'))
  }

  private async fetchActiveApp(host: string, port: number): Promise<RokuApp | null> {
    return parseRokuActiveApp(await this.request(host, port, '/query/active-app'))
  }

  private async request(
    host: string,
    port: number,
    path: string,
    init?: RequestInit
  ): Promise<string> {
    assertLocalHost(host)
    const headers: Record<string, string> = {
      'User-Agent': `DockIoT/${this.options.appVersion ?? '0.0.0'}`,
      ...((init?.headers as Record<string, string> | undefined) ?? {})
    }
    const response = await fetch(`http://${host}:${port}${path}`, {
      ...init,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
    if (response.status === 403) {
      await response.body?.cancel().catch(() => undefined)
      throw new RokuLimitedModeError()
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error(`O Roku respondeu ${response.status}`)
    }
    const body = await readBodyLimited(
      response,
      MAX_RESPONSE_BYTES,
      'Resposta do Roku acima do limite'
    )
    return body.toString('utf8')
  }
}
