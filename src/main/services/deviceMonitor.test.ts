import { describe, expect, it } from 'vitest'
import type { DeviceStatus } from '@shared/types'
import type { DevicesRepository } from '../db/devices'
import { DeviceMonitor } from './deviceMonitor'

function createMonitor(): {
  monitor: DeviceMonitor
  statuses: Array<{ deviceId: string; status: DeviceStatus }>
} {
  const statuses: Array<{ deviceId: string; status: DeviceStatus }> = []
  const devices = {
    list: () => [],
    get: () => undefined
  } as unknown as DevicesRepository

  const monitor = new DeviceMonitor(
    devices,
    {
      onStatus: (deviceId, status) => statuses.push({ deviceId, status }),
      onTelemetry: () => undefined
    },
    () => 15
  )

  return { monitor, statuses }
}

describe('DeviceMonitor eventos', () => {
  it('broadcasta mudanças de estado de eventos', () => {
    const { monitor, statuses } = createMonitor()

    monitor.setEventsState('cam-1', 'connecting', null, null)
    monitor.setEventsState('cam-1', 'subscribed', 'dahua', null)
    monitor.setEventsState('cam-1', 'subscribed', 'dahua', null)

    expect(statuses).toHaveLength(2)
    expect(statuses[0]?.status.eventsState).toBe('connecting')
    expect(statuses[1]?.status.eventsState).toBe('subscribed')
    expect(statuses[1]?.status.eventsSource).toBe('dahua')
    expect(statuses[1]?.deviceId).toBe('cam-1')
  })

  it('broadcasta o erro e a troca para fallback de vídeo', () => {
    const { monitor, statuses } = createMonitor()

    monitor.setEventsState('cam-2', 'error', 'onvif', 'Assinatura expirou')
    monitor.setEventsState('cam-2', 'video', 'video', null)

    expect(statuses).toHaveLength(2)
    expect(statuses[0]?.status.eventsError).toBe('Assinatura expirou')
    expect(statuses[1]?.status.eventsState).toBe('video')
    expect(statuses[1]?.status.eventsSource).toBe('video')
  })
})
