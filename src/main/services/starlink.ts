import type { DeviceTelemetry, StarlinkDiscoveryResult, StarlinkStatus } from '@shared/types'
import { STARLINK_GRPC_PORT, STARLINK_HOST } from '@shared/constants'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import { isPrivateHost } from './tuyaNet'

const POLL_INTERVAL_MS = 5000
const POLL_MAX_INTERVAL_MS = 30000
const REQUEST_TIMEOUT_MS = 5000
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024
const MAX_FRAME_BYTES = 2 * 1024 * 1024
const MAX_GRPC_FRAMES = 32
const MAX_PROTO_FIELDS = 4096
const MAX_VARINT_BYTES = 10

// Nomes conforme `SpaceX.API.Device.DishAlerts` no firmware. A ordem anterior
// estava deslocada e trocava roaming por Ethernet lenta, por exemplo.
const ALERT_NAMES: Record<number, string> = {
  1: 'Motores presos',
  2: 'Desligamento térmico',
  3: 'Throttle térmico',
  4: 'Local inesperado',
  5: 'Mastro inclinado',
  6: 'Ethernet lenta',
  7: 'Roaming',
  8: 'Instalação pendente',
  9: 'Aquecendo',
  10: 'Fonte térmica',
  18: 'Ethernet 100 Mbps'
}

// `DishOutage.Cause`
const OUTAGE_NAMES: Record<number, string> = {
  1: 'Sem sinal',
  2: 'Inicializando',
  3: 'Em espera',
  4: 'Superaquecido',
  5: 'Sem agenda',
  6: 'Buscando satélites',
  7: 'Obstruído',
  8: 'Sem downlink',
  9: 'Sem ping',
  10: 'Dormindo',
  11: 'Movimento não permitido',
  19: 'Buscando céu',
  50: 'RF inibido'
}

// `SpaceX.API.Satellites.Network.UtDisablementCode`
const DISABLEMENT_NAMES: Record<number, string> = {
  2: 'sem conta ativa',
  3: 'fora da área de serviço',
  4: 'em oceano',
  6: 'país bloqueado',
  7: 'política de dados excedidos',
  8: 'célula desativada',
  10: 'roaming restrito',
  11: 'local desconhecido',
  12: 'conta desativada',
  13: 'versão não suportada',
  14: 'movimento acima do permitido',
  15: 'limite de sobrevoo',
  16: 'área bloqueada'
}

export interface StarlinkProbeResult {
  ok: boolean
  message: string
  info: StarlinkStatus | null
  latencyMs: number | null
}

interface StarlinkServiceOptions {
  devices: DevicesRepository
  onStatus: (
    deviceId: string,
    online: boolean | null,
    error: string | null,
    latencyMs?: number | null
  ) => void
  onTelemetry: (deviceId: string, telemetry: DeviceTelemetry) => void
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
}

interface StarlinkGroup {
  device: StoredDevice
  timer: NodeJS.Timeout | null
  polling: boolean
  stopped: boolean
  failures: number
}

interface ProtoField {
  field: number
  wire: number
  value?: bigint
  bytes?: Uint8Array
  float?: number
}

function log(
  options: StarlinkServiceOptions,
  level: 'info' | 'warn' | 'error',
  message: string
): void {
  options.onLog?.(level, `[starlink] ${message}`)
}

function readVarint(bytes: Uint8Array, start: number): { value: bigint; pos: number } {
  let value = 0n
  let shift = 0n
  let pos = start
  while (pos < bytes.length) {
    if (pos - start >= MAX_VARINT_BYTES) throw new Error('Varint protobuf muito longo')
    const byte = bytes[pos]
    pos += 1
    value |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return { value, pos }
    shift += 7n
  }
  throw new Error('Varint incompleto')
}

function writeVarint(value: number): number[] {
  const bytes: number[] = []
  let remaining = value >>> 0
  while (remaining > 0x7f) {
    bytes.push((remaining & 0x7f) | 0x80)
    remaining >>>= 7
  }
  bytes.push(remaining)
  return bytes
}

function readFields(bytes: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 0
  while (pos < bytes.length) {
    if (fields.length >= MAX_PROTO_FIELDS) throw new Error('Resposta protobuf com campos demais')
    const tag = readVarint(bytes, pos)
    pos = tag.pos
    const field = Number(tag.value >> 3n)
    const wire = Number(tag.value & 7n)
    if (field === 0) break

    if (wire === 0) {
      const value = readVarint(bytes, pos)
      pos = value.pos
      fields.push({ field, wire, value: value.value })
    } else if (wire === 1) {
      if (pos + 8 > bytes.length) throw new Error('Campo protobuf truncado')
      pos += 8
    } else if (wire === 2) {
      const length = readVarint(bytes, pos)
      pos = length.pos
      const size = Number(length.value)
      if (!Number.isSafeInteger(size) || size < 0 || pos + size > bytes.length) {
        throw new Error('Campo protobuf truncado')
      }
      fields.push({ field, wire, bytes: bytes.slice(pos, pos + size) })
      pos += size
    } else if (wire === 5) {
      if (pos + 4 > bytes.length) throw new Error('Campo protobuf truncado')
      fields.push({ field, wire, float: view.getFloat32(pos, true) })
      pos += 4
    } else {
      throw new Error(`Wire type protobuf não suportado: ${wire}`)
    }
  }
  return fields
}

function fieldBytes(fields: ProtoField[], field: number): Uint8Array | null {
  return fields.find((item) => item.field === field && item.wire === 2)?.bytes ?? null
}

function fieldString(fields: ProtoField[], field: number): string | null {
  const bytes = fieldBytes(fields, field)
  return bytes ? Buffer.from(bytes).toString('utf8') : null
}

function fieldNumber(fields: ProtoField[], field: number): number {
  const value = fields.find((item) => item.field === field && item.wire === 0)?.value
  return value === undefined ? 0 : Number(value)
}

function fieldFloat(fields: ProtoField[], field: number): number {
  return fields.find((item) => item.field === field && item.wire === 5)?.float ?? 0
}

function fieldFloatArray(fields: ProtoField[], field: number): number[] {
  const bytes = fieldBytes(fields, field)
  if (!bytes) return []
  const values: number[] = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let pos = 0; pos + 4 <= bytes.length; pos += 4) {
    values.push(view.getFloat32(pos, true))
  }
  return values
}

function fieldBool(fields: ProtoField[], field: number): boolean {
  return fieldNumber(fields, field) !== 0
}

function decodeStatus(bytes: Uint8Array): StarlinkStatus {
  const response = readFields(bytes)
  const dishBytes = fieldBytes(response, 2004)
  if (!dishBytes) throw new Error('Resposta sem dish_get_status')

  const dish = readFields(dishBytes)
  const info = readFields(fieldBytes(dish, 1) ?? new Uint8Array())
  const state = readFields(fieldBytes(dish, 2) ?? new Uint8Array())
  const obstruction = readFields(fieldBytes(dish, 1004) ?? new Uint8Array())
  const alerts = readFields(fieldBytes(dish, 1005) ?? new Uint8Array())
  const outage = readFields(fieldBytes(dish, 1014) ?? new Uint8Array())
  const readyFields = readFields(fieldBytes(dish, 1019) ?? new Uint8Array())
  // `cady` (campo 1) fica ausente mesmo em dish saudável; os campos 2–6 são os
  // que indicam prontidão real.
  const readyFlags = [2, 3, 4, 5, 6].map((field) => fieldBool(readyFields, field))
  // Firmware que não envia ready_states não deve virar "Inicializando".
  const ready = readyFlags.some(Boolean) ? readyFlags.every(Boolean) : null

  return {
    id: fieldString(info, 1) ?? '',
    hardwareVersion: fieldString(info, 2) ?? '',
    softwareVersion: fieldString(info, 3) ?? '',
    countryCode: fieldString(info, 4) ?? '',
    routerId: fieldString(dish, 1040),
    uptimeSeconds: Number(state.find((item) => item.field === 1 && item.wire === 0)?.value ?? 0n),
    downlinkBps: fieldFloat(dish, 1007),
    uplinkBps: fieldFloat(dish, 1008),
    latencyMs: fieldFloat(dish, 1009),
    dropRate: fieldFloat(dish, 1003),
    obstructionFraction: fieldFloat(obstruction, 1),
    currentlyObstructed: fieldBool(obstruction, 5),
    timeObstructed: fieldFloat(obstruction, 9),
    stowRequested: fieldBool(dish, 1010),
    ethSpeedMbps: fieldNumber(dish, 1016),
    snrAboveNoise: fieldBool(dish, 1018),
    snrPersistentlyLow: fieldBool(dish, 1022),
    softwareUpdateState: fieldNumber(dish, 1021),
    disablementCode: fieldNumber(dish, 1024),
    outageCause: fieldNumber(outage, 1),
    ready,
    alerts: Object.entries(ALERT_NAMES)
      .filter(([field]) => fieldBool(alerts, Number(field)))
      .map(([, name]) => name),
    powerWatts: 0,
    downloadBytes15m: 0,
    uploadBytes15m: 0,
    avgLatency5m: 0,
    avgDropRate5m: 0,
    outageCount15m: 0,
    historyAvailable: false
  }
}

interface StarlinkHistory {
  powerWatts: number
  downloadBytes15m: number
  uploadBytes15m: number
  avgLatency5m: number
  avgDropRate5m: number
  outageCount15m: number
}

function averageLast(values: number[], count: number): number {
  const slice = values.slice(-count).filter((value) => Number.isFinite(value) && value >= 0)
  if (!slice.length) return 0
  return slice.reduce((sum, value) => sum + value, 0) / slice.length
}

function bytesFromBps(values: number[]): number {
  // O histórico tem uma amostra por segundo; bps / 8 = bytes.
  return values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0) / 8
}

function decodeHistory(bytes: Uint8Array): StarlinkHistory {
  const response = readFields(bytes)
  const historyBytes = fieldBytes(response, 2006)
  if (!historyBytes) throw new Error('Resposta sem dish_get_history')
  const history = readFields(historyBytes)
  const power = fieldFloatArray(history, 1010)
  return {
    powerWatts: power.length ? power[power.length - 1] : 0,
    downloadBytes15m: bytesFromBps(fieldFloatArray(history, 1003)),
    uploadBytes15m: bytesFromBps(fieldFloatArray(history, 1004)),
    avgLatency5m: averageLast(fieldFloatArray(history, 1002), 300),
    avgDropRate5m: averageLast(fieldFloatArray(history, 1001), 300),
    outageCount15m: history.filter((item) => item.field === 1009).length
  }
}

function decodeFirst<T>(frames: Uint8Array[], decoder: (bytes: Uint8Array) => T): T {
  for (const frame of frames) {
    try {
      return decoder(frame)
    } catch {
      // tenta o próximo frame
    }
  }
  throw new Error('Starlink não retornou uma resposta válida')
}

function statusText(status: StarlinkStatus): string {
  if (status.stowRequested) return 'Em espera'
  if (status.disablementCode > 1) {
    return `Desativado: ${DISABLEMENT_NAMES[status.disablementCode] ?? 'motivo desconhecido'}`
  }
  const outage = OUTAGE_NAMES[status.outageCause]
  if (outage) return outage
  if (status.currentlyObstructed || status.obstructionFraction > 0.1) return 'Obstruído'
  // ready_states pode ter flags internas falsas em dish saudável; só usa como
  // sinal de inicialização nos primeiros minutos após o boot.
  if (status.ready === false && status.uptimeSeconds < 120) return 'Inicializando'
  return 'Online'
}

export function describeStarlinkError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || /aborted|timed out/i.test(error.message)) {
      return 'Tempo esgotado ao falar com a Starlink'
    }
    return error.message
  }
  return 'Falha ao falar com a Starlink'
}

function grpcFrame(payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(5 + payload.length)
  frame[0] = 0
  new DataView(frame.buffer).setUint32(1, payload.length, false)
  frame.set(payload, 5)
  return frame
}

function readGrpcData(body: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = []
  let pos = 0
  while (pos + 5 <= body.length) {
    const flags = body[pos]
    const length =
      ((body[pos + 1] << 24) | (body[pos + 2] << 16) | (body[pos + 3] << 8) | body[pos + 4]) >>> 0
    pos += 5
    if (length > MAX_FRAME_BYTES) throw new Error('Frame gRPC-Web acima do limite')
    if (pos + length > body.length) break
    const payload = body.slice(pos, pos + length)
    pos += length
    if ((flags & 0x80) === 0) {
      frames.push(payload)
      if (frames.length >= MAX_GRPC_FRAMES) break
    }
  }
  return frames
}

async function readBodyLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('Resposta da Starlink acima do limite')
  }
  if (!response.body) {
    const body = new Uint8Array(await response.arrayBuffer())
    if (body.length > maxBytes) throw new Error('Resposta da Starlink acima do limite')
    return body
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new Error('Resposta da Starlink acima do limite')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

function assertLocalStarlinkHost(host: string): void {
  if (!isPrivateHost(host)) {
    throw new Error('A Starlink precisa estar em uma rede local privada')
  }
}

export class StarlinkService {
  private readonly groups = new Map<string, StarlinkGroup>()
  private stopped = true

  constructor(private readonly options: StarlinkServiceOptions) {}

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
    const devices = this.options.devices.list().filter((device) => device.sourceType === 'starlink')
    const ids = new Set(devices.map((device) => device.id))

    for (const device of devices) {
      const existing = this.groups.get(device.id)
      if (existing) {
        existing.device = device
        continue
      }
      const group: StarlinkGroup = {
        device,
        timer: null,
        polling: false,
        stopped: false,
        failures: 0
      }
      this.groups.set(device.id, group)
      this.schedule(group, 0)
    }

    for (const [id, group] of this.groups) {
      if (ids.has(id)) continue
      this.stopGroup(group)
      this.groups.delete(id)
    }
  }

  async probeHost(
    host = STARLINK_HOST,
    port = STARLINK_GRPC_PORT,
    signal?: AbortSignal
  ): Promise<StarlinkProbeResult> {
    const started = Date.now()
    try {
      const info = await this.fetchStatus(host, port, signal)
      const latencyMs = Date.now() - started
      const message = `Starlink ${info.hardwareVersion || ''} · ${statusText(info)}`
      log(this.options, 'info', `probe ${host}:${port}: ${message}`)
      return {
        ok: true,
        message,
        info,
        latencyMs
      }
    } catch (error) {
      log(this.options, 'warn', `probe ${host}:${port}: ${describeStarlinkError(error)}`)
      return { ok: false, message: describeStarlinkError(error), info: null, latencyMs: null }
    }
  }

  async probeDevice(deviceId: string): Promise<StarlinkProbeResult> {
    const { host, port } = this.endpoint(deviceId)
    return this.probeHost(host, port)
  }

  async discover(
    host = STARLINK_HOST,
    signal?: AbortSignal
  ): Promise<StarlinkDiscoveryResult | null> {
    const result = await this.probeHost(host, STARLINK_GRPC_PORT, signal)
    return result.ok && result.info ? { host, info: result.info } : null
  }

  private endpoint(deviceId: string): { host: string; port: number } {
    const device = this.options.devices.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')
    if (device.sourceType !== 'starlink') throw new Error('Este dispositivo não é uma Starlink')
    const host = device.host?.trim()
    if (!host) throw new Error('Endereço da Starlink não informado')
    return { host, port: device.port ?? STARLINK_GRPC_PORT }
  }

  private schedule(group: StarlinkGroup, delay: number): void {
    if (group.stopped || this.stopped) return
    if (group.timer) clearTimeout(group.timer)
    group.timer = setTimeout(() => {
      group.timer = null
      void this.pollGroup(group)
    }, delay)
    group.timer.unref?.()
  }

  private async pollGroup(group: StarlinkGroup): Promise<void> {
    if (group.stopped || this.stopped || group.polling) return
    group.polling = true
    const device = group.device
    const host = device.host?.trim()
    const port = device.port ?? STARLINK_GRPC_PORT

    try {
      if (!host) {
        this.options.onStatus(device.id, false, 'Endereço da Starlink não informado')
        return
      }
      const started = Date.now()
      const status = await this.fetchStatus(host, port)
      const latencyMs = Date.now() - started
      group.failures = 0
      this.options.onStatus(device.id, true, null, latencyMs)
      this.options.onTelemetry(device.id, {
        values: {
          downloadMbps: Math.round((status.downlinkBps / 1_000_000) * 100) / 100,
          uploadMbps: Math.round((status.uplinkBps / 1_000_000) * 100) / 100,
          latencyMs: status.latencyMs >= 0 ? Math.round(status.latencyMs * 10) / 10 : -1,
          obstructionPercent: Math.round(status.obstructionFraction * 10000) / 100,
          dropRatePercent: Math.round(status.dropRate * 1000) / 10,
          uptimeHours: Math.round((status.uptimeSeconds / 3600) * 10) / 10,
          starlinkStatus: statusText(status),
          starlinkAlerts: status.alerts.length ? status.alerts.join(' · ') : 'Nenhum',
          starlinkEthMbps: status.ethSpeedMbps,
          starlinkHardware: status.hardwareVersion,
          starlinkSoftware: status.softwareVersion,
          starlinkRouter: status.routerId ?? '',
          powerWatts: Math.round(status.powerWatts),
          historyAvailable: status.historyAvailable,
          downloadMb15m: Math.round((status.downloadBytes15m / 1_000_000) * 10) / 10,
          uploadMb15m: Math.round((status.uploadBytes15m / 1_000_000) * 10) / 10,
          avgLatency5m: Math.round(status.avgLatency5m * 10) / 10,
          avgDropRate5m: Math.round(status.avgDropRate5m * 1000) / 10,
          outages15m: status.outageCount15m
        },
        updatedAt: new Date().toISOString()
      })
    } catch (error) {
      group.failures += 1
      this.options.onStatus(device.id, false, describeStarlinkError(error))
      log(this.options, 'warn', `poll ${host ?? '?'}: ${describeStarlinkError(error)}`)
    } finally {
      group.polling = false
      const backoff =
        group.failures > 0
          ? Math.min(POLL_MAX_INTERVAL_MS, POLL_INTERVAL_MS * 2 ** group.failures)
          : POLL_INTERVAL_MS
      this.schedule(group, backoff)
    }
  }

  private stopGroup(group: StarlinkGroup): void {
    group.stopped = true
    if (group.timer) clearTimeout(group.timer)
    group.timer = null
  }

  private async fetchStatus(
    host: string,
    port = STARLINK_GRPC_PORT,
    signal?: AbortSignal
  ): Promise<StarlinkStatus> {
    const [status, history] = await Promise.all([
      this.fetchFrames(host, port, 1004, signal).then((frames) =>
        decodeFirst(frames, decodeStatus)
      ),
      this.fetchFrames(host, port, 1007, signal)
        .then((frames) => decodeFirst(frames, decodeHistory))
        .catch(() => null)
    ])
    return { ...status, ...(history ?? {}), historyAvailable: Boolean(history) }
  }

  private async fetchFrames(
    host: string,
    port: number,
    field: number,
    signal?: AbortSignal
  ): Promise<Uint8Array[]> {
    assertLocalStarlinkHost(host)
    const request = Uint8Array.from([...writeVarint((field << 3) | 2), 0])
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    const response = await fetch(`http://${host}:${port}/SpaceX.API.Device.Device/Handle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/grpc-web+proto',
        'X-Grpc-Web': '1',
        Accept: 'application/grpc-web+proto'
      },
      body: grpcFrame(request),
      redirect: 'error',
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout
    })

    if (!response.ok) {
      throw new Error(`Starlink respondeu ${response.status}`)
    }
    const grpcStatus = response.headers.get('grpc-status')
    if (grpcStatus && grpcStatus !== '0') {
      const message = response.headers.get('grpc-message') ?? grpcStatus
      throw new Error(`Starlink gRPC ${message}`)
    }

    const body = await readBodyLimited(response, MAX_RESPONSE_BYTES)
    return readGrpcData(body)
  }
}

export {
  STARLINK_GRPC_PORT,
  STARLINK_HOST,
  statusText,
  decodeStatus,
  decodeHistory,
  readGrpcData,
  writeVarint,
  grpcFrame
}
