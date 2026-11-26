import { describe, expect, it } from 'vitest'
import {
  buildApiHeaders,
  coerceFieldValue,
  flattenJson,
  normalizeApiUrl,
  parseApiMetadata,
  resolveApiUrl,
  resolveJsonPointer
} from './apiIntegration'

describe('API URL validation', () => {
  it('aceita http(s) e normaliza a URL', () => {
    expect(normalizeApiUrl(' https://example.com/status#x ')).toBe('https://example.com/status')
    expect(normalizeApiUrl('http://192.168.1.10:8080/api')).toBe('http://192.168.1.10:8080/api')
  })

  it('rejeita esquema, credenciais e token na query', () => {
    expect(() => normalizeApiUrl('ftp://example.com')).toThrow(/http/)
    expect(() => normalizeApiUrl('https://user:pass@example.com')).toThrow(/URL/)
    expect(() => normalizeApiUrl('https://example.com/?token=abc')).toThrow(/query/)
    expect(() => normalizeApiUrl('https://example.com/?api_key=abc')).toThrow(/query/)
  })

  it('bloqueia metadados/link-local e permite rede privada', async () => {
    await expect(resolveApiUrl('http://169.254.169.254/latest')).rejects.toThrow(/não permitido/)
    await expect(resolveApiUrl('http://192.168.1.10/status')).resolves.toMatchObject({
      privateHost: true
    })
    await expect(resolveApiUrl('http://127.0.0.1:8123/api')).resolves.toMatchObject({
      privateHost: true
    })
  })
})

describe('API auth headers', () => {
  it('monta Bearer, Basic e header customizado', () => {
    expect(
      buildApiHeaders({ authType: 'bearer', authHeader: null, username: null, secret: 'abc' })
        .Authorization
    ).toBe('Bearer abc')
    expect(
      buildApiHeaders({ authType: 'basic', authHeader: null, username: 'admin', secret: 'pw' })
        .Authorization
    ).toBe(`Basic ${Buffer.from('admin:pw').toString('base64')}`)
    expect(
      buildApiHeaders({
        authType: 'header',
        authHeader: 'X-API-Key',
        username: null,
        secret: 'abc'
      })['X-API-Key']
    ).toBe('abc')
  })

  it('rejeita header proibido e segredo ausente', () => {
    expect(() =>
      buildApiHeaders({ authType: 'header', authHeader: 'Host', username: null, secret: 'abc' })
    ).toThrow(/header/)
    expect(() =>
      buildApiHeaders({ authType: 'bearer', authHeader: null, username: null, secret: null })
    ).toThrow(/token/)
  })
})

describe('JSON Pointer e mapeamento', () => {
  const payload = {
    data: {
      temperature: 23.5,
      active: true,
      nested: { label: 'Sala' },
      readings: [{ value: 10 }, { value: 20 }],
      'a/b': 'escapado'
    }
  }

  it('resolve caminhos com objeto, array e escape', () => {
    expect(resolveJsonPointer(payload, '/data/temperature')).toBe(23.5)
    expect(resolveJsonPointer(payload, '/data/readings/1/value')).toBe(20)
    expect(resolveJsonPointer(payload, '/data/a~1b')).toBe('escapado')
    expect(resolveJsonPointer(payload, '/data/missing')).toBeUndefined()
  })

  it('infere campos e tipos a partir do primeiro item do array', () => {
    const fields = flattenJson(payload)
    expect(fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: '/data/temperature', type: 'number' }),
        expect.objectContaining({ path: '/data/active', type: 'boolean' }),
        expect.objectContaining({ path: '/data/nested/label', type: 'string' }),
        expect.objectContaining({ path: '/data/readings/0/value', type: 'number' })
      ])
    )
  })

  it('converte valores para número, porcentagem, booleano e data', () => {
    expect(coerceFieldValue('12,5', 'number')).toBe(12.5)
    expect(coerceFieldValue('42%', 'percent')).toBe(42)
    expect(coerceFieldValue('false', 'boolean')).toBe(false)
    expect(coerceFieldValue('2026-11-25T10:00:00Z', 'date')).toBe('2026-11-25T10:00:00.000Z')
    expect(coerceFieldValue(null, 'text')).toBeNull()
  })

  it('valida o metadata e limita a 6 campos', () => {
    const metadata = parseApiMetadata({
      url: 'https://example.com/status',
      authType: 'none',
      fields: [{ path: '/data/temperature', label: 'Temperatura', format: 'number' }]
    })
    expect(metadata.fields).toHaveLength(1)
    expect(metadata.pollSeconds).toBe(30)

    expect(() =>
      parseApiMetadata({
        url: 'https://example.com',
        authType: 'none',
        fields: []
      })
    ).toThrow(/campo/)
  })

  it('aceita tipo de card e papéis de clima/chuva', () => {
    const metadata = parseApiMetadata({
      url: 'https://example.com/status',
      authType: 'none',
      cardType: 'rain',
      fields: [
        { path: '/total', label: 'Total', role: 'rainTotal', format: 'number' },
        { path: '/rate', label: 'Taxa', role: 'rainRate', format: 'number' }
      ]
    })
    expect(metadata.cardType).toBe('rain')
    expect(metadata.fields[0]?.role).toBe('rainTotal')

    expect(() =>
      parseApiMetadata({
        url: 'https://example.com',
        authType: 'none',
        cardType: 'invalid',
        fields: [{ path: '/x', label: 'X' }]
      })
    ).toThrow(/card/)
    expect(() =>
      parseApiMetadata({
        url: 'https://example.com',
        authType: 'none',
        fields: [{ path: '/x', label: 'X', role: 'invalid' }]
      })
    ).toThrow(/papel/i)
  })
})
