import { describe, expect, it } from 'vitest'
import { eventReachesWindow } from './windowScope'
import { WINDOW_ROLE } from '@shared/constants'

describe('escopo de eventos por janela', () => {
  it('entrega eventos de um dispositivo para dock, settings e para o próprio dispositivo', () => {
    expect(
      eventReachesWindow({ role: WINDOW_ROLE.DOCK, deviceId: null }, { deviceId: 'camera-1' })
    ).toBe(true)
    expect(
      eventReachesWindow({ role: WINDOW_ROLE.SETTINGS, deviceId: null }, { deviceId: 'camera-1' })
    ).toBe(true)
    expect(
      eventReachesWindow(
        { role: WINDOW_ROLE.DEVICE, deviceId: 'camera-1' },
        { deviceId: 'camera-1' }
      )
    ).toBe(true)
  })

  it('não entrega evento de um dispositivo para a janela de outro dispositivo', () => {
    expect(
      eventReachesWindow(
        { role: WINDOW_ROLE.DEVICE, deviceId: 'camera-2' },
        { deviceId: 'camera-1' }
      )
    ).toBe(false)
  })

  it('respeita a lista de papéis', () => {
    expect(
      eventReachesWindow(
        { role: WINDOW_ROLE.DOCK, deviceId: null },
        { roles: [WINDOW_ROLE.SETTINGS] }
      )
    ).toBe(false)
    expect(
      eventReachesWindow(
        { role: WINDOW_ROLE.SETTINGS, deviceId: null },
        { roles: [WINDOW_ROLE.SETTINGS] }
      )
    ).toBe(true)
  })
})
