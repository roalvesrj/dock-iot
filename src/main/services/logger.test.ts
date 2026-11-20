import { describe, expect, it } from 'vitest'
import { redactLogText } from './logger'

describe('redação de logs', () => {
  it('oculta usuário e senha em URLs', () => {
    expect(redactLogText('rtsp://admin:segredo@192.168.0.10/live')).toBe(
      'rtsp://***@192.168.0.10/live'
    )
  })

  it('oculta Authorization de qualquer esquema', () => {
    expect(redactLogText('Authorization: Bearer abc.def.ghi')).toBe('Authorization: Bearer ***')
    expect(redactLogText('Proxy-Authorization: Basic YWJj')).toBe('Proxy-Authorization: Basic ***')
    expect(redactLogText('authorization: Digest username="a"')).toBe('authorization: Digest ***')
  })

  it('oculta query strings sensíveis', () => {
    expect(redactLogText('GET /api?token=abc&local_key=def&foo=bar')).toBe(
      'GET /api?token=***&local_key=***&foo=bar'
    )
    expect(redactLogText('pareamento?client-key=abc&pairing=123')).toBe(
      'pareamento?client-key=***&pairing=***'
    )
  })

  it('limita o tamanho da linha', () => {
    expect(redactLogText('x'.repeat(5000))).toHaveLength(4000)
  })
})
