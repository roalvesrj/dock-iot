import { describe, expect, it } from 'vitest'
import type { StarlinkStatus } from '@shared/types'
import { describeStarlinkError, statusText } from './starlink'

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
  alerts: [],
  powerWatts: 40,
  downloadBytes15m: 1000,
  uploadBytes15m: 100,
  avgLatency5m: 32,
  avgDropRate5m: 0.01,
  outageCount15m: 0
}

describe('Starlink status', () => {
  it('mostra online, obstruído, em espera e desativado', () => {
    expect(statusText(base)).toBe('Online')
    expect(statusText({ ...base, obstructionFraction: 0.2 })).toBe('Obstruído')
    expect(statusText({ ...base, stowRequested: true })).toBe('Em espera')
    expect(statusText({ ...base, disablementCode: 2 })).toBe('Desativado')
  })

  it('traduz timeout e mantém erros desconhecidos', () => {
    const timeout = new Error('The operation was aborted due to timeout')
    timeout.name = 'TimeoutError'
    expect(describeStarlinkError(timeout)).toContain('Tempo esgotado')
    expect(describeStarlinkError(new Error('erro local'))).toBe('erro local')
  })
})
