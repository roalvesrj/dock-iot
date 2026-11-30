import { describe, expect, it } from 'vitest'
import { clampSettings } from './settings'
import { CAMERA_WINDOW_SIZE, DEFAULT_SETTINGS, EVENT_SOUND, THEME_NAME } from './constants'
import type { AppSettings } from './types'

function settings(patch: Partial<AppSettings>): AppSettings {
  return { ...DEFAULT_SETTINGS, ...patch }
}

describe('clampSettings', () => {
  it('preserva volume zero', () => {
    expect(clampSettings(settings({ eventSoundVolume: 0 })).eventSoundVolume).toBe(0)
  })

  it('limita volume e opacidade', () => {
    expect(clampSettings(settings({ eventSoundVolume: 2 })).eventSoundVolume).toBe(1)
    expect(clampSettings(settings({ dockOpacity: 0.1 })).dockOpacity).toBe(0.75)
    expect(clampSettings(settings({ dockOpacity: 1.5 })).dockOpacity).toBe(1)
  })

  it('normaliza tema e tamanho de câmera', () => {
    expect(clampSettings(settings({ theme: THEME_NAME.GRAPHITE })).theme).toBe(THEME_NAME.GRAPHITE)
    expect(clampSettings(settings({ theme: 'invalido' as never })).theme).toBe(THEME_NAME.MIDNIGHT)
    expect(
      clampSettings(settings({ cameraWindowSize: CAMERA_WINDOW_SIZE.SMALL })).cameraWindowSize
    ).toBe(CAMERA_WINDOW_SIZE.SMALL)
  })

  it('usa eventSound legado como fallback das categorias', () => {
    const legacy = settings({}) as AppSettings & { eventSound?: string }
    legacy.eventSound = EVENT_SOUND.ALERT
    delete (legacy as unknown as { categoryAlerts?: unknown }).categoryAlerts

    const result = clampSettings(legacy)
    expect(result.categoryAlerts.camera.sound).toBe(EVENT_SOUND.ALERT)
    expect(result.categoryAlerts.network.sound).toBe(EVENT_SOUND.ALERT)
  })
})
