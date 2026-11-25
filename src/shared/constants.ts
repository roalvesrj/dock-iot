import type {
  AppSettings,
  CategoryAlerts,
  DeviceCategory,
  DeviceStatus,
  SmartTvProvider,
  SourceType
} from './types'
import go2rtcAssets from '../../resources/go2rtc-assets.json'

export const APP_NAME = 'DockIoT'
export const APP_ID = 'dev.dockiot.app'

export const CATEGORY_ORDER: DeviceCategory[] = [
  'camera',
  'sensor',
  'lighting',
  'climate',
  'network',
  'media',
  'integration'
]

export const CATEGORY_LABELS: Record<DeviceCategory, string> = {
  camera: 'Câmeras',
  sensor: 'Sensores',
  lighting: 'Iluminação',
  climate: 'Clima',
  network: 'Rede',
  media: 'Mídia',
  integration: 'Integrações'
}

export const CATEGORY_SINGULAR: Record<DeviceCategory, string> = {
  camera: 'Câmera',
  sensor: 'Sensor',
  lighting: 'Luz',
  climate: 'Clima',
  network: 'Rede',
  media: 'Mídia',
  integration: 'Integração'
}

export const SOURCE_LABELS: Record<SourceType, string> = {
  demo: 'Demonstração',
  rtsp: 'RTSP / ONVIF',
  mjpeg: 'MJPEG (HTTP)',
  virtual: 'Virtual (monitorado)',
  tuya: 'Tuya local',
  roku: 'Roku (ECP)',
  samsung: 'Samsung Tizen',
  lg: 'LG webOS',
  androidtv: 'Android TV / Cast',
  appletv: 'Apple TV / AirPlay',
  starlink: 'Starlink',
  api: 'API HTTP',
  'tuya-account': 'Conta Tuya'
}

export const DEFAULT_CATEGORY_ALERTS: CategoryAlerts = {
  camera: { notify: false, sound: 'soft' },
  sensor: { notify: false, sound: 'soft' },
  lighting: { notify: false, sound: 'soft' },
  climate: { notify: false, sound: 'soft' },
  network: { notify: false, sound: 'soft' },
  media: { notify: false, sound: 'soft' },
  integration: { notify: false, sound: 'soft' }
}

export const DEFAULT_SETTINGS: AppSettings = {
  launchAtLogin: false,
  restoreOpenWindows: false,
  alwaysOnTop: true,
  showCategoryLabels: true,
  theme: 'midnight',
  dockOpacity: 0.94,
  cameraWindowSize: 'large',
  globalShortcut: 'Alt+Shift+D',
  monitorIntervalSec: 15,
  categoryAlerts: DEFAULT_CATEGORY_ALERTS,
  eventSoundVolume: 0.65
}

export const SHORTCUT_PRESETS = [
  'Alt+Shift+D',
  'Ctrl+Shift+D',
  'Ctrl+Alt+D',
  'Alt+Shift+I'
] as const

export const MONITOR_INTERVALS = [10, 15, 30, 60] as const

export const CAMERA_WINDOW_SIZES = {
  large: { width: 540, height: 416 },
  small: { width: 360, height: 280 }
} as const

export const EMPTY_STATUS: DeviceStatus = {
  online: null,
  latencyMs: null,
  lastSeenAt: null,
  error: null,
  streamState: 'idle',
  eventsState: 'idle',
  eventsSource: null,
  eventsError: null
}

export const GO2RTC_VERSION = go2rtcAssets.version
export const GO2RTC_DOWNLOAD_BASE = `https://github.com/AlexxIT/go2rtc/releases/download/${GO2RTC_VERSION}`
export const GO2RTC_ASSET_SHA256: Record<string, string> = go2rtcAssets.assets

export const MAX_DEVICE_WINDOWS = 8

export const ROKU_ECP_PORT = 8060

export const STARLINK_HOST = '192.168.100.1'
export const STARLINK_GRPC_PORT = 9201

export const INTEGRATION_WIDTH = 360
export const INTEGRATION_HEIGHT = 260

export const SMART_TV_PORTS: Record<SmartTvProvider, number> = {
  roku: 8060,
  samsung: 8001,
  lg: 3000,
  androidtv: 8008,
  appletv: 7000
}
