import { describe, expect, it } from 'vitest'
import type { StarlinkStatus } from '@shared/types'
import {
  decodeHistory,
  decodeStatus,
  describeStarlinkError,
  grpcFrame,
  readGrpcData,
  statusText,
  writeVarint
} from './starlink'

const base: StarlinkStatus = {
  id: 'ut-test',
  hardwareVersion: 'mini1',
  softwareVersion: '2026.01',
  countryCode: 'BR',
  routerId: null,
  uptimeSeconds: 120,
  downlinkBps: 100_000_000,
  uplinkBps: 10_000_000,
  latencyMs: 30,
  dropRate: 0,
  obstructionFraction: 0.01,
  currentlyObstructed: false,
  timeObstructed: 0,
  stowRequested: false,
  ethSpeedMbps: 1000,
  snrAboveNoise: true,
  snrPersistentlyLow: false,
  softwareUpdateState: 0,
  disablementCode: 1,
  outageCause: 0,
  ready: true,
  alerts: [],
  powerWatts: 40,
  downloadBytes15m: 1000,
  uploadBytes15m: 100,
  avgLatency5m: 32,
  avgDropRate5m: 0.01,
  outageCount15m: 0,
  historyAvailable: true
}

function boolField(field: number): number[] {
  return [...writeVarint(field << 3), 1]
}

function messageField(field: number, payload: number[]): number[] {
  return [...writeVarint((field << 3) | 2), ...writeVarint(payload.length), ...payload]
}

function floatArrayField(field: number, values: number[]): number[] {
  const bytes = new Uint8Array(values.length * 4)
  const view = new DataView(bytes.buffer)
  values.forEach((value, index) => view.setFloat32(index * 4, value, true))
  return messageField(field, [...bytes])
}

function statusResponse(dishFields: number[]): Uint8Array {
  return Uint8Array.from(messageField(2004, dishFields))
}

function historyResponse(historyFields: number[]): Uint8Array {
  return Uint8Array.from(messageField(2006, historyFields))
}

describe('Starlink status', () => {
  it('mostra online, obstruído, em espera e desativado', () => {
    expect(statusText(base)).toBe('Online')
    expect(statusText({ ...base, obstructionFraction: 0.2 })).toBe('Obstruído')
    expect(statusText({ ...base, stowRequested: true })).toBe('Em espera')
    expect(statusText({ ...base, disablementCode: 2 })).toBe('Desativado: sem conta ativa')
  })

  it('deriva estados de outage sem dizer Online', () => {
    expect(statusText({ ...base, outageCause: 6 })).toBe('Buscando satélites')
    expect(statusText({ ...base, outageCause: 4 })).toBe('Superaquecido')
    expect(statusText({ ...base, outageCause: 10 })).toBe('Dormindo')
    expect(statusText({ ...base, outageCause: 1 })).toBe('Sem sinal')
    expect(statusText({ ...base, outageCause: 7 })).toBe('Obstruído')
  })

  it('marca inicialização quando ready_states está incompleto no boot', () => {
    expect(statusText({ ...base, ready: false, uptimeSeconds: 60 })).toBe('Inicializando')
    expect(statusText({ ...base, ready: false })).toBe('Online')
    expect(statusText({ ...base, ready: null })).toBe('Online')
  })

  it('traduz timeout e mantém erros desconhecidos', () => {
    const timeout = new Error('The operation was aborted due to timeout')
    timeout.name = 'TimeoutError'
    expect(describeStarlinkError(timeout)).toContain('Tempo esgotado')
    expect(describeStarlinkError(new Error('erro local'))).toBe('erro local')
  })
})

describe('Starlink decoder', () => {
  it('mapeia cada alerta pelo campo correto do proto', () => {
    const expected: Record<number, string> = {
      1: 'Motores presos',
      2: 'Desligamento térmico',
      3: 'Throttle térmico',
      4: 'Local inesperado',
      5: 'Mastro inclinado',
      6: 'Ethernet lenta',
      7: 'Roaming',
      8: 'Instalação pendente',
      9: 'Aquecendo',
      10: 'Fonte térmica'
    }
    for (const [field, label] of Object.entries(expected)) {
      const status = decodeStatus(statusResponse(messageField(1005, boolField(Number(field)))))
      expect(status.alerts).toEqual([label])
    }
  })

  it('lê outage cause e ready_states', () => {
    const status = decodeStatus(
      statusResponse([
        ...messageField(1014, boolField(1)),
        ...messageField(1019, [...boolField(2), ...boolField(3)])
      ])
    )
    expect(status.outageCause).toBe(1)
    expect(status.ready).toBe(false)
    expect(statusText(status)).toBe('Sem sinal')
  })

  it('considera o dish pronto quando os campos 2–6 estão ativos', () => {
    const status = decodeStatus(
      statusResponse([
        ...messageField(1019, [
          ...boolField(2),
          ...boolField(3),
          ...boolField(4),
          ...boolField(5),
          ...boolField(6)
        ])
      ])
    )
    expect(status.ready).toBe(true)
  })

  it('decodifica histórico com bps, bytes e médias', () => {
    const history = decodeHistory(
      historyResponse([
        ...floatArrayField(1003, [8_000_000, 8_000_000]),
        ...floatArrayField(1004, [800_000, 800_000]),
        ...floatArrayField(1010, [38, 40]),
        ...floatArrayField(1001, [0.01, 0.03]),
        ...floatArrayField(1002, [20, 40]),
        ...boolField(1009)
      ])
    )
    expect(history.downloadBytes15m).toBe(2_000_000)
    expect(history.uploadBytes15m).toBe(200_000)
    expect(history.powerWatts).toBe(40)
    expect(history.avgDropRate5m).toBeCloseTo(0.02)
    expect(history.avgLatency5m).toBe(30)
    expect(history.outageCount15m).toBe(1)
  })

  it('enquadra frames gRPC-Web e ignora frame truncado', () => {
    const first = grpcFrame(Uint8Array.from([1, 2, 3]))
    const second = grpcFrame(Uint8Array.from([4, 5]))
    const body = new Uint8Array(first.length + second.length + 3)
    body.set(first)
    body.set(second, first.length)

    expect(readGrpcData(body)).toHaveLength(2)
    expect([...readGrpcData(body)[1]]).toEqual([4, 5])
  })
})
