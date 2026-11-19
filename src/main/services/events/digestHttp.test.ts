import { describe, expect, it } from 'vitest'
import { buildDigestAuthorization, parseDigestChallenge } from './digestHttp'

describe('digest HTTP', () => {
  it('faz o parse do challenge com realm, nonce e qop', () => {
    const challenge = parseDigestChallenge(
      'Digest realm="Login to 5D7B", qop="auth", nonce="abc123", opaque=""'
    )

    expect(challenge).toEqual({
      realm: 'Login to 5D7B',
      nonce: 'abc123',
      qop: 'auth',
      opaque: '',
      algorithm: 'MD5'
    })
  })

  it('reproduz o vetor RFC 2617', () => {
    const header = buildDigestAuthorization(
      {
        realm: 'testrealm@host.com',
        nonce: 'dcd98b7102dd2f0e8b11d0f600bfb0c093',
        qop: 'auth',
        opaque: '5ccc069c403ebaf9f0171e9517f40e41',
        algorithm: 'MD5'
      },
      {
        username: 'Mufasa',
        password: 'Circle Of Life',
        uri: '/dir/index.html',
        cnonce: '0a4f113b',
        nc: '00000001'
      }
    )

    expect(header).toContain('response="6629fae49393a05397450978507c4ef1"')
    expect(header).toContain('qop=auth')
    expect(header).toContain('nc=00000001')
  })

  it('calcula sem qop', () => {
    const header = buildDigestAuthorization(
      {
        realm: 'cam',
        nonce: 'n',
        qop: null,
        opaque: null,
        algorithm: 'MD5'
      },
      { username: 'admin', password: 'secret', uri: '/cgi-bin/eventManager.cgi' }
    )

    expect(header).toContain('response="')
    expect(header).not.toContain('qop=')
  })
})
