import { describe, expect, it } from 'vitest'
import {
  canSelfUpdateAppImage,
  compareVersions,
  parseChecksums,
  parseReleasePayload,
  selectUpdateAsset,
  UnsupportedPlatformError,
  type UpdateAsset
} from './updateAssets'

function asset(name: string, size = 100): UpdateAsset {
  return {
    name,
    size,
    url: `https://github.com/roalvesrj/dock-iot/releases/download/v1.0.0/${name}`
  }
}

describe('versões de atualização', () => {
  it('compara versões numéricas e prerelease', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1)
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0)
    expect(compareVersions('1.2.4', '1.2.3')).toBe(1)
    expect(compareVersions('1.2.3-beta.1', '1.2.3')).toBe(-1)
    expect(compareVersions('1.2.3-beta.2', '1.2.3-beta.1')).toBe(1)
  })
})

describe('seleção de instalador', () => {
  it('escolhe o setup da arquitetura no Windows', () => {
    const selected = selectUpdateAsset('win32', 'x64', [
      asset('DockIoT-1.0.0-arm64-setup.exe'),
      asset('DockIoT-1.0.0-x64-setup.exe'),
      asset('SHA256SUMS.txt')
    ])
    expect(selected?.name).toBe('DockIoT-1.0.0-x64-setup.exe')
  })

  it('prefere deb fora de AppImage e AppImage dentro de AppImage no Linux', () => {
    const assets = [asset('DockIoT-1.0.0-x86_64.AppImage'), asset('DockIoT-1.0.0-amd64.deb')]
    expect(selectUpdateAsset('linux', 'x64', assets)?.name).toBe('DockIoT-1.0.0-amd64.deb')
    expect(selectUpdateAsset('linux', 'x64', assets, { preferAppImage: true })?.name).toBe(
      'DockIoT-1.0.0-x86_64.AppImage'
    )
  })

  it('escolhe dmg no macOS', () => {
    const selected = selectUpdateAsset('darwin', 'arm64', [
      asset('DockIoT-1.0.0-x64.dmg'),
      asset('DockIoT-1.0.0-arm64.dmg')
    ])
    expect(selected?.name).toBe('DockIoT-1.0.0-arm64.dmg')
  })

  it('não confunde arm 32-bit com arm64 nem ia32 com x64', () => {
    expect(
      selectUpdateAsset('linux', 'arm', [
        asset('DockIoT-1.0.0-arm64.deb'),
        asset('DockIoT-1.0.0-armv7l.deb')
      ])?.name
    ).toBe('DockIoT-1.0.0-armv7l.deb')
    expect(
      selectUpdateAsset('linux', 'ia32', [
        asset('DockIoT-1.0.0-x86_64.deb'),
        asset('DockIoT-1.0.0-i386.deb')
      ])?.name
    ).toBe('DockIoT-1.0.0-i386.deb')
  })
})

describe('atualização do AppImage', () => {
  it('só substitui o AppImage quando rodando de AppImage no Linux', () => {
    expect(
      canSelfUpdateAppImage('linux', '/home/u/DockIoT.AppImage', 'DockIoT-1.0.0-x86_64.AppImage')
    ).toBe(true)
    expect(canSelfUpdateAppImage('linux', undefined, 'DockIoT-1.0.0-x86_64.AppImage')).toBe(false)
    expect(
      canSelfUpdateAppImage('linux', '/home/u/DockIoT.AppImage', 'DockIoT-1.0.0-amd64.deb')
    ).toBe(false)
    expect(
      canSelfUpdateAppImage('win32', '/home/u/DockIoT.AppImage', 'DockIoT-1.0.0.AppImage')
    ).toBe(false)
  })
})

describe('release do GitHub', () => {
  const payload = {
    tag_name: 'v1.2.3',
    name: 'DockIoT 1.2.3',
    body: '## Novidades\n- item',
    html_url: 'https://github.com/roalvesrj/dock-iot/releases/tag/v1.2.3',
    published_at: '2026-11-30T00:00:00Z',
    draft: false,
    prerelease: false,
    assets: [
      {
        name: 'DockIoT-1.2.3-x64-setup.exe',
        size: 100,
        browser_download_url:
          'https://github.com/roalvesrj/dock-iot/releases/download/v1.2.3/DockIoT-1.2.3-x64-setup.exe'
      },
      {
        name: 'SHA256SUMS.txt',
        size: 50,
        browser_download_url:
          'https://github.com/roalvesrj/dock-iot/releases/download/v1.2.3/SHA256SUMS.txt'
      }
    ]
  }

  it('extrai versão, notas, asset e checksums', () => {
    const release = parseReleasePayload(payload, 'win32', 'x64')
    expect(release.version).toBe('1.2.3')
    expect(release.asset.name).toContain('x64-setup.exe')
    expect(release.checksums?.name).toBe('SHA256SUMS.txt')
    expect(release.notes).toContain('Novidades')
  })

  it('rejeita release draft/prerelease e asset fora do GitHub', () => {
    expect(() => parseReleasePayload({ ...payload, draft: true }, 'win32', 'x64')).toThrow()
    expect(() =>
      parseReleasePayload(
        {
          ...payload,
          assets: [
            {
              name: 'DockIoT-1.2.3-x64-setup.exe',
              size: 100,
              browser_download_url: 'https://evil.example.com/setup.exe'
            }
          ]
        },
        'win32',
        'x64'
      )
    ).toThrow()
  })

  it('sinaliza plataforma sem instalador compatível', () => {
    expect(() =>
      parseReleasePayload(
        {
          ...payload,
          assets: [
            {
              name: 'DockIoT-1.2.3-mips.deb',
              size: 100,
              browser_download_url:
                'https://github.com/roalvesrj/dock-iot/releases/download/v1.2.3/DockIoT-1.2.3-mips.deb'
            }
          ]
        },
        'win32',
        'x64'
      )
    ).toThrow(UnsupportedPlatformError)
  })

  it('rejeita tag sem versão semântica válida', () => {
    expect(() => parseReleasePayload({ ...payload, tag_name: 'latest' }, 'win32', 'x64')).toThrow()
    expect(() => parseReleasePayload({ ...payload, tag_name: 'v1.2' }, 'win32', 'x64')).toThrow()
    expect(() => parseReleasePayload({ ...payload, tag_name: 123 }, 'win32', 'x64')).toThrow()
  })

  it('faz parse do SHA256SUMS', () => {
    const sums = parseChecksums(
      `${'a'.repeat(64)}  DockIoT-1.2.3-x64-setup.exe\n${'b'.repeat(64)} *outro.deb\n`
    )
    expect(sums.get('DockIoT-1.2.3-x64-setup.exe')).toBe('a'.repeat(64))
    expect(sums.get('outro.deb')).toBe('b'.repeat(64))
  })
})
