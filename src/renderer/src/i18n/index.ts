import type { DeviceCategory } from '@shared/types'

export type AppLocale = 'en' | 'pt-BR'

/** Base do projeto é inglês; qualquer locale `pt*` usa o texto em português. */
export function normalizeLocale(value: string | null | undefined): AppLocale {
  return /^pt(-|$)/i.test((value ?? '').trim()) ? 'pt-BR' : 'en'
}

interface CategoryCopy {
  plural: string
  singular: string
}

export interface DockMessages {
  brandEmpty: string
  presence: { online: string; pending: string; cloud: string; offline: string }
  categories: Record<DeviceCategory, CategoryCopy>
  categoriesAria: string
  deviceCount(count: number): string
  categoryAria(category: DeviceCategory, count: number): string
  categoryTitle(category: DeviceCategory, count: number, active: boolean, offline: boolean): string
  offlineShort: string
  windowsOpen(count: number): string
  closeWindowsTitle(count: number): string
  closeWindowsAria(count: number): string
  updateAvailableTitle(version: string): string
  updateAvailableAria(version: string): string
  settings: string
  openSettings: string
  hideDock: string
  hideDockHint: string
  brandStatus(online: number, total: number, cloud: number, demo: boolean): string
}

export interface BootMessages {
  title: string
  failureFallback: string
  loading: string
}

export interface DeviceMessages {
  live: string
  connecting: string
}

const EN_CATEGORIES: Record<DeviceCategory, CategoryCopy> = {
  camera: { plural: 'Cameras', singular: 'Camera' },
  sensor: { plural: 'Sensors', singular: 'Sensor' },
  lighting: { plural: 'Lighting', singular: 'Light' },
  climate: { plural: 'Climate', singular: 'Climate' },
  network: { plural: 'Network', singular: 'Network' },
  media: { plural: 'Media', singular: 'Media' }
}

const PT_CATEGORIES: Record<DeviceCategory, CategoryCopy> = {
  camera: { plural: 'Câmeras', singular: 'Câmera' },
  sensor: { plural: 'Sensores', singular: 'Sensor' },
  lighting: { plural: 'Iluminação', singular: 'Luz' },
  climate: { plural: 'Clima', singular: 'Clima' },
  network: { plural: 'Rede', singular: 'Rede' },
  media: { plural: 'Mídia', singular: 'Mídia' }
}

const EN: DockMessages = {
  brandEmpty: 'Dock IoT — no devices configured',
  presence: {
    online: 'Devices online',
    pending: 'Checking devices',
    cloud: 'Cloud only',
    offline: 'All offline'
  },
  categories: EN_CATEGORIES,
  categoriesAria: 'Device categories',
  deviceCount: (count) => (count === 1 ? 'device' : 'devices'),
  categoryAria: (category, count) =>
    `Open ${EN_CATEGORIES[category].plural} (${count} ${count === 1 ? 'device' : 'devices'})`,
  categoryTitle: (category, count, active, offline) => {
    const parts = [
      `${EN_CATEGORIES[category].plural} · ${count} ${count === 1 ? 'device' : 'devices'}`
    ]
    if (active) parts.push('open windows')
    if (offline) parts.push('some devices offline')
    return parts.join(' · ')
  },
  offlineShort: 'Some devices offline',
  windowsOpen: (count) => (count === 1 ? 'open window' : 'open windows'),
  closeWindowsTitle: (count) => `Close ${count} ${count === 1 ? 'open window' : 'open windows'}`,
  closeWindowsAria: (count) => `Close ${count} open windows`,
  updateAvailableTitle: (version) => `Update available: v${version}`,
  updateAvailableAria: (version) => `Update available: version ${version}. See what's new`,
  settings: 'Settings',
  openSettings: 'Open settings',
  hideDock: 'Hide dock',
  hideDockHint: 'Hide dock - reopen from the tray or the global shortcut',
  brandStatus: (online, total, cloud, demo) =>
    `Dock IoT — ${online} of ${total} online${cloud > 0 ? ` · ${cloud} cloud-only` : ''}${demo ? ' · demo' : ''}`
}

const PT: DockMessages = {
  brandEmpty: 'Dock IoT — nenhum dispositivo cadastrado',
  presence: {
    online: 'Dispositivos online',
    pending: 'Verificando dispositivos',
    cloud: 'Somente nuvem',
    offline: 'Todos offline'
  },
  categories: PT_CATEGORIES,
  categoriesAria: 'Categorias de dispositivos',
  deviceCount: (count) => (count === 1 ? 'dispositivo' : 'dispositivos'),
  categoryAria: (category, count) =>
    `Abrir ${PT_CATEGORIES[category].plural} (${count} ${count === 1 ? 'dispositivo' : 'dispositivos'})`,
  categoryTitle: (category, count, active, offline) => {
    const parts = [
      `${PT_CATEGORIES[category].plural} · ${count} ${count === 1 ? 'dispositivo' : 'dispositivos'}`
    ]
    if (active) parts.push('janelas abertas')
    if (offline) parts.push('há dispositivos offline')
    return parts.join(' · ')
  },
  offlineShort: 'Há dispositivos offline',
  windowsOpen: (count) => (count === 1 ? 'janela aberta' : 'janelas abertas'),
  closeWindowsTitle: (count) =>
    `Fechar ${count} ${count === 1 ? 'janela aberta' : 'janelas abertas'}`,
  closeWindowsAria: (count) => `Fechar ${count} janelas abertas`,
  updateAvailableTitle: (version) => `Atualização disponível: v${version}`,
  updateAvailableAria: (version) => `Atualização disponível: versão ${version}. Ver novidades`,
  settings: 'Configurações',
  openSettings: 'Abrir configurações',
  hideDock: 'Ocultar dock',
  hideDockHint: 'Ocultar dock - reabra pela bandeja ou pelo atalho global',
  brandStatus: (online, total, cloud, demo) =>
    `Dock IoT — ${online} de ${total} online${cloud > 0 ? ` · ${cloud} na nuvem` : ''}${demo ? ' · demonstração' : ''}`
}

const EN_BOOT: BootMessages = {
  title: 'Dock IoT could not start',
  failureFallback: 'Could not start the interface',
  loading: 'Preparing Dock IoT'
}

const PT_BOOT: BootMessages = {
  title: 'Dock IoT não conseguiu iniciar',
  failureFallback: 'Não foi possível iniciar a interface',
  loading: 'Preparando o Dock IoT'
}

const EN_DEVICE: DeviceMessages = {
  live: 'Live',
  connecting: 'Connecting'
}

const PT_DEVICE: DeviceMessages = {
  live: 'Ao vivo',
  connecting: 'Conectando'
}

export function dockMessages(locale: AppLocale): DockMessages {
  return locale === 'pt-BR' ? PT : EN
}

export function bootMessages(locale: AppLocale): BootMessages {
  return locale === 'pt-BR' ? PT_BOOT : EN_BOOT
}

export function deviceMessages(locale: AppLocale): DeviceMessages {
  return locale === 'pt-BR' ? PT_DEVICE : EN_DEVICE
}
