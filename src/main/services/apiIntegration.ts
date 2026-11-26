import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { API_CARD_ROLES, API_CARD_TYPES } from '@shared/types'
import type {
  ApiAuthType,
  ApiCardRole,
  ApiCardType,
  ApiFieldFormat,
  ApiFieldPreview,
  ApiIntegrationMetadata,
  ApiPreviewResult,
  ApiRequestInput,
  DeviceTelemetry
} from '@shared/types'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import { decryptSecret } from './secrets'

const DEFAULT_POLL_SECONDS = 30
const MIN_POLL_SECONDS = 10
const MAX_POLL_SECONDS = 300
const REQUEST_TIMEOUT_MS = 10_000
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_PREVIEW_FIELDS = 40
const MAX_DEPTH = 6
const MAX_SAMPLE_CHARS = 96

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'api_key',
  'apikey',
  'key',
  'password',
  'secret',
  'auth'
])

const FORBIDDEN_AUTH_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'cookie',
  'set-cookie'
])

export interface ApiRequestConfig {
  url: string
  authType: ApiAuthType
  authHeader: string | null
  username: string | null
  secret: string | null
}

interface ApiServiceOptions {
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

interface ApiGroup {
  device: StoredDevice
  timer: NodeJS.Timeout | null
  polling: boolean
  stopped: boolean
  failures: number
}

interface FetchJsonResult {
  data: unknown
  status: number
  latencyMs: number
}

export function normalizeApiUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    throw new Error('Endereço de API inválido')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('A API precisa usar http:// ou https://')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Não inclua usuário e senha na URL; use a autenticação do formulário')
  }
  for (const key of parsed.searchParams.keys()) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      throw new Error('Remova tokens/senhas da query string; use a autenticação do formulário')
    }
  }
  parsed.hash = ''
  return parsed.toString()
}

function assertAddressAllowed(address: string): void {
  const value = address.toLowerCase()
  if (value === '0.0.0.0' || value === '::') {
    throw new Error('Endereço de API inválido')
  }
  if (value.startsWith('::ffff:')) {
    assertAddressAllowed(value.slice(7))
    return
  }
  // Link-local inclui o endpoint de metadados 169.254.169.254.
  if (value.startsWith('169.254.') || value.startsWith('fe80:') || value.startsWith('ff')) {
    throw new Error('Endereço de API não permitido')
  }
}

function isPrivateAddress(address: string): boolean {
  const value = address.toLowerCase()
  if (value.startsWith('::ffff:')) return isPrivateAddress(value.slice(7))
  if (value === '::1') return true
  if (value.startsWith('fc') || value.startsWith('fd')) return true
  if (value.startsWith('127.')) return true
  if (value.startsWith('10.')) return true
  if (value.startsWith('192.168.')) return true
  return /^172\.(1[6-9]|2\d|3[01])\./.test(value)
}

export async function resolveApiUrl(raw: string): Promise<{ url: URL; privateHost: boolean }> {
  const parsed = new URL(normalizeApiUrl(raw))
  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) {
    assertAddressAllowed(host)
    return { url: parsed, privateHost: isPrivateAddress(host) }
  }

  let addresses: Array<{ address: string }>
  try {
    addresses = await lookup(host, { all: true, verbatim: true })
  } catch {
    throw new Error('Não foi possível resolver o endereço da API')
  }
  if (!addresses.length) throw new Error('Não foi possível resolver o endereço da API')
  for (const item of addresses) assertAddressAllowed(item.address)
  return {
    url: parsed,
    privateHost: addresses.every((item) => isPrivateAddress(item.address))
  }
}

export async function assertApiHostAllowed(raw: string): Promise<URL> {
  return (await resolveApiUrl(raw)).url
}

function normalizeAuthHeader(value: string | null | undefined): string | null {
  if (!value) return null
  const header = value.trim()
  if (!/^[A-Za-z0-9-]{1,64}$/.test(header)) {
    throw new Error('Nome de header inválido')
  }
  if (FORBIDDEN_AUTH_HEADERS.has(header.toLowerCase())) {
    throw new Error('Este header não pode ser usado para autenticação')
  }
  return header
}

export function buildApiHeaders(
  config: Pick<ApiRequestConfig, 'authType' | 'authHeader' | 'username' | 'secret'>,
  appVersion = '0.0.0'
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': `DockIoT/${appVersion}`
  }

  if (config.authType === 'none') return headers
  if (!config.secret) throw new Error('Informe o token ou a senha da API')

  if (config.authType === 'bearer') {
    headers.Authorization = `Bearer ${config.secret}`
  } else if (config.authType === 'basic') {
    const username = config.username ?? ''
    headers.Authorization = `Basic ${Buffer.from(`${username}:${config.secret}`).toString('base64')}`
  } else if (config.authType === 'header') {
    const header = normalizeAuthHeader(config.authHeader) ?? 'X-API-Key'
    headers[header] = config.secret
  }

  return headers
}

export function resolveJsonPointer(document: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') return document
  if (!pointer.startsWith('/')) throw new Error(`JSON Pointer inválido: ${pointer}`)

  return pointer
    .slice(1)
    .split('/')
    .reduce<unknown>((node, token) => {
      if (node === null || typeof node !== 'object') return undefined
      const key = token.replace(/~1/g, '/').replace(/~0/g, '~')
      if (Array.isArray(node)) {
        const index = Number(key)
        return Number.isInteger(index) ? node[index] : undefined
      }
      return (node as Record<string, unknown>)[key]
    }, document)
}

function escapePointer(value: string): string {
  return value.replace(/~/g, '~0').replace(/\//g, '~1')
}

function labelForPath(path: string): string {
  const segments = path.split('/').filter(Boolean)
  const name = [...segments].reverse().find((segment) => !/^\d+$/.test(segment)) ?? 'valor'
  return name
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .slice(0, 40)
}

function sampleFor(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'object') return Array.isArray(value) ? `[${value.length}]` : '{…}'
  return String(value).slice(0, MAX_SAMPLE_CHARS)
}

function previewType(value: unknown): ApiFieldPreview['type'] {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'string') return 'string'
  return 'object'
}

export function flattenJson(
  value: unknown,
  base = '',
  depth = 0,
  output: ApiFieldPreview[] = []
): ApiFieldPreview[] {
  if (output.length >= MAX_PREVIEW_FIELDS) return output

  if (value === null || typeof value !== 'object') {
    output.push({
      path: base || '/',
      label: labelForPath(base),
      type: previewType(value),
      sample: sampleFor(value)
    })
    return output
  }

  if (Array.isArray(value)) {
    if (value.length > 0) flattenJson(value[0], `${base}/0`, depth + 1, output)
    return output
  }

  if (depth >= MAX_DEPTH) return output
  for (const [key, child] of Object.entries(value)) {
    if (output.length >= MAX_PREVIEW_FIELDS) break
    flattenJson(child, `${base}/${escapePointer(key)}`, depth + 1, output)
  }
  return output
}

export function coerceFieldValue(
  value: unknown,
  format: ApiFieldFormat = 'text'
): string | number | boolean | null {
  if (value === null || value === undefined) return null
  if (format === 'boolean') {
    if (typeof value === 'string')
      return !['false', '0', '', 'não', 'nao'].includes(value.toLowerCase())
    return Boolean(value)
  }
  if (format === 'number' || format === 'percent') {
    const number =
      typeof value === 'number'
        ? value
        : Number(String(value).replace('%', '').replace(',', '.').trim())
    return Number.isFinite(number) ? number : null
  }
  if (format === 'date') {
    const date = new Date(String(value))
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  if (typeof value === 'object') return JSON.stringify(value).slice(0, 200)
  return String(value)
}

async function readBodyLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('Resposta da API acima do limite')
  }
  if (!response.body) {
    const body = new Uint8Array(await response.arrayBuffer())
    if (body.length > maxBytes) throw new Error('Resposta da API acima do limite')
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
        throw new Error('Resposta da API acima do limite')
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

async function fetchJson(config: ApiRequestConfig, appVersion: string): Promise<FetchJsonResult> {
  const { url, privateHost } = await resolveApiUrl(config.url)
  if (url.protocol === 'http:' && config.authType !== 'none' && !privateHost) {
    throw new Error('Use https:// para enviar credenciais a um host público')
  }

  const started = Date.now()
  const response = await fetch(url, {
    headers: buildApiHeaders(config, appVersion),
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  const latencyMs = Date.now() - started

  if (response.status >= 300 && response.status < 400) {
    throw new Error('A API tentou redirecionar; redirecionamentos não são seguidos')
  }
  if (!response.ok) {
    throw new Error(`A API respondeu ${response.status}`)
  }

  const body = await readBodyLimited(response, MAX_RESPONSE_BYTES)
  try {
    return { data: JSON.parse(new TextDecoder().decode(body)), status: response.status, latencyMs }
  } catch {
    throw new Error('A API não retornou um JSON válido')
  }
}

export function describeApiError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || /aborted|timed out/i.test(error.message)) {
      return 'Tempo esgotado ao falar com a API'
    }
    return error.message
  }
  return 'Falha ao falar com a API'
}

function resolvePollSeconds(metadata: ApiIntegrationMetadata): number {
  const value = metadata.pollSeconds ?? DEFAULT_POLL_SECONDS
  return Math.min(MAX_POLL_SECONDS, Math.max(MIN_POLL_SECONDS, Math.round(value)))
}

function resolveSecret(device: StoredDevice): string | null {
  return decryptSecret(device.passwordEnc)
}

function configForDevice(device: StoredDevice): ApiRequestConfig {
  const metadata = device.metadata.api
  if (!metadata) throw new Error('Integração sem configuração de API')
  return {
    url: normalizeApiUrl(metadata.url),
    authType: metadata.authType,
    authHeader: metadata.authHeader ?? null,
    username: device.username,
    secret: resolveSecret(device)
  }
}

export class ApiIntegrationService {
  private readonly groups = new Map<string, ApiGroup>()
  private stopped = true

  constructor(private readonly options: ApiServiceOptions) {}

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
    const devices = this.options.devices.list().filter((device) => device.sourceType === 'api')
    const ids = new Set(devices.map((device) => device.id))

    for (const device of devices) {
      const existing = this.groups.get(device.id)
      if (existing) {
        existing.device = device
        continue
      }
      const group: ApiGroup = { device, timer: null, polling: false, stopped: false, failures: 0 }
      this.groups.set(device.id, group)
      this.schedule(group, 0)
    }

    for (const [id, group] of this.groups) {
      if (ids.has(id)) continue
      this.stopGroup(group)
      this.groups.delete(id)
    }
  }

  async probeDevice(deviceId: string): Promise<ApiPreviewResult> {
    const device = this.options.devices.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')
    return this.probe(configForDevice(device))
  }

  async probe(config: ApiRequestConfig): Promise<ApiPreviewResult> {
    try {
      const result = await fetchJson(config, this.options.appVersion ?? '0.0.0')
      const fields = flattenJson(result.data)
      return {
        ok: true,
        message: `API respondeu ${result.status} · ${fields.length} campo(s)`,
        status: result.status,
        latencyMs: result.latencyMs,
        fields
      }
    } catch (error) {
      return {
        ok: false,
        message: describeApiError(error),
        status: null,
        latencyMs: null,
        fields: []
      }
    }
  }

  private schedule(group: ApiGroup, delay: number): void {
    if (group.stopped || this.stopped) return
    if (group.timer) clearTimeout(group.timer)
    group.timer = setTimeout(() => {
      group.timer = null
      void this.pollGroup(group)
    }, delay)
    group.timer.unref?.()
  }

  private async pollGroup(group: ApiGroup): Promise<void> {
    if (group.stopped || this.stopped || group.polling) return
    group.polling = true
    const device = group.device

    try {
      const metadata = device.metadata.api
      if (!metadata) throw new Error('Integração sem configuração de API')
      const result = await fetchJson(configForDevice(device), this.options.appVersion ?? '0.0.0')
      const values: Record<string, string | number | boolean> = {}

      metadata.fields.forEach((field, index) => {
        const value = resolveJsonPointer(result.data, field.path)
        const coerced = coerceFieldValue(value, field.format ?? 'text')
        if (coerced !== null) values[`api${index}`] = coerced
      })

      if (!Object.keys(values).length) {
        throw new Error('A API não retornou nenhum dos campos mapeados')
      }

      group.failures = 0
      this.options.onStatus(device.id, true, null, result.latencyMs)
      this.options.onTelemetry(device.id, {
        values,
        updatedAt: new Date().toISOString()
      })
    } catch (error) {
      group.failures += 1
      const message = describeApiError(error)
      this.options.onStatus(device.id, false, message)
      this.options.onLog?.('warn', `[api] ${device.name}: ${message}`)
    } finally {
      group.polling = false
      const metadata = device.metadata.api
      const base = metadata ? resolvePollSeconds(metadata) * 1000 : DEFAULT_POLL_SECONDS * 1000
      const backoff =
        group.failures > 0 ? Math.min(MAX_POLL_SECONDS * 1000, base * 2 ** group.failures) : base
      this.schedule(group, backoff)
    }
  }

  private stopGroup(group: ApiGroup): void {
    group.stopped = true
    if (group.timer) clearTimeout(group.timer)
    group.timer = null
  }
}

export function parseApiMetadata(input: unknown): ApiIntegrationMetadata {
  if (!input || typeof input !== 'object') throw new Error('Configure a API antes de salvar')
  const value = input as Record<string, unknown>
  const authType = value.authType
  if (
    authType !== 'none' &&
    authType !== 'bearer' &&
    authType !== 'basic' &&
    authType !== 'header'
  ) {
    throw new Error('Tipo de autenticação inválido')
  }

  const fields = Array.isArray(value.fields) ? value.fields : []
  if (!fields.length) throw new Error('Escolha pelo menos um campo para exibir')
  if (fields.length > 6) throw new Error('Escolha no máximo 6 campos')

  const cardType = value.cardType
  if (cardType !== undefined && !API_CARD_TYPES.includes(cardType as ApiCardType)) {
    throw new Error('Tipo de card inválido')
  }

  const parsedFields = fields.map((field) => {
    if (!field || typeof field !== 'object') throw new Error('Campo de API inválido')
    const entry = field as Record<string, unknown>
    const path = typeof entry.path === 'string' ? entry.path.trim() : ''
    const label = typeof entry.label === 'string' ? entry.label.trim() : ''
    if (!path.startsWith('/')) throw new Error('Caminho de campo inválido')
    if (!label) throw new Error('Todo campo precisa de um rótulo')
    const format = entry.format
    if (
      format !== undefined &&
      format !== 'text' &&
      format !== 'number' &&
      format !== 'percent' &&
      format !== 'date' &&
      format !== 'boolean'
    ) {
      throw new Error('Formato de campo inválido')
    }
    const role = entry.role
    if (role !== undefined && !API_CARD_ROLES.includes(role as ApiCardRole)) {
      throw new Error('Papel de campo inválido')
    }
    return {
      path,
      label: label.slice(0, 40),
      unit: typeof entry.unit === 'string' ? entry.unit.trim().slice(0, 12) : undefined,
      format: format as ApiFieldFormat | undefined,
      role: role as ApiCardRole | undefined
    }
  })

  return {
    url: normalizeApiUrl(String(value.url ?? '')),
    authType,
    authHeader:
      normalizeAuthHeader(typeof value.authHeader === 'string' ? value.authHeader : null) ??
      undefined,
    pollSeconds: resolvePollSeconds({
      url: '',
      authType,
      pollSeconds: typeof value.pollSeconds === 'number' ? value.pollSeconds : undefined,
      fields: parsedFields
    }),
    cardType: cardType as ApiCardType | undefined,
    fields: parsedFields
  }
}

export function resolveRequestConfig(
  input: ApiRequestInput,
  device: StoredDevice | null
): ApiRequestConfig {
  const metadata = device?.metadata.api
  const url = normalizeApiUrl(input.url ?? metadata?.url ?? '')
  const authType = input.authType ?? metadata?.authType ?? 'none'
  const authHeader = input.authHeader ?? metadata?.authHeader ?? null
  const username = input.username ?? device?.username ?? null

  let secret = input.password?.trim() ? input.password : null
  if (!secret && device && authType !== 'none') {
    const stored = resolveSecret(device)
    if (stored) {
      const storedHost = metadata ? new URL(metadata.url).host : null
      if (storedHost && storedHost !== new URL(url).host && !input.password) {
        throw new Error('Informe o token novamente ao mudar o endereço da API')
      }
      secret = stored
    }
  }

  return { url, authType, authHeader, username, secret }
}
