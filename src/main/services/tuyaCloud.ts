import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID
} from 'node:crypto'
import { toDataURL } from 'qrcode'
import type {
  DeviceCategory,
  DeviceInput,
  TuyaCloudState,
  TuyaCloudStatus,
  TuyaDeviceMetadata,
  TuyaDpSpec,
  TuyaSyncResult,
  TuyaSyncStage
} from '@shared/types'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import type { SettingsRepository } from '../db/settings'
import { decryptSecret, encryptSecret, isSecretStorageAvailable } from './secrets'
import { isPrivateHost, type LanDevice } from './tuyaNet'

const CLIENT_ID = 'HA_3y9q4ak7g4ephrvke'
const SCHEMA = 'haauthorize'
const QR_HOST = 'https://apigw.iotbing.com'
const TUYA_ENDPOINT_SUFFIXES = [
  'iotbing.com',
  'tuyaeu.com',
  'tuyaus.com',
  'tuyacn.com',
  'tuyain.com',
  'tuya.com'
]
const SESSION_KEY = 'tuya.session'
const LAST_SYNC_KEY = 'tuya.lastSyncAt'

const HUB_CATEGORIES = new Set([
  'wgsxj',
  'lyqwg',
  'bywg',
  'zigbee',
  'wg2',
  'dgnzk',
  'videohub',
  'xnwg',
  'qtyycp',
  'alexa_yywg',
  'gywg',
  'cnwg',
  'wfcon'
])

const LIGHTING_CATEGORIES = new Set([
  'cz',
  'kg',
  'pc',
  'dlq',
  'dj',
  'dd',
  'xdd',
  'fwd',
  'tgq',
  'tgkg',
  'dc',
  'cl',
  'tdq',
  'kj',
  'cj',
  'zndb'
])
const SENSOR_CATEGORIES = new Set([
  'wsdcg',
  'mcs',
  'pir',
  'sj',
  'ldcg',
  'door',
  'ywbj',
  'rqbj',
  'jwbj',
  'zd',
  'ths',
  'hps',
  'sos',
  'ms',
  'co2'
])
const CLIMATE_CATEGORIES = new Set(['kt', 'qn', 'wkq', 'rs', 'wkf', 'ktkzq'])
const CAMERA_CATEGORIES = new Set(['sp', 'ipc', 'dgh', 'sp_ipc'])

interface TuyaSession {
  userCode: string
  terminalId: string
  endpoint: string
  token: {
    t: number
    expireTime: number
    uid: string
    accessToken: string
    refreshToken: string
  }
}

interface TuyaCloudOptions {
  devices: DevicesRepository
  settings: SettingsRepository
  onStatus: (status: TuyaCloudStatus) => void
  onDevicesChanged: () => void
  removeDevice?: (id: string) => void
  getLocalOnline: () => number
  discoverHosts: () => Promise<Map<string, string>>
  findDevice: (id: string, key: string) => Promise<LanDevice | null>
}

export interface TuyaCloudDevice {
  id: string
  name: string
  category: string
  product_id?: string
  product_name?: string
  online?: boolean
  sub?: boolean
  ip?: string
  local_key?: string
  node_id?: string
  uuid?: string
  parent_id?: string
  gateway_id?: string
  support_local?: boolean
  status?: Array<{ code?: string; value?: unknown }>
}

interface TuyaSpec {
  dps: TuyaDpSpec[]
  powerDp: number
  supportLocal: boolean
}

function hashMd5(value: string): string {
  return createHash('md5').update(value).digest('hex')
}

function hmacSha256(key: string | Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest()
}

function encodeQuery(value: string): string {
  // encodeURIComponent deixa "+" intacto no base64; o servidor Tuya decodifica
  // "+" como espaço, então precisa virar %2B.
  return encodeURIComponent(value).replace(/\+/g, '%2B')
}

async function fetchTuya(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new Error('Não foi possível falar com a nuvem Tuya. Verifique a conexão.')
  }
}

export function normalizeTuyaEndpoint(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error('A Tuya retornou um endpoint inválido')
  }
  if (url.protocol !== 'https:') {
    throw new Error('O endpoint da Tuya precisa usar https://')
  }
  const host = url.hostname.toLowerCase()
  if (!TUYA_ENDPOINT_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    throw new Error('O endpoint da Tuya não pertence a um domínio permitido')
  }
  return url.origin
}

function randomString(length: number): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678'
  const bytes = randomBytes(length)
  let out = ''
  for (let index = 0; index < length; index += 1) {
    out += alphabet[bytes[index] % alphabet.length]
  }
  return out
}

export function signString(
  hashKey: string,
  query: string,
  body: string,
  headers: Record<string, string>
): string {
  const ordered = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token']
  const parts: string[] = []
  for (const key of ordered) {
    const value = headers[key]
    if (value) parts.push(`${key}=${value}`)
  }
  const sign = `${parts.join('||')}${query}${body}`
  return hmacSha256(hashKey, sign).toString('hex')
}

function encryptPayload(value: unknown, secret: string): string {
  const nonce = Buffer.from(randomString(12), 'utf8')
  const cipher = createCipheriv('aes-128-gcm', Buffer.from(secret, 'utf8'), nonce)
  const plain = Buffer.from(JSON.stringify(value), 'utf8')
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${nonce.toString('base64')}${Buffer.concat([encrypted, tag]).toString('base64')}`
}

export function decryptPayload<T>(value: string, secret: string): T {
  const payload = Buffer.from(value, 'base64')
  const nonce = payload.subarray(0, 12)
  const encrypted = payload.subarray(12, payload.length - 16)
  const tag = payload.subarray(payload.length - 16)
  const decipher = createDecipheriv('aes-128-gcm', Buffer.from(secret, 'utf8'), nonce)
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(encrypted), decipher.final()])
  return JSON.parse(plain.toString('utf8')) as T
}

export function categoryFor(device: TuyaCloudDevice, dps: TuyaDpSpec[]): DeviceCategory {
  const code = (device.category ?? '').toLowerCase()
  const name = `${device.name ?? ''} ${device.product_name ?? ''}`.toLowerCase()

  if (HUB_CATEGORIES.has(code)) return 'network'
  if (CAMERA_CATEGORIES.has(code)) return 'camera'
  if (CLIMATE_CATEGORIES.has(code)) return 'climate'
  if (SENSOR_CATEGORIES.has(code)) return 'sensor'
  if (LIGHTING_CATEGORIES.has(code)) return 'lighting'

  const codes = dps.map((dp) => dp.code.toLowerCase())
  if (
    codes.some((item) => item.includes('temp') || item.includes('humidity') || item.includes('co2'))
  ) {
    return 'climate'
  }
  if (
    codes.some(
      (item) =>
        item.includes('motion') ||
        item.includes('door') ||
        item.includes('contact') ||
        item.includes('battery')
    )
  ) {
    return 'sensor'
  }
  if (codes.some((item) => item.startsWith('switch'))) return 'lighting'
  if (/gateway|hub|roteador|router/.test(name)) return 'network'
  if (/lamp|light|bulb|luz/.test(name)) return 'lighting'
  if (/sensor|sensor|motion|door|contato|umidade|temperatura/.test(name)) return 'sensor'
  return 'sensor'
}

export function powerDpFor(dps: TuyaDpSpec[]): number {
  const preferred = ['switch', 'switch_1', 'switch_led', 'switch_1_1']
  for (const code of preferred) {
    const found = dps.find((dp) => dp.code === code)
    if (found) return found.id
  }
  return 1
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

export function canPruneTuyaDevices(input: {
  homes: number
  failedHomes: number
  devices: number
}): boolean {
  // Sem casas, com qualquer casa falha ou sem nenhum dispositivo a leitura não
  // é autoritativa: podar aqui apagaria dispositivos e local keys por engano.
  return input.homes > 0 && input.failedHomes === 0 && input.devices > 0
}

export class TuyaCloudService {
  private state: TuyaCloudState = 'disabled'
  private lastError: string | null = null
  private qrCodeDataUrl: string | null = null
  private pendingLogin: { token: string; userCode: string } | null = null
  private session: TuyaSession | null = null
  private refreshing = false
  private syncPromise: Promise<TuyaSyncResult> | null = null
  private syncStage: TuyaSyncStage = null

  constructor(private readonly options: TuyaCloudOptions) {
    this.session = this.loadSession()
    this.state = this.session ? 'authenticated' : 'disabled'
  }

  getStatus(): TuyaCloudStatus {
    const tuyaDevices = this.options.devices.list().filter((device) => device.sourceType === 'tuya')
    return {
      state: this.state,
      authenticated: Boolean(this.session),
      lastSyncAt: this.options.settings.get(LAST_SYNC_KEY),
      lastError: this.lastError,
      deviceCount: tuyaDevices.length,
      localOnline: this.options.getLocalOnline(),
      qrCodeDataUrl: this.qrCodeDataUrl,
      secureStorage: isSecretStorageAvailable(),
      syncStage: this.syncStage
    }
  }

  async startLogin(userCode: string): Promise<TuyaCloudStatus> {
    const code = userCode.trim()
    try {
      if (!code) throw new Error('Informe o User Code do app Tuya/Smart Life')

      const url = `${QR_HOST}/v1.0/m/life/home-assistant/qrcode/tokens?clientid=${encodeQuery(CLIENT_ID)}&usercode=${encodeQuery(code)}&schema=${SCHEMA}`
      const response = await fetchTuya(url, {
        method: 'POST',
        signal: AbortSignal.timeout(15_000)
      })
      const data = (await response.json()) as {
        success?: boolean
        msg?: string
        code?: number
        result?: { qrcode?: string }
      }
      if (!response.ok || !data.success || !data.result?.qrcode) {
        throw new Error(data.msg || `Não foi possível gerar o QR (${data.code ?? response.status})`)
      }

      this.pendingLogin = { token: data.result.qrcode, userCode: code }
      this.qrCodeDataUrl = await toDataURL(`tuyaSmart--qrLogin?token=${data.result.qrcode}`, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'Q'
      })
      this.state = 'awaiting-scan'
      this.lastError = null
      this.emit()
      return this.getStatus()
    } catch (error) {
      this.fail(error)
    }
  }

  async pollLogin(): Promise<TuyaCloudStatus> {
    if (!this.pendingLogin) return this.getStatus()
    const { token, userCode } = this.pendingLogin
    try {
      const url = `${QR_HOST}/v1.0/m/life/home-assistant/qrcode/tokens/${encodeQuery(token)}?clientid=${encodeQuery(CLIENT_ID)}&usercode=${encodeQuery(userCode)}`
      const response = await fetchTuya(url, { signal: AbortSignal.timeout(15_000) })
      const data = (await response.json()) as {
        success?: boolean
        msg?: string
        code?: number
        t?: number
        result?: Record<string, unknown>
      }
      if (!data.success || !data.result) return this.getStatus()

      const result = data.result
      const tokenInfo = {
        t: Number(data.t ?? result.t ?? Date.now()),
        expireTime: Number(result.expire_time ?? result.expireTime ?? 0),
        uid: String(result.uid ?? ''),
        accessToken: String(result.access_token ?? result.accessToken ?? ''),
        refreshToken: String(result.refresh_token ?? result.refreshToken ?? '')
      }
      if (!tokenInfo.accessToken || !tokenInfo.refreshToken) {
        throw new Error('Login concluído sem token de acesso')
      }

      const endpoint = normalizeTuyaEndpoint(String(result.endpoint ?? result.end_point ?? ''))

      this.session = {
        userCode,
        terminalId: String(result.terminal_id ?? result.terminalId ?? ''),
        endpoint,
        token: tokenInfo
      }
      this.pendingLogin = null
      this.qrCodeDataUrl = null
      this.state = 'authenticated'
      this.lastError = null
      this.saveSession()
      this.emit()
      return this.getStatus()
    } catch (error) {
      this.fail(error)
    }
  }

  async sync(): Promise<TuyaSyncResult> {
    if (this.syncPromise) return this.syncPromise
    this.syncPromise = this.runSync().finally(() => {
      this.syncPromise = null
    })
    return this.syncPromise
  }

  private async runSync(): Promise<TuyaSyncResult> {
    if (!this.session) throw new Error('Conecte a conta Tuya primeiro')
    this.state = 'syncing'
    this.lastError = null
    this.setSyncStage('homes')

    try {
      const homes = await this.request<Array<{ ownerId?: string; id?: string; name?: string }>>(
        'GET',
        '/v1.0/m/life/users/homes'
      )
      if (!Array.isArray(homes)) {
        throw new Error('A Tuya não retornou a lista de casas')
      }
      const devicesByHome: TuyaCloudDevice[] = []
      let failedHomes = 0
      for (const home of homes) {
        const homeId = home.ownerId ?? home.id
        if (!homeId) {
          failedHomes += 1
          continue
        }
        const devices = await this.request<TuyaCloudDevice[]>(
          'GET',
          '/v1.0/m/life/ha/home/devices',
          { homeId: String(homeId) }
        )
        if (!Array.isArray(devices)) {
          failedHomes += 1
          continue
        }
        devicesByHome.push(...devices)
      }

      const isGateway = (device: TuyaCloudDevice): boolean =>
        HUB_CATEGORIES.has(String(device.category ?? '').toLowerCase())
      const gatewayDevices = devicesByHome.filter(isGateway)
      const hubs = gatewayDevices.length
        ? gatewayDevices
        : devicesByHome.filter((device) => !device.local_key && !device.sub)
      const hubsWithIp = hubs.filter((hub) => Boolean(hub.ip))
      const hubFor = (device: TuyaCloudDevice): TuyaCloudDevice | null => {
        const direct = hubs.find(
          (candidate) => candidate.id === device.parent_id || candidate.id === device.gateway_id
        )
        if (direct) return direct
        if (!device.sub) return null
        if (hubs.length === 1) return hubs[0]
        return hubsWithIp[0] ?? hubs[0] ?? null
      }

      const existing = this.options.devices.list().filter((device) => device.sourceType === 'tuya')
      const known = new Map<string, StoredDevice>()
      for (const device of existing) {
        const meta = device.metadata.tuya
        if (!meta) continue
        known.set(`${meta.deviceId}|${meta.nodeId ?? ''}`, device)
      }

      this.setSyncStage('schemas')
      const specs = await mapLimit(devicesByHome, 4, (item) => this.fetchSpec(item.id))
      this.setSyncStage('probe')
      const lanHosts = devicesByHome.length
        ? await this.options.discoverHosts().catch(() => new Map<string, string>())
        : new Map<string, string>()

      const lanVersions = new Map<string, string>()
      const missingHosts = devicesByHome.filter(
        (device) =>
          !lanHosts.has(device.id) &&
          !device.sub &&
          Boolean(device.local_key) &&
          !isPrivateHost(device.ip)
      )
      for (const device of missingHosts.slice(0, 4)) {
        const found = await this.options.findDevice(device.id, device.local_key ?? '')
        if (found) {
          lanHosts.set(device.id, found.ip)
          lanVersions.set(device.id, found.version)
        }
      }

      // Confirma IP e versão de protocolo dos dispositivos que já estão na LAN.
      const probeable = devicesByHome.filter(
        (device) =>
          !device.sub &&
          Boolean(device.local_key) &&
          (lanHosts.has(device.id) || isPrivateHost(device.ip))
      )
      for (const device of probeable.slice(0, 6)) {
        if (lanVersions.has(device.id)) continue
        const found = await this.options.findDevice(device.id, device.local_key ?? '')
        if (found) {
          lanHosts.set(device.id, found.ip)
          lanVersions.set(device.id, found.version)
        }
      }

      let created = 0
      let updated = 0
      let removed = 0
      const matchedIds = new Set<string>()
      this.setSyncStage('saving')
      for (const [index, device] of devicesByHome.entries()) {
        const hub = hubFor(device)
        const localKey = device.local_key || hub?.local_key || ''
        const discoveredHost = lanHosts.get(device.id) ?? (hub ? lanHosts.get(hub.id) : undefined)
        const host = discoveredHost ?? device.ip ?? hub?.ip ?? null
        const nodeId = device.node_id || (device.sub ? device.uuid : undefined)
        const gatewayId = hub?.id ?? device.id
        const spec = specs[index]
        const category = categoryFor(device, spec.dps)
        const isHub = isGateway(device)
        const canControlLocal =
          Boolean(localKey) &&
          Boolean(host) &&
          (Boolean(discoveredHost) || isPrivateHost(host)) &&
          (!device.sub || Boolean(nodeId))
        const version =
          lanVersions.get(device.id) ?? (hub ? lanVersions.get(hub.id) : undefined) ?? '3.3'
        let encodedKey: string | null = null
        if (localKey) {
          try {
            encodedKey = encryptSecret(localKey)
          } catch {
            encodedKey = null
          }
        }
        const meta: TuyaDeviceMetadata = {
          deviceId: device.id,
          gatewayId,
          nodeId,
          productId: device.product_id,
          productName: device.product_name,
          protocolVersion: version,
          tuyaCategory: device.category,
          isHub,
          supportLocal: spec.supportLocal && canControlLocal && Boolean(encodedKey),
          dps: spec.dps,
          powerDp: spec.powerDp,
          syncedName: device.name || device.product_name || device.id,
          syncedCategory: category
        }
        const current = known.get(`${device.id}|${nodeId ?? ''}`)
        const previous = current?.metadata.tuya
        // Se o nome/categoria atual difere do último valor sincronizado, foi o
        // usuário quem mudou: preserva o ajuste em vez de sobrescrever.
        const customizedName = current
          ? previous?.syncedName
            ? current.name !== previous.syncedName
            : true
          : false
        const customizedCategory = current
          ? previous?.syncedCategory
            ? current.category !== previous.syncedCategory
            : true
          : false
        const metadata = { ...(current?.metadata ?? {}), tuya: meta }
        const input: DeviceInput = {
          name: customizedName && current ? current.name : meta.syncedName!,
          category: customizedCategory && current ? current.category : category,
          sourceType: 'tuya',
          host,
          port: 6668,
          username: gatewayId,
          metadata
        }

        if (current) {
          matchedIds.add(current.id)
          this.options.devices.update(current.id, input, encodedKey ?? undefined)
          updated += 1
        } else {
          const createdDevice = this.options.devices.create(input, encodedKey)
          matchedIds.add(createdDevice.id)
          created += 1
        }
      }

      // Só remove quando TODAS as casas foram lidas e vieram dispositivos.
      // Uma resposta vazia/parcial não pode apagar o catálogo e as local keys.
      const authoritative = canPruneTuyaDevices({
        homes: homes.length,
        failedHomes,
        devices: devicesByHome.length
      })
      if (authoritative) {
        for (const device of existing) {
          if (matchedIds.has(device.id)) continue
          if (this.options.removeDevice) {
            this.options.removeDevice(device.id)
            removed += 1
          } else if (this.options.devices.remove(device.id)) {
            removed += 1
          }
        }
      }

      this.options.settings.set(LAST_SYNC_KEY, new Date().toISOString())
      this.state = 'authenticated'
      this.setSyncStage(null)
      this.saveSession()
      this.options.onDevicesChanged()
      this.emit()
      return { created, updated, removed, total: devicesByHome.length }
    } catch (error) {
      this.state = 'error'
      this.setSyncStage(null)
      this.lastError = error instanceof Error ? error.message : 'Falha ao sincronizar com a Tuya'
      this.emit()
      throw error
    }
  }

  logout(): TuyaCloudStatus {
    this.session = null
    this.pendingLogin = null
    this.qrCodeDataUrl = null
    this.state = 'disabled'
    this.lastError = null
    this.syncStage = null
    this.options.settings.delete(SESSION_KEY)
    this.emit()
    return this.getStatus()
  }

  private async fetchSpec(deviceId: string): Promise<TuyaSpec> {
    const dps = new Map<number, TuyaDpSpec>()
    let supportLocal = true
    try {
      const strategy = await this.request<{
        dpStatusRelationDTOS?: Array<{
          dpId?: number
          dpCode?: string
          statusCode?: string
          valueType?: string
          valueDesc?: string
          supportLocal?: boolean
        }>
      }>('GET', `/v1.0/m/life/devices/${deviceId}/status`)
      for (const item of strategy?.dpStatusRelationDTOS ?? []) {
        if (item.supportLocal === false) supportLocal = false
        const code = item.statusCode ?? item.dpCode
        if (typeof item.dpId === 'number' && code) {
          dps.set(item.dpId, {
            id: item.dpId,
            code,
            type: item.valueType ?? 'Unknown',
            values: item.valueDesc
          })
        }
      }
    } catch {
      // schema é opcional; a leitura local ainda pode funcionar com os DPs brutos
    }

    try {
      const specs = await this.request<{
        functions?: Array<{ code?: string; type?: string; values?: unknown }>
        status?: Array<{ code?: string; type?: string; values?: unknown }>
      }>('GET', `/v1.1/m/life/${deviceId}/specifications`)
      const byCode = new Map([...dps.values()].map((dp) => [dp.code, dp]))
      for (const item of [...(specs?.functions ?? []), ...(specs?.status ?? [])]) {
        if (!item.code) continue
        const existing = byCode.get(item.code)
        if (existing) {
          existing.type = item.type ?? existing.type
          existing.values = item.values
        }
      }
    } catch {
      // sem specs; usa os DPs da estratégia
    }

    const list = [...dps.values()]
    return { dps: list, powerDp: powerDpFor(list), supportLocal }
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    params?: Record<string, string>,
    body?: Record<string, unknown>
  ): Promise<T> {
    if (!this.session) throw new Error('Sessão Tuya ausente')
    await this.refreshIfNeeded()

    const rid = randomUUID()
    const hashKey = hashMd5(`${rid}${this.session.token.refreshToken}`)
    const secret = hmacSha256(rid, hashKey).toString('hex').slice(0, 16)
    const encryptedParams = params ? encryptPayload(params, secret) : ''
    const encryptedBody = body ? encryptPayload(body, secret) : ''
    const now = Date.now()
    const headers: Record<string, string> = {
      'X-appKey': CLIENT_ID,
      'X-requestId': rid,
      'X-sid': '',
      'X-time': String(now),
      'X-token': this.session.token.accessToken
    }
    headers['X-sign'] = signString(hashKey, encryptedParams, encryptedBody, headers)

    const query = encryptedParams ? `?encdata=${encodeQuery(encryptedParams)}` : ''
    const endpoint = normalizeTuyaEndpoint(this.session.endpoint)
    const response = await fetchTuya(`${endpoint}${path}${query}`, {
      method,
      headers: {
        ...headers,
        ...(encryptedBody ? { 'Content-Type': 'application/json' } : {})
      },
      body: encryptedBody ? JSON.stringify({ encdata: encryptedBody }) : undefined,
      signal: AbortSignal.timeout(20_000)
    })
    const data = (await response.json()) as {
      success?: boolean
      code?: number
      msg?: string
      result?: unknown
      t?: number
    }
    if (!response.ok || !data.success) {
      throw new Error(data.msg || `Tuya respondeu HTTP ${response.status}`)
    }
    if (typeof data.result === 'string') {
      return decryptPayload<T>(data.result, secret)
    }
    return data.result as T
  }

  private async refreshIfNeeded(): Promise<void> {
    if (!this.session || this.refreshing) return
    const expiresAt = this.session.token.t + this.session.token.expireTime * 1000
    if (expiresAt - 60_000 > Date.now()) return

    this.refreshing = true
    try {
      const result = await this.requestWithoutRefresh<{
        expireTime?: number
        expire_time?: number
        uid?: string
        accessToken?: string
        access_token?: string
        refreshToken?: string
        refresh_token?: string
      }>('GET', `/v1.0/m/token/${this.session.token.refreshToken}`)
      if (result) {
        this.session.token = {
          t: Date.now(),
          expireTime: Number(result.expireTime ?? result.expire_time ?? 0),
          uid: String(result.uid ?? this.session.token.uid),
          accessToken: String(
            result.accessToken ?? result.access_token ?? this.session.token.accessToken
          ),
          refreshToken: String(
            result.refreshToken ?? result.refresh_token ?? this.session.token.refreshToken
          )
        }
        this.saveSession()
      }
    } catch {
      // Se a renovação falhar, a requisição principal ainda tenta com o token atual
      // e devolve o erro real da Tuya.
    } finally {
      this.refreshing = false
    }
  }

  private async requestWithoutRefresh<T>(method: string, path: string): Promise<T | null> {
    if (!this.session) return null
    const rid = randomUUID()
    const hashKey = hashMd5(`${rid}${this.session.token.refreshToken}`)
    const secret = hmacSha256(rid, hashKey).toString('hex').slice(0, 16)
    const headers: Record<string, string> = {
      'X-appKey': CLIENT_ID,
      'X-requestId': rid,
      'X-sid': '',
      'X-time': String(Date.now()),
      'X-token': this.session.token.accessToken
    }
    headers['X-sign'] = signString(hashKey, '', '', headers)
    const endpoint = normalizeTuyaEndpoint(this.session.endpoint)
    const response = await fetchTuya(`${endpoint}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(15_000)
    })
    const data = (await response.json()) as {
      success?: boolean
      result?: unknown
    }
    if (!data.success) return null
    return (
      typeof data.result === 'string' ? decryptPayload<T>(data.result, secret) : data.result
    ) as T
  }

  private loadSession(): TuyaSession | null {
    const encoded = this.options.settings.get(SESSION_KEY)
    const raw = decryptSecret(encoded)
    if (!raw) return null
    try {
      return JSON.parse(raw) as TuyaSession
    } catch {
      return null
    }
  }

  private setSyncStage(stage: TuyaSyncStage): void {
    this.syncStage = stage
    this.emit()
  }

  private saveSession(): void {
    if (!this.session) return
    try {
      const encoded = encryptSecret(JSON.stringify(this.session))
      if (encoded) this.options.settings.set(SESSION_KEY, encoded)
    } catch {
      // Sem cofre do sistema: a sessão vale apenas para esta execução.
      // O status expõe secureStorage=false para a UI avisar.
    }
  }

  private fail(error: unknown): never {
    this.state = 'error'
    this.lastError = error instanceof Error ? error.message : 'Falha ao falar com a nuvem Tuya'
    this.emit()
    throw error instanceof Error ? error : new Error(this.lastError)
  }

  private emit(): void {
    this.options.onStatus(this.getStatus())
  }
}
