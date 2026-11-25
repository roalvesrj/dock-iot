import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import type { WindowRole } from '@shared/types'
import type { DockiotRuntime } from '../runtime'
import {
  apiRequestSchema,
  categorySchema,
  deviceCommandSchema,
  deviceIdSchema,
  deviceInputSchema,
  deviceUpdateSchema,
  dockSizeSchema,
  externalUrlSchema,
  onvifProfilesSchema,
  rokuProbeSchema,
  saveSnapshotSchema,
  settingsPatchSchema,
  streamIdentitySchema,
  testInputSchema,
  videoMotionSchema
} from './validation'

type Handler = (event: IpcMainInvokeEvent, context: WindowContext, ...args: unknown[]) => unknown

interface WindowContext {
  role: WindowRole
  deviceId: string | null
}

type RoleSet = readonly WindowRole[]

const ALL_ROLES: RoleSet = ['dock', 'device', 'settings']
const MANAGE_ROLES: RoleSet = ['dock', 'settings']
const SETTINGS_ROLES: RoleSet = ['settings']
const DEVICE_ROLES: RoleSet = ['device']
const DEVICE_OR_SETTINGS: RoleSet = ['device', 'settings']

const settingsTabSchema = z.enum(['devices', 'discovery', 'tuya', 'preferences', 'about'])

const settingsTargetSchema = z.object({
  tab: settingsTabSchema.optional(),
  category: z.enum(['camera', 'sensor', 'lighting', 'climate', 'network', 'media']).optional(),
  deviceId: z.string().max(80).optional()
})

const settingsNavigateSchema = z.object({
  tab: settingsTabSchema,
  category: z.enum(['camera', 'sensor', 'lighting', 'climate', 'network', 'media']).optional(),
  deviceId: z.string().max(80).optional()
})

const streamStateSchema = z.object({
  id: z.string().min(1).max(80),
  state: z.enum(['idle', 'connecting', 'live', 'error'])
})

const pathKindSchema = z.enum(['data', 'logs', 'engine'])

export function registerIpc(runtime: DockiotRuntime): void {
  const contextFor = (event: IpcMainInvokeEvent): WindowContext => {
    const context = runtime.windows.getRole(event.sender.id)
    if (!context) throw new Error('Origem não autorizada')
    return context
  }

  const handle = (channel: string, roles: RoleSet, handler: Handler): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      const context = contextFor(event)
      if (!roles.includes(context.role)) {
        throw new Error('Operação não permitida para esta janela')
      }
      return handler(event, context, ...args)
    })
  }

  const assertDeviceScope = (context: WindowContext, deviceId: string): void => {
    if (context.role === 'device' && context.deviceId !== deviceId) {
      throw new Error('Acesso restrito ao dispositivo desta janela')
    }
  }

  handle('app:bootstrap', ALL_ROLES, (event) => runtime.bootstrapFor(event.sender.id))

  handle('devices:list', MANAGE_ROLES, () => runtime.listDevices())
  handle('devices:create', MANAGE_ROLES, (_event, _context, input) =>
    runtime.createDevice(deviceInputSchema.parse(input))
  )
  handle('devices:update', MANAGE_ROLES, (_event, _context, input) => {
    const parsed = deviceUpdateSchema.parse(input)
    return runtime.updateDevice(parsed.id, parsed)
  })
  handle('devices:remove', MANAGE_ROLES, (_event, _context, input) => {
    const { id } = deviceIdSchema.parse(input)
    runtime.removeDevice(id)
  })
  handle('devices:open', MANAGE_ROLES, (_event, _context, input) => {
    const { id } = deviceIdSchema.parse(input)
    runtime.openDevice(id)
  })
  handle('devices:close', MANAGE_ROLES, (_event, _context, input) => {
    const { id } = deviceIdSchema.parse(input)
    runtime.closeDevice(id)
  })
  handle('devices:open-category', MANAGE_ROLES, (_event, _context, input) => {
    const { category } = categorySchema.parse(input)
    runtime.openCategory(category)
  })
  handle('devices:close-category', MANAGE_ROLES, (_event, _context, input) => {
    const { category } = categorySchema.parse(input)
    runtime.closeCategory(category)
  })
  handle('devices:stream-state', DEVICE_ROLES, (_event, context, input) => {
    const parsed = streamStateSchema.parse(input)
    assertDeviceScope(context, parsed.id)
    runtime.setStreamState(parsed.id, parsed.state)
  })
  handle('devices:command', DEVICE_ROLES, (_event, context, input) => {
    const parsed = deviceCommandSchema.parse(input)
    assertDeviceScope(context, parsed.id)
    return runtime.commandDevice(parsed.id, parsed.command)
  })
  handle('devices:test', MANAGE_ROLES, (_event, _context, input) => {
    const { id } = deviceIdSchema.parse(input)
    return runtime.testDevice(id)
  })
  handle('devices:test-input', MANAGE_ROLES, (_event, _context, input) =>
    runtime.testInput(testInputSchema.parse(input))
  )
  handle('devices:snapshot', DEVICE_ROLES, (_event, context, input) => {
    const { id } = deviceIdSchema.parse(input)
    assertDeviceScope(context, id)
    return runtime.snapshot(id)
  })
  handle('devices:remove-demos', MANAGE_ROLES, () => runtime.removeDemos())
  handle('devices:restore-demos', MANAGE_ROLES, () => runtime.restoreDemos())

  handle('events:video-motion', ['dock', 'device'], (_event, context, input) => {
    const parsed = videoMotionSchema.parse(input)
    assertDeviceScope(context, parsed.deviceId)
    runtime.reportVideoMotion(parsed.deviceId, parsed.active)
  })
  handle('events:test', MANAGE_ROLES, () => runtime.simulateCameraEvent())

  handle('tuya:status', MANAGE_ROLES, () => runtime.tuya.getStatus())
  handle('tuya:start-login', SETTINGS_ROLES, (_event, _context, input) => {
    const parsed = z.object({ userCode: z.string().trim().min(4).max(120) }).parse(input)
    return runtime.tuya.startLogin(parsed.userCode)
  })
  handle('tuya:poll-login', SETTINGS_ROLES, () => runtime.tuya.pollLogin())
  handle('tuya:sync', SETTINGS_ROLES, () => runtime.tuya.sync())
  handle('tuya:logout', SETTINGS_ROLES, () => runtime.tuya.logout())
  handle('tuya:discover-lan', MANAGE_ROLES, () => runtime.discoverTuyaLan())

  handle('discovery:start', SETTINGS_ROLES, () => runtime.startDiscovery())
  handle('discovery:stop', SETTINGS_ROLES, () => runtime.stopDiscovery())
  handle('discovery:state', SETTINGS_ROLES, () => runtime.getDiscoveryState())
  handle('discovery:profiles', SETTINGS_ROLES, (_event, _context, input) => {
    const parsed = onvifProfilesSchema.parse(input)
    return runtime.resolveProfiles(parsed.xaddr, parsed.credentials, parsed.profileToken)
  })

  handle('roku:info', DEVICE_OR_SETTINGS, (_event, context, input) => {
    const { id } = deviceIdSchema.parse(input)
    assertDeviceScope(context, id)
    return runtime.getRokuInfo(id)
  })
  handle('roku:apps', DEVICE_OR_SETTINGS, (_event, context, input) => {
    const { id } = deviceIdSchema.parse(input)
    assertDeviceScope(context, id)
    return runtime.getRokuApps(id)
  })
  handle('roku:probe', MANAGE_ROLES, (_event, _context, input) =>
    runtime.probeRoku(rokuProbeSchema.parse(input))
  )
  handle('roku:discover', MANAGE_ROLES, () => runtime.discoverRoku())
  handle('smarttv:discover', MANAGE_ROLES, () => runtime.discoverSmartTvs())
  handle('starlink:discover', MANAGE_ROLES, () => runtime.discoverStarlink())
  handle('starlink:open-diagnostics', DEVICE_ROLES, (_event, context, input) => {
    const { id } = deviceIdSchema.parse(input)
    assertDeviceScope(context, id)
    return runtime.openStarlinkDiagnostics(id)
  })
  handle('api:preview', MANAGE_ROLES, (_event, _context, input) =>
    runtime.previewApi(apiRequestSchema.parse(input))
  )
  handle('api:test', MANAGE_ROLES, (_event, _context, input) =>
    runtime.previewApi(apiRequestSchema.parse(input))
  )
  handle('integrations:tuya-status', DEVICE_ROLES, (_event, context, input) => {
    const { id } = deviceIdSchema.parse(input)
    assertDeviceScope(context, id)
    return runtime.getTuyaAccountStatus(id)
  })
  handle('integrations:tuya-sync', DEVICE_ROLES, (_event, context, input) => {
    const { id } = deviceIdSchema.parse(input)
    assertDeviceScope(context, id)
    return runtime.syncTuyaAccount(id)
  })

  handle('streams:start', DEVICE_ROLES, (_event, context, input) => {
    const parsed = deviceIdSchema.parse(input)
    assertDeviceScope(context, parsed.id)
    return runtime.startStream(parsed.id)
  })
  handle('streams:stop', DEVICE_ROLES, (_event, context, input) => {
    const parsed = deviceIdSchema.parse(input)
    assertDeviceScope(context, parsed.id)
    return runtime.stopStream(parsed.id)
  })
  handle('streams:offer', DEVICE_ROLES, (_event, context, input) => {
    const parsed = streamIdentitySchema.parse(input)
    assertDeviceScope(context, parsed.deviceId)
    return runtime.offer(parsed.deviceId, parsed.sdp)
  })

  handle('settings:get', MANAGE_ROLES, () => runtime.getSettings())
  handle('settings:update', MANAGE_ROLES, (_event, _context, input) =>
    runtime.updateSettings(settingsPatchSchema.parse(input))
  )
  handle('settings:open', ALL_ROLES, (_event, _context, input) =>
    runtime.openSettings(settingsTargetSchema.parse(input ?? {}))
  )
  handle('settings:close', SETTINGS_ROLES, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
  handle('settings:navigate', MANAGE_ROLES, (_event, _context, input) => {
    runtime.windows.navigateSettings(settingsNavigateSchema.parse(input))
  })

  handle('engine:status', ALL_ROLES, () => runtime.getEngineStatus())
  handle('engine:install', DEVICE_OR_SETTINGS, () => runtime.installEngine())
  handle('engine:choose-binary', SETTINGS_ROLES, (event) =>
    runtime.chooseEngineBinary(BrowserWindow.fromWebContents(event.sender))
  )
  handle('engine:restart', SETTINGS_ROLES, () => runtime.restartEngine())
  handle('engine:open-logs', SETTINGS_ROLES, () => runtime.openPath('logs'))

  handle('dock:hide', ['dock'], () => runtime.windows.hideDock())
  handle('dock:toggle', ['dock'], () => runtime.windows.toggleDock())
  handle('dock:resize', ['dock'], (_event, _context, input) => {
    const size = dockSizeSchema.parse(input)
    runtime.windows.resizeDock(size.width, size.height)
  })

  handle('windows:minimize', ALL_ROLES, (event) => {
    const role = runtime.windows.getRole(event.sender.id)
    runtime.windows.minimizeFor(role?.role ?? 'device', role?.deviceId ?? null)
  })
  handle('windows:close', ALL_ROLES, (event) => {
    const role = runtime.windows.getRole(event.sender.id)
    runtime.windows.closeFor(role?.role ?? 'device', role?.deviceId ?? null)
  })
  handle('windows:fullscreen', DEVICE_ROLES, (_event, context) => {
    if (!context.deviceId) return false
    return runtime.windows.toggleFullscreen(context.deviceId)
  })
  handle('windows:maximize', DEVICE_ROLES, (_event, context) => {
    if (!context.deviceId) return false
    return runtime.windows.toggleMaximize(context.deviceId)
  })
  handle('windows:pinned', DEVICE_ROLES, (_event, context, input) => {
    const parsed = z
      .object({ pinned: z.boolean(), aspect: z.number().min(0.4).max(4).optional() })
      .parse(input)
    if (context.deviceId) runtime.windows.setPinned(context.deviceId, parsed.pinned, parsed.aspect)
  })
  handle('windows:fit-content', DEVICE_ROLES, (_event, context, input) => {
    const parsed = z
      .object({ height: z.number().min(80).max(2000), pinned: z.boolean() })
      .parse(input)
    if (context.deviceId) {
      runtime.windows.fitDeviceContent(context.deviceId, parsed.height, parsed.pinned)
    }
  })

  handle('app:quit', MANAGE_ROLES, () => runtime.quit())
  handle('app:open-external', MANAGE_ROLES, (_event, _context, input) =>
    runtime.openExternal(externalUrlSchema.parse(input))
  )
  handle('app:open-path', SETTINGS_ROLES, (_event, _context, input) =>
    runtime.openPath(pathKindSchema.parse(input))
  )
  handle('app:save-snapshot', DEVICE_OR_SETTINGS, (event, _context, input) => {
    const parsed = saveSnapshotSchema.parse(input)
    return runtime.saveSnapshot(
      BrowserWindow.fromWebContents(event.sender),
      parsed.dataUrl,
      parsed.suggestedName
    )
  })
  handle('app:shortcut-state', ALL_ROLES, () => runtime.getShortcutState())
}
