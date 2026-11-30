import { WINDOW_ROLE } from '@shared/constants'
import type { WindowRole } from '@shared/types'

export interface WindowScope {
  role: WindowRole
  deviceId: string | null
}

export interface EventScope {
  roles?: readonly WindowRole[]
  deviceId?: string
}

/**
 * Uma janela de dispositivo só recebe eventos do próprio dispositivo. Dock e
 * settings podem receber eventos globais. Quando `roles` é informado, ele
 * ainda restringe o papel da janela.
 */
export function eventReachesWindow(target: WindowScope, scope: EventScope): boolean {
  if (scope.roles && !scope.roles.includes(target.role)) return false
  if (scope.deviceId && target.role === WINDOW_ROLE.DEVICE && target.deviceId !== scope.deviceId) {
    return false
  }
  return true
}
