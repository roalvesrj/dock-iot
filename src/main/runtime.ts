import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, dialog, globalShortcut, Notification, shell, type BrowserWindow } from 'electron'
import type {
  ApiPreviewResult,
  ApiRequestInput,
  AppPaths,
  AppSettings,
  Bootstrap,
  CameraEventPayload,
  CategoryAlerts,
  Device,
  DeviceCategory,
  DeviceCommand,
  DeviceInput,
  DeviceStatus,
  DiscoveryState,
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
  TuyaLanDevice,
  VideoEngineStatus,
  WindowRole
} from '@shared/types'
import {
  API_AUTH_TYPE,
  CATEGORY_ORDER,
  DEFAULT_SETTINGS,
  DEMO_VARIANT,
  DEVICE_CATEGORY,
  IPC_CHANNEL,
  ROKU_ECP_PORT,
  SMART_TV_PORTS,
  SOURCE_TYPE,
  STREAM_MODE,
  STREAM_STATE,
  STREAM_UNSUPPORTED_CODE,
  VIDEO_ENGINE_STATE,
  WINDOW_ROLE
} from '@shared/constants'
import { SMART_TV_PROVIDERS } from '@shared/types'
import { parseStreamUrl, preserveRedactedUrl, redactStreamUrl } from '@shared/url'
import { closeDatabase, openDatabase } from './db/database'
import { DevicesRepository, type StoredDevice } from './db/devices'
import { SettingsRepository } from './db/settings'
import { WindowLayoutsRepository } from './db/windowLayouts'
import { DEMO_DEVICES } from './demo'
import { CameraEventService } from './services/cameraEvents'
import { DeviceMonitor, testEndpoint } from './services/deviceMonitor'
import { Go2rtcService } from './services/go2rtc'
import { TuyaCloudService } from './services/tuyaCloud'
import { TuyaLocalService } from './services/tuyaLocal'
import { findLanDevice, isPrivateHost } from './services/tuyaNet'
import {
  ApiIntegrationService,
  parseApiMetadata,
  resolveRequestConfig
} from './services/apiIntegration'
import { applyAutostart } from './services/autostart'
import { decryptSecret, encryptSecret } from './services/secrets'
import { createDiagnosticsLogger } from './services/logger'
import { OnvifDiscovery } from './services/onvif/discovery'
import { resolveOnvifProfiles } from './services/onvif/client'
import { RokuService } from './services/roku'
import { SmartTvDiscoveryService } from './services/smartTvDiscovery'
import { StarlinkService, STARLINK_GRPC_PORT } from './services/starlink'
import { WindowManager } from './windows'

interface RuntimeOptions {
  userDataPath: string
  version: string
  preloadPath: string
  iconPath: string
}

function soundKind(value: unknown): 'off' | 'soft' | 'alert' | null {
  return value === 'off' || value === 'soft' || value === 'alert' ? value : null
}

function clampCategoryAlerts(base: AppSettings): CategoryAlerts {
  const legacy = (base as unknown as { eventSound?: unknown }).eventSound
  const fallback = soundKind(legacy) ?? 'soft'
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

function clampSettings(base: AppSettings): AppSettings {
  return {
    launchAtLogin: Boolean(base.launchAtLogin),
    restoreOpenWindows: Boolean(base.restoreOpenWindows),
    alwaysOnTop: Boolean(base.alwaysOnTop),
    showCategoryLabels: Boolean(base.showCategoryLabels),
    theme: base.theme === 'graphite' ? 'graphite' : 'midnight',
    dockOpacity: Math.min(
      1,
      Math.max(0.75, Number(base.dockOpacity) || DEFAULT_SETTINGS.dockOpacity)
    ),
    cameraWindowSize: base.cameraWindowSize === 'small' ? 'small' : 'large',
    globalShortcut: base.globalShortcut?.trim() || DEFAULT_SETTINGS.globalShortcut,
    monitorIntervalSec: Math.min(120, Math.max(5, Math.round(base.monitorIntervalSec) || 15)),
    categoryAlerts: clampCategoryAlerts(base),
    eventSoundVolume: Math.min(1, Math.max(0, Number(base.eventSoundVolume) || 0.65))
  }
}

function endpointForInput(input: Pick<DeviceInput, 'host' | 'port' | 'streamUrl'>): {
  host: string
  port: number
} | null {
  const parsed = parseStreamUrl(input.streamUrl)
  const host = input.host?.trim() || parsed?.host
  if (!host) return null
  const protocol = parsed?.protocol
  const fallbackPort =
    protocol === 'rtsp' || protocol === 'rtsps' || protocol === 'rtspx' ? 554 : 80
  return {
    host,
    port: input.port ?? parsed?.port ?? fallbackPort
  }
}

export class DockiotRuntime {
  private readonly devicesRepo: DevicesRepository
  private readonly settingsRepo: SettingsRepository
  private readonly layoutsRepo: WindowLayoutsRepository
  private readonly logger: ReturnType<typeof createDiagnosticsLogger>
  private settings: AppSettings
  private readonly lastNotificationAt = new Map<string, number>()
  private readonly scanControllers = new Set<AbortController>()
  private shortcutState: ShortcutState = {
    accelerator: DEFAULT_SETTINGS.globalShortcut,
    registered: false,
    error: null
  }

  readonly monitor: DeviceMonitor
  readonly engine: Go2rtcService
  readonly discovery: OnvifDiscovery
  readonly events: CameraEventService
  readonly tuya: TuyaCloudService
  readonly tuyaLocal: TuyaLocalService
  readonly roku: RokuService
  readonly smartTv: SmartTvDiscoveryService
  readonly starlink: StarlinkService
  readonly apiIntegration: ApiIntegrationService
  readonly windows: WindowManager

  constructor(private readonly options: RuntimeOptions) {
    const db = openDatabase(options.userDataPath)
    this.devicesRepo = new DevicesRepository(db)
    this.settingsRepo = new SettingsRepository(db)
    this.layoutsRepo = new WindowLayoutsRepository(db)
    this.logger = createDiagnosticsLogger(options.userDataPath)
    this.settings = this.loadSettings()

    this.seedDemosIfNeeded()

    this.monitor = new DeviceMonitor(
      this.devicesRepo,
      {
        onStatus: (deviceId, status) =>
          this.windows?.broadcastForDevice(deviceId, IPC_CHANNEL.DEVICE_STATUS, {
            deviceId,
            status
          }),
        onTelemetry: (deviceId, telemetry) =>
          this.windows?.broadcastForDevice(deviceId, IPC_CHANNEL.DEVICE_TELEMETRY, {
            deviceId,
            telemetry
          })
      },
      () => this.settings.monitorIntervalSec
    )

    this.engine = new Go2rtcService(options.userDataPath, this.settingsRepo, {
      onStatus: (status) =>
        this.windows?.broadcastToRoles(IPC_CHANNEL.ENGINE_STATUS, status, [
          WINDOW_ROLE.DEVICE,
          WINDOW_ROLE.SETTINGS
        ])
    })

    this.discovery = new OnvifDiscovery({
      onState: (state) =>
        this.windows?.broadcastToRoles(IPC_CHANNEL.DISCOVERY_STATE, state, [WINDOW_ROLE.SETTINGS])
    })

    this.events = new CameraEventService({
      devices: this.devicesRepo,
      onEvent: (payload) => {
        this.windows?.broadcastForDevice(payload.deviceId, IPC_CHANNEL.DEVICE_EVENT, payload)
        this.notifyDeviceEvent(payload)
      },
      onState: (deviceId, state, source, error) => {
        this.monitor.setEventsState(deviceId, state, source, error)
      },
      onLog: (message) => console.info('[DockIoT]', message)
    })

    this.tuya = new TuyaCloudService({
      devices: this.devicesRepo,
      settings: this.settingsRepo,
      onStatus: (status) =>
        this.windows?.broadcastToRoles(IPC_CHANNEL.TUYA_STATUS, status, [WINDOW_ROLE.SETTINGS]),
      onDevicesChanged: () => {
        this.broadcastDevices()
        this.tuyaLocal?.sync()
      },
      removeDevice: (id) => this.removeDevice(id),
      getLocalOnline: () =>
        this.devicesRepo
          .list()
          .filter(
            (device) =>
              device.sourceType === SOURCE_TYPE.TUYA &&
              this.monitor.getStatus(device.id).online === true
          ).length,
      discoverHosts: () => this.tuyaLocal.discoverHosts(),
      findDevice: (id, key) => findLanDevice(id, key)
    })

    this.tuyaLocal = new TuyaLocalService({
      devices: this.devicesRepo,
      onTelemetry: (deviceId, telemetry) => {
        this.windows?.broadcastForDevice(deviceId, IPC_CHANNEL.DEVICE_TELEMETRY, {
          deviceId,
          telemetry
        })
      },
      onStatus: (deviceId, online, error) => this.monitor.setLocalStatus(deviceId, online, error)
    })

    this.roku = new RokuService({
      devices: this.devicesRepo,
      onStatus: (deviceId, online, error, latencyMs) =>
        this.monitor.setLocalStatus(deviceId, online, error, latencyMs),
      onTelemetry: (deviceId, telemetry) => this.monitor.setTelemetry(deviceId, telemetry),
      onLog: (level, message) => this.logger[level](message),
      appVersion: this.options.version
    })

    this.smartTv = new SmartTvDiscoveryService(this.roku, (level, message) =>
      this.logger[level](message)
    )

    this.starlink = new StarlinkService({
      devices: this.devicesRepo,
      onStatus: (deviceId, online, error, latencyMs) =>
        this.monitor.setLocalStatus(deviceId, online, error, latencyMs),
      onTelemetry: (deviceId, telemetry) => this.monitor.setTelemetry(deviceId, telemetry),
      onLog: (level, message) => this.logger[level](message)
    })

    this.apiIntegration = new ApiIntegrationService({
      devices: this.devicesRepo,
      onStatus: (deviceId, online, error, latencyMs) =>
        this.monitor.setLocalStatus(deviceId, online, error, latencyMs),
      onTelemetry: (deviceId, telemetry) => this.monitor.setTelemetry(deviceId, telemetry),
      onLog: (level, message) => this.logger[level](message),
      appVersion: this.options.version
    })

    this.windows = new WindowManager({
      preloadPath: options.preloadPath,
      iconPath: options.iconPath,
      settingsRepo: this.settingsRepo,
      layouts: this.layoutsRepo,
      listDevices: () => this.devicesRepo.list(),
      getSettings: () => this.settings,
      onDeviceClosed: (deviceId) => {
        this.monitor.setStreamState(deviceId, STREAM_STATE.IDLE)
        // Sem isso o go2rtc mantém o produtor RTSP aberto depois de fechar a
        // janela; câmeras com limite de conexões passam a recusar novas sessões.
        const device = this.devicesRepo.get(deviceId)
        if (device?.category === DEVICE_CATEGORY.CAMERA) {
          this.logger.info(`[stream] janela fechada; removendo stream ${deviceId}`)
        }
        void this.engine.removeStream(deviceId)
      }
    })
  }

  init(): void {
    this.windows.createDock()
    this.windows.applyAlwaysOnTop(this.settings.alwaysOnTop)
    applyAutostart(this.settings.launchAtLogin)
    this.registerShortcut(this.settings.globalShortcut)
    this.monitor.start()
    this.events.start()
    this.tuyaLocal.start()
    this.roku.start()
    this.starlink.start()
    this.apiIntegration.start()

    if (this.settings.restoreOpenWindows) this.restoreOpenWindows()
  }

  private loadSettings(): AppSettings {
    const stored = this.settingsRepo.getJson<Partial<AppSettings>>('app.settings')
    const merged = { ...DEFAULT_SETTINGS, ...(stored ?? {}) } as AppSettings & {
      eventSound?: unknown
      categoryAlerts?: unknown
    }

    // Configurações antigas tinham apenas eventSound global. Remove o default
    // para que clampCategoryAlerts use esse valor como fallback por categoria.
    if (!stored || !('categoryAlerts' in stored)) {
      delete (merged as unknown as Record<string, unknown>).categoryAlerts
    }

    return clampSettings(merged)
  }

  private seedDemosIfNeeded(): void {
    if (this.settingsRepo.get('demo.seeded') === '1') return
    if (this.devicesRepo.count() === 0) {
      for (const demo of DEMO_DEVICES) {
        this.devicesRepo.create(demo.input, null, true, demo.id)
      }
    }
    this.settingsRepo.set('demo.seeded', '1')
  }

  private restoreOpenWindows(): void {
    const openLayouts = this.layoutsRepo.listOpen()
    for (const layout of openLayouts) {
      if (this.devicesRepo.get(layout.deviceId)) {
        try {
          this.windows.openDevice(layout.deviceId)
        } catch {
          break
        }
      }
    }
  }

  private toPublicDevice(stored: StoredDevice): Device {
    return {
      id: stored.id,
      name: stored.name,
      category: stored.category,
      sourceType: stored.sourceType,
      streamUrl: redactStreamUrl(stored.streamUrl),
      snapshotUrl: redactStreamUrl(stored.snapshotUrl),
      host: stored.host,
      port: stored.port,
      username: stored.username,
      hasPassword: Boolean(stored.passwordEnc),
      onvifXaddr: stored.onvifXaddr,
      profileToken: stored.profileToken,
      isDemo: stored.isDemo,
      metadata: stored.metadata,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
      status: this.monitor.getStatus(stored.id),
      telemetry: this.monitor.getTelemetry(stored.id)
    }
  }

  listDevices(): Device[] {
    return this.devicesRepo.list().map((device) => this.toPublicDevice(device))
  }

  getDevice(id: string): Device | null {
    const stored = this.devicesRepo.get(id)
    return stored ? this.toPublicDevice(stored) : null
  }

  private notifyDeviceEvent(payload: CameraEventPayload): void {
    if (!payload.active || !Notification.isSupported()) return

    const device = this.devicesRepo.get(payload.deviceId)
    if (!device || device.metadata.motionAlerts === false) return

    const alert = this.settings.categoryAlerts[device.category]
    if (!alert?.notify) return

    const now = Date.now()
    if (now - (this.lastNotificationAt.get(device.id) ?? 0) < 2500) return
    this.lastNotificationAt.set(device.id, now)

    const label =
      payload.type === 'person'
        ? 'Pessoa detectada'
        : payload.type === 'vehicle'
          ? 'Veículo detectado'
          : payload.type === 'sound'
            ? 'Som detectado'
            : payload.type === 'tamper'
              ? 'Possível sabotagem'
              : payload.type === 'alarm'
                ? 'Alarme acionado'
                : payload.type === 'motion'
                  ? 'Movimento detectado'
                  : 'Evento detectado'
    const location =
      typeof device.metadata.location === 'string' ? device.metadata.location.trim() : ''

    try {
      const notification = new Notification({
        title: device.name,
        body: [location, label].filter(Boolean).join(' · '),
        icon: this.options.iconPath,
        silent: true
      })
      notification.on('click', () => {
        try {
          this.windows.openDevice(device.id)
        } catch {
          // limite de janelas ou dispositivo removido
        }
      })
      notification.show()
    } catch {
      // ambiente sem suporte a notificações nativas
    }
  }

  getSettings(): AppSettings {
    return { ...this.settings }
  }

  getShortcutState(): ShortcutState {
    return { ...this.shortcutState }
  }

  getEngineStatus(): VideoEngineStatus {
    return this.engine.getStatus()
  }

  getDiscoveryState(): DiscoveryState {
    return this.discovery.getState()
  }

  getPaths(): AppPaths {
    return {
      data: this.options.userDataPath,
      logs: join(this.options.userDataPath, 'logs'),
      engine: this.engine.getStatus().path ?? join(this.options.userDataPath, 'bin')
    }
  }

  bootstrapFor(webContentsId: number): Bootstrap {
    const roleInfo = this.windows.getRole(webContentsId)
    if (!roleInfo) throw new Error('Origem de janela não reconhecida')

    const role: WindowRole = roleInfo.role
    const device = roleInfo.deviceId ? this.getDevice(roleInfo.deviceId) : null
    // Janela de dispositivo recebe só o próprio device; evita expor hosts e
    // snapshots dos demais dispositivos para um renderer de câmera.
    const devices = role === 'device' ? (device ? [device] : []) : this.listDevices()

    return {
      role,
      deviceId: roleInfo.deviceId,
      device,
      devices,
      settings: this.getSettings(),
      engine: this.engine.getStatus(),
      shortcut: this.getShortcutState(),
      version: this.options.version,
      platform: process.platform,
      arch: process.arch,
      paths: this.getPaths(),
      openDeviceIds: this.windows.getOpenDeviceIds(),
      firstRun:
        this.devicesRepo.count() > 0 && this.devicesRepo.count() === this.devicesRepo.countDemos(),
      pinned: roleInfo.deviceId
        ? (this.layoutsRepo.get(roleInfo.deviceId)?.pinned ?? false)
        : false,
      settingsTarget: this.windows.getSettingsTarget()
    }
  }

  private broadcastDevices(): void {
    // Cada janela de dispositivo recebe apenas o próprio dispositivo.
    for (const webContentsId of this.windows.listAllWebContentsIds()) {
      const roleInfo = this.windows.getRole(webContentsId)
      if (!roleInfo) continue
      const devices =
        roleInfo.role === 'device'
          ? roleInfo.deviceId
            ? [this.getDevice(roleInfo.deviceId)].filter((item): item is Device => Boolean(item))
            : []
          : this.listDevices()
      this.windows.sendTo(webContentsId, IPC_CHANNEL.DEVICES_CHANGED, { devices })
    }
  }

  private broadcastShortcut(): void {
    this.windows.broadcastToRoles(IPC_CHANNEL.APP_SHORTCUT, this.getShortcutState(), [
      WINDOW_ROLE.DOCK,
      WINDOW_ROLE.SETTINGS
    ])
  }

  private normalizeInput(input: DeviceInput): {
    normalized: DeviceInput
    password: string | null | undefined
  } {
    const name = input.name.trim()
    if (!name) throw new Error('Informe um nome para o dispositivo')

    const isSmartTvSource = (SMART_TV_PROVIDERS as readonly string[]).includes(input.sourceType)
    const isStarlink = input.sourceType === SOURCE_TYPE.STARLINK
    const isApi = input.sourceType === SOURCE_TYPE.API

    const integrationCategories: DeviceCategory[] = [
      DEVICE_CATEGORY.SENSOR,
      DEVICE_CATEGORY.LIGHTING,
      DEVICE_CATEGORY.CLIMATE,
      DEVICE_CATEGORY.NETWORK,
      DEVICE_CATEGORY.MEDIA
    ]
    if (isApi && !integrationCategories.includes(input.category)) {
      throw new Error(
        'Escolha onde o card será exibido: Sensores, Iluminação, Clima, Rede ou Mídia'
      )
    }

    if (isApi) {
      const api = parseApiMetadata(input.metadata?.api)
      const url = new URL(api.url)
      const password =
        api.authType === API_AUTH_TYPE.NONE
          ? null
          : input.clearPassword
            ? null
            : input.password && input.password.length > 0
              ? input.password
              : undefined

      return {
        normalized: {
          ...input,
          name,
          category: input.category,
          sourceType: SOURCE_TYPE.API,
          streamUrl: null,
          snapshotUrl: null,
          host: url.hostname,
          port: url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
          username: api.authType === API_AUTH_TYPE.BASIC ? input.username?.trim() || null : null,
          password: undefined,
          clearPassword: undefined,
          onvifXaddr: null,
          profileToken: null,
          metadata: { ...input.metadata, api }
        },
        password
      }
    }

    if (
      input.category !== DEVICE_CATEGORY.CAMERA &&
      (input.sourceType === SOURCE_TYPE.RTSP || input.sourceType === SOURCE_TYPE.MJPEG)
    ) {
      throw new Error('Streams RTSP/MJPEG são suportados apenas para câmeras')
    }
    if (input.category === DEVICE_CATEGORY.CAMERA && input.sourceType === SOURCE_TYPE.VIRTUAL) {
      throw new Error('Escolha um tipo de fonte de vídeo para a câmera')
    }
    if (isSmartTvSource && input.category !== DEVICE_CATEGORY.MEDIA) {
      throw new Error('Roku, Samsung, LG, Android TV e Apple TV devem usar a categoria Mídia')
    }
    if (input.category === DEVICE_CATEGORY.MEDIA && !isSmartTvSource) {
      throw new Error('Escolha o tipo de Smart TV para esta categoria')
    }
    if (isStarlink && input.category !== DEVICE_CATEGORY.NETWORK) {
      throw new Error('A Starlink deve usar a categoria Rede')
    }

    let streamUrl = input.streamUrl?.trim() || null
    let snapshotUrl = input.snapshotUrl?.trim() || null
    let username = input.username?.trim() || null
    let extractedPassword: string | null = null
    let host = input.host?.trim() || null
    let port = input.port ?? null

    if (streamUrl) {
      const parsed = parseStreamUrl(streamUrl)
      if (!parsed) {
        throw new Error(
          'Endereço de stream inválido. Use rtsp://, rtsps://, rtspx:// ou http(s)://'
        )
      }
      streamUrl = parsed.sanitizedUrl
      username = parsed.username ?? username
      extractedPassword = parsed.password
      host = host ?? parsed.host
      port = port ?? parsed.port
    }

    if (snapshotUrl) {
      const parsed = parseStreamUrl(snapshotUrl)
      if (!parsed || (parsed.protocol !== 'http' && parsed.protocol !== 'https')) {
        throw new Error('Endereço de snapshot inválido. Use http:// ou https://')
      }
      snapshotUrl = parsed.sanitizedUrl
      username = username ?? parsed.username
      extractedPassword = extractedPassword ?? parsed.password
    }

    if (
      input.category === DEVICE_CATEGORY.CAMERA &&
      input.sourceType !== SOURCE_TYPE.DEMO &&
      !streamUrl
    ) {
      throw new Error('Informe o endereço RTSP ou MJPEG da câmera')
    }

    if (
      (input.sourceType === SOURCE_TYPE.RTSP ||
        input.sourceType === SOURCE_TYPE.MJPEG ||
        input.sourceType === SOURCE_TYPE.VIRTUAL ||
        isSmartTvSource ||
        isStarlink) &&
      !host
    ) {
      throw new Error('Informe o endereço do dispositivo')
    }

    if ((isSmartTvSource || isStarlink) && host && !isPrivateHost(host)) {
      throw new Error('Este dispositivo precisa de um endereço IPv4 da rede local')
    }

    if (isSmartTvSource) {
      streamUrl = null
      snapshotUrl = null
      username = null
      port = port ?? SMART_TV_PORTS[input.sourceType as keyof typeof SMART_TV_PORTS]
    }

    if (isStarlink) {
      streamUrl = null
      snapshotUrl = null
      username = null
      port = port ?? STARLINK_GRPC_PORT
    }

    const password = input.clearPassword
      ? null
      : input.password && input.password.length > 0
        ? input.password
        : (extractedPassword ?? undefined)

    return {
      normalized: {
        ...input,
        name,
        streamUrl,
        snapshotUrl,
        username,
        host,
        port,
        metadata: input.metadata ?? {},
        password: undefined,
        clearPassword: undefined
      },
      password
    }
  }

  createDevice(input: DeviceInput): Device {
    const { normalized, password } = this.normalizeInput(input)
    if (normalized.sourceType === SOURCE_TYPE.API) {
      const authType = normalized.metadata?.api?.authType ?? API_AUTH_TYPE.NONE
      if (authType !== API_AUTH_TYPE.NONE && !password) {
        throw new Error('Informe o token ou a senha da API')
      }
    }
    const stored = this.devicesRepo.create(normalized, encryptSecret(password ?? null))
    this.monitor.sync()
    this.events.sync()
    this.tuyaLocal.sync()
    this.roku.sync()
    this.starlink.sync()
    this.apiIntegration.sync()
    this.broadcastDevices()
    return this.toPublicDevice(stored)
  }

  updateDevice(id: string, input: DeviceInput): Device {
    const current = this.devicesRepo.get(id)
    if (!current) throw new Error('Dispositivo não encontrado')

    const inputWithPreservedUrls: DeviceInput = {
      ...input,
      streamUrl: preserveRedactedUrl(current.streamUrl, input.streamUrl),
      snapshotUrl: preserveRedactedUrl(current.snapshotUrl, input.snapshotUrl)
    }
    const { normalized, password } = this.normalizeInput(inputWithPreservedUrls)
    const reusedPassword =
      typeof password === 'string' &&
      current.passwordEnc &&
      decryptSecret(current.passwordEnc) === password
        ? undefined
        : password

    const nextAuthType =
      normalized.sourceType === SOURCE_TYPE.API
        ? (normalized.metadata?.api?.authType ?? API_AUTH_TYPE.NONE)
        : null
    if (nextAuthType && nextAuthType !== API_AUTH_TYPE.NONE) {
      if (reusedPassword === null) throw new Error('Informe o token ou a senha da API')
      if (reusedPassword === undefined && !current.passwordEnc) {
        throw new Error('Informe o token ou a senha da API')
      }
    }

    const currentHost = current.metadata?.api ? new URL(current.metadata.api.url).host : null
    const nextHost = normalized.metadata?.api ? new URL(normalized.metadata.api.url).host : null
    if (currentHost && nextHost && currentHost !== nextHost && reusedPassword === undefined) {
      throw new Error('Informe o token novamente ao mudar o endereço da API')
    }

    const encoded = reusedPassword === undefined ? undefined : encryptSecret(reusedPassword)
    const updated = this.devicesRepo.update(id, normalized, encoded)
    if (!updated) throw new Error('Dispositivo não encontrado')

    this.monitor.refreshDevice(id)
    this.events.sync()
    this.tuyaLocal.sync()
    this.roku.sync()
    this.starlink.sync()
    this.apiIntegration.sync()
    this.broadcastDevices()
    return this.toPublicDevice(updated)
  }

  duplicateApiDevice(id: string): Device {
    const current = this.devicesRepo.get(id)
    if (!current) throw new Error('Dispositivo não encontrado')
    if (current.sourceType !== SOURCE_TYPE.API) {
      throw new Error('Somente cards de API podem ser duplicados')
    }
    const input: DeviceInput = {
      name: `${current.name} (cópia)`,
      category: current.category,
      sourceType: SOURCE_TYPE.API,
      streamUrl: null,
      snapshotUrl: null,
      host: current.host,
      port: current.port,
      username: current.username,
      onvifXaddr: null,
      profileToken: null,
      metadata: structuredClone(current.metadata)
    }
    // Reaproveita o segredo já cifrado; o renderer nunca vê o token.
    const stored = this.devicesRepo.create(input, current.passwordEnc)
    this.apiIntegration.sync()
    this.broadcastDevices()
    return this.toPublicDevice(stored)
  }

  removeDevice(id: string): void {
    this.windows.closeDevice(id)
    this.windows.forgetDevice(id)
    void this.engine.removeStream(id)
    this.layoutsRepo.removeForDevice(id)
    this.devicesRepo.remove(id)
    this.monitor.sync()
    this.events.sync()
    this.tuyaLocal.sync()
    this.roku.sync()
    this.starlink.sync()
    this.apiIntegration.sync()
    this.broadcastDevices()
  }

  removeDemos(): number {
    const demos = this.devicesRepo.list().filter((device) => device.isDemo)
    for (const demo of demos) {
      this.windows.closeDevice(demo.id)
      this.windows.forgetDevice(demo.id)
    }
    const removed = this.devicesRepo.removeDemos()
    this.monitor.sync()
    this.events.sync()
    this.tuyaLocal.sync()
    this.roku.sync()
    this.starlink.sync()
    this.apiIntegration.sync()
    this.broadcastDevices()
    return removed
  }

  restoreDemos(): number {
    let inserted = 0
    for (const demo of DEMO_DEVICES) {
      if (this.devicesRepo.get(demo.id)) continue
      this.devicesRepo.create(demo.input, null, true, demo.id)
      inserted += 1
    }
    this.monitor.sync()
    this.events.sync()
    this.tuyaLocal.sync()
    this.roku.sync()
    this.starlink.sync()
    this.apiIntegration.sync()
    this.broadcastDevices()
    return inserted
  }

  setStreamState(id: string, state: DeviceStatus['streamState']): void {
    this.monitor.setStreamState(id, state)
  }

  reportVideoMotion(id: string, active: boolean): void {
    this.events.reportVideoMotion(id, active)
  }

  simulateCameraEvent(): boolean {
    const cameraIds = this.listDevices()
      .filter((device) => device.category === DEVICE_CATEGORY.CAMERA)
      .map((device) => device.id)
    const openIds = this.windows.getOpenDeviceIds().filter((id) => cameraIds.includes(id))
    return this.events.simulate(openIds.length ? openIds : cameraIds.slice(0, 1))
  }

  async commandDevice(id: string, command: DeviceCommand): Promise<Device> {
    const device = this.devicesRepo.get(id)
    if (!device) throw new Error('Dispositivo não encontrado')

    if (device.sourceType === SOURCE_TYPE.ROKU) {
      if (command.type === 'roku-key') {
        await this.roku.keypress(id, command.key)
      } else if (command.type === 'roku-launch') {
        await this.roku.launch(id, command.appId)
      } else {
        throw new Error('Comando não suportado para o Roku')
      }
      return this.toPublicDevice(this.devicesRepo.get(id) as StoredDevice)
    }

    if ((SMART_TV_PROVIDERS as readonly string[]).includes(device.sourceType)) {
      throw new Error('O controle remoto desta Smart TV ainda não está disponível')
    }

    if (device.sourceType === SOURCE_TYPE.STARLINK) {
      throw new Error('A Starlink é somente leitura nesta versão')
    }

    if (device.sourceType === SOURCE_TYPE.TUYA) {
      if (command.type === 'set-power') {
        await this.tuyaLocal.setPower(id, command.value)
      } else if (command.type === 'set-dp') {
        await this.tuyaLocal.setDp(id, command.dp, command.value, command.code)
      } else {
        throw new Error('Comando não suportado')
      }
      return this.toPublicDevice(this.devicesRepo.get(id) as StoredDevice)
    }

    if (!device.isDemo) throw new Error('Este dispositivo não aceita comandos nesta versão')
    if (command.type !== 'set-power') throw new Error('Comando não suportado')

    const metadata = { ...device.metadata, power: command.value }
    this.devicesRepo.updateDemoMetadata(id, metadata)
    this.monitor.refreshDevice(id)
    this.broadcastDevices()
    return this.toPublicDevice(this.devicesRepo.get(id) as StoredDevice)
  }

  async testDevice(id: string): Promise<TestConnectionResult> {
    const device = this.devicesRepo.get(id)
    if (!device) throw new Error('Dispositivo não encontrado')
    if (device.isDemo) {
      return { ok: true, latencyMs: 12, message: 'Dispositivo de demonstração ativo' }
    }
    if (device.sourceType === SOURCE_TYPE.ROKU) {
      const result = await this.roku.probeDevice(id)
      return { ok: result.ok, latencyMs: result.latencyMs, message: result.message }
    }
    if (device.sourceType === SOURCE_TYPE.STARLINK) {
      const result = await this.starlink.probeDevice(id)
      return { ok: result.ok, latencyMs: result.latencyMs, message: result.message }
    }
    if (device.sourceType === SOURCE_TYPE.API) {
      const result = await this.apiIntegration.probeDevice(id)
      return { ok: result.ok, latencyMs: result.latencyMs, message: result.message }
    }
    const endpoint = endpointForInput({
      host: device.host,
      port: device.port,
      streamUrl: device.streamUrl
    })
    if (!endpoint) return { ok: false, latencyMs: null, message: 'Endereço não informado' }
    return testEndpoint(endpoint.host, endpoint.port)
  }

  async testInput(
    input: Pick<DeviceInput, 'host' | 'port' | 'streamUrl'>
  ): Promise<TestConnectionResult> {
    const endpoint = endpointForInput(input)
    if (!endpoint)
      return { ok: false, latencyMs: null, message: 'Informe o endereço do dispositivo' }
    if (!isPrivateHost(endpoint.host)) {
      return {
        ok: false,
        latencyMs: null,
        message: 'O teste de conexão é permitido apenas para endereços IPv4 da rede local'
      }
    }
    return testEndpoint(endpoint.host, endpoint.port)
  }

  getRokuInfo(id: string): Promise<RokuDeviceInfo> {
    return this.roku.info(id)
  }

  getRokuApps(id: string): Promise<RokuApp[]> {
    return this.roku.apps(id)
  }

  probeRoku(input: { host: string; port?: number | null }): Promise<RokuProbeResult> {
    return this.roku.probeHost(input.host.trim(), input.port ?? ROKU_ECP_PORT)
  }

  previewApi(input: ApiRequestInput): Promise<ApiPreviewResult> {
    const device = input.deviceId ? this.devicesRepo.get(input.deviceId) : null
    if (input.deviceId && (!device || device.sourceType !== SOURCE_TYPE.API)) {
      throw new Error('Integração de API não encontrada')
    }
    return this.apiIntegration.probe(resolveRequestConfig(input, device))
  }

  discoverRoku(): Promise<RokuDiscoveryResult[]> {
    return this.roku.discover()
  }

  discoverSmartTvs(): Promise<SmartTvDiscoveryResult[]> {
    return this.runScan((signal) => this.smartTv.discover(signal))
  }

  async openStarlinkDiagnostics(deviceId: string): Promise<void> {
    const device = this.devicesRepo.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')
    if (device.sourceType !== SOURCE_TYPE.STARLINK) {
      throw new Error('Este dispositivo não é uma Starlink')
    }
    const host = device.host?.trim()
    if (!host || !isPrivateHost(host)) {
      throw new Error('Endereço da Starlink inválido')
    }
    await this.openExternal(`http://${host}/`)
  }

  discoverStarlink(): Promise<StarlinkDiscoveryResult | null> {
    return this.runScan((signal) => this.starlink.discover(undefined, signal))
  }

  async discoverTuyaLan(): Promise<TuyaLanDevice[]> {
    const hosts = await this.tuyaLocal.discoverHosts()
    return [...hosts.entries()]
      .map(([id, ip]) => ({ id, ip }))
      .sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))
  }

  async startStream(deviceId: string): Promise<StreamSession> {
    const device = this.devicesRepo.get(deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')

    if (device.sourceType === SOURCE_TYPE.DEMO) {
      const variant =
        device.metadata.demoVariant ??
        (device.category === DEVICE_CATEGORY.CAMERA
          ? DEMO_VARIANT.ENTRADA
          : device.category === DEVICE_CATEGORY.LIGHTING
            ? DEMO_VARIANT.LIGHT
            : DEMO_VARIANT.SENSOR)
      return {
        deviceId,
        engine: this.engine.getStatus(),
        source: {
          mode: STREAM_MODE.DEMO,
          variant,
          title: device.name,
          resolution: device.metadata.resolution ?? '1080p'
        }
      }
    }

    if (device.sourceType === SOURCE_TYPE.MJPEG) {
      if (!device.streamUrl) {
        return {
          deviceId,
          engine: this.engine.getStatus(),
          source: {
            mode: STREAM_MODE.UNSUPPORTED,
            reason: 'Esta câmera não possui um endereço MJPEG configurado',
            code: STREAM_UNSUPPORTED_CODE.NO_SOURCE,
            installable: false
          }
        }
      }

      const url = new URL(device.streamUrl)
      if (device.username) {
        url.username = device.username
        url.password = decryptSecret(device.passwordEnc) ?? ''
      }

      return {
        deviceId,
        engine: this.engine.getStatus(),
        source: { mode: STREAM_MODE.MJPEG, url: url.toString(), title: device.name }
      }
    }

    if (device.sourceType !== SOURCE_TYPE.RTSP) {
      return {
        deviceId,
        engine: this.engine.getStatus(),
        source: {
          mode: STREAM_MODE.UNSUPPORTED,
          reason: 'Fonte de vídeo não suportada para esta câmera',
          code: STREAM_UNSUPPORTED_CODE.NOT_SUPPORTED,
          installable: false
        }
      }
    }

    const engineStatus = await this.engine.start()
    if (engineStatus.state !== VIDEO_ENGINE_STATE.READY) {
      return {
        deviceId,
        engine: engineStatus,
        source: {
          mode: STREAM_MODE.UNSUPPORTED,
          reason:
            engineStatus.state === VIDEO_ENGINE_STATE.MISSING
              ? 'Instale o motor de vídeo local para reproduzir streams RTSP'
              : (engineStatus.message ?? 'O motor de vídeo não está disponível'),
          code:
            engineStatus.state === VIDEO_ENGINE_STATE.MISSING
              ? STREAM_UNSUPPORTED_CODE.ENGINE_MISSING
              : STREAM_UNSUPPORTED_CODE.UNKNOWN,
          installable: engineStatus.state === VIDEO_ENGINE_STATE.MISSING
        }
      }
    }

    const password = decryptSecret(device.passwordEnc)
    const streamName = await this.engine.ensureStream(device, password)

    // Se a janela fechou enquanto o stream subia, não deixe o produtor aberto.
    if (!this.windows.getOpenDeviceIds().includes(deviceId)) {
      await this.engine.removeStream(deviceId)
    }

    return {
      deviceId,
      engine: this.engine.getStatus(),
      source: { mode: STREAM_MODE.WEBRTC, streamName, title: device.name }
    }
  }

  async stopStream(deviceId: string): Promise<void> {
    await this.engine.removeStream(deviceId)
  }

  async offer(deviceId: string, sdp: string): Promise<string> {
    return this.engine.offer(deviceId, sdp)
  }

  async snapshot(deviceId: string): Promise<string | null> {
    const device = this.devicesRepo.get(deviceId)
    if (!device || device.isDemo) return null
    if (device.sourceType === SOURCE_TYPE.MJPEG && device.snapshotUrl) {
      try {
        const response = await fetch(device.snapshotUrl, { signal: AbortSignal.timeout(8000) })
        if (!response.ok) return null
        const buffer = Buffer.from(await response.arrayBuffer())
        return `data:image/jpeg;base64,${buffer.toString('base64')}`
      } catch {
        return null
      }
    }
    return this.engine.snapshot(deviceId)
  }

  openDevice(id: string): void {
    this.windows.openDevice(id)
  }

  closeDevice(id: string): void {
    this.windows.closeDevice(id)
  }

  openCategory(category: DeviceCategory): void {
    this.windows.openCategory(category)
  }

  closeCategory(category: DeviceCategory): void {
    this.windows.closeCategory(category)
  }

  openSettings(target?: SettingsTarget): void {
    this.windows.openSettings(target)
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const previous = this.settings
    let next = clampSettings({ ...this.settings, ...patch })
    this.settings = next
    this.settingsRepo.setJson('app.settings', next)

    if (next.alwaysOnTop !== previous.alwaysOnTop) {
      this.windows.applyAlwaysOnTop(next.alwaysOnTop)
    }
    if (next.launchAtLogin !== previous.launchAtLogin) {
      applyAutostart(next.launchAtLogin)
    }
    if (next.cameraWindowSize !== previous.cameraWindowSize) {
      this.windows.applyCameraWindowSize()
    }
    if (next.monitorIntervalSec !== previous.monitorIntervalSec) {
      this.monitor.reschedule()
    }
    if (next.globalShortcut !== previous.globalShortcut) {
      const requested = next.globalShortcut
      this.registerShortcut(requested, previous.globalShortcut)

      if (!this.shortcutState.registered || this.shortcutState.accelerator !== requested) {
        next = { ...next, globalShortcut: this.shortcutState.accelerator }
        this.settings = next
        this.settingsRepo.setJson('app.settings', next)
      }
    }

    this.windows.broadcast(IPC_CHANNEL.SETTINGS_CHANGED, next)
    return { ...next }
  }

  private registerShortcut(accelerator: string, fallback?: string): void {
    globalShortcut.unregisterAll()

    let registered = false
    let error: string | null = null

    try {
      registered = globalShortcut.register(accelerator, () => {
        this.windows.toggleDock()
      })
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Falha ao registrar atalho'
    }

    if (!registered) {
      error ??= 'Atalho em uso por outro aplicativo'
      if (fallback && fallback !== accelerator) {
        try {
          if (globalShortcut.register(fallback, () => this.windows.toggleDock())) {
            this.shortcutState = {
              accelerator: fallback,
              registered: true,
              error: `Não foi possível usar ${accelerator}; mantido ${fallback}`
            }
            this.broadcastShortcut()
            return
          }
        } catch {
          // mantém estado de erro
        }
      }
    }

    this.shortcutState = { accelerator, registered, error }
    this.broadcastShortcut()
  }

  startDiscovery(): DiscoveryState {
    return this.discovery.start()
  }

  stopDiscovery(): DiscoveryState {
    for (const controller of this.scanControllers) controller.abort()
    this.scanControllers.clear()
    return this.discovery.stop()
  }

  private runScan<T>(scan: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    this.scanControllers.add(controller)
    return scan(controller.signal).finally(() => {
      this.scanControllers.delete(controller)
    })
  }

  async resolveProfiles(
    xaddr: string,
    credentials: { username?: string; password?: string },
    profileToken?: string
  ): Promise<OnvifProfilesResult> {
    return resolveOnvifProfiles(xaddr, credentials, profileToken)
  }

  async chooseEngineBinary(parent: BrowserWindow | null): Promise<VideoEngineStatus> {
    const options: Electron.OpenDialogOptions = {
      title: 'Selecionar executável do go2rtc',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'Executáveis', extensions: ['exe'] }]
          : [{ name: 'Todos os arquivos', extensions: ['*'] }]
    }
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)

    if (result.canceled || !result.filePaths[0]) return this.engine.getStatus()
    return this.engine.setBinaryPath(result.filePaths[0])
  }

  async installEngine(): Promise<VideoEngineStatus> {
    return this.engine.install()
  }

  async restartEngine(): Promise<VideoEngineStatus> {
    return this.engine.restart()
  }

  async openPath(kind: 'data' | 'logs' | 'engine'): Promise<void> {
    const path =
      kind === 'data'
        ? this.getPaths().data
        : kind === 'logs'
          ? this.getPaths().logs
          : dirname(this.getPaths().engine)

    if (kind === 'logs') mkdirSync(path, { recursive: true })
    if (existsSync(path)) {
      await shell.openPath(path)
    } else if (kind === 'engine') {
      await shell.openPath(join(this.options.userDataPath, 'bin'))
    }
  }

  async openExternal(url: string): Promise<void> {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Apenas links HTTP(S) são permitidos')
    }
    await shell.openExternal(url)
  }

  async saveSnapshot(
    parent: BrowserWindow | null,
    dataUrl: string,
    suggestedName: string
  ): Promise<boolean> {
    const match = dataUrl.match(/^data:image\/(jpeg|png);base64,(.+)$/)
    if (!match) throw new Error('Imagem inválida')

    const extension = match[1] === 'png' ? 'png' : 'jpg'
    const safeName = suggestedName.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'captura'
    const options: Electron.SaveDialogOptions = {
      title: 'Salvar captura',
      defaultPath: join(app.getPath('pictures'), `${safeName}.${extension}`),
      filters: [
        { name: extension === 'png' ? 'Imagem PNG' : 'Imagem JPEG', extensions: [extension] }
      ]
    }
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)

    if (result.canceled || !result.filePath) return false
    writeFileSync(result.filePath, Buffer.from(match[2], 'base64'))
    return true
  }

  quit(): void {
    this.windows.setQuitting()
    app.quit()
  }

  dispose(): void {
    this.monitor.stop()
    this.discovery.stop()
    this.events.stop()
    this.tuyaLocal.stop()
    this.roku.stop()
    this.starlink.stop()
    this.apiIntegration.stop()
    globalShortcut.unregisterAll()
    this.engine.stop()
    closeDatabase()
  }
}
