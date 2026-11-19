import { createHash, randomBytes } from 'node:crypto'

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

export function textOf(node: unknown, key: string): string | null {
  if (!node || typeof node !== 'object') return null
  const record = node as Record<string, unknown>
  const value = record[key]
  if (value === undefined || value === null) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (typeof value === 'object' && '#text' in (value as Record<string, unknown>)) {
    return String((value as Record<string, unknown>)['#text'])
  }
  return null
}

export function attrOf(node: unknown, key: string): string | null {
  if (!node || typeof node !== 'object') return null
  const value = (node as Record<string, unknown>)[`@_${key}`]
  return value === undefined || value === null ? null : String(value)
}

export interface WsSecurityOptions {
  username: string
  password: string
}

export interface PasswordDigest {
  digest: string
  nonce: string
  created: string
}

export function buildPasswordDigest(
  password: string,
  nonceBytes: Buffer = randomBytes(16),
  created: Date = new Date()
): PasswordDigest {
  const createdIso = created.toISOString()
  const hash = createHash('sha1')
  hash.update(nonceBytes)
  hash.update(createdIso, 'utf8')
  hash.update(password, 'utf8')
  return {
    digest: hash.digest('base64'),
    nonce: nonceBytes.toString('base64'),
    created: createdIso
  }
}

export function buildSecurityHeader(options: WsSecurityOptions): string {
  const { digest, nonce, created } = buildPasswordDigest(options.password)
  return `<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
      <wsse:UsernameToken>
        <wsse:Username>${escapeXml(options.username)}</wsse:Username>
        <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</wsse:Password>
        <wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce}</wsse:Nonce>
        <wsu:Created>${created}</wsu:Created>
      </wsse:UsernameToken>
    </wsse:Security>`
}

export function buildSoapEnvelope(body: string, credentials?: WsSecurityOptions): string {
  const security = credentials?.username ? buildSecurityHeader(credentials) : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:tdn="http://www.onvif.org/ver10/network/wsdl" xmlns:tev="http://www.onvif.org/ver10/events/wsdl">
  <soap:Header>${security}</soap:Header>
  <soap:Body>${body}</soap:Body>
</soap:Envelope>`
}
