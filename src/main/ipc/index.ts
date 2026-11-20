import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import type { DockiotRuntime } from '../runtime'
import {
  categorySchema,
  deviceCommandSchema,
  deviceIdSchema,
  deviceInputSchema,
  deviceUpdateSchema,
  dockSizeSchema,
  externalUrlSchema,
  onvifProfilesSchema,
  saveSnapshotSchema,
  settingsPatchSchema,
  streamIdentitySchema,
  testInputSchema,
  videoMotionSchema
} from './validation'

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

const settingsTargetSchema = z.object({
  tab: z.enum(['devices', 'discovery', 'tuya', 'preferences', 'about']).optional(),
  category: z.enum(['camera', 'sensor', 'lighting', 'climate', 'network']).optional(),
  deviceId: z.string().max(80).optional()
})

const settingsNavigateSchema = z.object({
  tab: z.enum(['devices', 'discovery', 'tuya', 'preferences', 'about']),
  category: z.enum(['camera', 'sensor', 'lighting', 'climate', 'network']).optional(),
  deviceId: z.string().max(80).optional()
})

const pathKindSchema = z.enum(['data', 'logs', 'engine'])

export function registerIpc(runtime: DockiotRuntime): void {
  const handle = (channel: string, handler: Handler): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!runtime.windows.getRole(event.sender.id)) {
        throw new Error('Origem não autorizada')
      }
      return handler(event, ...args)
    })
  }

  handle('app:bootstrap', (event) => runtime.bootstrapFor(event.sender.id))

  handle('devices:list', () => runtime.listDevices())
  handle('devices:create', (_event, input) => runtime.createDevice(deviceInputSchema.parse(input)))
  handle('devices:update', (_event, input) => {
    const parsed = deviceUpdateSchema.parse(input)
    return runtime.updateDevice(parsed.id, parsed)
  })
  handle('devices:remove', (_event, input) => {
    const { id } = deviceIdSchema.parse(input)
    runtime.removeDevice(id)
  })
  handle('devices:open', (_event, input) => {
    const { id } = deviceIdSchema.parse(input)
    runtime.openDevice(id)
  })
  handle('devices:close', (_event, input) => {
    const { id } = deviceIdSchema.parse(input)
    runtime.closeDevice(id)
  })
  handle('devices:open-category', (_event, input) => {
    const { category } = categorySchema.parse(input)
    runtime.openCategory(category)
  })
  handle('devices:close-category', (_event, input) => {
    const { category } = categorySchema.parse(input)
    runtime.closeCategory(category)
  })
  handle('devices:stream-state', (_event, input) => {
    const parsed = z
      .object({ id: z.string().min(1).max(80), state: z.enum(['idle', 'connecting', 'live', 'error']) })
      .parse(input)
    runtime.setStreamState(parsed.id, parsed.state)
  })
  handle('devices:command', (_event, input) => {
    const parsed = deviceCommandSchema.parse(input)
    return runtime.commandDevice(parsed.id, parsed.command)
  })
  handle('devices:test', (_event, input) => {
    const { id } = deviceIdSchema.parse(input)
    return runtime.testDevice(id)
  })
  handle('devices:test-input', (_event, input) => runtime.testInput(testInputSchema.parse(input)))
  handle('devices:snapshot', (_event, input) => {
    const { id } = deviceIdSchema.parse(input)
    return runtime.snapshot(id)
  })
  handle('devices:remove-demos', () => runtime.removeDemos())
  handle('devices:restore-demos', () => runtime.restoreDemos())

  handle('events:video-motion', (_event, input) => {
    const parsed = videoMotionSchema.parse(input)
    runtime.reportVideoMotion(parsed.deviceId, parsed.active)
  })
  handle('events:test', () => runtime.simulateCameraEvent())

  handle('tuya:status', () => runtime.tuya.getStatus())
  handle('tuya:start-login', (_event, input) => {
    const parsed = z.object({ userCode: z.string().trim().min(4).max(120) }).parse(input)
    return runtime.tuya.startLogin(parsed.userCode)
  })
  handle('tuya:poll-login', () => runtime.tuya.pollLogin())
  handle('tuya:sync', () => runtime.tuya.sync())
  handle('tuya:logout', () => runtime.tuya.logout())

  handle('discovery:start', () => runtime.startDiscovery())
  handle('discovery:stop', () => runtime.stopDiscovery())
  handle('discovery:state', () => runtime.getDiscoveryState())
  handle('discovery:profiles', (_event, input) => {
    const parsed = onvifProfilesSchema.parse(input)
    return runtime.resolveProfiles(parsed.xaddr, parsed.credentials, parsed.profileToken)
  })

  handle('streams:start', (_event, input) => {
    const parsed = deviceIdSchema.parse(input)
    return runtime.startStream(parsed.id)
  })
  handle('streams:stop', (_event, input) => {
    const parsed = deviceIdSchema.parse(input)
    return runtime.stopStream(parsed.id)
  })
  handle('streams:offer', (_event, input) => {
    const parsed = streamIdentitySchema.parse(input)
    return runtime.offer(parsed.deviceId, parsed.sdp)
  })

  handle('settings:get', () => runtime.getSettings())
  handle('settings:update', (_event, input) => runtime.updateSettings(settingsPatchSchema.parse(input)))
  handle('settings:open', (_event, input) => runtime.openSettings(settingsTargetSchema.parse(input ?? {})))
  handle('settings:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
  handle('settings:navigate', (_event, input) => {
    runtime.windows.navigateSettings(settingsNavigateSchema.parse(input))
  })

  handle('engine:status', () => runtime.getEngineStatus())
  handle('engine:install', () => runtime.installEngine())
  handle('engine:choose-binary', (event) =>
    runtime.chooseEngineBinary(BrowserWindow.fromWebContents(event.sender))
  )
  handle('engine:restart', () => runtime.restartEngine())
  handle('engine:open-logs', () => runtime.openPath('logs'))

  handle('dock:hide', () => runtime.windows.hideDock())
  handle('dock:toggle', () => runtime.windows.toggleDock())
  handle('dock:resize', (_event, input) => {
    const size = dockSizeSchema.parse(input)
    runtime.windows.resizeDock(size.width, size.height)
  })

  handle('windows:minimize', (event) => {
    const role = runtime.windows.getRole(event.sender.id)
    runtime.windows.minimizeFor(role?.role ?? 'device', role?.deviceId ?? null)
  })
  handle('windows:close', (event) => {
    const role = runtime.windows.getRole(event.sender.id)
    runtime.windows.closeFor(role?.role ?? 'device', role?.deviceId ?? null)
  })
  handle('windows:fullscreen', (event) => {
    const role = runtime.windows.getRole(event.sender.id)
    if (!role?.deviceId) return false
    return runtime.windows.toggleFullscreen(role.deviceId)
  })
  handle('windows:maximize', (event) => {
    const role = runtime.windows.getRole(event.sender.id)
    if (!role?.deviceId) return false
    return runtime.windows.toggleMaximize(role.deviceId)
  })
  handle('windows:pinned', (event, input) => {
    const role = runtime.windows.getRole(event.sender.id)
    const parsed = z
      .object({ pinned: z.boolean(), aspect: z.number().min(0.4).max(4).optional() })
      .parse(input)
    if (role?.deviceId) runtime.windows.setPinned(role.deviceId, parsed.pinned, parsed.aspect)
  })
  handle('windows:fit-content', (event, input) => {
    const role = runtime.windows.getRole(event.sender.id)
    const parsed = z
      .object({ height: z.number().min(80).max(2000), pinned: z.boolean() })
      .parse(input)
    if (role?.deviceId) {
      runtime.windows.fitDeviceContent(role.deviceId, parsed.height, parsed.pinned)
    }
  })

  handle('app:quit', () => runtime.quit())
  handle('app:open-external', (_event, input) => runtime.openExternal(externalUrlSchema.parse(input)))
  handle('app:open-path', (_event, input) => runtime.openPath(pathKindSchema.parse(input)))
  handle('app:save-snapshot', (event, input) => {
    const parsed = saveSnapshotSchema.parse(input)
    return runtime.saveSnapshot(BrowserWindow.fromWebContents(event.sender), parsed.dataUrl, parsed.suggestedName)
  })
  handle('app:shortcut-state', () => runtime.getShortcutState())
}
