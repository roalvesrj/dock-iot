import TuyaDevice from 'tuyapi'
import type { DeviceTelemetry, TuyaDpSpec } from '@shared/types'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import { decryptSecret } from './secrets'
import { discoverLanDevices } from './tuyaNet'

interface TuyaLocalOptions {
  devices: DevicesRepository
  onTelemetry: (deviceId: string, telemetry: DeviceTelemetry) => void
  onStatus: (deviceId: string, online: boolean | null, error: string | null) => void
}

interface DeviceGroup {
  key: string
  host: string
  gatewayId: string
  keyValue: string
  rows: StoredDevice[]
  device: TuyaDevice | null
  version: string
  stopped: boolean
  timer: NodeJS.Timeout | null
  retryTimer: NodeJS.Timeout | null
  connecting: Promise<void> | null
  op: Promise<void>
  failures: number
}

const PROTOCOL_VERSIONS = ['3.3', '3.4', '3.5', '3.1'] as const

/**
 * Traduz os erros mais comuns do tuyapi/socket para pt-BR. Erros desconhecidos
 * são mantidos como estão para não esconder detalhes de diagnóstico.
 */
export function translateTuyaError(message: string): string {
  const text = message.trim()
  const lower = text.toLowerCase()
  if (!text) return 'Falha na comunicação local'
  if (
    lower.includes('tempo esgotado') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('etimedout')
  ) {
    return 'Tempo esgotado ao falar com o dispositivo'
  }
  if (lower.includes('econnrefused') || lower.includes('connection refused')) {
    return 'Conexão recusada pelo dispositivo'
  }
  if (lower.includes('econnreset') || lower.includes('connection reset')) {
    return 'Conexão interrompida pelo dispositivo'
  }
  if (lower.includes('ehostunreach') || lower.includes('host unreachable')) {
    return 'Dispositivo inacessível na rede'
  }
  if (lower.includes('enotfound') || lower.includes('getaddrinfo')) {
    return 'Endereço do dispositivo não encontrado'
  }
  if (lower.includes('socket closed') || lower.includes('socket hang up')) {
    return 'Conexão encerrada pelo dispositivo'
  }
  if (lower.includes('local key')) {
    return 'Local key inválida ou ausente'
  }
  if (lower.includes('no device') || lower.includes('not found')) {
    return 'Dispositivo não encontrado na rede'
  }
  return text
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    timer.unref?.()
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function groupKey(device: StoredDevice): string | null {
  const tuya = device.metadata.tuya
  if (!tuya || !device.host) return null
  if (tuya.supportLocal === false) return null
  return `${device.host}|${tuya.gatewayId ?? tuya.deviceId}`
}

function keyForGroup(rows: StoredDevice[], gatewayId: string): string {
  const hubRow = rows.find((row) => row.metadata.tuya?.deviceId === gatewayId)
  const source = (hubRow?.passwordEnc ? hubRow : undefined) ?? rows.find((row) => row.passwordEnc)
  return decryptSecret(source?.passwordEnc) ?? ''
}

function rawNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function dpScale(spec: TuyaDpSpec | undefined): number {
  if (!spec) return 0
  let values = spec.values
  if (typeof values === 'string') {
    try {
      values = JSON.parse(values)
    } catch {
      return 0
    }
  }
  if (values && typeof values === 'object' && 'scale' in values) {
    const scale = (values as { scale?: unknown }).scale
    if (typeof scale === 'number' && Number.isFinite(scale)) return scale
  }
  return 0
}

export function telemetryFor(device: StoredDevice, raw: Record<string, unknown>): DeviceTelemetry {
  const values: Record<string, number | string | boolean> = {}
  const specs = device.metadata.tuya?.dps ?? []
  const byId = new Map<number, TuyaDpSpec>()
  for (const spec of specs) byId.set(spec.id, spec)

  for (const [rawId, rawValue] of Object.entries(raw)) {
    const spec = byId.get(Number(rawId))
    const code = spec?.code ?? rawId
    const scale = dpScale(spec)
    const scaled = (value: number): number =>
      scale > 0 ? Number((value / 10 ** scale).toFixed(scale)) : value

    if (/^switch(_\d+)*$/.test(code) || code === 'switch_led') {
      const on = rawValue === true || rawValue === 1 || rawValue === '1' || rawValue === 'true'
      if (['switch', 'switch_1', 'switch_led', 'switch_1_1'].includes(code)) {
        values.power = on
      } else {
        values[code] = on
      }
      continue
    }
    if (code === 'doorcontact_state') {
      values.contact =
        rawValue === true || rawValue === 1 || rawValue === '1' || rawValue === 'true'
      continue
    }
    if (code === 'pir' || code === 'motion') {
      values.motion = rawValue === true || rawValue === 1 || rawValue === '1' || rawValue === 'true'
      continue
    }
    if (typeof rawValue === 'boolean' || typeof rawValue === 'string') {
      values[code] = rawValue
      continue
    }
    const numeric = rawNumber(rawValue)
    if (numeric === null) continue

    switch (code) {
      case 'bright_value':
      case 'bright_value_v2':
        values.brightness = Math.round((numeric / 1000) * 100)
        break
      case 'temp_current':
      case 'temp_current_f':
      case 'va_temperature':
        values.temperature =
          scale > 0 ? scaled(numeric) : Math.abs(numeric) > 100 ? numeric / 10 : numeric
        break
      case 'humidity_value':
      case 'va_humidity':
        values.humidity = scaled(numeric)
        break
      case 'battery_percentage':
      case 'battery_state':
        values.battery = scaled(numeric)
        break
      case 'co2_value':
        values.co2 = scaled(numeric)
        break
      case 'cur_power':
        values.watts = scaled(numeric)
        break
      case 'cur_voltage':
        values.volts = scale > 0 ? scaled(numeric) : numeric / 10
        break
      case 'cur_current':
        values.amps = scaled(numeric)
        break
      default:
        values[code] = numeric
    }
  }

  return { values, updatedAt: new Date().toISOString() }
}

export class TuyaLocalService {
  private readonly groups = new Map<string, DeviceGroup>()
  private stopped = false
  private lanHosts = new Map<string, string>()
  private lanHostsAt = 0
  private discovering: Promise<Map<string, string>> | null = null

  constructor(private readonly options: TuyaLocalOptions) {}

  async discoverHosts(maxAgeMs = 60_000): Promise<Map<string, string>> {
    if (this.lanHostsAt > 0 && Date.now() - this.lanHostsAt < maxAgeMs) {
      return this.lanHosts
    }
    if (this.discovering) return this.discovering
    this.discovering = discoverLanDevices()
      .then((hosts) => {
        this.lanHosts = hosts
        this.lanHostsAt = Date.now()
        return hosts
      })
      .finally(() => {
        this.discovering = null
      })
    return this.discovering
  }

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
    const devices = this.options.devices.list().filter((device) => device.sourceType === 'tuya')
    const grouped = new Map<string, StoredDevice[]>()

    for (const device of devices) {
      const key = groupKey(device)
      if (!key) {
        const reason =
          device.metadata.tuya?.supportLocal === false ? 'Somente nuvem' : 'Sem local key ou IP'
        this.options.onStatus(device.id, null, reason)
        continue
      }
      const rows = grouped.get(key) ?? []
      rows.push(device)
      grouped.set(key, rows)
    }

    for (const [key, group] of this.groups) {
      if (!grouped.has(key)) {
        this.stopGroup(group)
        this.groups.delete(key)
      }
    }

    for (const [key, rows] of grouped) {
      const first = rows[0]
      const tuya = first.metadata.tuya
      if (!first.host || !tuya) continue
      const gatewayId = tuya.gatewayId ?? tuya.deviceId
      const keyValue = keyForGroup(rows, gatewayId)

      const existing = this.groups.get(key)
      if (existing) {
        const sameRows =
          existing.rows.length === rows.length &&
          existing.rows.every((row, index) => row.id === rows[index].id)
        if (sameRows && existing.keyValue === keyValue) {
          existing.rows = rows
          continue
        }
        this.stopGroup(existing)
        this.groups.delete(key)
      }

      const group: DeviceGroup = {
        key,
        host: first.host,
        gatewayId,
        keyValue,
        rows,
        device: null,
        version: tuya.protocolVersion ?? '3.3',
        stopped: false,
        timer: null,
        retryTimer: null,
        connecting: null,
        op: Promise.resolve(),
        failures: 0
      }
      for (const row of rows) {
        this.options.onStatus(row.id, null, 'Conectando localmente…')
      }
      this.groups.set(key, group)
      void this.connectGroup(group).catch((error) => {
        const message = translateTuyaError(
          error instanceof Error ? error.message : 'Falha ao conectar localmente'
        )
        for (const row of group.rows) this.options.onStatus(row.id, false, message)
        this.scheduleRetry(group, 20_000)
      })
    }
  }

  async setPower(deviceId: string, value: boolean): Promise<void> {
    const device = this.options.devices.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')
    const tuya = device.metadata.tuya
    const powerDp = tuya?.powerDp ?? 1
    const code = tuya?.dps?.find((dp) => dp.id === powerDp)?.code
    await this.setDp(deviceId, powerDp, value, code)
  }

  async setDp(
    deviceId: string,
    dp: number,
    value: boolean | number | string,
    code?: string
  ): Promise<void> {
    const group = this.findGroup(deviceId)
    if (!group) throw new Error('Dispositivo Tuya não está conectado')
    const device = this.options.devices.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')
    const cid = device.metadata.tuya?.nodeId

    const send = (): Promise<void> =>
      this.exclusive(group, async () => {
        if (!group.device) throw new Error('Dispositivo Tuya não está conectado')
        await withTimeout(
          group.device.set({
            multiple: true,
            data: { [String(dp)]: value },
            cid
          }),
          5000,
          'Tempo esgotado ao enviar comando Tuya'
        )
      })

    try {
      if (!group.device) await this.connectGroup(group)
      try {
        await send()
      } catch {
        // A conexão pode ter caído durante o comando: reconecta e tenta uma vez.
        const current = group.device
        group.device = null
        try {
          current?.disconnect()
        } catch {
          // ignora
        }
        await this.connectGroup(group)
        await send()
      }

      const telemetryCode =
        code && !['switch', 'switch_1', 'switch_led', 'switch_1_1'].includes(code) ? code : 'power'
      this.options.onTelemetry(deviceId, {
        values: { [telemetryCode]: value },
        updatedAt: new Date().toISOString()
      })
    } catch (error) {
      this.options.onStatus(
        deviceId,
        false,
        translateTuyaError(error instanceof Error ? error.message : 'Falha ao enviar comando Tuya')
      )
      throw error
    }
  }

  private findGroup(deviceId: string): DeviceGroup | null {
    for (const group of this.groups.values()) {
      if (group.rows.some((row) => row.id === deviceId)) return group
    }
    return null
  }

  private stopGroup(group: DeviceGroup): void {
    group.stopped = true
    if (group.timer) clearTimeout(group.timer)
    if (group.retryTimer) clearTimeout(group.retryTimer)
    group.timer = null
    group.retryTimer = null
    const device = group.device
    group.device = null
    try {
      device?.disconnect()
    } catch {
      // já desconectado
    }
  }

  private connectGroup(group: DeviceGroup): Promise<void> {
    if (group.connecting) return group.connecting
    group.connecting = this.doConnectGroup(group).finally(() => {
      group.connecting = null
    })
    return group.connecting
  }

  private async exclusive<T>(group: DeviceGroup, task: () => Promise<T>): Promise<T> {
    const previous = group.op
    let release!: () => void
    group.op = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      return await task()
    } finally {
      release()
    }
  }

  private async doConnectGroup(group: DeviceGroup): Promise<void> {
    if (group.stopped || this.stopped) return
    if (!group.keyValue) {
      for (const row of group.rows) {
        this.options.onStatus(row.id, false, 'Local key ausente')
      }
      return
    }
    if (group.keyValue.length !== 16) {
      for (const row of group.rows) {
        this.options.onStatus(row.id, false, 'Local key inválida (tamanho diferente de 16)')
      }
      return
    }

    const versions = [group.version, ...PROTOCOL_VERSIONS].filter(
      (value, index, list) => list.indexOf(value) === index
    )
    let lastError = 'Não foi possível conectar localmente'

    for (const version of versions) {
      if (group.stopped || this.stopped) return
      let device: TuyaDevice | null = null

      try {
        device = new TuyaDevice({
          id: group.gatewayId,
          ip: group.host,
          key: group.keyValue,
          version,
          issueGetOnConnect: false,
          issueRefreshOnConnect: false,
          issueRefreshOnPing: false
        })

        // tuyapi emite 'error' no EventEmitter; sem listener o processo principal cai.
        device.on('error', () => undefined)
        device.on('disconnected', () => {
          if (group.stopped || group.device !== device) return
          group.device = null
          if (group.timer) {
            clearTimeout(group.timer)
            group.timer = null
          }
          this.scheduleRetry(group, 5000)
        })

        await withTimeout(device.connect(), 6000, 'Tempo esgotado no handshake Tuya')
        // connect() resolve mesmo quando a versão não combina (3.3 não tem handshake),
        // então a versão só é aceita depois de uma leitura real de DPs.
        // Prefere um filho alimentado na rede (luz/interruptor) e depois qualquer
        // filho com cid: sensores Zigbee dormem e podem não responder ao probe.
        const probeRow =
          group.rows.find((row) => row.metadata.tuya?.nodeId && row.category === 'lighting') ??
          group.rows.find((row) => row.metadata.tuya?.nodeId) ??
          group.rows[0]
        const probe = (await withTimeout(
          device.get({
            schema: true,
            cid: probeRow.metadata.tuya?.nodeId
          }),
          4000,
          'Tempo esgotado na leitura de DPs'
        )) as { dps?: Record<string, unknown> } | null
        if (!probe?.dps) throw new Error('Sem resposta de DPs')
        group.device = device
        group.version = version
        group.failures = 0
        this.options.onTelemetry(probeRow.id, telemetryFor(probeRow, probe.dps))
        this.options.onStatus(probeRow.id, true, null)
        await this.pollGroup(group)
        return
      } catch (error) {
        lastError = translateTuyaError(error instanceof Error ? error.message : String(error))
        group.device = null
        try {
          device?.disconnect()
        } catch {
          // ignora
        }
      }
    }

    for (const row of group.rows) {
      this.options.onStatus(row.id, false, lastError)
    }
    this.scheduleRetry(group, 20_000)
  }

  private async pollGroup(group: DeviceGroup): Promise<void> {
    if (!group.device || group.stopped || this.stopped) return

    await this.exclusive(group, async () => {
      if (!group.device || group.stopped || this.stopped) return

      // Filhos Zigbee usam cid; o hub em si pode não expor DPs próprios.
      const children = group.rows.filter((row) => Boolean(row.metadata.tuya?.nodeId))
      const targets = children.length > 0 ? children : group.rows

      let successes = 0
      let lastError: string | null = null
      const failed: Array<{ id: string; message: string }> = []

      for (const row of targets) {
        if (!group.device || group.stopped || this.stopped) return
        try {
          const result = (await withTimeout(
            group.device.get({
              schema: true,
              cid: row.metadata.tuya?.nodeId
            }),
            2000,
            'Tempo esgotado na leitura local'
          )) as { dps?: Record<string, unknown> } | null
          if (!result?.dps) {
            failed.push({ id: row.id, message: 'Sem resposta de DPs' })
            continue
          }
          this.options.onTelemetry(row.id, telemetryFor(row, result.dps))
          this.options.onStatus(row.id, true, null)
          successes += 1
        } catch (error) {
          const message = translateTuyaError(
            error instanceof Error ? error.message : 'Falha na leitura local'
          )
          lastError = message
          failed.push({ id: row.id, message })
        }
      }

      if (successes === 0) {
        group.failures += 1
        if (group.failures < 2) {
          // Primeira falha: mantém o status atual e tenta de novo em 2 s.
          // Evita piscar offline durante um comando ou uma leitura isolada.
          group.timer = setTimeout(() => {
            void this.pollGroup(group)
          }, 2000)
          group.timer.unref?.()
          return
        }
        for (const row of group.rows) {
          this.options.onStatus(row.id, false, lastError ?? 'Sem resposta local')
        }
        const device = group.device
        group.device = null
        try {
          device?.disconnect()
        } catch {
          // ignora
        }
        group.timer = null
        this.scheduleRetry(group, 10_000)
        return
      }

      group.failures = 0
      for (const failure of failed) {
        this.options.onStatus(failure.id, false, failure.message)
      }
      for (const row of group.rows) {
        if (!targets.includes(row)) this.options.onStatus(row.id, true, null)
      }

      group.timer = setTimeout(() => {
        void this.pollGroup(group)
      }, 5000)
      group.timer.unref?.()
    })
  }

  private scheduleRetry(group: DeviceGroup, delay: number): void {
    if (group.stopped || this.stopped) return
    if (group.retryTimer) clearTimeout(group.retryTimer)
    group.retryTimer = setTimeout(() => {
      group.retryTimer = null
      void this.connectGroup(group)
    }, delay)
    group.retryTimer.unref?.()
  }
}
