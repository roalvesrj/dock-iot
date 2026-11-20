import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import {
  RokuLimitedModeError,
  RokuService,
  parseRokuActiveApp,
  parseRokuApps,
  parseRokuDeviceInfo
} from './roku'

const deviceInfoXml = `<?xml version="1.0" encoding="UTF-8" ?>
<device-info>
  <friendly-device-name>Roku Sala</friendly-device-name>
  <model-name>Roku Express</model-name>
  <model-number>3930BR</model-number>
  <software-version>16.0.4</software-version>
  <ui-resolution>720p</ui-resolution>
  <is-tv>false</is-tv>
  <ecp-setting-mode>limited</ecp-setting-mode>
  <power-mode>PowerOn</power-mode>
  <network-type>wifi</network-type>
  <network-name>PL Air</network-name>
</device-info>`

const activeAppXml = `<?xml version="1.0" encoding="UTF-8" ?>
<active-app>
  <app id="291097" type="appl" version="1.67.2026100900">Disney Plus</app>
</active-app>`

const appsXml = `<?xml version="1.0" encoding="UTF-8" ?>
<apps>
  <app id="12" type="appl" version="1.2.3">Netflix</app>
  <app id="291097" type="appl" version="1.0">Disney Plus</app>
</apps>`

function storedRoku(): StoredDevice {
  return {
    id: 'roku-1',
    name: 'Roku Sala',
    category: 'media',
    sourceType: 'roku',
    streamUrl: null,
    snapshotUrl: null,
    host: '192.168.0.31',
    port: 8060,
    username: null,
    passwordEnc: null,
    onvifXaddr: null,
    profileToken: null,
    position: 0,
    isDemo: false,
    metadata: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

function createService() {
  const onStatus = vi.fn()
  const onTelemetry = vi.fn()
  const devices = {
    list: () => [storedRoku()],
    get: () => storedRoku()
  } as unknown as DevicesRepository
  const service = new RokuService({ devices, onStatus, onTelemetry })
  return { service, onStatus, onTelemetry }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Roku XML', () => {
  it('lê device-info, active-app e apps', () => {
    expect(parseRokuDeviceInfo(deviceInfoXml)).toMatchObject({
      name: 'Roku Sala',
      model: 'Roku Express',
      modelNumber: '3930BR',
      softwareVersion: '16.0.4',
      isTv: false,
      ecpMode: 'limited',
      powerMode: 'PowerOn',
      networkName: 'PL Air'
    })
    expect(parseRokuActiveApp(activeAppXml)).toEqual({
      id: '291097',
      name: 'Disney Plus',
      version: '1.67.2026100900'
    })
    expect(parseRokuApps(appsXml)).toEqual([
      { id: '12', name: 'Netflix', version: '1.2.3' },
      { id: '291097', name: 'Disney Plus', version: '1.0' }
    ])
  })
})

describe('RokuService', () => {
  it('faz probe de um Roku local', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(deviceInfoXml, { status: 200 }))
    )
    const { service } = createService()
    const result = await service.probeHost('192.168.0.31', 8060)
    expect(result.ok).toBe(true)
    expect(result.info?.model).toBe('Roku Express')
    expect(result.message).toContain('modo Limited')
  })

  it('recusa host público antes de fazer a requisição', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { service } = createService()
    const result = await service.probeHost('8.8.8.8', 8060)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('rede local privada')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('traduz o modo Limited ao tentar listar apps', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('ECP command not allowed in Limited mode.', { status: 403 }))
    )
    const { service } = createService()
    await expect(service.apps('roku-1')).rejects.toBeInstanceOf(RokuLimitedModeError)
  })

  it('envia keypress com POST', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { service } = createService()
    await service.keypress('roku-1', 'Home')
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.168.0.31:8060/keypress/Home',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('rejeita appId inválido', async () => {
    const { service } = createService()
    await expect(service.launch('roku-1', '../evil')).rejects.toThrow('inválido')
  })
})
