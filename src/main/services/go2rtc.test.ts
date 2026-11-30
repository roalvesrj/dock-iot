import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Go2rtcService, redactSecrets } from './go2rtc'

afterEach(() => {
  vi.unstubAllGlobals()
})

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

describe('go2rtc stream cleanup', () => {
  it('remove o stream registrado no fechamento da janela', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'dockiot-go2rtc-'))
    Object.defineProperty(process, 'resourcesPath', {
      value: directory,
      configurable: true
    })
    const service = new Go2rtcService(directory, { get: () => null } as never, {
      onStatus: () => undefined
    })
    const internal = service as unknown as {
      status: { state: string }
      apiPort: number
      configuredStreams: Set<string>
    }
    internal.status = { ...internal.status, state: 'ready' }
    internal.apiPort = 19876
    internal.configuredStreams.add('dockiot_cam_1')

    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await service.removeStream('cam-1')

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/streams?src=dockiot_cam_1'),
      expect.objectContaining({ method: 'DELETE' })
    )
    expect(internal.configuredStreams.has('dockiot_cam_1')).toBe(false)
    rmSync(directory, { recursive: true, force: true })
  })
})
