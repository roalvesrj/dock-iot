import dgram from 'node:dgram'
import { randomUUID } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'
import type { DiscoveryState, OnvifDiscoveryResult } from '@shared/types'
import { asArray, textOf } from './xml'

const DISCOVERY_ADDRESS = '239.255.255.250'
const DISCOVERY_PORT = 3702
const SCAN_DURATION_MS = 4200
const MAX_DISCOVERY_RESULTS = 64

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false
})

type XmlNode = Record<string, unknown>

function probeMessage(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"
  xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing"
  xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"
  xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
  <e:Header>
    <w:MessageID>uuid:${randomUUID()}</w:MessageID>
    <w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>
    <w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>
  </e:Header>
  <e:Body>
    <d:Probe>
      <d:Types>dn:NetworkVideoTransmitter</d:Types>
    </d:Probe>
  </e:Body>
</e:Envelope>`
}

function scopeValue(scopes: string, key: string): string | null {
  const match = scopes.match(new RegExp(`onvif://www\\.onvif\\.org/${key}/([^\\s]+)`, 'i'))
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

function parseProbeMatch(xml: string): OnvifDiscoveryResult[] {
  let document: XmlNode
  try {
    document = parser.parse(xml) as XmlNode
  } catch {
    return []
  }

  const envelope = document.Envelope as XmlNode | undefined
  const body = (envelope?.Body ?? document.Body) as XmlNode | undefined
  if (!body) return []

  const matchesNode = body.ProbeMatches as XmlNode | undefined
  const rawMatches = asArray(
    (matchesNode?.ProbeMatch ?? body.ProbeMatch) as XmlNode | XmlNode[] | undefined
  )

  const results: OnvifDiscoveryResult[] = []

  for (const match of rawMatches) {
    if (!match || typeof match !== 'object') continue
    const xaddrs = textOf(match, 'XAddrs')
    if (!xaddrs) continue
    const scopes = textOf(match, 'Scopes') ?? ''
    const endpoint = match.EndpointReference as XmlNode | undefined
    const address = textOf(endpoint, 'Address') ?? randomUUID()

    for (const candidate of xaddrs.split(/\s+/).filter(Boolean)) {
      try {
        const url = new URL(candidate)
        const name =
          scopeValue(scopes, 'name') ?? scopeValue(scopes, 'hardware') ?? `${url.hostname}`
        results.push({
          id: `${address}|${candidate}`,
          name,
          xaddr: candidate,
          host: url.hostname,
          manufacturer: scopeValue(scopes, 'manufacturer'),
          model: scopeValue(scopes, 'hardware'),
          scopes: scopes.split(/\s+/).filter(Boolean)
        })
      } catch {
        // XAddr inválido
      }
    }
  }

  return results
}

interface DiscoveryEvents {
  onState: (state: DiscoveryState) => void
}

export class OnvifDiscovery {
  private state: DiscoveryState = {
    scanning: false,
    startedAt: null,
    results: [],
    error: null
  }
  private socket: dgram.Socket | null = null
  private timer: NodeJS.Timeout | null = null
  private reprobeTimer: NodeJS.Timeout | null = null

  constructor(private readonly events: DiscoveryEvents) {}

  getState(): DiscoveryState {
    return { ...this.state, results: [...this.state.results] }
  }

  start(): DiscoveryState {
    this.stop()

    this.state = {
      scanning: true,
      startedAt: new Date().toISOString(),
      results: [],
      error: null
    }
    this.events.onState(this.getState())

    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    this.socket = socket

    socket.on('error', (error) => {
      this.state = {
        ...this.state,
        scanning: false,
        error: `Não foi possível escanear a rede: ${error.message}`
      }
      this.cleanup()
      this.events.onState(this.getState())
    })

    socket.on('message', (message) => {
      const found = parseProbeMatch(message.toString('utf8'))
      if (!found.length) return

      const remaining = MAX_DISCOVERY_RESULTS - this.state.results.length
      if (remaining <= 0) return
      const known = new Set(this.state.results.map((item) => item.xaddr))
      const additions = found.filter((item) => !known.has(item.xaddr)).slice(0, remaining)
      if (!additions.length) return

      this.state = { ...this.state, results: [...this.state.results, ...additions] }
      this.events.onState(this.getState())
    })

    socket.bind(() => {
      try {
        socket.setBroadcast(true)
        socket.setMulticastTTL(4)
        socket.setMulticastLoopback(true)
      } catch {
        // opções não suportadas em todos os sistemas
      }
      this.sendProbe()
    })

    this.reprobeTimer = setTimeout(() => this.sendProbe(), 1400)
    this.timer = setTimeout(() => {
      this.state = { ...this.state, scanning: false }
      this.cleanup()
      this.events.onState(this.getState())
    }, SCAN_DURATION_MS)

    return this.getState()
  }

  stop(): DiscoveryState {
    if (this.timer) {
      this.state = { ...this.state, scanning: false }
      this.cleanup()
      this.events.onState(this.getState())
    }
    return this.getState()
  }

  private sendProbe(): void {
    if (!this.socket) return
    const payload = Buffer.from(probeMessage(), 'utf8')
    this.socket.send(payload, 0, payload.length, DISCOVERY_PORT, DISCOVERY_ADDRESS, () => {
      // envio best-effort
    })
  }

  private cleanup(): void {
    if (this.timer) clearTimeout(this.timer)
    if (this.reprobeTimer) clearTimeout(this.reprobeTimer)
    this.timer = null
    this.reprobeTimer = null
    if (this.socket) {
      try {
        this.socket.close()
      } catch {
        // socket já fechado
      }
      this.socket = null
    }
  }
}

export { parseProbeMatch }
