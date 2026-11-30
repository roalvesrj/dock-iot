import dgram from 'node:dgram'
import { XMLParser } from 'fast-xml-parser'
import Bonjour from 'bonjour-service'
import { SMART_TV_PORTS } from '@shared/constants'
import type { SmartTvDiscoveryResult, SmartTvProvider } from '@shared/types'
import { isPrivateHost } from './tuyaNet'
import type { RokuService } from './roku'

const SSDP_ADDRESS = '239.255.255.250'
const SSDP_PORT = 1900
const SSDP_TIMEOUT_MS = 4600
const MDNS_TIMEOUT_MS = 4200
const MAX_DESCRIPTION_BYTES = 256 * 1024
const DESCRIPTION_CONCURRENCY = 3
const MAX_SSDP_RESPONSES = 64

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

const SSDP_TARGETS: Array<{ st: string; provider: SmartTvProvider }> = [
  { st: 'urn:samsung.com:device:RemoteControlReceiver:1', provider: 'samsung' },
  { st: 'urn:lge-com:service:webos-second-screen:1', provider: 'lg' },
  { st: 'urn:dial-multiscreen-org:service:dial:1', provider: 'androidtv' }
]

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false
})

type XmlNode = Record<string, unknown>

interface SsdpHeaders {
  [key: string]: string
}

interface MdnsService {
  name?: string
  type?: string
  host?: string
  port?: number
  addresses?: string[]
  txt?: Record<string, unknown>
}

export function parseSsdpHeaders(text: string): SsdpHeaders {
  const headers: SsdpHeaders = {}
  for (const line of text.split(/\r?\n/)) {
    const separator = line.indexOf(':')
    if (separator <= 0) continue
    const key = line.slice(0, separator).trim().toUpperCase()
    const value = line.slice(separator + 1).trim()
    if (key) headers[key] = value
  }
  return headers
}

export function providerForSsdp(headers: SsdpHeaders): SmartTvProvider | null {
  const haystack = `${headers.ST ?? ''} ${headers.SERVER ?? ''} ${headers.USN ?? ''}`.toLowerCase()
  if (haystack.includes('samsung.com') || haystack.includes('samsung electronics')) return 'samsung'
  if (
    haystack.includes('lge-com') ||
    haystack.includes('webos') ||
    haystack.includes('lg electronics')
  ) {
    return 'lg'
  }
  if (haystack.includes('dial-multiscreen')) return 'androidtv'
  return null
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

export interface TvDescription {
  name: string | null
  model: string | null
  manufacturer: string | null
}

export function parseTvDescription(xml: string): TvDescription {
  const document = parser.parse(xml) as XmlNode
  const root = (document.root ?? document.device ?? document) as XmlNode
  const device = (root.device ?? root) as XmlNode
  return {
    name: textOf(device, 'friendlyName'),
    model: textOf(device, 'modelName') ?? textOf(device, 'modelDescription'),
    manufacturer: textOf(device, 'manufacturer')
  }
}

function serviceResult(
  provider: SmartTvProvider,
  host: string,
  port: number,
  name: string,
  model: string | null,
  protocol: string,
  brand: string
): SmartTvDiscoveryResult {
  return {
    provider,
    sourceType: provider,
    host,
    port: port || SMART_TV_PORTS[provider],
    name,
    brand,
    model,
    protocol,
    controllable: false,
    needsPairing:
      provider === 'samsung' ||
      provider === 'lg' ||
      provider === 'androidtv' ||
      provider === 'appletv'
  }
}

async function fetchLocal(url: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const parsed = new URL(url)
    if (!isPrivateHost(parsed.hostname)) return null
    const response = await fetch(url, {
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(2500)])
        : AbortSignal.timeout(2500),
      headers: { 'User-Agent': 'DockIoT-smarttv-discovery/1.0' }
    })
    if (!response.ok) return null
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_DESCRIPTION_BYTES) return null
    if (!response.body) {
      const text = await response.text()
      return text.length > MAX_DESCRIPTION_BYTES ? null : text
    }

    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > MAX_DESCRIPTION_BYTES) {
          await reader.cancel().catch(() => undefined)
          return null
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
    return new TextDecoder().decode(body)
  } catch {
    return null
  }
}

async function describeSamsung(
  host: string,
  signal?: AbortSignal
): Promise<{ name: string; model: string | null } | null> {
  const text = await fetchLocal(`http://${host}:${SMART_TV_PORTS.samsung}/api/v2/`, signal)
  if (!text) return null
  try {
    const document = JSON.parse(text) as {
      device?: { name?: string; modelName?: string; model?: string }
    }
    const device = document.device
    if (!device) return null
    return {
      name: device.name || 'Samsung Smart TV',
      model: device.modelName || device.model || null
    }
  } catch {
    return null
  }
}

async function describeWebOs(
  location: string,
  signal?: AbortSignal
): Promise<{ name: string; model: string | null } | null> {
  const text = await fetchLocal(location, signal)
  if (!text) return null
  const description = parseTvDescription(text)
  return {
    name: description.name || 'LG webOS TV',
    model: description.model || null
  }
}

async function describeDial(
  location: string,
  signal?: AbortSignal
): Promise<{
  name: string
  model: string | null
  manufacturer: string | null
} | null> {
  const text = await fetchLocal(location, signal)
  if (!text) return null
  const description = parseTvDescription(text)
  return {
    name: description.name || 'Smart TV',
    model: description.model || null,
    manufacturer: description.manufacturer || null
  }
}

function ssdpSearch(signal?: AbortSignal): Promise<SsdpHeaders[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    const responses: SsdpHeaders[] = []
    const seen = new Set<string>()
    const timers: NodeJS.Timeout[] = []
    let finished = false

    const finish = (): void => {
      if (finished) return
      finished = true
      for (const timer of timers) clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      try {
        socket.close()
      } catch {
        // já fechado
      }
      resolve(responses)
    }

    signal?.addEventListener('abort', finish, { once: true })

    socket.on('message', (message, remote) => {
      if (finished || responses.length >= MAX_SSDP_RESPONSES) return
      const headers = parseSsdpHeaders(message.toString('utf8'))
      const key = `${remote.address}|${headers.ST ?? ''}|${headers.USN ?? ''}`
      if (seen.has(key)) return
      seen.add(key)
      responses.push({ ...headers, REMOTE_ADDRESS: remote.address })
    })
    socket.on('error', finish)

    socket.bind(() => {
      if (finished) return
      try {
        socket.setMulticastTTL(4)
        socket.setMulticastLoopback(true)
      } catch {
        // opcional
      }
      const send = (): void => {
        if (finished) return
        for (const target of SSDP_TARGETS) {
          const payload = Buffer.from(
            'M-SEARCH * HTTP/1.1\r\n' +
              `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
              'MAN: "ssdp:discover"\r\n' +
              'MX: 2\r\n' +
              `ST: ${target.st}\r\n\r\n`,
            'utf8'
          )
          try {
            socket.send(payload, 0, payload.length, SSDP_PORT, SSDP_ADDRESS, () => {
              // best-effort
            })
          } catch {
            // socket já fechado por timeout/erro
            finish()
            return
          }
        }
      }
      send()
      timers.push(setTimeout(send, 1200), setTimeout(send, 2600))
    })

    const timeout = setTimeout(finish, SSDP_TIMEOUT_MS)
    timeout.unref?.()
    timers.push(timeout)
  })
}

interface SsdpCandidate {
  provider: SmartTvProvider
  host: string
  port: number
  location: string | null
}

function providerFromManufacturer(
  provider: SmartTvProvider,
  manufacturer: string | null
): SmartTvProvider {
  const value = manufacturer?.toLowerCase() ?? ''
  if (value.includes('samsung')) return 'samsung'
  if (value.includes('lg electronics') || /\blg\b/.test(value)) return 'lg'
  return provider
}

async function discoverSsdp(signal?: AbortSignal): Promise<SmartTvDiscoveryResult[]> {
  const responses = await ssdpSearch(signal)
  const candidates = new Map<string, SsdpCandidate>()

  for (const headers of responses) {
    if (signal?.aborted) break
    const provider = providerForSsdp(headers)
    if (!provider) continue
    const location = headers.LOCATION ?? null
    let host = headers.REMOTE_ADDRESS ?? ''
    let port = SMART_TV_PORTS[provider]
    if (location) {
      try {
        const url = new URL(location)
        if (isPrivateHost(url.hostname)) {
          host = url.hostname
          if (url.port) port = Number(url.port)
        }
      } catch {
        // LOCATION inválido
      }
    }
    if (!host || !isPrivateHost(host)) continue
    // Deduplica antes de buscar descrições; SSDP repete a mesma TV.
    const key = `${provider}:${host}`
    if (!candidates.has(key)) candidates.set(key, { provider, host, port, location })
  }

  const described = await mapLimit(
    [...candidates.values()],
    DESCRIPTION_CONCURRENCY,
    async (candidate): Promise<SmartTvDiscoveryResult | null> => {
      if (signal?.aborted) return null
      let { provider, port } = candidate
      let name =
        provider === 'samsung' ? 'Samsung Smart TV' : provider === 'lg' ? 'LG webOS TV' : 'Smart TV'
      let model: string | null = null
      let brand = provider === 'samsung' ? 'Samsung' : provider === 'lg' ? 'LG' : 'Google Cast/DIAL'

      if (provider === 'samsung') {
        const describedTv = await describeSamsung(candidate.host, signal)
        if (describedTv) {
          name = describedTv.name
          model = describedTv.model
        }
      } else if (candidate.location) {
        const describedTv =
          provider === 'lg'
            ? await describeWebOs(candidate.location, signal)
            : await describeDial(candidate.location, signal)
        if (describedTv) {
          name = describedTv.name
          model = describedTv.model
          if ('manufacturer' in describedTv) {
            const manufacturer =
              typeof describedTv.manufacturer === 'string' ? describedTv.manufacturer : null
            const corrected = providerFromManufacturer(provider, manufacturer)
            if (corrected !== provider) {
              provider = corrected
              port = SMART_TV_PORTS[corrected]
              brand =
                corrected === 'samsung' ? 'Samsung' : corrected === 'lg' ? 'LG' : 'Google Cast/DIAL'
            }
          }
        }
      }

      return serviceResult(
        provider,
        candidate.host,
        port,
        name,
        model,
        provider === 'samsung'
          ? 'SSDP · Tizen'
          : provider === 'lg'
            ? 'SSDP · webOS'
            : 'SSDP · DIAL',
        brand
      )
    }
  )

  return described.filter((item): item is SmartTvDiscoveryResult => item !== null)
}

function discoverMdns(signal?: AbortSignal): Promise<SmartTvDiscoveryResult[]> {
  return new Promise((resolve) => {
    const bonjour = new Bonjour()
    const results = new Map<string, SmartTvDiscoveryResult>()
    const browsers = [
      bonjour.find({ type: 'googlecast' }),
      bonjour.find({ type: 'airplay' }),
      bonjour.find({ type: 'appletv-v2' })
    ]
    let finished = false
    let timeout: NodeJS.Timeout | null = null

    const finish = (): void => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', finish)
      if (timeout) clearTimeout(timeout)
      for (const browser of browsers) browser.stop()
      bonjour.destroy()
      resolve([...results.values()])
    }

    const onUp = (service: MdnsService): void => {
      if (finished) return
      const address = (service.addresses ?? []).find((item) => isPrivateHost(item))
      if (!address) return
      const txt = service.txt ?? {}
      const friendly = typeof txt.fn === 'string' ? txt.fn : null

      if (service.type === 'googlecast') {
        const model = typeof txt.md === 'string' ? txt.md : null
        results.set(`androidtv:${address}`, {
          ...serviceResult(
            'androidtv',
            address,
            SMART_TV_PORTS.androidtv,
            friendly || service.name || 'Google Cast',
            model,
            'mDNS · Google Cast',
            'Google'
          ),
          needsPairing: false
        })
        return
      }

      const model = typeof txt.model === 'string' ? txt.model : null
      const isAppleTv = service.type === 'appletv-v2' || (model ? /^AppleTV/i.test(model) : false)
      if (!isAppleTv) return
      results.set(`appletv:${address}`, {
        ...serviceResult(
          'appletv',
          address,
          service.port || SMART_TV_PORTS.appletv,
          service.name || 'Apple TV',
          model,
          'mDNS · AirPlay',
          'Apple'
        ),
        needsPairing: true
      })
    }

    for (const browser of browsers) browser.on('up', onUp)
    signal?.addEventListener('abort', finish, { once: true })

    timeout = setTimeout(finish, MDNS_TIMEOUT_MS)
    timeout.unref?.()
  })
}

export class SmartTvDiscoveryService {
  constructor(
    private readonly roku: RokuService,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
  ) {}

  async discover(signal?: AbortSignal): Promise<SmartTvDiscoveryResult[]> {
    const [roku, ssdp, mdns] = await Promise.all([
      this.roku.discover(signal).catch((error) => {
        this.onLog?.('warn', `[smarttv] Roku scan: ${describeDiscoveryError(error)}`)
        return []
      }),
      discoverSsdp(signal).catch((error) => {
        this.onLog?.('warn', `[smarttv] SSDP scan: ${describeDiscoveryError(error)}`)
        return []
      }),
      discoverMdns(signal).catch((error) => {
        this.onLog?.('warn', `[smarttv] mDNS scan: ${describeDiscoveryError(error)}`)
        return []
      })
    ])

    const results = new Map<string, SmartTvDiscoveryResult>()
    for (const item of roku) {
      results.set(`roku:${item.host}`, {
        provider: 'roku',
        sourceType: 'roku',
        host: item.host,
        port: item.port,
        name: item.info.name,
        brand: 'Roku',
        model: item.info.model,
        protocol: 'ECP',
        controllable: true,
        needsPairing: false,
        info: item.info
      })
    }

    // Samsung/LG têm prioridade sobre um DIAL genérico no mesmo host.
    const priority: Record<SmartTvProvider, number> = {
      roku: 4,
      samsung: 3,
      lg: 3,
      androidtv: 2,
      appletv: 2
    }
    for (const item of [...ssdp, ...mdns]) {
      const sameHost = [...results.values()].find((entry) => entry.host === item.host)
      if (sameHost) {
        if (priority[sameHost.provider] >= priority[item.provider]) continue
        results.delete(`${sameHost.provider}:${sameHost.host}`)
      }
      results.set(`${item.provider}:${item.host}`, item)
    }

    const list = [...results.values()].sort((a, b) => a.name.localeCompare(b.name))
    this.onLog?.(
      'info',
      `[smarttv] ${list.length} encontrada(s): ${
        list
          .map((item) => `${item.provider}@${item.host}:${item.port} (${item.protocol})`)
          .join(', ') || 'nenhuma'
      }`
    )
    return list
  }
}

function describeDiscoveryError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
