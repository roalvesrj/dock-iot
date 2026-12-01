import type {
  ApiAuthType,
  AppSettings,
  CameraWindowSize,
  CategoryAlerts,
  DemoVariant,
  DeviceCategory,
  DeviceStatus,
  EventSoundKind,
  SmartTvProvider,
  SourceType,
  StreamSource,
  ThemeName,
  UpdatePhase,
  VideoEngineStatus,
  WindowRole
} from './types'
import go2rtcAssets from '../../resources/go2rtc-assets.json'

export const APP_NAME = 'DockIoT'
/** Nome exibido ao usuário. O identificador técnico (userData, artefatos) continua APP_NAME. */
export const APP_DISPLAY_NAME = 'Dock IoT'
export const APP_ID = 'dev.dockiot.app'

export const UPDATE_REPOSITORY = {
  OWNER: 'roalvesrj',
  REPO: 'dock-iot'
} as const

export const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY.OWNER}/${UPDATE_REPOSITORY.REPO}/releases/latest`
export const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPOSITORY.OWNER}/${UPDATE_REPOSITORY.REPO}/releases`
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

export const UPDATE_PHASE = {
  IDLE: 'idle',
  CHECKING: 'checking',
  AVAILABLE: 'available',
  UP_TO_DATE: 'up-to-date',
  DOWNLOADING: 'downloading',
  READY: 'ready',
  ERROR: 'error',
  UNSUPPORTED: 'unsupported'
} as const satisfies Record<string, UpdatePhase>

export const DEVICE_CATEGORY = {
  CAMERA: 'camera',
  SENSOR: 'sensor',
  LIGHTING: 'lighting',
  CLIMATE: 'climate',
  NETWORK: 'network',
  MEDIA: 'media'
} as const satisfies Record<string, DeviceCategory>

export const SOURCE_TYPE = {
  DEMO: 'demo',
  RTSP: 'rtsp',
  MJPEG: 'mjpeg',
  VIRTUAL: 'virtual',
  TUYA: 'tuya',
  ROKU: 'roku',
  SAMSUNG: 'samsung',
  LG: 'lg',
  ANDROID_TV: 'androidtv',
  APPLE_TV: 'appletv',
  STARLINK: 'starlink',
  API: 'api'
} as const satisfies Record<string, SourceType>

export const EVENT_SOUND = {
  OFF: 'off',
  SOFT: 'soft',
  ALERT: 'alert'
} as const satisfies Record<string, EventSoundKind>

export const THEME_NAME = {
  MIDNIGHT: 'midnight',
  GRAPHITE: 'graphite'
} as const satisfies Record<string, ThemeName>

export const CAMERA_WINDOW_SIZE = {
  LARGE: 'large',
  SMALL: 'small'
} as const satisfies Record<string, CameraWindowSize>

export const DEMO_VARIANT = {
  ENTRADA: 'entrada',
  JARDIM: 'jardim',
  SALA: 'sala',
  SENSOR: 'sensor',
  LIGHT: 'light',
  CLIMATE: 'climate',
  NETWORK: 'network'
} as const satisfies Record<string, DemoVariant>

export const STREAM_MODE = {
  DEMO: 'demo',
  WEBRTC: 'webrtc',
  MJPEG: 'mjpeg',
  UNSUPPORTED: 'unsupported'
} as const satisfies Record<string, StreamSource['mode']>

export const STREAM_UNSUPPORTED_CODE = {
  ENGINE_MISSING: 'engine-missing',
  NO_SOURCE: 'no-source',
  NOT_SUPPORTED: 'not-supported',
  UNKNOWN: 'unknown'
} as const satisfies Record<string, Extract<StreamSource, { mode: 'unsupported' }>['code']>

export const STREAM_STATE = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  LIVE: 'live',
  ERROR: 'error'
} as const satisfies Record<string, DeviceStatus['streamState']>

export const VIDEO_ENGINE_STATE = {
  MISSING: 'missing',
  IDLE: 'idle',
  STARTING: 'starting',
  READY: 'ready',
  ERROR: 'error'
} as const satisfies Record<string, VideoEngineStatus['state']>

export const API_AUTH_TYPE = {
  NONE: 'none',
  BEARER: 'bearer',
  BASIC: 'basic',
  HEADER: 'header'
} as const satisfies Record<string, ApiAuthType>

export const WINDOW_ROLE = {
  DOCK: 'dock',
  DEVICE: 'device',
  SETTINGS: 'settings'
} as const satisfies Record<string, WindowRole>

export const IPC_CHANNEL = {
  DEVICES_CHANGED: 'devices:changed',
  DEVICE_STATUS: 'device:status',
  DEVICE_TELEMETRY: 'device:telemetry',
  DEVICE_EVENT: 'device:event',
  ENGINE_STATUS: 'engine:status',
  UPDATE_STATUS: 'updates:status-changed',
  DISCOVERY_STATE: 'discovery:state',
  TUYA_STATUS: 'tuya:status',
  SETTINGS_CHANGED: 'settings:changed',
  SETTINGS_NAVIGATE: 'settings:navigate',
  APP_SHORTCUT: 'app:shortcut',
  WINDOWS_OPEN: 'windows:open',
  WINDOW_FULLSCREEN: 'window:fullscreen',
  WINDOW_MAXIMIZED: 'window:maximized'
} as const

export const CATEGORY_ORDER: DeviceCategory[] = [
  DEVICE_CATEGORY.CAMERA,
  DEVICE_CATEGORY.SENSOR,
  DEVICE_CATEGORY.LIGHTING,
  DEVICE_CATEGORY.CLIMATE,
  DEVICE_CATEGORY.NETWORK,
  DEVICE_CATEGORY.MEDIA
]

export const CATEGORY_LABELS: Record<DeviceCategory, string> = {
  camera: 'Câmeras',
  sensor: 'Sensores',
  lighting: 'Iluminação',
  climate: 'Clima',
  network: 'Rede',
  media: 'Mídia'
}

export const CATEGORY_SINGULAR: Record<DeviceCategory, string> = {
  camera: 'Câmera',
  sensor: 'Sensor',
  lighting: 'Luz',
  climate: 'Clima',
  network: 'Rede',
  media: 'Mídia'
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
  api: 'API HTTP'
}

export const DEFAULT_CATEGORY_ALERTS: CategoryAlerts = {
  camera: { notify: false, sound: EVENT_SOUND.SOFT },
  sensor: { notify: false, sound: EVENT_SOUND.SOFT },
  lighting: { notify: false, sound: EVENT_SOUND.SOFT },
  climate: { notify: false, sound: EVENT_SOUND.SOFT },
  network: { notify: false, sound: EVENT_SOUND.SOFT },
  media: { notify: false, sound: EVENT_SOUND.SOFT }
}

export const DEFAULT_SETTINGS: AppSettings = {
  launchAtLogin: false,
  restoreOpenWindows: false,
  alwaysOnTop: true,
  showCategoryLabels: true,
  theme: THEME_NAME.MIDNIGHT,
  dockOpacity: 0.94,
  cameraWindowSize: CAMERA_WINDOW_SIZE.LARGE,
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
