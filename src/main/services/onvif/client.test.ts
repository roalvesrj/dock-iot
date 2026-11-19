import { describe, expect, it } from 'vitest'
import { asArray, attrOf, buildSoapEnvelope, buildPasswordDigest, escapeXml, textOf } from './xml'

describe('helpers ONVIF', () => {
  it('escapa conteúdo XML', () => {
    expect(escapeXml(`<tag a="b">&'`)).toBe('&lt;tag a=&quot;b&quot;&gt;&amp;&apos;')
  })

  it('normaliza arrays e texto', () => {
    expect(asArray(undefined)).toEqual([])
    expect(asArray('a')).toEqual(['a'])
    expect(textOf({ Name: 'Entrada' }, 'Name')).toBe('Entrada')
    expect(textOf({ Name: { '#text': 'Sala' } }, 'Name')).toBe('Sala')
    expect(attrOf({ '@_token': 'abc' }, 'token')).toBe('abc')
  })

  it('gera envelope SOAP com WS-Security quando há usuário', () => {
    const envelope = buildSoapEnvelope('<trt:GetProfiles />', {
      username: 'admin',
      password: 'secret'
    })

    expect(envelope).toContain('<soap:Envelope')
    expect(envelope).toContain('<wsse:Username>admin</wsse:Username>')
    expect(envelope).toContain('PasswordDigest')
    expect(envelope).toContain('<trt:GetProfiles />')
  })

  it('mantém o envelope sem segurança quando não há usuário', () => {
    const envelope = buildSoapEnvelope('<trt:GetProfiles />')
    expect(envelope).not.toContain('wsse:Security')
  })

  it('calcula PasswordDigest determinístico', () => {
    const digest = buildPasswordDigest(
      'secret',
      Buffer.from('0123456789abcdef'),
      new Date('2026-01-02T03:04:05.000Z')
    )

    expect(digest.nonce).toBe('MDEyMzQ1Njc4OWFiY2RlZg==')
    expect(digest.created).toBe('2026-01-02T03:04:05.000Z')
    expect(digest.digest).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })
})
