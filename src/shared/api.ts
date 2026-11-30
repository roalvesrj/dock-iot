import type {
  ApiPreviewResult,
  ApiRequestInput,
  AppSettings,
  Bootstrap,
  CameraEventPayload,
  Device,
  DeviceCategory,
  DeviceCommand,
  DeviceInput,
  DeviceStatus,
  DeviceTelemetry,
  DeviceUpdate,
  DiscoveryState,
  OnvifCredentials,
  OnvifProfilesResult,
  RokuApp,
  RokuDeviceInfo,
  RokuDiscoveryResult,
  RokuProbeResult,
  SettingsTarget,
  ShortcutState,
  SmartTvDiscoveryResult,
  StarlinkDiscoveryResult,
  StreamSession,
  TestConnectionResult,
  TuyaCloudStatus,
  TuyaLanDevice,
  TuyaSyncResult,
  UpdateStatus,
  VideoEngineStatus
} from './types'

export interface DeviceChangedPayload {
  devices: Device[]
}

export interface DeviceStatusPayload {
  deviceId: string
  status: DeviceStatus
}

export interface DeviceTelemetryPayload {
  deviceId: string
  telemetry: DeviceTelemetry
}

export interface OpenWindowsPayload {
  deviceIds: string[]
  settings: boolean
}

export interface FullscreenPayload {
  fullscreen: boolean
}

export interface MaximizedPayload {
  maximized: boolean
}

export interface NavigatePayload {
  tab: 'devices' | 'integrations' | 'discovery' | 'preferences' | 'about'
  category?: DeviceCategory
  deviceId?: string
  update?: boolean
}

export type Unsubscribe = () => void

export interface DockiotApi {
  bootstrap: () => Promise<Bootstrap>
  devices: {
    list: () => Promise<Device[]>
    create: (input: DeviceInput) => Promise<Device>
    update: (input: DeviceUpdate) => Promise<Device>
    duplicate: (id: string) => Promise<Device>
    remove: (id: string) => Promise<void>
    open: (id: string) => Promise<void>
    close: (id: string) => Promise<void>
    openCategory: (category: DeviceCategory) => Promise<void>
    closeCategory: (category: DeviceCategory) => Promise<void>
    setStreamState: (id: string, state: DeviceStatus['streamState']) => Promise<void>
    command: (id: string, command: DeviceCommand) => Promise<Device>
    test: (id: string) => Promise<TestConnectionResult>
    testInput: (
      input: Pick<DeviceInput, 'host' | 'port' | 'streamUrl'>
    ) => Promise<TestConnectionResult>
    snapshot: (id: string) => Promise<string | null>
    removeDemos: () => Promise<number>
    restoreDemos: () => Promise<number>
    onChanged: (listener: (payload: DeviceChangedPayload) => void) => Unsubscribe
    onStatus: (listener: (payload: DeviceStatusPayload) => void) => Unsubscribe
    onTelemetry: (listener: (payload: DeviceTelemetryPayload) => void) => Unsubscribe
    onEvent: (listener: (payload: CameraEventPayload) => void) => Unsubscribe
  }
  events: {
    reportVideoMotion: (deviceId: string, active: boolean) => Promise<void>
    test: () => Promise<boolean>
  }
  tuya: {
    status: () => Promise<TuyaCloudStatus>
    startLogin: (userCode: string) => Promise<TuyaCloudStatus>
    pollLogin: () => Promise<TuyaCloudStatus>
    sync: () => Promise<TuyaSyncResult>
    logout: () => Promise<TuyaCloudStatus>
    discoverLan: () => Promise<TuyaLanDevice[]>
    onStatus: (listener: (status: TuyaCloudStatus) => void) => Unsubscribe
  }
  discovery: {
    start: () => Promise<DiscoveryState>
    stop: () => Promise<DiscoveryState>
    state: () => Promise<DiscoveryState>
    profiles: (input: {
      xaddr: string
      credentials: OnvifCredentials
      profileToken?: string
    }) => Promise<OnvifProfilesResult>
    onChanged: (listener: (state: DiscoveryState) => void) => Unsubscribe
  }
  roku: {
    info: (deviceId: string) => Promise<RokuDeviceInfo>
    apps: (deviceId: string) => Promise<RokuApp[]>
    probe: (input: { host: string; port?: number | null }) => Promise<RokuProbeResult>
    discover: () => Promise<RokuDiscoveryResult[]>
  }
  smartTv: {
    discover: () => Promise<SmartTvDiscoveryResult[]>
  }
  starlink: {
    discover: () => Promise<StarlinkDiscoveryResult | null>
    openDiagnostics: (deviceId: string) => Promise<void>
  }
  api: {
    preview: (input: ApiRequestInput) => Promise<ApiPreviewResult>
    test: (input: ApiRequestInput) => Promise<ApiPreviewResult>
  }
  streams: {
    start: (deviceId: string) => Promise<StreamSession>
    stop: (deviceId: string) => Promise<void>
    offer: (deviceId: string, sdp: string) => Promise<string>
  }
  windows: {
    minimize: () => Promise<void>
    close: () => Promise<void>
    toggleFullscreen: () => Promise<boolean>
    toggleMaximize: () => Promise<boolean>
    setPinned: (pinned: boolean, aspect?: number) => Promise<void>
    onFullscreen: (listener: (payload: FullscreenPayload) => void) => Unsubscribe
    onMaximized: (listener: (payload: MaximizedPayload) => void) => Unsubscribe
    onOpenWindows: (listener: (payload: OpenWindowsPayload) => void) => Unsubscribe
  }
  settings: {
    get: () => Promise<AppSettings>
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>
    open: (target?: SettingsTarget) => Promise<void>
    close: () => Promise<void>
    navigate: (payload: NavigatePayload) => Promise<void>
    onNavigate: (listener: (payload: NavigatePayload) => void) => Unsubscribe
    onChanged: (listener: (settings: AppSettings) => void) => Unsubscribe
  }
  updates: {
    status: () => Promise<UpdateStatus>
    check: () => Promise<UpdateStatus>
    install: () => Promise<UpdateStatus>
    open: () => Promise<void>
    onStatus: (listener: (status: UpdateStatus) => void) => Unsubscribe
  }
  engine: {
    status: () => Promise<VideoEngineStatus>
    install: () => Promise<VideoEngineStatus>
    chooseBinary: () => Promise<VideoEngineStatus>
    restart: () => Promise<VideoEngineStatus>
    openLogs: () => Promise<void>
    onStatus: (listener: (status: VideoEngineStatus) => void) => Unsubscribe
  }
  dock: {
    hide: () => Promise<void>
    toggle: () => Promise<void>
    resize: (size: { width: number; height: number }) => Promise<void>
  }
  app: {
    quit: () => Promise<void>
    openExternal: (url: string) => Promise<void>
    openPath: (kind: 'data' | 'logs' | 'engine') => Promise<void>
    saveSnapshot: (dataUrl: string, suggestedName: string) => Promise<boolean>
    shortcutState: () => Promise<ShortcutState>
    onShortcut: (listener: (state: ShortcutState) => void) => Unsubscribe
  }
}
