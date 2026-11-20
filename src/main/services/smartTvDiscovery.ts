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

async function fetchLocal(url: string): Promise<string | null> {
  try {
    const parsed = new URL(url)
    if (!isPrivateHost(parsed.hostname)) return null
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
      headers: { 'User-Agent': 'DockIoT-smarttv-discovery/1.0' }
    })
    if (!response.ok) return null
    return response.text()
  } catch {
    return null
  }
}

async function describeSamsung(
  host: string
): Promise<{ name: string; model: string | null } | null> {
  const text = await fetchLocal(`http://${host}:${SMART_TV_PORTS.samsung}/api/v2/`)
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
  location: string
): Promise<{ name: string; model: string | null } | null> {
  const text = await fetchLocal(location)
  if (!text) return null
  const description = parseTvDescription(text)
  return {
    name: description.name || 'LG webOS TV',
    model: description.model || null
  }
}

async function describeDial(location: string): Promise<{
  name: string
  model: string | null
  manufacturer: string | null
} | null> {
  const text = await fetchLocal(location)
  if (!text) return null
  const description = parseTvDescription(text)
  return {
    name: description.name || 'Smart TV',
    model: description.model || null,
    manufacturer: description.manufacturer || null
  }
}

function ssdpSearch(): Promise<SsdpHeaders[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    const responses: SsdpHeaders[] = []
    const seen = new Set<string>()

    const finish = (): void => {
      try {
        socket.close()
      } catch {
        // já fechado
      }
      resolve(responses)
    }

    socket.on('message', (message, remote) => {
      const headers = parseSsdpHeaders(message.toString('utf8'))
      const key = `${remote.address}|${headers.ST ?? ''}|${headers.USN ?? ''}`
      if (seen.has(key)) return
      seen.add(key)
      responses.push({ ...headers, REMOTE_ADDRESS: remote.address })
    })
    socket.on('error', finish)

    socket.bind(() => {
      try {
        socket.setMulticastTTL(4)
        socket.setMulticastLoopback(true)
      } catch {
        // opcional
      }
      const send = (): void => {
        for (const target of SSDP_TARGETS) {
          const payload = Buffer.from(
            'M-SEARCH * HTTP/1.1\r\n' +
              `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
              'MAN: "ssdp:discover"\r\n' +
              'MX: 2\r\n' +
              `ST: ${target.st}\r\n\r\n`,
            'utf8'
          )
          socket.send(payload, 0, payload.length, SSDP_PORT, SSDP_ADDRESS, () => {
            // best-effort
          })
        }
      }
      send()
      setTimeout(send, 1200)
      setTimeout(send, 2600)
    })

    setTimeout(finish, SSDP_TIMEOUT_MS)
  })
}

async function discoverSsdp(): Promise<SmartTvDiscoveryResult[]> {
  const responses = await ssdpSearch()
  const results = new Map<string, SmartTvDiscoveryResult>()

  for (const headers of responses) {
    const provider = providerForSsdp(headers)
    if (!provider) continue
    const location = headers.LOCATION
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

    let name =
      provider === 'samsung' ? 'Samsung Smart TV' : provider === 'lg' ? 'LG webOS TV' : 'Smart TV'
    let model: string | null = null

    if (provider === 'samsung') {
      const described = await describeSamsung(host)
      if (described) {
        name = described.name
        model = described.model
      }
    } else if (provider === 'lg' && location) {
      const described = await describeWebOs(location)
      if (described) {
        name = described.name
        model = described.model
      }
    } else if (provider === 'androidtv' && location) {
      const described = await describeDial(location)
      if (described) {
        name = described.name
        model = described.model
      }
    }

    const key = `${provider}:${host}`
    if (!results.has(key)) {
      results.set(
        key,
        serviceResult(
          provider,
          host,
          port,
          name,
          model,
          provider === 'samsung'
            ? 'SSDP · Tizen'
            : provider === 'lg'
              ? 'SSDP · webOS'
              : 'SSDP · DIAL',
          provider === 'samsung' ? 'Samsung' : provider === 'lg' ? 'LG' : 'Android TV'
        )
      )
    }
  }

  return [...results.values()]
}

function discoverMdns(): Promise<SmartTvDiscoveryResult[]> {
  return new Promise((resolve) => {
    const bonjour = new Bonjour()
    const results = new Map<string, SmartTvDiscoveryResult>()
    const browsers = [
      bonjour.find({ type: 'googlecast' }),
      bonjour.find({ type: 'airplay' }),
      bonjour.find({ type: 'appletv-v2' })
    ]

    const onUp = (service: MdnsService): void => {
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

    setTimeout(() => {
      for (const browser of browsers) browser.stop()
      bonjour.destroy()
      resolve([...results.values()])
    }, MDNS_TIMEOUT_MS)
  })
}

export class SmartTvDiscoveryService {
  constructor(
    private readonly roku: RokuService,
    private readonly onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
  ) {}

  async discover(): Promise<SmartTvDiscoveryResult[]> {
    const [roku, ssdp, mdns] = await Promise.all([
      this.roku.discover().catch((error) => {
        this.onLog?.('warn', `[smarttv] Roku scan: ${describeDiscoveryError(error)}`)
        return []
      }),
      discoverSsdp().catch((error) => {
        this.onLog?.('warn', `[smarttv] SSDP scan: ${describeDiscoveryError(error)}`)
        return []
      }),
      discoverMdns().catch((error) => {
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
      `[smarttv] ${list.length} encontrada(s): ${list
        .map((item) => `${item.provider}@${item.host}:${item.port}`)
        .join(', ')}`
    )
    return list
  }
}

function describeDiscoveryError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
