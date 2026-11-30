import type { AppSettings, CategoryAlerts, EventSoundKind } from './types'
import {
  CAMERA_WINDOW_SIZE,
  CATEGORY_ORDER,
  DEFAULT_SETTINGS,
  EVENT_SOUND,
  THEME_NAME
} from './constants'

function soundKind(value: unknown): EventSoundKind | null {
  if (value === EVENT_SOUND.OFF) return EVENT_SOUND.OFF
  if (value === EVENT_SOUND.SOFT) return EVENT_SOUND.SOFT
  if (value === EVENT_SOUND.ALERT) return EVENT_SOUND.ALERT
  return null
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

function clampCategoryAlerts(base: AppSettings): CategoryAlerts {
  const legacy = (base as unknown as { eventSound?: unknown }).eventSound
  const fallback = soundKind(legacy) ?? EVENT_SOUND.SOFT
  const stored = (base as unknown as { categoryAlerts?: unknown }).categoryAlerts
  const record = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : null
  const alerts = {} as CategoryAlerts

  for (const category of CATEGORY_ORDER) {
    const entry = record?.[category]
    const settings = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : null
    alerts[category] = {
      notify: settings?.notify === true,
      sound: soundKind(settings?.sound) ?? fallback
    }
  }

  return alerts
}

export function clampSettings(base: AppSettings): AppSettings {
  return {
    launchAtLogin: Boolean(base.launchAtLogin),
    restoreOpenWindows: Boolean(base.restoreOpenWindows),
    alwaysOnTop: Boolean(base.alwaysOnTop),
    showCategoryLabels: Boolean(base.showCategoryLabels),
    theme: base.theme === THEME_NAME.GRAPHITE ? THEME_NAME.GRAPHITE : THEME_NAME.MIDNIGHT,
    dockOpacity: clampNumber(base.dockOpacity, 0.75, 1, DEFAULT_SETTINGS.dockOpacity),
    cameraWindowSize:
      base.cameraWindowSize === CAMERA_WINDOW_SIZE.SMALL
        ? CAMERA_WINDOW_SIZE.SMALL
        : CAMERA_WINDOW_SIZE.LARGE,
    globalShortcut: base.globalShortcut?.trim() || DEFAULT_SETTINGS.globalShortcut,
    monitorIntervalSec: Math.round(
      clampNumber(base.monitorIntervalSec, 5, 120, DEFAULT_SETTINGS.monitorIntervalSec)
    ),
    categoryAlerts: clampCategoryAlerts(base),
    eventSoundVolume: clampNumber(base.eventSoundVolume, 0, 1, DEFAULT_SETTINGS.eventSoundVolume)
  }
}
