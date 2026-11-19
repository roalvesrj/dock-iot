import { createHash, randomBytes } from 'node:crypto'

export interface DigestChallenge {
  realm: string
  nonce: string
  qop: string | null
  opaque: string | null
  algorithm: string
}

function md5(value: string): string {
  return createHash('md5').update(value).digest('hex')
}

export function parseDigestChallenge(header: string): DigestChallenge | null {
  if (!/digest\s+/i.test(header)) return null
  const fields: Record<string, string> = {}
  const source = header.replace(/^\s*digest\s+/i, '')
  const pattern = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g
  let match: RegExpExecArray | null

  while ((match = pattern.exec(source)) !== null) {
    fields[match[1].toLowerCase()] = match[2] ?? match[3]
  }

  if (!fields.realm || !fields.nonce) return null

  return {
    realm: fields.realm,
    nonce: fields.nonce,
    qop: fields.qop ?? null,
    opaque: fields.opaque ?? null,
    algorithm: fields.algorithm ?? 'MD5'
  }
}

export function buildDigestAuthorization(
  challenge: DigestChallenge,
  options: {
    username: string
    password: string
    method?: string
    uri: string
    cnonce?: string
    nc?: string
  }
): string {
  const method = options.method ?? 'GET'
  const nc = options.nc ?? '00000001'
  const cnonce = options.cnonce ?? randomBytes(8).toString('hex')
  const ha1 = md5(`${options.username}:${challenge.realm}:${options.password}`)
  const ha2 = md5(`${method}:${options.uri}`)
  const qop = challenge.qop?.split(',')[0]?.trim() ?? null

  const response = qop
    ? md5(`${ha1}:${challenge.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : md5(`${ha1}:${challenge.nonce}:${ha2}`)

  const parts = [
    `username="${options.username}"`,
    `realm="${challenge.realm}"`,
    `nonce="${challenge.nonce}"`,
    `uri="${options.uri}"`,
    `response="${response}"`
  ]

  if (challenge.algorithm) parts.push(`algorithm=${challenge.algorithm}`)
  if (qop) {
    parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`)
  }
  if (challenge.opaque) parts.push(`opaque="${challenge.opaque}"`)

  return `Digest ${parts.join(',')}`
}

export function basicAuthorization(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`
}

export async function fetchWithDigest(
  url: string,
  username: string,
  password: string,
  signal: AbortSignal
): Promise<Response> {
  const first = await fetch(url, { signal })

  if (first.status !== 401) return first

  const header = first.headers.get('www-authenticate') ?? ''
  await first.body?.cancel().catch(() => undefined)
  const target = new URL(url)

  if (/^\s*basic\s+/i.test(header)) {
    return fetch(url, {
      signal,
      headers: { Authorization: basicAuthorization(username, password) }
    })
  }

  const challenge = parseDigestChallenge(header)
  if (!challenge) return first

  const authorization = buildDigestAuthorization(challenge, {
    username,
    password,
    method: 'GET',
    uri: `${target.pathname}${target.search}`
  })

  return fetch(url, { signal, headers: { Authorization: authorization } })
}
