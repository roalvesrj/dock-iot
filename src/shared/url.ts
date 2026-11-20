export interface ParsedStreamUrl {
  protocol: string
  host: string
  port: number | null
  username: string | null
  password: string | null
  sanitizedUrl: string
}

const STREAM_PROTOCOLS = new Set(['rtsp:', 'rtsps:', 'rtspx:', 'http:', 'https:'])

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
  return parsed ? parsed.sanitizedUrl : null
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
