import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { XMLParser } from 'fast-xml-parser'
import type {
  OnvifCredentials,
  OnvifDeviceInfo,
  OnvifProfile,
  OnvifProfilesResult
} from '@shared/types'
import { isPrivateHost } from '../tuyaNet'
import { asArray, attrOf, buildSoapEnvelope, escapeXml, textOf } from './xml'

const MAX_SOAP_RESPONSE_BYTES = 1024 * 1024

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
  textNodeName: '#text'
})

type XmlNode = Record<string, unknown>

class OnvifError extends Error {
  constructor(
    message: string,
    readonly statusCode?: number
  ) {
    super(message)
    this.name = 'OnvifError'
  }
}

function normalizeXaddr(xaddr: string): string {
  const trimmed = xaddr.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `http://${trimmed.replace(/^\/+/, '')}`
}

function assertPrivateOnvifAddress(address: string): void {
  if (!isPrivateHost(address)) {
    throw new OnvifError('Endereço ONVIF fora da rede local')
  }
}

/**
 * Credenciais ONVIF só podem ir para hosts da rede local. O XAddr de mídia,
 * eventos e a subscription vêm da câmera, então não podem ser confiados.
 */
export async function assertOnvifUrlAllowed(raw: string): Promise<URL> {
  let url: URL
  try {
    url = new URL(normalizeXaddr(raw))
  } catch {
    throw new OnvifError('Endereço ONVIF inválido')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new OnvifError('ONVIF aceita apenas http:// ou https://')
  }

  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) {
    assertPrivateOnvifAddress(host)
    return url
  }

  let addresses: Array<{ address: string }>
  try {
    addresses = await lookup(host, { all: true, verbatim: true })
  } catch {
    throw new OnvifError('Não foi possível resolver o endereço ONVIF')
  }
  if (!addresses.length) throw new OnvifError('Não foi possível resolver o endereço ONVIF')
  for (const address of addresses) assertPrivateOnvifAddress(address.address)
  return url
}

async function readSoapResponse(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_SOAP_RESPONSE_BYTES) {
    throw new OnvifError('Resposta ONVIF acima do limite')
  }
  if (!response.body) {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > MAX_SOAP_RESPONSE_BYTES) {
      throw new OnvifError('Resposta ONVIF acima do limite')
    }
    return text
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_SOAP_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new OnvifError('Resposta ONVIF acima do limite')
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
}

function serviceUrl(xaddr: string): string {
  try {
    const url = new URL(normalizeXaddr(xaddr))
    if (!url.pathname || url.pathname === '/') url.pathname = '/onvif/device_service'
    return url.toString()
  } catch {
    return normalizeXaddr(xaddr)
  }
}

function mediaFallbacks(deviceUrl: string): string[] {
  try {
    const url = new URL(deviceUrl)
    const path = url.pathname.replace(/device_service\/?$/i, 'media_service')
    return [url.toString(), new URL(path, url.origin).toString()]
  } catch {
    return []
  }
}

function faultMessage(body: XmlNode): string | null {
  const fault = body.Fault as XmlNode | undefined
  if (!fault) return null
  const reason = fault.Reason as XmlNode | undefined
  const text = textOf(reason, 'Text') ?? textOf(fault, 'faultstring')
  return text ?? 'Requisição ONVIF recusada'
}

export async function postSoap(
  url: string,
  action: string,
  body: string,
  credentials: OnvifCredentials
): Promise<XmlNode> {
  const headers: Record<string, string> = {
    'Content-Type': `application/soap+xml; charset=utf-8; action="${action}"`,
    SOAPAction: `"${action}"`,
    Accept: 'application/soap+xml, application/xml, text/xml'
  }

  const target = await assertOnvifUrlAllowed(url)
  const envelope = buildSoapEnvelope(body, {
    username: credentials.username ?? '',
    password: credentials.password ?? ''
  })

  const request = (headersToSend: Record<string, string>): Promise<Response> =>
    fetch(target, {
      method: 'POST',
      headers: headersToSend,
      body: envelope,
      redirect: 'manual',
      signal: AbortSignal.timeout(9000)
    })

  let response = await request(headers)

  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined)
    throw new OnvifError('A câmera tentou redirecionar a requisição ONVIF', response.status)
  }

  if (response.status === 401 && credentials.username) {
    await response.body?.cancel().catch(() => undefined)
    const basic = Buffer.from(`${credentials.username}:${credentials.password ?? ''}`).toString(
      'base64'
    )
    response = await request({ ...headers, Authorization: `Basic ${basic}` })
  }

  if (response.status === 401) {
    await response.body?.cancel().catch(() => undefined)
    throw new OnvifError('Usuário ou senha não aceitos pela câmera', 401)
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined)
    throw new OnvifError('A câmera tentou redirecionar a requisição ONVIF', response.status)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new OnvifError(`A câmera respondeu com HTTP ${response.status}`, response.status)
  }

  const xml = await readSoapResponse(response)

  let document: XmlNode
  try {
    document = parser.parse(xml) as XmlNode
  } catch {
    throw new OnvifError('Resposta ONVIF inválida')
  }

  const envelopeNode = document.Envelope as XmlNode | undefined
  const bodyNode = (envelopeNode?.Body ?? document.Body) as XmlNode | undefined
  if (!bodyNode) throw new OnvifError('Resposta ONVIF sem corpo')

  const fault = faultMessage(bodyNode)
  if (fault) throw new OnvifError(fault)

  return bodyNode
}

export function findResponseNode(body: XmlNode, name: string): XmlNode {
  const node = body[name]
  if (node && typeof node === 'object') return node as XmlNode
  return body
}

export async function resolveOnvifProfiles(
  xaddr: string,
  credentials: OnvifCredentials,
  preferredProfileToken?: string
): Promise<OnvifProfilesResult> {
  const deviceUrl = serviceUrl(xaddr)
  const normalized: OnvifCredentials = {
    username: credentials.username?.trim() || undefined,
    password: credentials.password ?? undefined
  }

  const capabilitiesBody = await postSoap(
    deviceUrl,
    'http://www.onvif.org/ver10/device/wsdl/GetCapabilities',
    `<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>`,
    normalized
  )

  const capabilities = findResponseNode(capabilitiesBody, 'GetCapabilitiesResponse')
    .Capabilities as XmlNode | undefined
  const media = capabilities?.Media as XmlNode | undefined
  const mediaUrlFromCaps = textOf(media, 'XAddr')

  const candidates = [mediaUrlFromCaps, ...mediaFallbacks(deviceUrl)].filter(
    (value): value is string => Boolean(value)
  )

  let profiles: OnvifProfile[] = []
  let resolvedMediaUrl: string | null = null

  for (const candidate of candidates) {
    try {
      const profilesBody = await postSoap(
        candidate,
        'http://www.onvif.org/ver10/media/wsdl/GetProfiles',
        '<trt:GetProfiles />',
        normalized
      )
      const response = findResponseNode(profilesBody, 'GetProfilesResponse')
      const rawProfiles = asArray(response.Profiles as XmlNode | XmlNode[])
      if (!rawProfiles.length) continue

      profiles = rawProfiles.map((profile) => {
        const encoder = profile.VideoEncoderConfiguration as XmlNode | undefined
        const resolution = encoder?.Resolution as XmlNode | undefined
        const rateControl = encoder?.RateControl as XmlNode | undefined
        return {
          token: attrOf(profile, 'token') ?? '',
          name: textOf(profile, 'Name') ?? 'Perfil',
          encoding: textOf(encoder, 'Encoding'),
          width: Number(textOf(resolution, 'Width')) || null,
          height: Number(textOf(resolution, 'Height')) || null,
          fps: Number(textOf(rateControl, 'FrameRateLimit')) || null,
          bitrate: Number(textOf(encoder, 'BitrateLimit')) || null
        }
      })
      resolvedMediaUrl = candidate
      break
    } catch {
      // tenta o próximo endpoint de mídia
    }
  }

  if (!profiles.length || !resolvedMediaUrl) {
    throw new OnvifError('Não foi possível obter os perfis de vídeo da câmera')
  }

  const selected =
    profiles.find((profile) => profile.token === preferredProfileToken) ?? selectProfile(profiles)
  const streamUrl = await getStreamUri(resolvedMediaUrl, selected.token, normalized)
  const snapshotUrl = await getSnapshotUri(resolvedMediaUrl, selected.token, normalized)

  let device: OnvifDeviceInfo = {
    manufacturer: null,
    model: null,
    firmware: null,
    serial: null
  }

  try {
    const infoBody = await postSoap(
      deviceUrl,
      'http://www.onvif.org/ver10/device/wsdl/GetDeviceInformation',
      '<tds:GetDeviceInformation />',
      normalized
    )
    const info = findResponseNode(infoBody, 'GetDeviceInformationResponse')
    device = {
      manufacturer: textOf(info, 'Manufacturer'),
      model: textOf(info, 'Model'),
      firmware: textOf(info, 'FirmwareVersion'),
      serial: textOf(info, 'SerialNumber')
    }
  } catch {
    // informação do dispositivo é opcional
  }

  return {
    device,
    profiles,
    selectedProfileToken: selected.token,
    streamUrl,
    snapshotUrl
  }
}

function selectProfile(profiles: OnvifProfile[]): OnvifProfile {
  const score = (profile: OnvifProfile): number => {
    const resolution = (profile.width ?? 0) * (profile.height ?? 0)
    const codec = profile.encoding?.toUpperCase() === 'H264' ? 2_000_000_000 : 0
    return codec + resolution
  }
  return [...profiles].sort((a, b) => score(b) - score(a))[0]
}

async function getStreamUri(
  mediaUrl: string,
  profileToken: string,
  credentials: OnvifCredentials
): Promise<string | null> {
  const body = await postSoap(
    mediaUrl,
    'http://www.onvif.org/ver10/media/wsdl/GetStreamUri',
    `<trt:GetStreamUri>
      <trt:StreamSetup>
        <tt:Stream>RTP-Unicast</tt:Stream>
        <tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport>
      </trt:StreamSetup>
      <trt:ProfileToken>${escapeXml(profileToken)}</trt:ProfileToken>
    </trt:GetStreamUri>`,
    credentials
  )
  const response = findResponseNode(body, 'GetStreamUriResponse')
  const mediaUri = response.MediaUri as XmlNode | undefined
  return textOf(mediaUri, 'Uri')
}

async function getSnapshotUri(
  mediaUrl: string,
  profileToken: string,
  credentials: OnvifCredentials
): Promise<string | null> {
  try {
    const body = await postSoap(
      mediaUrl,
      'http://www.onvif.org/ver10/media/wsdl/GetSnapshotUri',
      `<trt:GetSnapshotUri><trt:ProfileToken>${escapeXml(profileToken)}</trt:ProfileToken></trt:GetSnapshotUri>`,
      credentials
    )
    const response = findResponseNode(body, 'GetSnapshotUriResponse')
    const mediaUri = response.MediaUri as XmlNode | undefined
    return textOf(mediaUri, 'Uri')
  } catch {
    return null
  }
}
