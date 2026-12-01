export const DEVICE_CATEGORIES = [
  'camera',
  'sensor',
  'lighting',
  'climate',
  'network',
  'media'
] as const

export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number]

export interface TuyaDpSpec {
  id: number
  code: string
  type: string
  values?: unknown
}

export interface TuyaDeviceMetadata {
  deviceId: string
  gatewayId?: string
  nodeId?: string
  productId?: string
  productName?: string
  protocolVersion?: string
  tuyaCategory?: string
  isHub?: boolean
  supportLocal?: boolean
  dps?: TuyaDpSpec[]
  powerDp?: number
  /** Nome e categoria vindos da última sincronização, usados para detectar ajustes do usuário. */
  syncedName?: string
  syncedCategory?: DeviceCategory
}

export type TuyaCloudState = 'disabled' | 'awaiting-scan' | 'authenticated' | 'syncing' | 'error'

export type TuyaSyncStage = 'homes' | 'schemas' | 'probe' | 'saving' | null

export interface TuyaCloudStatus {
  state: TuyaCloudState
  authenticated: boolean
  lastSyncAt: string | null
  lastError: string | null
  deviceCount: number
  localOnline: number
  qrCodeDataUrl: string | null
  secureStorage: boolean
  syncStage: TuyaSyncStage
}

export interface TuyaSyncResult {
  created: number
  updated: number
  removed: number
  total: number
}

export const SOURCE_TYPES = [
  'demo',
  'rtsp',
  'mjpeg',
  'virtual',
  'tuya',
  'roku',
  'samsung',
  'lg',
  'androidtv',
  'appletv',
  'starlink',
  'api'
] as const

export type SourceType = (typeof SOURCE_TYPES)[number]

export const SMART_TV_PROVIDERS = ['roku', 'samsung', 'lg', 'androidtv', 'appletv'] as const

export type SmartTvProvider = (typeof SMART_TV_PROVIDERS)[number]

export interface SmartTvMetadata {
  provider: SmartTvProvider
  brand?: string
  model?: string
  protocol?: string
  controllable?: boolean
  discoveredBy?: 'ssdp' | 'mdns' | 'tcp' | 'manual'
}

export interface SmartTvDiscoveryResult {
  provider: SmartTvProvider
  sourceType: SmartTvProvider
  host: string
  port: number
  name: string
  brand: string
  model: string | null
  protocol: string
  controllable: boolean
  needsPairing: boolean
  info?: RokuDeviceInfo | null
}

export const ROKU_KEYS = [
  'Home',
  'Back',
  'Select',
  'Up',
  'Down',
  'Left',
  'Right',
  'Play',
  'Pause',
  'Rev',
  'Fwd',
  'Info',
  'VolumeUp',
  'VolumeDown',
  'VolumeMute',
  'Power'
] as const

export type RokuKey = (typeof ROKU_KEYS)[number]

export interface RokuApp {
  id: string
  name: string
  version: string | null
}

export interface RokuDeviceInfo {
  name: string
  model: string
  modelNumber: string | null
  softwareVersion: string | null
  resolution: string | null
  isTv: boolean
  ecpMode: string | null
  powerMode: string | null
  networkType: string | null
  networkName: string | null
  activeApp: RokuApp | null
  latencyMs: number | null
}

export interface RokuProbeResult {
  ok: boolean
  message: string
  info: RokuDeviceInfo | null
  latencyMs: number | null
}

export interface RokuDiscoveryResult {
  host: string
  port: number
  info: RokuDeviceInfo
}

export interface TuyaLanDevice {
  id: string
  ip: string
}

export interface RokuMetadata {
  model?: string
  modelNumber?: string
  softwareVersion?: string
  ecpMode?: string
  isTv?: boolean
}

export interface StarlinkMetadata {
  id?: string
  hardwareVersion?: string
  softwareVersion?: string
  countryCode?: string
  routerId?: string
}

export interface StarlinkStatus {
  id: string
  hardwareVersion: string
  softwareVersion: string
  countryCode: string
  routerId: string | null
  uptimeSeconds: number
  downlinkBps: number
  uplinkBps: number
  latencyMs: number
  dropRate: number
  obstructionFraction: number
  currentlyObstructed: boolean
  timeObstructed: number
  stowRequested: boolean
  ethSpeedMbps: number
  snrAboveNoise: boolean
  snrPersistentlyLow: boolean
  softwareUpdateState: number
  disablementCode: number
  outageCause: number
  ready: boolean | null
  alerts: string[]
  powerWatts: number
  downloadBytes15m: number
  uploadBytes15m: number
  avgLatency5m: number
  avgDropRate5m: number
  outageCount15m: number
  historyAvailable: boolean
}

export interface StarlinkDiscoveryResult {
  host: string
  info: StarlinkStatus
}

export type ApiAuthType = 'none' | 'bearer' | 'basic' | 'header'

export type ApiFieldFormat = 'text' | 'number' | 'percent' | 'date' | 'boolean'

export const API_CARD_TYPES = ['generic', 'climate', 'rain'] as const

export type ApiCardType = (typeof API_CARD_TYPES)[number]

export const API_CARD_ROLES = [
  'primary',
  'secondary',
  'temperature',
  'humidity',
  'pressure',
  'rainTotal',
  'rainRate',
  'rainYesterday',
  'rain7d',
  'rain30d'
] as const

export type ApiCardRole = (typeof API_CARD_ROLES)[number]

export interface ApiFieldMapping {
  /** JSON Pointer, por exemplo `/data/temperature`. */
  path: string
  label: string
  unit?: string
  format?: ApiFieldFormat
  /** Papel do campo no card (principal, temperatura, chuva etc.). */
  role?: ApiCardRole
}

export interface ApiIntegrationMetadata {
  url: string
  authType: ApiAuthType
  authHeader?: string
  pollSeconds?: number
  cardType?: ApiCardType
  fields: ApiFieldMapping[]
}

export interface ApiFieldPreview {
  path: string
  label: string
  type: 'string' | 'number' | 'boolean' | 'null' | 'object' | 'array'
  sample: string
}

export interface ApiPreviewResult {
  ok: boolean
  message: string
  status: number | null
  latencyMs: number | null
  fields: ApiFieldPreview[]
}

export interface ApiRequestInput {
  deviceId?: string
  url?: string
  authType?: ApiAuthType
  authHeader?: string | null
  username?: string | null
  password?: string | null
}

export type DemoVariant = 'entrada' | 'jardim' | 'sala' | 'sensor' | 'light' | 'climate' | 'network'

export type CameraEventType =
  'motion' | 'person' | 'vehicle' | 'sound' | 'tamper' | 'alarm' | 'event'

export type CameraEventSource = 'dahua' | 'onvif' | 'video'

export interface CameraEventPayload {
  deviceId: string
  type: CameraEventType
  active: boolean
  source: CameraEventSource
  at: string
}

export type EventsState = 'idle' | 'connecting' | 'subscribed' | 'unsupported' | 'error' | 'video'

export type EventSoundKind = 'off' | 'soft' | 'alert'

export interface CategoryAlertSettings {
  notify: boolean
  sound: EventSoundKind
}

export type CategoryAlerts = Record<DeviceCategory, CategoryAlertSettings>

export type WindowRole = 'dock' | 'device' | 'settings'

export type ThemeName = 'midnight' | 'graphite'

export type CameraWindowSize = 'large' | 'small'

export type TrafficLightPosition = 'left' | 'right'

export interface DeviceMetadata {
  demoVariant?: DemoVariant
  location?: string
  resolution?: string
  manufacturer?: string
  model?: string
  firmware?: string
  serial?: string
  capabilities?: string[]
  forceH264?: boolean
  transcodeAudio?: boolean
  motionAlerts?: boolean
  tuya?: TuyaDeviceMetadata
  roku?: RokuMetadata
  smartTv?: SmartTvMetadata
  starlink?: StarlinkMetadata
  api?: ApiIntegrationMetadata
  [key: string]: unknown
}

export interface DeviceTelemetry {
  values: Record<string, number | string | boolean>
  updatedAt: string
}

export interface DeviceStatus {
  online: boolean | null
  latencyMs: number | null
  lastSeenAt: string | null
  error: string | null
  streamState: 'idle' | 'connecting' | 'live' | 'error'
  eventsState: EventsState
  eventsSource: CameraEventSource | null
  eventsError: string | null
}

export interface Device {
  id: string
  name: string
  category: DeviceCategory
  sourceType: SourceType
  streamUrl: string | null
  snapshotUrl: string | null
  host: string | null
  port: number | null
  username: string | null
  hasPassword: boolean
  onvifXaddr: string | null
  profileToken: string | null
  isDemo: boolean
  metadata: DeviceMetadata
  createdAt: string
  updatedAt: string
  status: DeviceStatus
  telemetry: DeviceTelemetry | null
}

export interface DeviceInput {
  name: string
  category: DeviceCategory
  sourceType: SourceType
  streamUrl?: string | null
  snapshotUrl?: string | null
  host?: string | null
  port?: number | null
  username?: string | null
  password?: string | null
  clearPassword?: boolean
  onvifXaddr?: string | null
  profileToken?: string | null
  metadata?: DeviceMetadata
}

export interface DeviceUpdate extends DeviceInput {
  id: string
}

export type DeviceCommand =
  | { type: 'set-power'; value: boolean }
  | { type: 'set-dp'; dp: number; code?: string; value: boolean | number | string }
  | { type: 'roku-key'; key: RokuKey }
  | { type: 'roku-launch'; appId: string }

export interface SettingsTarget {
  tab?: 'devices' | 'integrations' | 'discovery' | 'preferences' | 'about'
  category?: DeviceCategory
  deviceId?: string
  update?: boolean
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'ready'
  | 'error'
  | 'unsupported'

export interface UpdateStatus {
  phase: UpdatePhase
  currentVersion: string
  latestVersion: string | null
  releaseName: string | null
  releaseNotes: string | null
  releaseUrl: string | null
  publishedAt: string | null
  assetName: string | null
  assetSize: number | null
  downloadProgress: number | null
  error: string | null
  checkedAt: string | null
}

export interface AppSettings {
  launchAtLogin: boolean
  restoreOpenWindows: boolean
  alwaysOnTop: boolean
  showCategoryLabels: boolean
  theme: ThemeName
  dockOpacity: number
  cameraWindowSize: CameraWindowSize
  globalShortcut: string
  monitorIntervalSec: number
  categoryAlerts: CategoryAlerts
  eventSoundVolume: number
}

export interface WindowLayout {
  deviceId: string
  x: number | null
  y: number | null
  width: number | null
  height: number | null
  pinned: boolean
  open: boolean
  updatedAt: string
}

export interface WindowLayoutUpdate {
  x?: number | null
  y?: number | null
  width?: number | null
  height?: number | null
  pinned?: boolean
  open?: boolean
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type VideoEngineState = 'missing' | 'idle' | 'starting' | 'ready' | 'error'

export interface VideoEngineStatus {
  state: VideoEngineState
  path: string | null
  version: string | null
  apiPort: number | null
  message: string | null
  downloading: boolean
  downloadProgress: number | null
}

export interface StreamSourceDemo {
  mode: 'demo'
  variant: DemoVariant
  title: string
  resolution: string
}

export interface StreamSourceWebRtc {
  mode: 'webrtc'
  streamName: string
  title: string
}

export interface StreamSourceMjpeg {
  mode: 'mjpeg'
  url: string
  title: string
}

export interface StreamSourceUnsupported {
  mode: 'unsupported'
  reason: string
  code: 'engine-missing' | 'no-source' | 'not-supported' | 'unknown'
  installable: boolean
}

export type StreamSource =
  StreamSourceDemo | StreamSourceWebRtc | StreamSourceMjpeg | StreamSourceUnsupported

export interface StreamSession {
  deviceId: string
  source: StreamSource
  engine: VideoEngineStatus
}

export interface OnvifDiscoveryResult {
  id: string
  name: string
  xaddr: string
  host: string
  manufacturer: string | null
  model: string | null
  scopes: string[]
}

export interface OnvifProfile {
  token: string
  name: string
  width: number | null
  height: number | null
  encoding: string | null
  fps: number | null
  bitrate: number | null
}

export interface OnvifDeviceInfo {
  manufacturer: string | null
  model: string | null
  firmware: string | null
  serial: string | null
}

export interface OnvifProfilesResult {
  device: OnvifDeviceInfo
  profiles: OnvifProfile[]
  selectedProfileToken: string | null
  streamUrl: string | null
  snapshotUrl: string | null
}

export interface OnvifCredentials {
  username?: string
  password?: string
}

export interface DiscoveryState {
  scanning: boolean
  startedAt: string | null
  results: OnvifDiscoveryResult[]
  error: string | null
}

export interface ShortcutState {
  accelerator: string
  registered: boolean
  error: string | null
}

export interface AppPaths {
  data: string
  logs: string
  engine: string
}

export interface Bootstrap {
  role: WindowRole
  deviceId: string | null
  device: Device | null
  devices: Device[]
  settings: AppSettings
  engine: VideoEngineStatus
  shortcut: ShortcutState
  update: UpdateStatus
  version: string
  locale: string
  platform: string
  arch: string
  paths: AppPaths
  openDeviceIds: string[]
  firstRun: boolean
  pinned: boolean
  settingsTarget: SettingsTarget | null
}

export interface TestConnectionResult {
  ok: boolean
  latencyMs: number | null
  message: string
}
