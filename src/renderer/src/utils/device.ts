import type { Component } from 'vue'
import { Activity, Blocks, Cctv, Lightbulb, ThermometerSun, Tv, Wifi } from '@lucide/vue'
import type { Device, DeviceCategory, DeviceStatus } from '@shared/types'
import { CATEGORY_LABELS, CATEGORY_SINGULAR } from '@shared/constants'
import { displayAddress } from '@shared/url'

export const CATEGORY_ICONS: Record<DeviceCategory, Component> = {
  camera: Cctv,
  sensor: Activity,
  lighting: Lightbulb,
  climate: ThermometerSun,
  network: Wifi,
  media: Tv,
  integration: Blocks
}

export function categoryLabel(category: DeviceCategory): string {
  return CATEGORY_LABELS[category]
}

export function categorySingular(category: DeviceCategory): string {
  return CATEGORY_SINGULAR[category]
}

export function statusKind(status: DeviceStatus): 'online' | 'offline' | 'pending' | 'error' {
  if (status.online === true) return 'online'
  if (status.online === false) return 'offline'
  return 'pending'
}

export function statusText(status: DeviceStatus): string {
  if (status.online === true) {
    if (status.streamState === 'live') return 'Ao vivo'
    if (status.streamState === 'connecting') return 'Conectando'
    return 'Online'
  }
  if (status.online === false) return 'Offline'
  return 'Verificando'
}

export function deviceAddress(device: Device): string {
  if (device.isDemo) return 'Simulada localmente'
  return displayAddress(device.host, device.port, device.streamUrl)
}

export function deviceSubtitle(device: Device): string {
  const location = typeof device.metadata.location === 'string' ? device.metadata.location : null
  if (location) return location
  if (device.isDemo) return 'Dispositivo de demonstração'
  return deviceAddress(device)
}

export function formatLatency(latencyMs: number | null): string {
  if (latencyMs === null) return '—'
  return `${Math.round(latencyMs)} ms`
}

export function formatMetricValue(value: number | string | boolean): string {
  if (typeof value === 'boolean') return value ? 'Ligado' : 'Desligado'
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',')
  }
  return value
}

export function relativeTime(iso: string | null): string {
  if (!iso) return 'sem registro'
  const elapsed = Date.now() - new Date(iso).getTime()
  const seconds = Math.round(elapsed / 1000)

  if (seconds < 10) return 'agora'
  if (seconds < 60) return `há ${seconds}s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  return `há ${Math.round(hours / 24)} d`
}
