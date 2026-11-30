import { join } from 'node:path'
import { BrowserWindow, screen, shell, webContents } from 'electron'
import type { AppSettings, DeviceCategory, Rect, SettingsTarget, WindowRole } from '@shared/types'
import {
  CAMERA_WINDOW_SIZES,
  INTEGRATION_HEIGHT,
  INTEGRATION_WIDTH,
  IPC_CHANNEL,
  MAX_DEVICE_WINDOWS,
  WINDOW_ROLE
} from '@shared/constants'
import type { StoredDevice } from './db/devices'
import { eventReachesWindow } from './windowScope'
import type { SettingsRepository } from './db/settings'
import type { WindowLayoutsRepository } from './db/windowLayouts'

interface WindowManagerDeps {
  preloadPath: string
  iconPath: string
  settingsRepo: SettingsRepository
  layouts: WindowLayoutsRepository
  listDevices: () => StoredDevice[]
  getSettings: () => AppSettings
  onDeviceClosed: (deviceId: string) => void
  onSettingsChanged?: () => void
}

const DOCK_WIDTH = 480
const DOCK_HEIGHT = 58
const DOCK_MIN_WIDTH = 280
const DOCK_MAX_WIDTH = 1400
const PANEL_WIDTH = 440
const PANEL_HEIGHT = 400
const CLIMATE_WIDTH = 380
const CLIMATE_HEIGHT = 240
const SENSOR_WIDTH = 280
const SENSOR_HEIGHT = 168
const LIGHT_WIDTH = 360
const LIGHT_HEIGHT = 200
const LIGHT_SINGLE_WIDTH = 280
const LIGHT_SINGLE_HEIGHT = 176
const NETWORK_WIDTH = 260
const NETWORK_HEIGHT = 140
const NETWORK_FULL_WIDTH = 360
const NETWORK_FULL_HEIGHT = 230
const MEDIA_WIDTH = 380
const MEDIA_HEIGHT = 460
const TV_STATUS_WIDTH = 360
const TV_STATUS_HEIGHT = 240
const STARLINK_WIDTH = 360
const STARLINK_HEIGHT = 260
const DEVICE_GAP = 16

function intersectionArea(a: Rect, b: Rect): number {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return width * height
}

export class WindowManager {
  private dockWindow: BrowserWindow | null = null
  private settingsWindow: BrowserWindow | null = null
  private readonly deviceWindows = new Map<string, BrowserWindow>()
  private readonly trusted = new Map<number, { role: WindowRole; deviceId: string | null }>()
  private readonly boundsTimers = new Map<string, NodeJS.Timeout>()
  private readonly fullscreenIds = new Set<string>()
  private readonly maximizedIds = new Set<string>()
  private readonly restoreBounds = new Map<string, Rect>()
  private readonly pinRestoreBounds = new Map<string, Rect>()
  private readonly pinAspect = new Map<string, number>()
  private readonly pinnedIds = new Set<string>()
  private readonly forcedBounds = new Set<string>()
  private readonly forcedBoundsTimers = new Map<string, NodeJS.Timeout>()
  private quitting = false
  private settingsTarget: SettingsTarget | null = null

  constructor(private readonly deps: WindowManagerDeps) {}

  get isQuitting(): boolean {
    return this.quitting
  }

  setQuitting(): void {
    this.quitting = true
  }

  getRole(webContentsId: number): { role: WindowRole; deviceId: string | null } | null {
    return this.trusted.get(webContentsId) ?? null
  }

  getOpenDeviceIds(): string[] {
    return [...this.deviceWindows.keys()]
  }

  isSettingsOpen(): boolean {
    return Boolean(this.settingsWindow && !this.settingsWindow.isDestroyed())
  }

  getSettingsTarget(): SettingsTarget | null {
    return this.settingsTarget
  }

  listAllWebContentsIds(): number[] {
    return [...this.trusted.keys()]
  }

  broadcast(channel: string, payload: unknown): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(channel, payload)
    }
  }

  sendTo(webContentsId: number, channel: string, payload: unknown): void {
    const target = webContents.fromId(webContentsId)
    if (target && !target.isDestroyed()) target.send(channel, payload)
  }

  broadcastToRoles(channel: string, payload: unknown, roles: readonly WindowRole[]): void {
    for (const [webContentsId, target] of this.trusted) {
      if (eventReachesWindow(target, { roles })) this.sendTo(webContentsId, channel, payload)
    }
  }

  broadcastForDevice(deviceId: string, channel: string, payload: unknown): void {
    for (const [webContentsId, target] of this.trusted) {
      if (eventReachesWindow(target, { deviceId })) this.sendTo(webContentsId, channel, payload)
    }
  }

  broadcastOpenWindows(): void {
    this.broadcastToRoles(
      IPC_CHANNEL.WINDOWS_OPEN,
      {
        deviceIds: this.getOpenDeviceIds(),
        settings: this.isSettingsOpen()
      },
      [WINDOW_ROLE.DOCK, WINDOW_ROLE.SETTINGS]
    )
  }

  private secure(window: BrowserWindow, role: WindowRole, deviceId: string | null = null): void {
    const contents = window.webContents
    this.trusted.set(contents.id, { role, deviceId })

    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event, url) => {
      const devUrl = process.env.ELECTRON_RENDERER_URL
      if (devUrl && url.startsWith(devUrl)) return
      event.preventDefault()
    })
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      const devToolsCombo =
        input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')
      if (devToolsCombo && !process.env.ELECTRON_RENDERER_URL) {
        event.preventDefault()
      }
    })
    contents.once('destroyed', () => {
      this.trusted.delete(contents.id)
    })
  }

  private load(window: BrowserWindow, route: string): void {
    const rendererUrl = process.env.ELECTRON_RENDERER_URL
    if (rendererUrl) {
      void window.loadURL(`${rendererUrl}#${route}`)
    } else {
      void window.loadFile(join(__dirname, '../renderer/index.html'), { hash: route })
    }
  }

  private dockBounds(): Rect {
    const saved = this.deps.settingsRepo.getJson<{ x: number; y: number }>('dock.bounds')
    const workArea = screen.getPrimaryDisplay().workArea
    const x = saved?.x ?? Math.round(workArea.x + (workArea.width - DOCK_WIDTH) / 2)
    const y = saved?.y ?? workArea.y + 16

    const candidate = { x, y, width: DOCK_WIDTH, height: DOCK_HEIGHT }
    const display = screen.getDisplayMatching(candidate)
    const area = display.workArea

    return {
      x: Math.min(Math.max(candidate.x, area.x + 8), area.x + area.width - DOCK_WIDTH - 8),
      y: Math.min(Math.max(candidate.y, area.y + 8), area.y + area.height - DOCK_HEIGHT - 8),
      width: DOCK_WIDTH,
      height: DOCK_HEIGHT
    }
  }

  createDock(): BrowserWindow {
    if (this.dockWindow && !this.dockWindow.isDestroyed()) return this.dockWindow

    const settings = this.deps.getSettings()
    const bounds = this.dockBounds()

    const window = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: settings.alwaysOnTop,
      hasShadow: false,
      show: false,
      title: 'DockIoT',
      icon: this.deps.iconPath,
      webPreferences: {
        preload: this.deps.preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    })

    this.dockWindow = window
    this.secure(window, 'dock')

    if (settings.alwaysOnTop) window.setAlwaysOnTop(true, 'floating')
    if (process.platform === 'darwin') {
      window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    }

    const saveBounds = (): void => {
      if (!window || window.isDestroyed()) return
      const [x, y] = window.getPosition()
      this.deps.settingsRepo.setJson('dock.bounds', { x, y })
    }

    let moveTimer: NodeJS.Timeout | null = null
    window.on('moved', () => {
      if (moveTimer) clearTimeout(moveTimer)
      moveTimer = setTimeout(saveBounds, 350)
    })

    window.on('close', (event) => {
      if (this.quitting) return
      event.preventDefault()
      window.hide()
    })

    this.load(window, 'dock')

    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) window.show()
    })

    return window
  }

  showDock(): void {
    const window = this.dockWindow ?? this.createDock()
    if (window.isDestroyed()) return
    if (!window.isVisible()) window.show()
    window.focus()
    this.broadcastOpenWindows()
  }

  hideDock(): void {
    if (!this.dockWindow || this.dockWindow.isDestroyed()) return
    this.dockWindow.hide()
  }

  resizeDock(width: number, height: number): void {
    const window = this.dockWindow
    if (!window || window.isDestroyed()) return

    const bounds = window.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const area = display.workArea
    const nextWidth = Math.min(
      Math.min(area.width, DOCK_MAX_WIDTH),
      Math.max(DOCK_MIN_WIDTH, Math.round(width))
    )
    const nextHeight = Math.min(area.height, Math.max(48, Math.round(height)))

    if (Math.abs(bounds.width - nextWidth) <= 1 && Math.abs(bounds.height - nextHeight) <= 1) {
      return
    }

    const nextX = Math.min(
      Math.max(Math.round(bounds.x + (bounds.width - nextWidth) / 2), area.x),
      area.x + area.width - nextWidth
    )
    const nextY = Math.min(Math.max(bounds.y, area.y), area.y + area.height - nextHeight)

    window.setBounds({ x: nextX, y: nextY, width: nextWidth, height: nextHeight })
    this.deps.settingsRepo.setJson('dock.bounds', { x: nextX, y: nextY })
  }

  toggleDock(): void {
    if (!this.dockWindow || this.dockWindow.isDestroyed()) {
      this.createDock()
      return
    }
    if (this.dockWindow.isVisible()) this.hideDock()
    else this.showDock()
  }

  isDockVisible(): boolean {
    return Boolean(this.dockWindow && !this.dockWindow.isDestroyed() && this.dockWindow.isVisible())
  }

  applyAlwaysOnTop(enabled: boolean): void {
    if (!this.dockWindow || this.dockWindow.isDestroyed()) return
    this.dockWindow.setAlwaysOnTop(enabled, enabled ? 'floating' : 'normal')
  }

  private deviceDefaultBounds(index: number, device: StoredDevice): Rect {
    const workArea = screen.getPrimaryDisplay().workArea
    const size = this.standardSize(device)
    const width = size.width
    const height = size.height
    const cols = Math.max(
      1,
      Math.min(3, Math.floor((workArea.width - 32 + DEVICE_GAP) / (width + DEVICE_GAP)))
    )
    const rows = Math.ceil((index + 1) / cols)
    const row = rows - 1
    const col = index % cols
    const blockWidth = cols * width + (cols - 1) * DEVICE_GAP
    const startX = workArea.x + Math.round((workArea.width - blockWidth) / 2)
    const dock =
      this.dockWindow && !this.dockWindow.isDestroyed() ? this.dockWindow.getBounds() : null
    const startY = (dock ? dock.y + dock.height : workArea.y) + 24

    const candidate: Rect = {
      x: startX + col * (width + DEVICE_GAP),
      y: startY + row * (height + DEVICE_GAP),
      width,
      height
    }

    return this.clampToDisplays(candidate)
  }

  private clampToDisplays(rect: Rect): Rect {
    let best = screen.getPrimaryDisplay()
    let bestArea = -1

    for (const display of screen.getAllDisplays()) {
      const area = intersectionArea(rect, display.workArea)
      if (area > bestArea) {
        bestArea = area
        best = display
      }
    }

    const workArea = best.workArea
    const width = Math.min(rect.width, workArea.width)
    const height = Math.min(rect.height, workArea.height)
    const x = Math.min(Math.max(rect.x, workArea.x), workArea.x + workArea.width - width)
    const y = Math.min(Math.max(rect.y, workArea.y), workArea.y + workArea.height - height)
    return { x, y, width, height }
  }

  private storedBounds(device: StoredDevice): Rect | null {
    const layout = this.deps.layouts.get(device.id)
    if (!layout || layout.width === null || layout.height === null) return null

    const minimum = this.minimumSize(device)
    const storedWidth = Math.max(minimum.width, layout.width)
    const storedHeight = Math.max(minimum.height, layout.height)
    const camera = device.category === 'camera' ? this.cameraSize() : null

    // Janelas não-câmera no tamanho antigo (440×400) passam a usar o layout
    // compacto da categoria, mantendo a posição salva.
    if (
      device.category !== 'camera' &&
      storedWidth >= PANEL_WIDTH - 2 &&
      storedHeight >= PANEL_HEIGHT - 2
    ) {
      const size = this.standardSize(device)
      return this.clampToDisplays({
        x: layout.x ?? 0,
        y: layout.y ?? 0,
        width: size.width,
        height: size.height
      })
    }

    const bounds = this.clampToDisplays({
      x: layout.x ?? 0,
      y: layout.y ?? 0,
      width: camera?.width ?? storedWidth,
      height: camera?.height ?? storedHeight
    })

    // Versões anteriores salvavam o tamanho de tela cheia/maximizado. Se o layout
    // ocupar o monitor inteiro, ele é descartado e a janela volta ao tamanho compacto.
    const display = screen.getDisplayMatching(bounds)
    const fullscreenLike =
      storedWidth >= display.bounds.width - 2 && storedHeight >= display.bounds.height - 2
    const maximizedLike =
      storedWidth >= display.workArea.width - 2 && storedHeight >= display.workArea.height - 2

    return fullscreenLike || maximizedLike ? null : bounds
  }

  openDevice(deviceId: string, options?: { forceBounds?: Rect }): void {
    const existing = this.deviceWindows.get(deviceId)
    if (existing && !existing.isDestroyed()) {
      if (options?.forceBounds) this.forceDeviceBounds(deviceId, existing, options.forceBounds)
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      return
    }

    if (this.deviceWindows.size >= MAX_DEVICE_WINDOWS) {
      throw new Error(`Limite de ${MAX_DEVICE_WINDOWS} janelas de dispositivo abertas`)
    }

    const device = this.deps.listDevices().find((item) => item.id === deviceId)
    if (!device) throw new Error('Dispositivo não encontrado')

    const layout = this.deps.layouts.get(deviceId)
    const bounds =
      options?.forceBounds ??
      this.storedBounds(device) ??
      this.deviceDefaultBounds(this.deviceWindows.size, device)
    const minimum = this.minimumSize(device)

    const window = new BrowserWindow({
      ...bounds,
      minWidth: minimum.width,
      minHeight: minimum.height,
      frame: false,
      transparent: process.platform !== 'linux',
      backgroundColor: process.platform === 'linux' ? '#0b0f15' : '#00000000',
      hasShadow: false,
      show: false,
      title: device.name,
      icon: this.deps.iconPath,
      alwaysOnTop: layout?.pinned ?? false,
      resizable: true,
      maximizable: false,
      fullscreenable: true,
      webPreferences: {
        preload: this.deps.preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false
      }
    })

    this.deviceWindows.set(deviceId, window)
    this.secure(window, 'device', deviceId)
    if (layout?.pinned) this.pinnedIds.add(deviceId)
    this.deps.layouts.save(deviceId, { open: true })

    const persistBounds = (): void => {
      if (window.isDestroyed()) return
      const current = window.getBounds()
      const fullscreenLike = this.fullscreenIds.has(deviceId) || this.maximizedIds.has(deviceId)
      const saved = fullscreenLike ? this.restoreBounds.get(deviceId) : current
      if (!saved) return
      this.deps.layouts.save(deviceId, {
        x: saved.x,
        y: saved.y,
        width: saved.width,
        height: saved.height
      })
      if (this.pinnedIds.has(deviceId) && !fullscreenLike) {
        const map = this.pinnedSizeMap()
        const entry = map[deviceId] ?? {}
        entry.pinned = current
        map[deviceId] = entry
        this.savePinnedSizeMap(map)
      }
    }

    const schedulePersist = (): void => {
      const current = this.boundsTimers.get(deviceId)
      if (current) clearTimeout(current)
      this.boundsTimers.set(
        deviceId,
        setTimeout(() => {
          persistBounds()
          this.boundsTimers.delete(deviceId)
        }, 300)
      )
    }

    window.on('resized', schedulePersist)
    window.on('moved', schedulePersist)
    window.on('close', persistBounds)

    window.on('closed', () => {
      const timer = this.boundsTimers.get(deviceId)
      if (timer) clearTimeout(timer)
      this.boundsTimers.delete(deviceId)
      persistBounds()
      this.fullscreenIds.delete(deviceId)
      this.maximizedIds.delete(deviceId)
      this.restoreBounds.delete(deviceId)
      this.pinRestoreBounds.delete(deviceId)
      this.pinAspect.delete(deviceId)
      this.forcedBounds.delete(deviceId)
      const forcedTimer = this.forcedBoundsTimers.get(deviceId)
      if (forcedTimer) clearTimeout(forcedTimer)
      this.forcedBoundsTimers.delete(deviceId)
      this.deps.layouts.markClosed(deviceId)
      this.deviceWindows.delete(deviceId)
      this.deps.onDeviceClosed(deviceId)
      this.broadcastOpenWindows()
    })

    this.load(window, 'device')

    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) {
        window.show()
        window.focus()
      }
      this.broadcastOpenWindows()
    })
  }

  focusOrOpenDevice(deviceId: string): void {
    this.openDevice(deviceId)
  }

  openCategory(category: DeviceCategory): void {
    const devices = this.deps.listDevices().filter((device) => device.category === category)
    if (!devices.length) {
      this.openSettings({ tab: 'devices', category })
      return
    }

    const categoryDevices = devices.slice(0, MAX_DEVICE_WINDOWS)

    const needsNormalize =
      category === 'camera' &&
      categoryDevices.some((device) => {
        const window = this.deviceWindows.get(device.id)
        if (!window || window.isDestroyed()) return false
        if (this.fullscreenIds.has(device.id) || this.maximizedIds.has(device.id)) return true
        const bounds = window.getBounds()
        const standard = this.standardSize(device)
        return (
          Math.abs(bounds.width - standard.width) > 2 ||
          Math.abs(bounds.height - standard.height) > 2
        )
      })

    categoryDevices.forEach((device, index) => {
      const slot = this.deviceDefaultBounds(index, device)
      try {
        if (this.deviceWindows.has(device.id)) {
          this.openDevice(device.id, needsNormalize ? { forceBounds: slot } : undefined)
        } else {
          this.openDevice(device.id, { forceBounds: slot })
        }
      } catch {
        // limite de janelas
      }
    })

    this.showDock()
  }

  private hasTemperatureOrHumidity(device: StoredDevice): boolean {
    const codes = (device.metadata.tuya?.dps ?? []).map((dp) => dp.code)
    return (
      codes.some((code) => ['temp_current', 'temp_current_f', 'va_temperature'].includes(code)) ||
      codes.some((code) => ['humidity_value', 'va_humidity'].includes(code))
    )
  }

  private switchCount(device: StoredDevice): number {
    return (device.metadata.tuya?.dps ?? []).filter(
      (dp) => /^switch(_\d+)*$/.test(dp.code) || dp.code === 'switch_led'
    ).length
  }

  private standardSize(device: StoredDevice): { width: number; height: number } {
    if (device.sourceType === 'api') {
      return { width: INTEGRATION_WIDTH, height: INTEGRATION_HEIGHT }
    }
    if (device.category === 'camera') return this.cameraSize()
    if (device.category === 'climate') {
      return { width: CLIMATE_WIDTH, height: CLIMATE_HEIGHT }
    }
    if (device.category === 'sensor') {
      return this.hasTemperatureOrHumidity(device)
        ? { width: CLIMATE_WIDTH, height: CLIMATE_HEIGHT }
        : { width: SENSOR_WIDTH, height: SENSOR_HEIGHT }
    }
    if (device.category === 'lighting') {
      return this.switchCount(device) > 1
        ? { width: LIGHT_WIDTH, height: LIGHT_HEIGHT }
        : { width: LIGHT_SINGLE_WIDTH, height: LIGHT_SINGLE_HEIGHT }
    }
    if (device.sourceType === 'starlink') {
      return { width: STARLINK_WIDTH, height: STARLINK_HEIGHT }
    }
    if (device.category === 'network') {
      const hasMetrics = device.isDemo || (device.metadata.tuya?.dps ?? []).length > 0
      return hasMetrics
        ? { width: NETWORK_FULL_WIDTH, height: NETWORK_FULL_HEIGHT }
        : { width: NETWORK_WIDTH, height: NETWORK_HEIGHT }
    }
    if (device.category === 'media') {
      const controllable =
        device.sourceType === 'roku' || device.metadata.smartTv?.controllable === true
      return controllable
        ? { width: MEDIA_WIDTH, height: MEDIA_HEIGHT }
        : { width: TV_STATUS_WIDTH, height: TV_STATUS_HEIGHT }
    }
    return { width: PANEL_WIDTH, height: PANEL_HEIGHT }
  }

  private minimumSize(device: StoredDevice): { width: number; height: number } {
    if (device.sourceType === 'api') {
      return { width: 300, height: 180 }
    }
    if (device.category === 'camera') return { width: 360, height: 280 }
    if (device.sourceType === 'starlink') return { width: 300, height: 210 }
    if (device.category === 'media') {
      const controllable =
        device.sourceType === 'roku' || device.metadata.smartTv?.controllable === true
      return controllable ? { width: 320, height: 340 } : { width: 300, height: 200 }
    }
    return { width: 240, height: 100 }
  }

  private cameraSize(): { width: number; height: number } {
    const size = this.deps.getSettings().cameraWindowSize
    return CAMERA_WINDOW_SIZES[size] ?? CAMERA_WINDOW_SIZES.large
  }

  applyCameraWindowSize(): void {
    const size = this.cameraSize()
    const cameraIds = new Set(
      this.deps
        .listDevices()
        .filter((device) => device.category === 'camera')
        .map((device) => device.id)
    )

    for (const [deviceId, window] of this.deviceWindows) {
      if (!cameraIds.has(deviceId) || window.isDestroyed()) continue
      if (this.fullscreenIds.has(deviceId) || this.maximizedIds.has(deviceId)) continue

      const bounds = window.getBounds()
      if (Math.abs(bounds.width - size.width) <= 2 && Math.abs(bounds.height - size.height) <= 2) {
        continue
      }

      this.forceDeviceBounds(
        deviceId,
        window,
        this.clampToDisplays({
          x: bounds.x,
          y: bounds.y,
          width: size.width,
          height: size.height
        })
      )
    }
  }

  private forceDeviceBounds(deviceId: string, window: BrowserWindow, bounds: Rect): void {
    this.forcedBounds.add(deviceId)
    const existingTimer = this.forcedBoundsTimers.get(deviceId)
    if (existingTimer) clearTimeout(existingTimer)

    this.fullscreenIds.delete(deviceId)
    this.maximizedIds.delete(deviceId)
    this.restoreBounds.delete(deviceId)

    window.setFullScreen(false)
    window.setResizable(true)
    window.setMovable(true)
    const pinned = this.deps.layouts.get(deviceId)?.pinned ?? false
    window.setAlwaysOnTop(pinned, pinned ? 'floating' : 'normal')
    window.setBounds(bounds)
    window.webContents.send(IPC_CHANNEL.WINDOW_FULLSCREEN, { fullscreen: false })
    window.webContents.send(IPC_CHANNEL.WINDOW_MAXIMIZED, { maximized: false })
    this.deps.layouts.save(deviceId, bounds)
    if (this.pinRestoreBounds.has(deviceId)) this.pinRestoreBounds.set(deviceId, bounds)

    if (this.pinAspect.has(deviceId)) {
      setTimeout(() => {
        const current = this.deviceWindows.get(deviceId)
        if (current && !current.isDestroyed()) this.applyPinnedAspect(deviceId, current)
      }, 180)
    }

    setTimeout(() => {
      if (!window.isDestroyed() && this.forcedBounds.has(deviceId)) {
        window.setBounds(bounds)
      }
    }, 120)

    this.forcedBoundsTimers.set(
      deviceId,
      setTimeout(() => {
        this.forcedBounds.delete(deviceId)
        this.forcedBoundsTimers.delete(deviceId)
      }, 600)
    )
  }

  closeDevice(deviceId: string): void {
    const window = this.deviceWindows.get(deviceId)
    if (window && !window.isDestroyed()) window.close()
  }

  closeCategory(category: DeviceCategory): void {
    const ids = this.deps
      .listDevices()
      .filter((device) => device.category === category)
      .map((device) => device.id)
    for (const id of ids) this.closeDevice(id)
  }

  closeAllDevices(): void {
    for (const id of [...this.deviceWindows.keys()]) this.closeDevice(id)
  }

  forgetDevice(deviceId: string): void {
    this.pinnedIds.delete(deviceId)
    this.pinAspect.delete(deviceId)
    this.pinRestoreBounds.delete(deviceId)
    this.restoreBounds.delete(deviceId)
    this.maximizedIds.delete(deviceId)
    this.fullscreenIds.delete(deviceId)
    this.forcedBounds.delete(deviceId)
    const map = this.pinnedSizeMap()
    if (map[deviceId]) {
      delete map[deviceId]
      this.savePinnedSizeMap(map)
    }
  }

  private pinnedSizeMap(): Record<string, { pinned?: Rect; unpinned?: Rect }> {
    return (
      this.deps.settingsRepo.getJson<Record<string, { pinned?: Rect; unpinned?: Rect }>>(
        'layout.pinnedSizes'
      ) ?? {}
    )
  }

  private savePinnedSizeMap(map: Record<string, { pinned?: Rect; unpinned?: Rect }>): void {
    this.deps.settingsRepo.setJson('layout.pinnedSizes', map)
  }

  setPinned(deviceId: string, pinned: boolean, aspect?: number): void {
    const window = this.deviceWindows.get(deviceId)
    if (!window || window.isDestroyed()) return

    const device = this.deps.listDevices().find((item) => item.id === deviceId)
    const minimum = device ? this.minimumSize(device) : { width: 240, height: 100 }
    const minWidth = minimum.width
    const minHeight = minimum.height
    const map = this.pinnedSizeMap()
    const entry = map[deviceId] ?? {}

    if (pinned) {
      entry.unpinned = window.getBounds()
      map[deviceId] = entry
      this.savePinnedSizeMap(map)

      if (aspect && Number.isFinite(aspect)) this.pinAspect.set(deviceId, aspect)
      window.setMinimumSize(minWidth, minHeight)
      window.setAlwaysOnTop(true, 'floating')
      this.pinnedIds.add(deviceId)
      if (entry.pinned) window.setBounds(entry.pinned)
      this.deps.layouts.save(deviceId, {
        ...(entry.pinned ?? window.getBounds()),
        pinned: true
      })
      this.applyPinnedAspect(deviceId, window)
      return
    }

    entry.pinned = window.getBounds()
    map[deviceId] = entry
    this.savePinnedSizeMap(map)

    this.pinnedIds.delete(deviceId)
    window.setMinimumSize(minWidth, minHeight)
    window.setAlwaysOnTop(false, 'normal')
    this.deps.layouts.save(deviceId, { pinned: false })
    this.pinAspect.delete(deviceId)

    const restore = entry.unpinned ?? this.pinRestoreBounds.get(deviceId)
    if (restore) {
      this.pinRestoreBounds.delete(deviceId)
      this.restoreBounds.delete(deviceId)
      window.setBounds(restore)
      this.deps.layouts.save(deviceId, restore)
    }
  }

  fitDeviceContent(deviceId: string, height: number, pinned: boolean): void {
    const window = this.deviceWindows.get(deviceId)
    if (!window || window.isDestroyed()) return
    const bounds = window.getBounds()
    const chrome = pinned ? 34 : 43
    const nextHeight = Math.min(2000, Math.max(100, Math.ceil(height + chrome)))
    if (Math.abs(bounds.height - nextHeight) <= 2) return
    window.setBounds({ ...bounds, height: nextHeight })
    this.deps.layouts.save(deviceId, { ...bounds, height: nextHeight, pinned })
  }

  private applyPinnedAspect(deviceId: string, window: BrowserWindow): void {
    if (this.fullscreenIds.has(deviceId) || this.maximizedIds.has(deviceId)) return
    const aspect = this.pinAspect.get(deviceId)
    if (!aspect || !Number.isFinite(aspect)) return

    const current = window.getBounds()
    const display = screen.getDisplayMatching(current)
    const area = display.workArea
    const minWidth = 320
    const minHeight = 180

    let width = current.width
    let height = Math.round(width / aspect)

    if (height > area.height) {
      height = area.height
      width = Math.round(height * aspect)
    }
    if (width > area.width) {
      width = area.width
      height = Math.round(width / aspect)
    }
    if (height < minHeight) {
      height = minHeight
      width = Math.round(height * aspect)
    }
    if (width < minWidth) {
      width = minWidth
      height = Math.round(width / aspect)
    }

    width = Math.min(area.width, Math.max(minWidth, width))
    height = Math.min(area.height, Math.max(minHeight, height))

    const target = {
      x: Math.min(Math.max(current.x, area.x), area.x + area.width - width),
      y: Math.min(Math.max(current.y, area.y), area.y + area.height - height),
      width,
      height
    }

    if (
      Math.abs(target.x - current.x) <= 1 &&
      Math.abs(target.y - current.y) <= 1 &&
      Math.abs(target.width - current.width) <= 1 &&
      Math.abs(target.height - current.height) <= 1
    ) {
      return
    }

    window.setBounds(target)
  }

  toggleFullscreen(deviceId: string): boolean {
    const window = this.deviceWindows.get(deviceId)
    if (!window || window.isDestroyed()) return false

    if (this.fullscreenIds.has(deviceId)) {
      this.exitFullscreen(deviceId, window)
      return false
    }

    this.enterFullscreen(deviceId, window)
    return true
  }

  toggleMaximize(deviceId: string): boolean {
    const window = this.deviceWindows.get(deviceId)
    if (!window || window.isDestroyed()) return false

    if (this.fullscreenIds.has(deviceId)) {
      this.exitFullscreen(deviceId, window)
    }

    if (this.maximizedIds.has(deviceId)) {
      this.exitMaximized(deviceId, window)
      return false
    }

    this.enterMaximized(deviceId, window)
    return true
  }

  private enterFullscreen(deviceId: string, window: BrowserWindow): void {
    if (this.fullscreenIds.has(deviceId)) return

    const normal = this.restoreBounds.get(deviceId) ?? window.getBounds()
    this.restoreBounds.set(deviceId, normal)

    if (this.maximizedIds.delete(deviceId)) {
      window.webContents.send(IPC_CHANNEL.WINDOW_MAXIMIZED, { maximized: false })
    }

    this.fullscreenIds.add(deviceId)
    const display = screen.getDisplayMatching(normal)

    window.setResizable(false)
    window.setMovable(false)
    window.setAlwaysOnTop(true, 'screen-saver')
    window.setFullScreen(true)
    window.focus()

    setTimeout(() => {
      if (window.isDestroyed() || !this.fullscreenIds.has(deviceId)) return
      const bounds = window.getBounds()
      if (bounds.width < display.bounds.width - 4 || bounds.height < display.bounds.height - 4) {
        window.setBounds(display.bounds)
      }
    }, 160)

    window.webContents.send(IPC_CHANNEL.WINDOW_FULLSCREEN, { fullscreen: true })
    this.deps.layouts.save(deviceId, normal)
  }

  private exitFullscreen(deviceId: string, window: BrowserWindow): void {
    if (!this.fullscreenIds.has(deviceId)) return

    this.fullscreenIds.delete(deviceId)
    const normal = this.restoreBounds.get(deviceId)

    window.setFullScreen(false)
    window.setResizable(true)
    window.setMovable(true)

    const pinned = this.deps.layouts.get(deviceId)?.pinned ?? false
    window.setAlwaysOnTop(pinned, pinned ? 'floating' : 'normal')

    if (normal) {
      window.setBounds(normal)
      this.deps.layouts.save(deviceId, normal)

      setTimeout(() => {
        if (this.forcedBounds.has(deviceId)) return
        if (
          !window.isDestroyed() &&
          !this.fullscreenIds.has(deviceId) &&
          !this.maximizedIds.has(deviceId)
        ) {
          window.setBounds(normal)
        }
        if (!this.fullscreenIds.has(deviceId) && !this.maximizedIds.has(deviceId)) {
          this.restoreBounds.delete(deviceId)
        }
      }, 220)
    }

    window.webContents.send(IPC_CHANNEL.WINDOW_FULLSCREEN, { fullscreen: false })
  }

  private enterMaximized(deviceId: string, window: BrowserWindow): void {
    const normal = this.restoreBounds.get(deviceId) ?? window.getBounds()
    this.restoreBounds.set(deviceId, normal)
    this.maximizedIds.add(deviceId)

    const display = screen.getDisplayMatching(normal)
    window.setResizable(false)
    window.setMovable(false)
    window.setBounds(display.workArea)
    window.focus()

    window.webContents.send(IPC_CHANNEL.WINDOW_MAXIMIZED, { maximized: true })
    this.deps.layouts.save(deviceId, normal)
  }

  private exitMaximized(deviceId: string, window: BrowserWindow): void {
    if (!this.maximizedIds.has(deviceId)) return

    this.maximizedIds.delete(deviceId)
    const normal = this.restoreBounds.get(deviceId)
    window.setResizable(true)
    window.setMovable(true)

    if (normal) {
      window.setBounds(normal)
      this.restoreBounds.delete(deviceId)
      this.deps.layouts.save(deviceId, normal)
    }

    window.webContents.send(IPC_CHANNEL.WINDOW_MAXIMIZED, { maximized: false })
  }

  minimizeFor(role: WindowRole, deviceId: string | null): void {
    if (role === 'dock') {
      this.hideDock()
      return
    }
    const window =
      role === 'settings' ? this.settingsWindow : deviceId ? this.deviceWindows.get(deviceId) : null
    if (window && !window.isDestroyed()) window.minimize()
  }

  closeFor(role: WindowRole, deviceId: string | null): void {
    if (role === 'dock') {
      this.hideDock()
      return
    }
    if (role === 'settings') {
      this.closeSettings()
      return
    }
    if (deviceId) this.closeDevice(deviceId)
  }

  openSettings(target: SettingsTarget = {}): void {
    const payload = {
      tab: target.tab ?? 'devices',
      category: target.category,
      deviceId: target.deviceId
    }
    this.settingsTarget = payload

    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      if (this.settingsWindow.isMinimized()) this.settingsWindow.restore()
      this.settingsWindow.show()
      this.settingsWindow.focus()
      const notify = (): void => {
        this.settingsWindow?.webContents.send(IPC_CHANNEL.SETTINGS_NAVIGATE, payload)
      }
      if (this.settingsWindow.webContents.isLoading()) {
        this.settingsWindow.webContents.once('did-finish-load', notify)
      } else {
        notify()
      }
      return
    }

    const window = new BrowserWindow({
      width: 1140,
      height: 800,
      minWidth: 960,
      minHeight: 640,
      frame: false,
      transparent: false,
      backgroundColor: '#0a0e14',
      show: false,
      title: 'DockIoT — Configurações',
      icon: this.deps.iconPath,
      webPreferences: {
        preload: this.deps.preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false
      }
    })

    this.settingsWindow = window
    this.secure(window, 'settings')
    window.center()

    window.once('ready-to-show', () => {
      window.show()
      window.focus()
      this.broadcastOpenWindows()
    })

    window.on('closed', () => {
      this.settingsWindow = null
      this.broadcastOpenWindows()
      this.deps.onSettingsChanged?.()
    })

    this.load(window, 'settings')
  }

  closeSettings(): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) this.settingsWindow.close()
  }

  navigateSettings(payload: SettingsTarget): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.webContents.send(IPC_CHANNEL.SETTINGS_NAVIGATE, payload)
    }
  }

  destroyAll(): void {
    this.setQuitting()
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.destroy()
    }
  }
}
