import { contextBridge, ipcRenderer } from 'electron'
import type { DockiotApi, Unsubscribe } from '@shared/api'
import type {
  ApiPreviewResult,
  AppSettings,
  Device,
  DeviceCategory,
  DeviceCommand,
  DeviceInput,
  DeviceStatus,
  DeviceUpdate,
  DiscoveryState,
  OnvifCredentials,
  OnvifProfilesResult,
  RokuApp,
  RokuDeviceInfo,
  RokuDiscoveryResult,
  RokuProbeResult,
  ShortcutState,
  SmartTvDiscoveryResult,
  StarlinkDiscoveryResult,
  StreamSession,
  TuyaCloudStatus,
  TuyaLanDevice,
  TuyaSyncResult,
  VideoEngineStatus
} from '@shared/types'

function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return ipcRenderer.invoke(channel, payload) as Promise<T>
}

function subscribe<T>(channel: string, listener: (payload: T) => void): Unsubscribe {
  const handler = (_event: Electron.IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: DockiotApi = {
  bootstrap: () => invoke('app:bootstrap'),
  devices: {
    list: () => invoke<Device[]>('devices:list'),
    create: (input: DeviceInput) => invoke<Device>('devices:create', input),
    update: (input: DeviceUpdate) => invoke<Device>('devices:update', input),
    remove: (id: string) => invoke<void>('devices:remove', { id }),
    open: (id: string) => invoke<void>('devices:open', { id }),
    close: (id: string) => invoke<void>('devices:close', { id }),
    openCategory: (category: DeviceCategory) => invoke<void>('devices:open-category', { category }),
    closeCategory: (category: DeviceCategory) =>
      invoke<void>('devices:close-category', { category }),
    setStreamState: (id: string, state: DeviceStatus['streamState']) =>
      invoke<void>('devices:stream-state', { id, state }),
    command: (id: string, command: DeviceCommand) =>
      invoke<Device>('devices:command', { id, command }),
    test: (id: string) => invoke('devices:test', { id }),
    testInput: (input) => invoke('devices:test-input', input),
    snapshot: (id: string) => invoke<string | null>('devices:snapshot', { id }),
    removeDemos: () => invoke<number>('devices:remove-demos'),
    restoreDemos: () => invoke<number>('devices:restore-demos'),
    onChanged: (listener) => subscribe('devices:changed', listener),
    onStatus: (listener) => subscribe('device:status', listener),
    onTelemetry: (listener) => subscribe('device:telemetry', listener),
    onEvent: (listener) => subscribe('device:event', listener)
  },
  events: {
    reportVideoMotion: (deviceId: string, active: boolean) =>
      invoke<void>('events:video-motion', { deviceId, active }),
    test: () => invoke<boolean>('events:test')
  },
  tuya: {
    status: () => invoke<TuyaCloudStatus>('tuya:status'),
    startLogin: (userCode: string) => invoke<TuyaCloudStatus>('tuya:start-login', { userCode }),
    pollLogin: () => invoke<TuyaCloudStatus>('tuya:poll-login'),
    sync: () => invoke<TuyaSyncResult>('tuya:sync'),
    logout: () => invoke<TuyaCloudStatus>('tuya:logout'),
    discoverLan: () => invoke<TuyaLanDevice[]>('tuya:discover-lan'),
    onStatus: (listener) => subscribe<TuyaCloudStatus>('tuya:status', listener)
  },
  discovery: {
    start: () => invoke<DiscoveryState>('discovery:start'),
    stop: () => invoke<DiscoveryState>('discovery:stop'),
    state: () => invoke<DiscoveryState>('discovery:state'),
    profiles: (input: { xaddr: string; credentials: OnvifCredentials }) =>
      invoke<OnvifProfilesResult>('discovery:profiles', input),
    onChanged: (listener) => subscribe('discovery:state', listener)
  },
  roku: {
    info: (deviceId: string) => invoke<RokuDeviceInfo>('roku:info', { id: deviceId }),
    apps: (deviceId: string) => invoke<RokuApp[]>('roku:apps', { id: deviceId }),
    probe: (input) => invoke<RokuProbeResult>('roku:probe', input),
    discover: () => invoke<RokuDiscoveryResult[]>('roku:discover')
  },
  smartTv: {
    discover: () => invoke<SmartTvDiscoveryResult[]>('smarttv:discover')
  },
  starlink: {
    discover: () => invoke<StarlinkDiscoveryResult | null>('starlink:discover'),
    openDiagnostics: (deviceId: string) =>
      invoke<void>('starlink:open-diagnostics', { id: deviceId })
  },
  api: {
    preview: (input) => invoke<ApiPreviewResult>('api:preview', input),
    test: (input) => invoke<ApiPreviewResult>('api:test', input)
  },
  integrations: {
    tuyaStatus: (deviceId: string) =>
      invoke<TuyaCloudStatus>('integrations:tuya-status', { id: deviceId }),
    syncTuya: (deviceId: string) =>
      invoke<TuyaSyncResult>('integrations:tuya-sync', { id: deviceId })
  },
  streams: {
    start: (deviceId: string) => invoke<StreamSession>('streams:start', { id: deviceId }),
    stop: (deviceId: string) => invoke<void>('streams:stop', { id: deviceId }),
    offer: (deviceId: string, sdp: string) => invoke<string>('streams:offer', { deviceId, sdp }),
    snapshot: (deviceId: string) => invoke<string | null>('devices:snapshot', { id: deviceId })
  },
  windows: {
    minimize: () => invoke<void>('windows:minimize'),
    close: () => invoke<void>('windows:close'),
    toggleFullscreen: () => invoke<boolean>('windows:fullscreen'),
    toggleMaximize: () => invoke<boolean>('windows:maximize'),
    setPinned: (pinned: boolean, aspect?: number) =>
      invoke<void>('windows:pinned', { pinned, aspect }),
    fitContent: (height: number, pinned: boolean) =>
      invoke<void>('windows:fit-content', { height, pinned }),
    onFullscreen: (listener) => subscribe('window:fullscreen', listener),
    onMaximized: (listener) => subscribe('window:maximized', listener),
    onOpenWindows: (listener) => subscribe('windows:open', listener)
  },
  settings: {
    get: () => invoke<AppSettings>('settings:get'),
    update: (patch) => invoke<AppSettings>('settings:update', patch),
    open: (target) => invoke<void>('settings:open', target ?? {}),
    close: () => invoke<void>('settings:close'),
    navigate: (payload) => invoke<void>('settings:navigate', payload),
    onNavigate: (listener) => subscribe('settings:navigate', listener),
    onChanged: (listener) => subscribe('settings:changed', listener)
  },
  engine: {
    status: () => invoke<VideoEngineStatus>('engine:status'),
    install: () => invoke<VideoEngineStatus>('engine:install'),
    chooseBinary: () => invoke<VideoEngineStatus>('engine:choose-binary'),
    restart: () => invoke<VideoEngineStatus>('engine:restart'),
    openLogs: () => invoke<void>('engine:open-logs'),
    onStatus: (listener) => subscribe('engine:status', listener)
  },
  dock: {
    hide: () => invoke<void>('dock:hide'),
    toggle: () => invoke<void>('dock:toggle'),
    resize: (size) => invoke<void>('dock:resize', size)
  },
  app: {
    quit: () => invoke<void>('app:quit'),
    openExternal: (url: string) => invoke<void>('app:open-external', url),
    openPath: (kind) => invoke<void>('app:open-path', kind),
    saveSnapshot: (dataUrl: string, suggestedName: string) =>
      invoke<boolean>('app:save-snapshot', { dataUrl, suggestedName }),
    shortcutState: () => invoke<ShortcutState>('app:shortcut-state'),
    onShortcut: (listener) => subscribe('app:shortcut', listener)
  }
}

contextBridge.exposeInMainWorld('dockiot', api)
