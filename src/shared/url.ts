export interface ParsedStreamUrl {
  protocol: string
  host: string
  port: number | null
  username: string | null
  password: string | null
  sanitizedUrl: string
}

const STREAM_PROTOCOLS = new Set(['rtsp:', 'rtsps:', 'rtspx:', 'http:', 'https:'])

/**
 * Parâmetros que carregam credenciais em URLs de câmera. A URL real continua
 * no main; o renderer recebe uma versão sem esses valores.
 */
export const SENSITIVE_URL_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'password',
  'passwd',
  'pwd',
  'secret',
  'client_key',
  'client-key',
  'local_key',
  'local-key',
  'pairing',
  'signature',
  'sig',
  'auth',
  'code',
  'key',
  'api_key',
  'apikey',
  'sid',
  'session',
  'sessionid'
])

export function parseStreamUrl(raw: string | null | undefined): ParsedStreamUrl | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  try {
    const url = new URL(trimmed)
    if (!STREAM_PROTOCOLS.has(url.protocol)) return null

    const username = url.username ? decodeURIComponent(url.username) : null
    const password = url.password ? decodeURIComponent(url.password) : null
    const sanitized = new URL(url.toString())
    sanitized.username = ''
    sanitized.password = ''

    const port = url.port ? Number.parseInt(url.port, 10) : null

    return {
      protocol: url.protocol.replace(':', ''),
      host: url.hostname,
      port: Number.isFinite(port) ? port : null,
      username,
      password,
      sanitizedUrl: sanitized.toString()
    }
  } catch {
    return null
  }
}

export function hostPortFromUrl(
  raw: string | null | undefined
): { host: string; port: number | null } | null {
  const parsed = parseStreamUrl(raw)
  return parsed ? { host: parsed.host, port: parsed.port } : null
}

export function displayAddress(
  host: string | null,
  port: number | null,
  fallbackUrl?: string | null
): string {
  const fromUrl = hostPortFromUrl(fallbackUrl)
  const resolvedHost = host ?? fromUrl?.host
  const resolvedPort = port ?? fromUrl?.port
  if (!resolvedHost) return 'Sem endereço'
  return resolvedPort ? `${resolvedHost}:${resolvedPort}` : resolvedHost
}

export function redactStreamUrl(raw: string | null | undefined): string | null {
  const parsed = parseStreamUrl(raw)
  if (!parsed) return null

  const sanitized = new URL(parsed.sanitizedUrl)
  for (const key of [...sanitized.searchParams.keys()]) {
    if (SENSITIVE_URL_QUERY_KEYS.has(key.toLowerCase())) {
      sanitized.searchParams.delete(key)
    }
  }
  // Fragmentos não são enviados ao servidor na maioria dos protocolos, mas
  // podem carregar credenciais em links compartilhados.
  sanitized.hash = ''
  return sanitized.toString()
}

/**
 * O renderer recebe a URL sem credenciais. Quando o formulário devolve
 * exatamente essa versão redigida, mantemos a URL real (com token/userinfo)
 * que já está no banco. Se o usuário mudou host/path, a nova URL é usada.
 */
export function preserveRedactedUrl(
  current: string | null,
  incoming: string | null | undefined
): string | null | undefined {
  if (incoming === undefined) return undefined
  if (incoming === null || incoming.trim() === '') return null
  if (!current) return incoming

  const currentRedacted = redactStreamUrl(current)
  return currentRedacted !== null && currentRedacted === incoming ? current : incoming
}

/**
 * UniFi Protect compartilha streams RTSPS com `?enableSrtp`. O go2rtc não
 * suporta esse SRTP e recomenda remover o parâmetro e usar `rtspx://` para
 * consoles com certificado autoassinado. Isso evita a imagem verde/criptografada.
 */
export function normalizeCameraSource(raw: string): { url: string; normalized: boolean } {
  try {
    const url = new URL(raw)
    let normalized = false
    let hasSrtp = false

    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase() === 'enablesrtp') {
        url.searchParams.delete(key)
        hasSrtp = true
        normalized = true
      }
    }

    if (hasSrtp && url.protocol === 'rtsps:') {
      url.protocol = 'rtspx:'
      normalized = true
    }

    return { url: url.toString(), normalized }
  } catch {
    return { url: raw, normalized: false }
  }
}
