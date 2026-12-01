import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  app,
  dialog,
  Menu,
  nativeImage,
  session,
  shell,
  Tray,
  type MenuItemConstructorOptions
} from 'electron'
import { APP_DISPLAY_NAME, APP_NAME } from '@shared/constants'
import { registerIpc } from './ipc'
import { DockiotRuntime } from './runtime'

let runtime: DockiotRuntime | null = null
let tray: Tray | null = null
let disposing = false

app.setName(APP_NAME)
if (process.platform === 'win32') app.setAppUserModelId('dev.dockiot.app')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

if (process.env.DOCKIOT_USER_DATA) {
  mkdirSync(process.env.DOCKIOT_USER_DATA, { recursive: true })
  app.setPath('userData', process.env.DOCKIOT_USER_DATA)
}

function resolveIconPath(): string {
  const candidates = app.isPackaged
    ? [
        join(process.resourcesPath, 'icon.png'),
        join(process.resourcesPath, 'resources', 'icon.png')
      ]
    : [join(app.getAppPath(), 'build', 'icon.png'), join(app.getAppPath(), 'resources', 'icon.png')]
  return candidates.find((candidate) => existsSync(candidate)) ?? ''
}

function buildTrayMenu(): Menu {
  const settings = runtime?.getSettings()
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Mostrar / ocultar dock',
      click: () => runtime?.windows.toggleDock()
    },
    {
      label: 'Abrir câmeras',
      click: () => runtime?.openCategory('camera')
    },
    {
      label: 'Configurações…',
      accelerator: 'CmdOrCtrl+,',
      click: () => runtime?.openSettings()
    },
    { type: 'separator' },
    {
      label: 'Fechar janelas de dispositivos',
      click: () => runtime?.windows.closeAllDevices()
    },
    {
      label: settings?.launchAtLogin ? 'Desativar início automático' : 'Iniciar com o sistema',
      click: () => {
        void runtime?.updateSettings({ launchAtLogin: !settings?.launchAtLogin })
      }
    },
    {
      label: settings?.alwaysOnTop ? 'Desativar sempre visível' : 'Manter dock sempre visível',
      click: () => {
        void runtime?.updateSettings({ alwaysOnTop: !settings?.alwaysOnTop })
      }
    },
    { type: 'separator' },
    {
      label: `Sair do ${APP_DISPLAY_NAME}`,
      click: () => runtime?.quit()
    }
  ]

  return Menu.buildFromTemplate(template)
}

function createTray(iconPath: string): void {
  try {
    const image = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty()
    const trayImage = image.isEmpty() ? image : image.resize({ width: 20, height: 20 })

    tray = new Tray(trayImage)
    tray.setToolTip(APP_DISPLAY_NAME)
    tray.setContextMenu(buildTrayMenu())
    tray.on('click', () => runtime?.windows.toggleDock())
    tray.on('right-click', () => {
      tray?.setContextMenu(buildTrayMenu())
    })
  } catch (error) {
    console.warn('[DockIoT] Bandeja indisponível neste ambiente:', error)
    tray = null
  }
}

function installSecurityPolicies(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  session.defaultSession.setPermissionCheckHandler(() => false)

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
  })
}

function installApplicationMenu(): void {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
    return
  }

  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function bootstrap(): Promise<void> {
  installSecurityPolicies()
  installApplicationMenu()

  const iconPath = resolveIconPath()
  runtime = new DockiotRuntime({
    userDataPath: app.getPath('userData'),
    version: app.getVersion(),
    preloadPath: join(__dirname, '../preload/index.js'),
    iconPath
  })

  registerIpc(runtime)
  runtime.init()
  createTray(iconPath)

  app.on('activate', () => {
    runtime?.windows.showDock()
  })
}

const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    runtime?.windows.showDock()
  })

  app.whenReady().then(() => {
    bootstrap().catch((error: unknown) => {
      console.error('[DockIoT] Falha ao iniciar:', error)
      dialog.showErrorBox(
        `${APP_DISPLAY_NAME} não conseguiu iniciar`,
        error instanceof Error ? error.message : 'Erro inesperado durante a inicialização.'
      )
      app.quit()
    })
  })

  app.on('window-all-closed', () => {
    // Aplicativo permanece ativo na bandeja.
  })

  app.on('before-quit', () => {
    runtime?.windows.setQuitting()
    if (disposing) return
    disposing = true
    runtime?.dispose()
    tray?.destroy()
    tray = null
  })
}

process.on('uncaughtException', (error) => {
  console.error('[DockIoT] Exceção não tratada:', error)
  // Durante o encerramento, operações assíncronas podem tocar o banco já fechado.
  // Não bloqueia a saída com um diálogo nesse caso.
  if (disposing || !app.isReady()) return
  dialog.showErrorBox(
    `${APP_DISPLAY_NAME} encontrou um erro inesperado`,
    error instanceof Error ? error.message : String(error)
  )
  app.quit()
})

process.on('unhandledRejection', (reason) => {
  console.error('[DockIoT] Promessa rejeitada:', reason)
})
