import { describe, expect, it } from 'vitest'
import { redactSecrets } from './go2rtc'

describe('go2rtc log redaction', () => {
  it('oculta usuário e senha em URLs', () => {
    expect(redactSecrets('rtsp://admin:segredo@192.168.0.10/live')).toBe(
      'rtsp://***@192.168.0.10/live'
    )
    expect(redactSecrets('http://user:p%40ss@host/path')).toBe('http://***@host/path')
  })

  it('oculta Authorization Basic e Digest', () => {
    expect(redactSecrets('Authorization: Basic YWRtaW46c2VncmVkbw==')).toBe(
      'Authorization: Basic ***'
    )
    expect(redactSecrets('authorization: Digest username="a", nonce="b"')).toBe(
      'authorization: Digest ***'
    )
  })

  it('mantém linhas sem credenciais', () => {
    expect(redactSecrets('stream started: rtsp://host/live')).toBe(
      'stream started: rtsp://host/live'
    )
  })
})
