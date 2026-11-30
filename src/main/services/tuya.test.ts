import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceInput, TuyaDpSpec } from '@shared/types'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import type { SettingsRepository } from '../db/settings'
import {
  TuyaCloudService,
  canPruneTuyaDevices,
  categoryFor,
  decryptPayload,
  normalizeTuyaEndpoint,
  powerDpFor,
  signString
} from './tuyaCloud'
import { telemetryFor, translateTuyaError } from './tuyaLocal'
import { encryptSecret } from './secrets'
import { isPrivateHost } from './tuyaNet'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (buffer: Buffer) => buffer.toString('utf8')
  }
}))

function dp(id: number, code: string, type = 'Boolean'): TuyaDpSpec {
  return { id, code, type }
}

function cloudDevice(
  partial: Partial<Parameters<typeof categoryFor>[0]>
): Parameters<typeof categoryFor>[0] {
  return { id: 'dev-1', name: 'Dispositivo', category: '', ...partial }
}

function storedDevice(dps: TuyaDpSpec[]): StoredDevice {
  return {
    id: 'row-1',
    name: 'Dispositivo',
    category: 'lighting',
    sourceType: 'tuya',
    streamUrl: null,
    snapshotUrl: null,
    host: '10.0.0.2',
    port: 6668,
    username: null,
    passwordEnc: null,
    onvifXaddr: null,
    profileToken: null,
    position: 0,
    isDemo: false,
    metadata: {
      tuya: {
        deviceId: 'dev-1',
        gatewayId: 'dev-1',
        dps,
        powerDp: 1
      }
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

describe('Tuya cloud request crypto', () => {
  // Valores gerados pela implementação de referência (tuya-device-sharing-sdk)
  // com rid fixo, refresh token fixo e nonce "ABCDEFGHJKLM".
  const secret = 'bafbb0b31eb5cbd0'
  const encrypted = 'QUJDREVGR0hKS0xNCijrAg0PFhnGx24ncVLWumwSAQEFmgi3XQtO07gNMgs='
  const hashKey = '77bbb3384945fc6ca3129500a261a9b9'
  const headers = {
    'X-appKey': 'HA_3y9q4ak7g4ephrvke',
    'X-requestId': '11111111-1111-4111-8111-111111111111',
    'X-sid': '',
    'X-time': '1700000000000',
    'X-token': 'token-abc'
  }

  it('descriptografa o encdata no formato do SDK Tuya', () => {
    expect(decryptPayload<{ homeId: string }>(encrypted, secret)).toEqual({ homeId: '123' })
  })

  it('assina a requisição como o SDK Tuya', () => {
    expect(signString(hashKey, encrypted, '', headers)).toBe(
      'a962cdae298eea107630999bde82d534e62ffc11b982b4a8e3d1551f57000e49'
    )
  })
})

describe('Tuya endpoint validation', () => {
  it('aceita apenas endpoints https da Tuya', () => {
    expect(normalizeTuyaEndpoint('https://a1.tuyaeu.com/')).toBe('https://a1.tuyaeu.com')
    expect(() => normalizeTuyaEndpoint('http://a1.tuyaeu.com')).toThrow(/https/)
    expect(() => normalizeTuyaEndpoint('https://evil.example.com')).toThrow(/domínio permitido/)
  })
})

describe('Tuya category mapping', () => {
  it('classifica hub, câmera, clima e sensor pela categoria do produto', () => {
    expect(categoryFor(cloudDevice({ category: 'zigbee' }), [])).toBe('network')
    expect(categoryFor(cloudDevice({ category: 'wfcon' }), [])).toBe('network')
    expect(categoryFor(cloudDevice({ category: 'sp' }), [])).toBe('camera')
    expect(categoryFor(cloudDevice({ category: 'kt' }), [])).toBe('climate')
    expect(categoryFor(cloudDevice({ category: 'wsdcg' }), [])).toBe('sensor')
    expect(categoryFor(cloudDevice({ category: 'cz' }), [])).toBe('lighting')
  })

  it('usa os DPs quando a categoria do produto é desconhecida', () => {
    expect(categoryFor(cloudDevice({ category: 'xyz' }), [dp(1, 'switch_1')])).toBe('lighting')
    expect(categoryFor(cloudDevice({ category: 'xyz' }), [dp(1, 'temp_current')])).toBe('climate')
    expect(categoryFor(cloudDevice({ category: 'xyz' }), [dp(1, 'doorcontact_state')])).toBe(
      'sensor'
    )
  })

  it('usa o nome do produto como último recurso', () => {
    expect(categoryFor(cloudDevice({ category: 'xyz', name: 'Luz da sala' }), [])).toBe('lighting')
    expect(categoryFor(cloudDevice({ category: 'xyz', name: 'Sensor de porta' }), [])).toBe(
      'sensor'
    )
    expect(categoryFor(cloudDevice({ category: 'xyz', name: 'Gateway Zigbee' }), [])).toBe(
      'network'
    )
  })
})

describe('Tuya power DP', () => {
  it('prefere switch/switch_1 e cai para o DP 1', () => {
    expect(powerDpFor([dp(9, 'bright_value'), dp(3, 'switch_1'), dp(1, 'switch')])).toBe(1)
    expect(powerDpFor([dp(4, 'switch_led'), dp(3, 'switch_1')])).toBe(3)
    expect(powerDpFor([dp(7, 'bright_value')])).toBe(1)
  })
})

describe('Tuya telemetry mapping', () => {
  it('converte DPs em telemetria amigável', () => {
    const device = storedDevice([
      dp(1, 'switch_1'),
      dp(2, 'bright_value'),
      dp(3, 'temp_current'),
      dp(4, 'humidity_value'),
      dp(5, 'battery_percentage'),
      dp(6, 'doorcontact_state'),
      dp(7, 'pir'),
      dp(8, 'co2_value')
    ])

    const telemetry = telemetryFor(device, {
      1: true,
      2: 540,
      3: 235,
      4: 61,
      5: 88,
      6: '1',
      7: 1,
      8: 720
    })

    expect(telemetry.values.power).toBe(true)
    expect(telemetry.values.brightness).toBe(54)
    expect(telemetry.values.temperature).toBe(23.5)
    expect(telemetry.values.humidity).toBe(61)
    expect(telemetry.values.battery).toBe(88)
    expect(telemetry.values.contact).toBe(true)
    expect(telemetry.values.motion).toBe(true)
    expect(telemetry.values.co2).toBe(720)
  })

  it('mapeia canais switch_2/switch_3 numéricos para booleanos', () => {
    const device = storedDevice([dp(1, 'switch'), dp(2, 'switch_2'), dp(3, 'switch_3')])
    const telemetry = telemetryFor(device, { 1: 1, 2: 0, 3: '1' })
    expect(telemetry.values.power).toBe(true)
    expect(telemetry.values.switch_2).toBe(false)
    expect(telemetry.values.switch_3).toBe(true)
  })

  it('usa a escala do schema para temperatura e umidade', () => {
    const device = storedDevice([
      { id: 3, code: 'temp_current', type: 'Integer', values: '{"scale":1}' },
      { id: 4, code: 'humidity_value', type: 'Integer', values: { scale: 1 } }
    ])

    const telemetry = telemetryFor(device, { 3: -50, 4: 615 })

    expect(telemetry.values.temperature).toBe(-5)
    expect(telemetry.values.humidity).toBe(61.5)
  })

  it('preserva DPs desconhecidos pelo código', () => {
    const device = storedDevice([dp(12, 'custom_dp')])
    const telemetry = telemetryFor(device, { 12: 42 })
    expect(telemetry.values.custom_dp).toBe(42)
  })

  it('mantém o DP bruto quando o schema não tem o código', () => {
    const device = storedDevice([])
    const telemetry = telemetryFor(device, { 1: true })
    expect(telemetry.values['1']).toBe(true)
  })
})

function jsonResponse(result: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ success: true, result })
  } as unknown as Response
}

function createSyncService(discovered = new Map<string, string>(), existing: StoredDevice[] = []) {
  const created: Array<{ input: DeviceInput; passwordEnc: string | null }> = []
  const updates: Array<{ id: string; input: DeviceInput }> = []
  const removed: string[] = []
  const store = new Map<string, string>()

  const devicesRepo = {
    list: () => existing,
    get: (id: string) => existing.find((device) => device.id === id),
    create: (input: DeviceInput, passwordEnc: string | null) => {
      created.push({ input, passwordEnc })
      return { id: `row-${created.length}`, ...input } as unknown as StoredDevice
    },
    update: (id: string, input: DeviceInput) => {
      updates.push({ id, input })
      return null
    },
    remove: (id: string) => {
      removed.push(id)
      return true
    }
  } as unknown as DevicesRepository

  const settingsRepo = {
    get: (key: string) => store.get(key) ?? null,
    set: (key: string, value: string) => {
      store.set(key, value)
    },
    delete: (key: string) => {
      store.delete(key)
    }
  } as unknown as SettingsRepository

  const service = new TuyaCloudService({
    devices: devicesRepo,
    settings: settingsRepo,
    onStatus: () => undefined,
    onDevicesChanged: () => undefined,
    getLocalOnline: () => 0,
    discoverHosts: async () => discovered,
    findDevice: async () => null
  })

  ;(service as unknown as { session: unknown }).session = {
    userCode: 'user',
    terminalId: 'term',
    endpoint: 'https://a1.tuyaeu.com',
    token: {
      t: Date.now(),
      expireTime: 3600,
      uid: 'uid',
      accessToken: 'token',
      refreshToken: 'refresh'
    }
  }

  return { service, created, updates, removed, store }
}

function stubCloudFetch(devices: unknown[]): void {
  vi.stubGlobal('fetch', async (input: unknown) => {
    const url = String(input)
    if (url.includes('/users/homes')) return jsonResponse([{ ownerId: 'home1', name: 'Casa' }])
    if (url.includes('/ha/home/devices')) return jsonResponse(devices)
    if (url.includes('/life/devices/hub1/status')) {
      return jsonResponse({
        dpStatusRelationDTOS: [
          { dpId: 1, statusCode: 'switch', valueType: 'Boolean', supportLocal: true }
        ]
      })
    }
    if (url.includes('/life/devices/child1/status')) {
      return jsonResponse({
        dpStatusRelationDTOS: [
          { dpId: 1, dpCode: 'doorcontact_state', valueType: 'Boolean', supportLocal: true },
          { dpId: 2, dpCode: 'battery_percentage', valueType: 'Integer', supportLocal: true }
        ]
      })
    }
    if (url.includes('/life/hub1/specifications')) {
      return jsonResponse({
        functions: [{ code: 'switch', type: 'Boolean', values: '{}' }],
        status: []
      })
    }
    if (url.includes('/life/child1/specifications')) {
      return jsonResponse({
        functions: [],
        status: [
          { code: 'doorcontact_state', type: 'Boolean' },
          { code: 'battery_percentage', type: 'Integer' }
        ]
      })
    }
    return jsonResponse({})
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Tuya cloud sync', () => {
  it('cria hub e subdispositivo com categoria, local key e node ID', async () => {
    stubCloudFetch([
      {
        id: 'hub1',
        name: 'Hub Zigbee',
        category: 'zigbee',
        product_id: 'p-hub',
        product_name: 'Zigbee Gateway',
        ip: '192.168.1.50',
        local_key: 'HUBKEY',
        online: true,
        sub: false
      },
      {
        id: 'child1',
        name: 'Sensor da porta',
        category: 'mcs',
        product_id: 'p-sensor',
        product_name: 'Door Sensor',
        local_key: 'CHILDKEY',
        node_id: 'node-1',
        uuid: 'node-1',
        online: true,
        sub: true
      }
    ])

    const { service, created, store } = createSyncService()
    const result = await service.sync()

    expect(result).toEqual({ created: 2, updated: 0, removed: 0, total: 2 })
    expect(created).toHaveLength(2)

    const hub = created.find((item) => item.input.metadata?.tuya?.deviceId === 'hub1')
    const child = created.find((item) => item.input.metadata?.tuya?.deviceId === 'child1')

    expect(hub?.input.category).toBe('network')
    expect(hub?.input.metadata?.tuya?.isHub).toBe(true)
    expect(hub?.input.metadata?.tuya?.supportLocal).toBe(true)
    expect(hub?.passwordEnc).toBe(encryptSecret('HUBKEY'))

    expect(child?.input.category).toBe('sensor')
    expect(child?.input.host).toBe('192.168.1.50')
    expect(child?.input.metadata?.tuya?.gatewayId).toBe('hub1')
    expect(child?.input.metadata?.tuya?.nodeId).toBe('node-1')
    expect(child?.input.metadata?.tuya?.isHub).toBe(false)
    expect(child?.input.metadata?.tuya?.dps?.map((item) => item.code)).toEqual([
      'doorcontact_state',
      'battery_percentage'
    ])
    expect(child?.passwordEnc).toBe(encryptSecret('CHILDKEY'))
    expect(store.get('tuya.lastSyncAt')).toBeTruthy()
    expect(service.getStatus().state).toBe('authenticated')
  })

  it('usa a local key e o IP do hub quando o filho não traz os seus', async () => {
    stubCloudFetch([
      {
        id: 'hub1',
        name: 'Hub Zigbee',
        category: 'zigbee',
        ip: '192.168.1.50',
        local_key: 'HUBKEY',
        sub: false
      },
      {
        id: 'child1',
        name: 'Sensor da porta',
        category: 'mcs',
        node_id: 'node-1',
        sub: true
      }
    ])

    const { service, created } = createSyncService()
    await service.sync()

    const child = created.find((item) => item.input.metadata?.tuya?.deviceId === 'child1')
    expect(child?.input.host).toBe('192.168.1.50')
    expect(child?.passwordEnc).toBe(encryptSecret('HUBKEY'))
    expect(child?.input.metadata?.tuya?.supportLocal).toBe(true)
  })

  it('marca dispositivos sem local key como somente nuvem', async () => {
    stubCloudFetch([
      {
        id: 'camera1',
        name: 'Câmera Tuya',
        category: 'sp',
        ip: '192.168.1.60',
        sub: false
      }
    ])

    const { service, created } = createSyncService()
    await service.sync()

    expect(created).toHaveLength(1)
    expect(created[0]?.input.category).toBe('camera')
    expect(created[0]?.input.metadata?.tuya?.supportLocal).toBe(false)
    expect(created[0]?.passwordEnc).toBeNull()
  })

  it('troca o IP público pelo IP de LAN descoberto', async () => {
    stubCloudFetch([
      {
        id: 'hub1',
        name: 'Hub Zigbee',
        category: 'zigbee',
        ip: '179.233.124.51',
        local_key: 'HUBKEY',
        sub: false
      },
      {
        id: 'child1',
        name: 'Sensor da porta',
        category: 'mcs',
        node_id: 'node-1',
        sub: true
      }
    ])

    const { service, created } = createSyncService(new Map([['hub1', '172.16.0.8']]))
    await service.sync()

    const hub = created.find((item) => item.input.metadata?.tuya?.deviceId === 'hub1')
    const child = created.find((item) => item.input.metadata?.tuya?.deviceId === 'child1')
    expect(hub?.input.host).toBe('172.16.0.8')
    expect(child?.input.host).toBe('172.16.0.8')
    expect(hub?.input.metadata?.tuya?.supportLocal).toBe(true)
    expect(child?.input.metadata?.tuya?.supportLocal).toBe(true)
  })

  it('marca IP público sem descoberta local como somente nuvem', async () => {
    stubCloudFetch([
      {
        id: 'wifi1',
        name: 'Luz remota',
        category: 'kg',
        ip: '179.233.124.51',
        local_key: 'WIFIKEY',
        sub: false
      }
    ])

    const { service, created } = createSyncService()
    await service.sync()

    expect(created[0]?.input.host).toBe('179.233.124.51')
    expect(created[0]?.input.metadata?.tuya?.supportLocal).toBe(false)
  })

  it('preserva nome e categoria ajustados pelo usuário', async () => {
    stubCloudFetch([
      {
        id: 'hub1',
        name: 'Hub Zigbee',
        category: 'zigbee',
        ip: '192.168.1.50',
        local_key: 'HUBKEY',
        sub: false
      }
    ])

    const existing: StoredDevice = {
      ...storedDevice([]),
      id: 'row-1',
      name: 'Meu Hub da sala',
      category: 'sensor',
      metadata: {
        tuya: {
          deviceId: 'hub1',
          gatewayId: 'hub1',
          syncedName: 'Hub Zigbee',
          syncedCategory: 'network'
        }
      }
    }

    const { service, updates, removed } = createSyncService(new Map(), [existing])
    const result = await service.sync()

    expect(result.updated).toBe(1)
    expect(removed).toHaveLength(0)
    expect(updates[0]?.input.name).toBe('Meu Hub da sala')
    expect(updates[0]?.input.category).toBe('sensor')
    expect(updates[0]?.input.metadata?.tuya?.syncedName).toBe('Hub Zigbee')
    expect(updates[0]?.input.metadata?.tuya?.syncedCategory).toBe('network')
  })

  it('remove dispositivos Tuya que não existem mais na conta', async () => {
    stubCloudFetch([
      {
        id: 'hub1',
        name: 'Hub Zigbee',
        category: 'zigbee',
        ip: '192.168.1.50',
        local_key: 'HUBKEY',
        sub: false
      }
    ])

    const stale: StoredDevice = {
      ...storedDevice([]),
      id: 'row-old',
      name: 'Dispositivo removido',
      metadata: {
        tuya: {
          deviceId: 'old1',
          gatewayId: 'old1',
          syncedName: 'Dispositivo removido',
          syncedCategory: 'sensor'
        }
      }
    }

    const { service, removed } = createSyncService(new Map(), [stale])
    const result = await service.sync()

    expect(removed).toEqual(['row-old'])
    expect(result.removed).toBe(1)
  })

  it('não poda nada quando a conta retorna lista vazia', async () => {
    stubCloudFetch([])

    const stale: StoredDevice = {
      ...storedDevice([]),
      id: 'row-keep',
      name: 'Dispositivo preservado',
      metadata: {
        tuya: {
          deviceId: 'keep1',
          gatewayId: 'keep1',
          syncedName: 'Dispositivo preservado',
          syncedCategory: 'sensor'
        }
      }
    }

    const { service, removed } = createSyncService(new Map(), [stale])
    const result = await service.sync()

    expect(removed).toHaveLength(0)
    expect(result.removed).toBe(0)
  })

  it('não poda nada quando uma das casas falha na leitura', async () => {
    let deviceListCalls = 0
    vi.stubGlobal('fetch', async (input: unknown) => {
      const url = String(input)
      if (url.includes('/users/homes')) {
        return jsonResponse([
          { ownerId: 'home1', name: 'Casa' },
          { ownerId: 'home2', name: 'Escritório' }
        ])
      }
      if (url.includes('/ha/home/devices')) {
        deviceListCalls += 1
        if (deviceListCalls === 1) {
          return jsonResponse([
            {
              id: 'hub1',
              name: 'Hub Zigbee',
              category: 'zigbee',
              ip: '192.168.1.50',
              local_key: 'HUBKEY',
              sub: false
            }
          ])
        }
        // Resposta sem result: a casa foi lida parcialmente.
        return jsonResponse({})
      }
      return jsonResponse({})
    })

    const stale: StoredDevice = {
      ...storedDevice([]),
      id: 'row-old',
      name: 'Dispositivo removido',
      metadata: {
        tuya: {
          deviceId: 'old1',
          gatewayId: 'old1',
          syncedName: 'Dispositivo removido',
          syncedCategory: 'sensor'
        }
      }
    }

    const { service, removed, created } = createSyncService(new Map(), [stale])
    const result = await service.sync()

    expect(created).toHaveLength(1)
    expect(removed).toHaveLength(0)
    expect(result.removed).toBe(0)
  })
})

describe('Tuya prune guard', () => {
  it('só permite podar com leitura completa, não vazia e sem falhas', () => {
    expect(canPruneTuyaDevices({ homes: 1, failedHomes: 0, devices: 2 })).toBe(true)
    expect(canPruneTuyaDevices({ homes: 0, failedHomes: 0, devices: 0 })).toBe(false)
    expect(canPruneTuyaDevices({ homes: 2, failedHomes: 1, devices: 2 })).toBe(false)
    expect(canPruneTuyaDevices({ homes: 1, failedHomes: 0, devices: 0 })).toBe(false)
  })
})

describe('Tuya LAN host detection', () => {
  it('reconhece faixas privadas e rejeita IPs públicos', () => {
    expect(isPrivateHost('192.168.0.10')).toBe(true)
    expect(isPrivateHost('10.0.0.5')).toBe(true)
    expect(isPrivateHost('172.16.0.8')).toBe(true)
    expect(isPrivateHost('172.31.255.1')).toBe(true)
    expect(isPrivateHost('172.32.0.1')).toBe(false)
    expect(isPrivateHost('179.233.124.51')).toBe(false)
    expect(isPrivateHost(null)).toBe(false)
  })

  it('não aceita prefixos, userinfo ou porta embutida', () => {
    expect(isPrivateHost('10.evil.com')).toBe(false)
    expect(isPrivateHost('192.168.1.1@evil.com')).toBe(false)
    expect(isPrivateHost('192.168.1.1:9201')).toBe(false)
    expect(isPrivateHost('192.168.1')).toBe(false)
    expect(isPrivateHost('127.0.0.1')).toBe(true)
  })
})

describe('Tuya error translation', () => {
  it('traduz erros comuns de rede', () => {
    expect(translateTuyaError('connect ETIMEDOUT')).toBe(
      'Tempo esgotado ao falar com o dispositivo'
    )
    expect(translateTuyaError('connect ECONNREFUSED 10.0.0.2:6668')).toBe(
      'Conexão recusada pelo dispositivo'
    )
    expect(translateTuyaError('socket hang up')).toBe('Conexão encerrada pelo dispositivo')
    expect(translateTuyaError('invalid local key')).toBe('Local key inválida ou ausente')
  })

  it('mantém erros desconhecidos para diagnóstico', () => {
    expect(translateTuyaError('erro proprietário 42')).toBe('erro proprietário 42')
  })
})
