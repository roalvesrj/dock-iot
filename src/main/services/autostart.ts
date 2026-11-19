import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'

function linuxAutostartFile(): string {
  return join(homedir(), '.config', 'autostart', 'dockiot.desktop')
}

export function applyAutostart(enabled: boolean): void {
  try {
    if (process.platform === 'linux') {
      const file = linuxAutostartFile()
      if (!enabled) {
        rmSync(file, { force: true })
        return
      }

      const executable = process.env.APPIMAGE ?? process.execPath
      const devArgs = app.isPackaged ? '' : ` "${app.getAppPath()}"`
      mkdirSync(join(homedir(), '.config', 'autostart'), { recursive: true })
      const contents = [
        '[Desktop Entry]',
        'Type=Application',
        'Name=DockIoT',
        'Comment=Dock local para dispositivos IoT',
        `Exec="${executable}"${devArgs}`,
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true',
        ''
      ].join('\n')
      writeFileSync(file, contents, 'utf8')
      return
    }

    app.setLoginItemSettings({
      openAtLogin: enabled,
      ...(process.platform === 'win32' && !app.isPackaged
        ? { args: enabled ? [app.getAppPath()] : [] }
        : {})
    })
  } catch (error) {
    console.warn('[DockIoT] Não foi possível ajustar a inicialização automática:', error)
  }
}

export function installedForAutostart(): boolean {
  if (process.platform === 'linux') return existsSync(linuxAutostartFile())
  return app.getLoginItemSettings().openAtLogin
}
