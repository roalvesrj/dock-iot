import type {
  CameraEventPayload,
  CameraEventSource,
  CameraEventType,
  EventsState
} from '@shared/types'
import { parseStreamUrl } from '@shared/url'
import type { DevicesRepository, StoredDevice } from '../db/devices'
import { decryptSecret } from './secrets'
import { DahuaEventSource } from './events/dahua'
import { OnvifEventSource } from './events/onvif'
import type { ParsedCameraEvent } from './events/parse'

const EVENT_HOLD_MS = 6000
const RETRY_MS = 60_000

interface CameraEventServiceOptions {
  devices: DevicesRepository
  onEvent: (payload: CameraEventPayload) => void
  onState: (
    deviceId: string,
    state: EventsState,
    source: CameraEventSource | null,
    error: string | null
  ) => void
  onLog?: (message: string) => void
}

interface ActiveEvent {
  type: CameraEventType
  expiresAt: number
}

interface DeviceSession {
  fingerprint: string
  stopped: boolean
  starting: boolean
  sourceKind: CameraEventSource | null
  dahua: DahuaEventSource | null
  onvif: OnvifEventSource | null
  active: ActiveEvent | null
  holdTimer: NodeJS.Timeout | null
  retryTimer: NodeJS.Timeout | null
  eventsState: EventsState
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Tempo esgotado ao conectar eventos')),
      timeoutMs
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function hostFor(device: StoredDevice): string | null {
  return device.host?.trim() || parseStreamUrl(device.streamUrl)?.host || null
}

function fingerprintFor(device: StoredDevice): string {
  return [
    device.id,
    hostFor(device) ?? '',
    device.username ?? '',
    device.passwordEnc ?? '',
    device.onvifXaddr ?? '',
    device.streamUrl ?? '',
    device.sourceType,
    device.category
  ].join('|')
}

export class CameraEventService {
  private readonly sessions = new Map<string, DeviceSession>()
  private stopped = false

  constructor(private readonly options: CameraEventServiceOptions) {}

  start(): void {
    this.stopped = false
    this.sync()
  }

  sync(): void {
    if (this.stopped) return
    const devices = this.options.devices.list().filter((device) => {
      return device.category === 'camera' && !device.isDemo
    })
    const currentIds = new Set(devices.map((device) => device.id))

    for (const [id, session] of this.sessions) {
      if (!currentIds.has(id)) this.stopSession(id, session)
    }

    for (const device of devices) {
      const fingerprint = fingerprintFor(device)
      const existing = this.sessions.get(device.id)
      if (existing && existing.fingerprint === fingerprint) continue
      if (existing) this.stopSession(device.id, existing)
      const session: DeviceSession = {
        fingerprint,
        stopped: false,
        starting: false,
        sourceKind: null,
        dahua: null,
        onvif: null,
        active: null,
        holdTimer: null,
        retryTimer: null,
        eventsState: 'idle'
      }
      this.sessions.set(device.id, session)
      void this.startSession(device, session)
    }
  }

  stop(): void {
    this.stopped = true
    for (const [id, session] of [...this.sessions]) this.stopSession(id, session)
    this.sessions.clear()
  }

  reportVideoMotion(deviceId: string, active: boolean): void {
    if (!active || this.stopped) return

    let session = this.sessions.get(deviceId)
    if (!session) {
      const device = this.options.devices.get(deviceId)
      if (!device) return
      session = {
        fingerprint: fingerprintFor(device),
        stopped: false,
        starting: false,
        sourceKind: null,
        dahua: null,
        onvif: null,
        active: null,
        holdTimer: null,
        retryTimer: null,
        eventsState: 'idle'
      }
      this.sessions.set(deviceId, session)
    }

    if (session.sourceKind === 'dahua' || session.sourceKind === 'onvif') return

    if (session.sourceKind !== 'video') {
      session.sourceKind = 'video'
      this.setState(deviceId, session, 'video', 'video', null)
    }
    this.trigger(deviceId, session, 'motion', 'video')
  }

  simulate(deviceIds: string[]): boolean {
    let triggered = false
    for (const deviceId of deviceIds) {
      const device = this.options.devices.get(deviceId)
      if (!device || device.category !== 'camera') continue

      let session = this.sessions.get(deviceId)
      if (!session) {
        session = {
          fingerprint: fingerprintFor(device),
          stopped: false,
          starting: false,
          sourceKind: 'video',
          dahua: null,
          onvif: null,
          active: null,
          holdTimer: null,
          retryTimer: null,
          eventsState: 'idle'
        }
        this.sessions.set(deviceId, session)
      }
      const source = session.sourceKind ?? 'video'
      this.trigger(deviceId, session, 'motion', source)
      triggered = true
    }
    return triggered
  }

  private stopSession(deviceId: string, session: DeviceSession): void {
    session.stopped = true
    session.dahua?.stop()
    session.onvif?.stop()
    session.dahua = null
    session.onvif = null
    if (session.holdTimer) clearTimeout(session.holdTimer)
    if (session.retryTimer) clearTimeout(session.retryTimer)
    session.holdTimer = null
    session.retryTimer = null
    if (session.active) {
      session.active = null
      this.options.onEvent({
        deviceId,
        type: 'motion',
        active: false,
        source: session.sourceKind ?? 'video',
        at: new Date().toISOString()
      })
    }
    if (this.sessions.get(deviceId) === session) this.sessions.delete(deviceId)
  }

  private setState(
    deviceId: string,
    session: DeviceSession,
    state: EventsState,
    source: CameraEventSource | null,
    error: string | null
  ): void {
    if (session.stopped || this.sessions.get(deviceId) !== session) return
    session.eventsState = state
    this.options.onState(deviceId, state, source, error)
  }

  private async startSession(device: StoredDevice, session: DeviceSession): Promise<void> {
    if (session.starting || session.stopped) return
    session.starting = true

    const host = hostFor(device)
    const username = device.username?.trim() || ''
    const password = decryptSecret(device.passwordEnc) ?? ''

    if (!host || !username) {
      this.setState(
        device.id,
        session,
        'unsupported',
        null,
        'Sem host ou credenciais para eventos; use detecção local por vídeo'
      )
      session.starting = false
      return
    }

    this.setState(device.id, session, 'connecting', null, null)

    const onEvent = (event: ParsedCameraEvent, source: CameraEventSource): void => {
      if (session.stopped || this.sessions.get(device.id) !== session) return
      this.handleSourceEvent(device.id, session, event, source)
    }
    const onError = (message: string, source: CameraEventSource): void => {
      if (session.stopped || this.sessions.get(device.id) !== session) return
      this.options.onLog?.(`[eventos:${source}] ${device.name}: ${message}`)
      this.setState(device.id, session, 'error', source, message)
      session.dahua?.stop()
      session.onvif?.stop()
      session.dahua = null
      session.onvif = null
      session.sourceKind = null
      this.scheduleRetry(device, session)
    }

    try {
      const dahua = new DahuaEventSource({
        host,
        port: 80,
        username,
        password,
        onEvent: (event) => onEvent(event, 'dahua'),
        onError: (message) => onError(message, 'dahua')
      })
      const dahuaOk = await withTimeout(dahua.start(), 9000).catch(() => false)
      if (session.stopped) {
        dahua.stop()
        return
      }
      if (dahuaOk) {
        session.dahua = dahua
        session.sourceKind = 'dahua'
        this.setState(device.id, session, 'subscribed', 'dahua', null)
        session.starting = false
        return
      }
      dahua.stop()
    } catch {
      // tenta ONVIF
    }

    try {
      const xaddr = device.onvifXaddr?.trim() || `http://${host}/onvif/device_service`
      const onvif = new OnvifEventSource({
        xaddr,
        credentials: { username, password },
        onEvent: (event) => onEvent(event, 'onvif'),
        onError: (message) => onError(message, 'onvif')
      })
      const onvifOk = await withTimeout(onvif.start(), 15_000).catch(() => false)
      if (session.stopped) {
        onvif.stop()
        return
      }
      if (onvifOk) {
        session.onvif = onvif
        session.sourceKind = 'onvif'
        this.setState(device.id, session, 'subscribed', 'onvif', null)
        session.starting = false
        return
      }
      onvif.stop()
    } catch {
      // sem eventos de servidor
    }

    session.starting = false
    this.setState(
      device.id,
      session,
      'unsupported',
      null,
      'Nenhum evento ONVIF/Dahua disponível; use detecção local por vídeo'
    )
    this.scheduleRetry(device, session, 2 * RETRY_MS)
  }

  private scheduleRetry(device: StoredDevice, session: DeviceSession, delay = RETRY_MS): void {
    if (session.stopped || session.retryTimer) return
    session.retryTimer = setTimeout(() => {
      session.retryTimer = null
      if (session.stopped) return
      void this.startSession(device, session)
    }, delay)
    session.retryTimer.unref?.()
  }

  private handleSourceEvent(
    deviceId: string,
    session: DeviceSession,
    event: ParsedCameraEvent,
    source: CameraEventSource
  ): void {
    if (!event.active) return
    this.trigger(deviceId, session, event.type, source)
  }

  private trigger(
    deviceId: string,
    session: DeviceSession,
    type: CameraEventType,
    source: CameraEventSource
  ): void {
    const now = Date.now()
    const wasActive = Boolean(session.active)
    const typeChanged = session.active?.type !== type
    session.active = { type, expiresAt: now + EVENT_HOLD_MS }

    if (session.holdTimer) clearTimeout(session.holdTimer)
    session.holdTimer = setTimeout(() => {
      session.holdTimer = null
      if (!session.active || session.active.expiresAt > Date.now()) return
      session.active = null
      this.options.onEvent({
        deviceId,
        type,
        active: false,
        source,
        at: new Date().toISOString()
      })
    }, EVENT_HOLD_MS)
    session.holdTimer.unref?.()

    if (!wasActive || typeChanged) {
      this.options.onEvent({
        deviceId,
        type,
        active: true,
        source,
        at: new Date().toISOString()
      })
    }
  }
}
