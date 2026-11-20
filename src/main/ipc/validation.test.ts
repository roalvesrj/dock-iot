import { describe, expect, it } from 'vitest'
import { externalUrlSchema } from './validation'

describe('externalUrlSchema', () => {
  it('aceita apenas links http(s)', () => {
    expect(externalUrlSchema.parse('https://example.com/docs')).toBe('https://example.com/docs')
    expect(externalUrlSchema.parse('http://192.168.0.10/')).toBe('http://192.168.0.10/')
  })

  it('rejeita outros esquemas', () => {
    expect(() => externalUrlSchema.parse('file:///etc/passwd')).toThrow()
    expect(() => externalUrlSchema.parse('javascript:alert(1)')).toThrow()
    expect(() => externalUrlSchema.parse('mailto:dev@dockiot.local')).toThrow()
  })
})
