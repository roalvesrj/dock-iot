import { describe, expect, it } from 'vitest'
import {
  displayAddress,
  hostPortFromUrl,
  normalizeCameraSource,
  parseStreamUrl,
  preserveRedactedUrl,
  redactStreamUrl
} from './url'

describe('parseStreamUrl', () => {
  it('separa credenciais embutidas do endereço sanitizado', () => {
    const parsed = parseStreamUrl('rtsp://admin:s3cr%40t@192.168.1.10:554/stream1?channel=1')

    expect(parsed).not.toBeNull()
    expect(parsed?.username).toBe('admin')
    expect(parsed?.password).toBe('s3cr@t')
    expect(parsed?.host).toBe('192.168.1.10')
    expect(parsed?.port).toBe(554)
    expect(parsed?.sanitizedUrl).not.toContain('admin')
    expect(parsed?.sanitizedUrl).not.toContain('s3cr')
  })

  it('aceita http e https para MJPEG', () => {
    expect(parseStreamUrl('http://camera.local/video.mjpg')?.host).toBe('camera.local')
    expect(parseStreamUrl('https://camera.local/snapshot.jpg')?.protocol).toBe('https')
  })

  it('recusa protocolos não suportados e valores vazios', () => {
    expect(parseStreamUrl('ftp://camera/video')).toBeNull()
    expect(parseStreamUrl('')).toBeNull()
    expect(parseStreamUrl(null)).toBeNull()
    expect(parseStreamUrl('não é uma url')).toBeNull()
  })

  it('mantém host e porta mesmo sem credenciais', () => {
    expect(hostPortFromUrl('rtsp://10.0.0.2/live')).toEqual({ host: '10.0.0.2', port: null })
  })

  it('redige credenciais e parâmetros sensíveis para exibição', () => {
    expect(redactStreamUrl('rtsp://user:pass@10.0.0.3:554/live')).toBe('rtsp://10.0.0.3:554/live')
    expect(redactStreamUrl('rtsp://user:pass@10.0.0.3:554/live?token=abc&channel=1#secret')).toBe(
      'rtsp://10.0.0.3:554/live?channel=1'
    )
  })

  it('recusa URL inválida em vez de devolver o valor bruto', () => {
    expect(redactStreamUrl('não é uma url')).toBeNull()
    expect(redactStreamUrl(null)).toBeNull()
  })

  it('preserva a URL real quando o formulário devolve a versão redigida', () => {
    const current = 'rtsp://admin:secret@10.0.0.3:554/live?token=abc&channel=1'

    expect(preserveRedactedUrl(current, redactStreamUrl(current))).toBe(current)
    expect(preserveRedactedUrl(current, 'rtsp://10.0.0.3:554/outro')).toBe(
      'rtsp://10.0.0.3:554/outro'
    )
    expect(preserveRedactedUrl(current, null)).toBeNull()
    expect(preserveRedactedUrl(current, undefined)).toBeUndefined()
  })

  it('formata endereço com fallback para a URL', () => {
    expect(displayAddress(null, null, 'rtsp://10.0.0.4:8554/main')).toBe('10.0.0.4:8554')
    expect(displayAddress(null, null, null)).toBe('Sem endereço')
  })
})

describe('normalizeCameraSource', () => {
  it('remove o SRTP de links UniFi e troca RTSPS por RTSPX', () => {
    const result = normalizeCameraSource('rtsps://192.168.0.1:7441/hyL3UvKLhYoJeNSv?enableSrtp')

    expect(result.normalized).toBe(true)
    expect(result.url).toBe('rtspx://192.168.0.1:7441/hyL3UvKLhYoJeNSv')
  })

  it('remove enableSrtp mesmo em RTSP sem alterar o protocolo', () => {
    const result = normalizeCameraSource('rtsp://10.0.0.9:7447/token?enableSrtp=1')
    expect(result.normalized).toBe(true)
    expect(result.url).toBe('rtsp://10.0.0.9:7447/token')
  })

  it('preserva credenciais e parâmetros não relacionados', () => {
    const result = normalizeCameraSource(
      'rtsps://admin:p%40ss@192.168.0.1:7441/token?enableSrtp&foo=bar'
    )
    expect(result.url).toContain('admin:p%40ss@')
    expect(result.url).toContain('foo=bar')
    expect(result.url.startsWith('rtspx://')).toBe(true)
  })

  it('não mexe em links que não usam SRTP', () => {
    const raw = 'rtsps://camera.local:7441/stream'
    const result = normalizeCameraSource(raw)
    expect(result.normalized).toBe(false)
    expect(result.url).toBe(raw)
  })
})
