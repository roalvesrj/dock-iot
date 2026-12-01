<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import {
  Activity,
  Camera,
  Car,
  Download,
  Footprints,
  PersonStanding,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Siren,
  TriangleAlert,
  VideoOff,
  Volume2,
  VolumeX
} from '@lucide/vue'
import type {
  Bootstrap,
  CameraEventPayload,
  CameraEventType,
  Device,
  StreamSession,
  VideoEngineStatus
} from '@shared/types'
import { DEVICE_CATEGORY, SOURCE_TYPE } from '@shared/constants'
import { deviceMessages, normalizeLocale } from '../i18n'
import { formatLatency } from '../utils/device'
import { useToast } from '../composables/useToast'
import DeviceChrome from '../components/device/DeviceChrome.vue'
import DemoFeed from '../components/device/DemoFeed.vue'
import DevicePanel from '../components/device/DevicePanel.vue'
import MediaPanel from '../components/device/MediaPanel.vue'
import ApiPanel from '../components/device/ApiPanel.vue'
import MjpegFeed from '../components/device/MjpegFeed.vue'
import StarlinkPanel from '../components/device/StarlinkPanel.vue'
import WebRtcFeed from '../components/device/WebRtcFeed.vue'

const props = defineProps<{ bootstrap: Bootstrap }>()

const deviceT = deviceMessages(normalizeLocale(props.bootstrap.locale))
const { push } = useToast()
const device = shallowRef<Device | null>(props.bootstrap.device)
const session = shallowRef<StreamSession | null>(null)
const phase = shallowRef<'loading' | 'ready' | 'error' | 'unsupported'>('loading')
const errorMessage = shallowRef<string | null>(null)
const isTuyaCamera = computed(
  () =>
    device.value?.category === DEVICE_CATEGORY.CAMERA &&
    device.value.sourceType === SOURCE_TYPE.TUYA
)
const streamState = shallowRef<'idle' | 'connecting' | 'live' | 'error'>(
  props.bootstrap.device?.category === DEVICE_CATEGORY.CAMERA && !isTuyaCamera.value
    ? 'connecting'
    : 'idle'
)
const muted = shallowRef(true)
const hasAudio = shallowRef(false)
const audioChecked = shallowRef(false)
const pinned = shallowRef(props.bootstrap.pinned)
const fullscreen = shallowRef(false)
const maximized = shallowRef(false)
const installing = shallowRef(false)
const installProgress = shallowRef<number | null>(null)
const engineStatus = shallowRef<VideoEngineStatus>(props.bootstrap.engine)
const attempt = shallowRef(0)
const snapshotBusy = shallowRef(false)
const stats = shallowRef<{
  kbps: number | null
  fps: number | null
  width: number | null
  height: number | null
  codec: string | null
} | null>(null)
const motionActive = shallowRef(false)
const eventType = shallowRef<CameraEventType>('motion')
let lastPinAspect: number | null = null

const demoRef = useTemplateRef<{ capture: () => Promise<string | null> }>('demoFeed')
const unsubscribers: Array<() => void> = []
let sessionToken = 0

const isCamera = computed(
  () => device.value?.category === DEVICE_CATEGORY.CAMERA && !isTuyaCamera.value
)
const isCompact = computed(() => {
  const current = device.value
  if (!current) return false
  return current.category !== DEVICE_CATEGORY.CAMERA || isTuyaCamera.value
})
const source = computed(() => session.value?.source ?? null)
const showLoading = computed(
  () =>
    phase.value === 'loading' ||
    (phase.value === 'ready' && streamState.value === 'connecting' && source.value?.mode !== 'demo')
)

const resolutionLabel = computed(() => {
  if (stats.value?.width && stats.value.height) {
    return `${stats.value.width}×${stats.value.height}`
  }
  const configured = device.value?.metadata.resolution
  return typeof configured === 'string' ? configured : '—'
})

const bitrateLabel = computed(() => {
  if (stats.value?.kbps) return `${stats.value.kbps} kbps`
  const telemetry = device.value?.telemetry?.values.bitrateMbps
  if (typeof telemetry === 'number') return `${telemetry.toFixed(1).replace('.', ',')} Mbps`
  return null
})

const canMute = computed(() => source.value?.mode === 'webrtc' && hasAudio.value)
const audioUnavailable = computed(
  () => source.value?.mode === 'webrtc' && audioChecked.value && !hasAudio.value
)
const canSnapshot = computed(
  () =>
    phase.value === 'ready' &&
    (source.value?.mode === 'demo' ||
      source.value?.mode === 'webrtc' ||
      source.value?.mode === 'mjpeg')
)

const eventLabel = computed(() => {
  switch (eventType.value) {
    case 'person':
      return 'Pessoa'
    case 'vehicle':
      return 'Veículo'
    case 'sound':
      return 'Som'
    case 'tamper':
      return 'Sabotagem'
    case 'alarm':
      return 'Alarme'
    case 'motion':
      return 'Movimento'
    default:
      return 'Evento'
  }
})

const eventIcon = computed(() => {
  switch (eventType.value) {
    case 'person':
      return PersonStanding
    case 'vehicle':
      return Car
    case 'sound':
      return Volume2
    case 'tamper':
      return ShieldAlert
    case 'alarm':
      return Siren
    case 'motion':
      return Footprints
    default:
      return Activity
  }
})

const shouldDetectMotion = computed(() => {
  if (!isCamera.value) return false
  const state = device.value?.status.eventsState
  return state === 'unsupported' || state === 'error' || state === 'video'
})

const unsupportedTitle = computed(() => {
  if (source.value?.mode !== 'unsupported') return 'Stream indisponível'
  switch (source.value.code) {
    case 'engine-missing':
      return 'Falta o motor de vídeo'
    case 'no-source':
      return 'Câmera sem endereço'
    case 'not-supported':
      return 'Fonte de vídeo não suportada'
    default:
      return 'Motor de vídeo indisponível'
  }
})

async function setMainStreamState(state: 'idle' | 'connecting' | 'live' | 'error'): Promise<void> {
  if (!device.value) return
  try {
    await window.dockiot.devices.setStreamState(device.value.id, state)
  } catch {
    // a janela pode estar fechando
  }
}

async function loadStream(): Promise<void> {
  if (!device.value || !isCamera.value) {
    phase.value = 'ready'
    return
  }

  const token = ++sessionToken
  const current = device.value
  session.value = null
  phase.value = 'loading'
  errorMessage.value = null
  streamState.value = 'connecting'
  stats.value = null
  hasAudio.value = false
  audioChecked.value = false
  muted.value = true
  await setMainStreamState('connecting')

  try {
    const result = await window.dockiot.streams.start(current.id)
    if (token !== sessionToken) return

    session.value = result
    engineStatus.value = result.engine

    if (result.source.mode === 'unsupported') {
      phase.value = 'unsupported'
      errorMessage.value = result.source.reason
      streamState.value = 'error'
      await setMainStreamState('error')
      return
    }

    phase.value = 'ready'
    if (result.source.mode === 'demo') {
      streamState.value = 'live'
      await setMainStreamState('live')
    }
  } catch (error) {
    if (token !== sessionToken) return
    phase.value = 'error'
    session.value = null
    errorMessage.value = error instanceof Error ? error.message : 'Falha ao abrir o stream'
    streamState.value = 'error'
    await setMainStreamState('error')
  }
}

async function retry(): Promise<void> {
  attempt.value += 1
  errorMessage.value = null
  stats.value = null
  await loadStream()
}

function handleLive(): void {
  streamState.value = 'live'
  errorMessage.value = null
  void setMainStreamState('live')
}

function handleFeedError(message: string): void {
  streamState.value = 'error'
  errorMessage.value = message
  void setMainStreamState('error')
}

function handleAudio(available: boolean): void {
  hasAudio.value = available
  audioChecked.value = true
  if (!available) muted.value = true
}

function handleCameraEvent(payload: CameraEventPayload): void {
  if (!device.value || payload.deviceId !== device.value.id) return
  motionActive.value = payload.active
  if (payload.active) eventType.value = payload.type
}

function handleLocalMotion(active: boolean): void {
  if (!device.value) return
  void window.dockiot.events.reportVideoMotion(device.value.id, active)
}

async function installEngine(): Promise<void> {
  if (installing.value) return
  installing.value = true
  installProgress.value = 0
  errorMessage.value = null

  try {
    const status = await window.dockiot.engine.install()
    engineStatus.value = status
    installing.value = false
    installProgress.value = null
    if (status.state === 'ready') {
      push('Motor de vídeo pronto', 'success')
      await retry()
    } else {
      errorMessage.value = status.message ?? 'Não foi possível instalar o motor de vídeo'
      push(errorMessage.value, 'error')
    }
  } catch (error) {
    installing.value = false
    installProgress.value = null
    errorMessage.value =
      error instanceof Error ? error.message : 'Falha ao instalar o motor de vídeo'
    push(errorMessage.value, 'error')
  }
}

async function takeSnapshot(): Promise<void> {
  if (!device.value || snapshotBusy.value) return
  snapshotBusy.value = true

  try {
    let dataUrl: string | null = null
    if (source.value?.mode === 'demo') {
      dataUrl = (await demoRef.value?.capture()) ?? null
    } else {
      dataUrl = await window.dockiot.devices.snapshot(device.value.id)
    }

    if (!dataUrl) {
      push('Não foi possível capturar a imagem agora', 'error')
      return
    }

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const saved = await window.dockiot.app.saveSnapshot(dataUrl, `${device.value.name} ${stamp}`)
    if (saved) push('Captura salva', 'success')
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao salvar a captura', 'error')
  } finally {
    snapshotBusy.value = false
  }
}

async function toggleFullscreen(): Promise<void> {
  if (!isCamera.value) return
  const next = await window.dockiot.windows.toggleFullscreen()
  fullscreen.value = next
}

function currentCameraAspect(): number | null {
  const width = stats.value?.width
  const height = stats.value?.height
  if (width && height) return width / height
  if (source.value?.mode === 'demo') return 1116 / 702
  return null
}

async function togglePinned(): Promise<void> {
  const next = !pinned.value
  pinned.value = next
  const aspect = next ? currentCameraAspect() : null
  lastPinAspect = aspect
  await window.dockiot.windows.setPinned(next, aspect ?? undefined)
}

watch([() => stats.value?.width, () => stats.value?.height, () => source.value, pinned], () => {
  if (!pinned.value) {
    lastPinAspect = null
    return
  }
  const aspect = currentCameraAspect()
  if (!aspect) return
  if (lastPinAspect !== null && Math.abs(aspect - lastPinAspect) < 0.01) return
  lastPinAspect = aspect
  void window.dockiot.windows.setPinned(true, aspect)
})

async function toggleMaximize(): Promise<void> {
  maximized.value = await window.dockiot.windows.toggleMaximize()
}

function openSettings(): void {
  if (!device.value) return
  void window.dockiot.settings.open({ tab: 'devices', deviceId: device.value.id })
}

function close(): void {
  void window.dockiot.windows.close()
}

function minimize(): void {
  void window.dockiot.windows.minimize()
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && fullscreen.value) {
    event.preventDefault()
    void toggleFullscreen()
    return
  }
  if (event.key === 'F11' && isCamera.value) {
    event.preventDefault()
    void toggleFullscreen()
  }
}

function applyDevice(next: Device): void {
  const previous = device.value
  device.value = next
  if (
    previous &&
    previous.sourceType === next.sourceType &&
    previous.streamUrl === next.streamUrl &&
    previous.username === next.username &&
    previous.hasPassword === next.hasPassword &&
    previous.metadata.demoVariant === next.metadata.demoVariant &&
    previous.metadata.forceH264 === next.metadata.forceH264 &&
    previous.metadata.transcodeAudio === next.metadata.transcodeAudio
  ) {
    return
  }
  if (previous && isCamera.value) void retry()
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)

  unsubscribers.push(
    window.dockiot.devices.onChanged(({ devices }) => {
      const next = devices.find((item) => item.id === props.bootstrap.deviceId)
      if (!next) {
        void window.dockiot.windows.close()
        return
      }
      applyDevice(next)
    }),
    window.dockiot.devices.onStatus(({ deviceId, status }) => {
      if (device.value && deviceId === device.value.id) {
        device.value = { ...device.value, status }
      }
    }),
    window.dockiot.devices.onTelemetry(({ deviceId, telemetry }) => {
      if (device.value && deviceId === device.value.id) {
        device.value = { ...device.value, telemetry }
      }
    }),
    window.dockiot.devices.onEvent(handleCameraEvent),
    window.dockiot.windows.onFullscreen(({ fullscreen: value }) => {
      fullscreen.value = value
      if (value) maximized.value = false
    }),
    window.dockiot.windows.onMaximized(({ maximized: value }) => {
      maximized.value = value
    }),
    window.dockiot.engine.onStatus((status) => {
      engineStatus.value = status
      if (status.downloading) installProgress.value = status.downloadProgress
    })
  )

  if (isCamera.value) {
    void loadStream()
  } else {
    phase.value = 'ready'
    streamState.value = 'idle'
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  sessionToken += 1
  for (const unsubscribe of unsubscribers) unsubscribe()
  if (device.value && isCamera.value) {
    // Defesa extra: se o unmount acontecer sem o evento 'closed' do main,
    // encerra o consumidor e o stream registrado no go2rtc.
    void window.dockiot.streams.stop(device.value.id).catch(() => undefined)
    void setMainStreamState('idle')
  }
})
</script>

<template>
  <div
    v-if="device"
    class="device-window"
    :class="{
      'is-fullscreen': fullscreen,
      'is-pinned-overlay': pinned && isCamera,
      'is-pinned-panel': pinned && !isCamera,
      'is-compact': isCompact
    }"
  >
    <div class="device-shell">
      <DeviceChrome
        :device="device"
        :fullscreen="fullscreen"
        :maximized="maximized"
        :pinned="pinned"
        :camera="isCamera"
        @minimize="minimize"
        @close="close"
        @toggle-fullscreen="toggleFullscreen"
        @toggle-maximize="toggleMaximize"
        @toggle-pin="togglePinned"
      />

      <div v-if="isCamera" class="stage" @dblclick="toggleFullscreen">
        <DemoFeed
          v-if="source?.mode === 'demo'"
          :key="`demo-${attempt}`"
          ref="demoFeed"
          :device-name="device.name"
          :variant="source.variant"
          :resolution="source.resolution"
          :pinned="pinned"
        />
        <WebRtcFeed
          v-else-if="source?.mode === 'webrtc'"
          :key="`webrtc-${attempt}`"
          :device-id="device.id"
          :muted="muted"
          :detect-motion="shouldDetectMotion"
          @connecting="streamState = 'connecting'"
          @live="handleLive"
          @error="handleFeedError"
          @audio="handleAudio"
          @motion="handleLocalMotion"
          @stats="stats = $event"
        />
        <MjpegFeed
          v-else-if="source?.mode === 'mjpeg'"
          :key="`mjpeg-${attempt}`"
          :url="source.url"
          @connecting="streamState = 'connecting'"
          @live="handleLive"
          @error="handleFeedError"
        />

        <div v-if="showLoading" class="overlay overlay-soft">
          <div class="loading-card">
            <span class="spinner" aria-hidden="true" />
            <div>
              <p class="loading-title">Conectando ao stream</p>
              <p class="loading-sub">Negociando vídeo com a câmera</p>
            </div>
          </div>
        </div>

        <div v-else-if="phase === 'unsupported'" class="overlay">
          <div class="status-card">
            <span class="status-icon is-warn" aria-hidden="true">
              <VideoOff :size="22" :stroke-width="1.7" />
            </span>
            <h2 class="status-title">{{ unsupportedTitle }}</h2>
            <p class="status-text">
              {{ errorMessage }}
            </p>
            <div v-if="installing" class="install-progress">
              <div class="progress-track">
                <div
                  class="progress-fill"
                  :style="{ width: `${Math.round((installProgress ?? 0) * 100)}%` }"
                />
              </div>
              <span class="mono">{{ Math.round((installProgress ?? 0) * 100) }}%</span>
            </div>
            <div class="status-actions">
              <button
                v-if="source?.mode === 'unsupported' && source.installable"
                type="button"
                class="btn primary"
                :disabled="installing"
                @click="installEngine"
              >
                <Download :size="14" :stroke-width="2" />
                {{ installing ? 'Instalando…' : 'Instalar motor' }}
              </button>
              <button type="button" class="btn ghost" @click="openSettings">
                <Settings2 :size="14" :stroke-width="1.9" />
                Configurações
              </button>
            </div>
            <p class="status-foot">
              <template v-if="engineStatus.version">Motor v{{ engineStatus.version }} · </template>
              Roda apenas em 127.0.0.1 e não envia imagens para a nuvem.
            </p>
          </div>
        </div>

        <div v-else-if="phase === 'error'" class="overlay">
          <div class="status-card">
            <span class="status-icon is-danger" aria-hidden="true">
              <TriangleAlert :size="22" :stroke-width="1.8" />
            </span>
            <h2 class="status-title">Não foi possível abrir o stream</h2>
            <p class="status-text">{{ errorMessage }}</p>
            <div class="status-actions">
              <button type="button" class="btn primary" @click="retry">
                <RefreshCw :size="14" :stroke-width="2" />
                Tentar novamente
              </button>
              <button type="button" class="btn ghost" @click="openSettings">
                <Settings2 :size="14" :stroke-width="1.9" />
                Revisar dispositivo
              </button>
            </div>
          </div>
        </div>

        <div
          class="motion-frame"
          :class="[{ 'is-active': motionActive }, `type-${eventType}`]"
          aria-hidden="true"
        />

        <div v-if="phase === 'ready' && streamState !== 'error'" class="feed-bar">
          <div class="feed-meta">
            <span class="live-pill" :class="{ pending: streamState !== 'live' }">
              <i class="live-dot" />
              {{ streamState === 'live' ? deviceT.live : deviceT.connecting }}
            </span>
            <span class="feed-sep" />
            <span class="mono">{{ formatLatency(device.status.latencyMs) }}</span>
            <span class="feed-sep" />
            <span class="mono">{{ resolutionLabel }}</span>
            <span v-if="bitrateLabel" class="feed-sep" />
            <span v-if="bitrateLabel" class="mono dim">{{ bitrateLabel }}</span>
            <span v-if="stats?.fps" class="feed-sep" />
            <span v-if="stats?.fps" class="mono dim">{{ stats.fps }} fps</span>
            <span v-if="stats?.codec && stats.codec !== 'H264'" class="feed-sep" />
            <span
              v-if="stats?.codec && stats.codec !== 'H264'"
              class="mono feed-codec-warn"
              title="Codec HEVC/H.265 detectado. Se a imagem estiver verde, ative Forçar H.264 nas configurações da câmera."
            >
              {{ stats.codec }}
            </span>
            <span v-if="motionActive" class="feed-sep" />
            <span v-if="motionActive" class="motion-pill">
              <component :is="eventIcon" :size="11" :stroke-width="2" />
              {{ eventLabel }}
            </span>
          </div>

          <div class="feed-actions">
            <button
              v-if="canSnapshot"
              type="button"
              class="feed-btn"
              title="Salvar captura"
              aria-label="Salvar captura"
              :disabled="snapshotBusy"
              @click.stop="takeSnapshot"
            >
              <Camera :size="13" :stroke-width="1.9" />
            </button>
            <button
              v-if="audioUnavailable"
              type="button"
              class="feed-btn"
              data-audio-state="unavailable"
              disabled
              title="Esta câmera não está enviando áudio (codec incompatível ou áudio desativado na câmera)"
              aria-label="Áudio indisponível"
            >
              <VolumeX :size="13" :stroke-width="1.9" />
            </button>
            <button
              v-else-if="canMute"
              type="button"
              class="feed-btn"
              data-audio-state="available"
              :title="muted ? 'Ativar áudio' : 'Silenciar'"
              :aria-label="muted ? 'Ativar áudio' : 'Silenciar áudio'"
              @click.stop="muted = !muted"
            >
              <VolumeX v-if="muted" :size="13" :stroke-width="1.9" />
              <Volume2 v-else :size="13" :stroke-width="1.9" />
            </button>
            <button
              type="button"
              class="feed-btn"
              title="Configurar dispositivo"
              aria-label="Configurar dispositivo"
              @click.stop="openSettings"
            >
              <Settings2 :size="13" :stroke-width="1.9" />
            </button>
          </div>
        </div>
      </div>

      <div v-else class="stage stage-panel">
        <StarlinkPanel v-if="device.sourceType === SOURCE_TYPE.STARLINK" :device="device" />
        <ApiPanel v-else-if="device.sourceType === SOURCE_TYPE.API" :device="device" />
        <MediaPanel v-else-if="device.category === 'media'" :device="device" />
        <DevicePanel v-else :device="device" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.device-window {
  height: 100%;
  padding: 0;
  background: transparent;
}

.device-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  background: #080d13;
  animation: device-in 320ms var(--d-ease) both;
}

.is-compact :deep(.chrome) {
  padding: 0 6px 0 11px;
  gap: 6px;
}

.is-compact :deep(.location),
.is-compact :deep(.demo-chip) {
  display: none;
}

@keyframes device-in {
  from {
    opacity: 0;
    transform: translateY(6px) scale(0.994);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.stage {
  position: relative;
  flex: 1;
  min-height: 0;
  background: #03060a;
  overflow: hidden;
}

.stage-panel {
  background: #0a1017;
}

.is-fullscreen {
  padding: 0;
}

.is-fullscreen .device-shell {
  border-radius: 0;
}

.is-fullscreen :deep(.chrome) {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 8;
  opacity: 0;
  transform: translateY(-100%);
  transition:
    opacity 180ms ease,
    transform 220ms var(--d-ease);
  background: linear-gradient(180deg, rgba(4, 8, 13, 0.92), rgba(4, 8, 13, 0.55) 70%, transparent);
  border-bottom: 0;
}

.is-fullscreen:hover :deep(.chrome),
.is-fullscreen :deep(.chrome:focus-within) {
  opacity: 1;
  transform: none;
}

.is-pinned-overlay :deep(.chrome) {
  position: absolute;
  inset: 0 0 auto;
  z-index: 8;
  opacity: 1;
  transform: none;
  pointer-events: auto;
  border-bottom: 0;
  background: none;
  transition:
    opacity 180ms ease,
    transform 220ms var(--d-ease);
}

.is-pinned-overlay :deep(.identity) {
  gap: 6px;
}

.is-pinned-overlay :deep(.name),
.is-pinned-overlay :deep(.location),
.is-pinned-overlay :deep(.demo-chip) {
  padding: 4px 8px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(20, 31, 44, 0.5);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.55);
}

.is-pinned-overlay :deep(.location) {
  padding-left: 8px;
}

.is-pinned-overlay :deep(.demo-chip) {
  line-height: 1.5;
}

.is-pinned-overlay :deep(.controls) {
  padding: 2px;
  border-radius: 9px;
  background: rgba(4, 8, 13, 0.55);
  backdrop-filter: blur(8px);
  opacity: 0;
  transform: translateY(-4px);
  pointer-events: none;
  transition:
    opacity 160ms ease,
    transform 160ms var(--d-ease);
}

.is-pinned-overlay :deep(.chrome:hover .controls),
.is-pinned-overlay :deep(.chrome:has(:focus-visible) .controls) {
  opacity: 1;
  transform: none;
  pointer-events: auto;
}

.is-pinned-panel :deep(.chrome) {
  height: 34px;
  padding: 0 8px 0 6px;
  border-bottom: 0;
  background: none;
}

.is-pinned-panel :deep(.identity) {
  gap: 6px;
}

.is-pinned-panel :deep(.name) {
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(20, 31, 44, 0.86);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}

.is-pinned-panel :deep(.location),
.is-pinned-panel :deep(.demo-chip) {
  display: none;
}

.is-pinned-panel :deep(.panel-head) {
  display: none;
}

.is-pinned-panel :deep(.controls) {
  opacity: 0;
  pointer-events: none;
  transition: opacity 160ms ease;
}

.is-pinned-panel :deep(.chrome:hover .controls),
.is-pinned-panel :deep(.chrome:focus-within .controls) {
  opacity: 1;
  pointer-events: auto;
}

.is-pinned-overlay .feed-bar {
  height: 36px;
  padding: 0 12px 8px;
  background: none;
}

.is-pinned-overlay .feed-meta {
  padding: 4px 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(20, 31, 44, 0.46);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  text-shadow:
    0 1px 4px rgba(0, 0, 0, 0.92),
    0 0 12px rgba(0, 0, 0, 0.55);
}

.is-pinned-overlay .feed-actions {
  opacity: 0;
  transform: translateY(4px);
  transition:
    opacity 160ms ease,
    transform 160ms var(--d-ease);
}

.is-pinned-overlay .feed-actions:hover,
.is-pinned-overlay .feed-actions:focus-within {
  opacity: 1;
  transform: none;
}

.overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 18px;
  background: rgba(4, 8, 13, 0.68);
  backdrop-filter: blur(3px);
  z-index: 5;
}

.overlay-soft {
  background: rgba(4, 8, 13, 0.32);
  backdrop-filter: none;
}

.loading-card {
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 13px 17px;
  border: 1px solid var(--d-line);
  border-radius: 13px;
  background: rgba(10, 16, 23, 0.9);
  box-shadow: var(--d-shadow-soft);
}

.spinner {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.12);
  border-top-color: var(--d-accent);
  animation: spin 750ms linear infinite;
  flex: none;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--d-text);
}

.loading-sub {
  margin: 2px 0 0;
  font-size: 10px;
  color: var(--d-muted);
}

.status-card {
  width: min(380px, 100%);
  padding: 22px 22px 18px;
  border-radius: 16px;
  border: 1px solid var(--d-line-strong);
  background: linear-gradient(180deg, rgba(17, 25, 35, 0.98), rgba(9, 14, 20, 0.98));
  box-shadow: var(--d-shadow);
  text-align: center;
}

.status-icon {
  width: 42px;
  height: 42px;
  margin: 0 auto 12px;
  border-radius: 12px;
  display: grid;
  place-items: center;
}

.status-icon.is-warn {
  color: var(--d-warn);
  background: rgba(244, 185, 79, 0.1);
  border: 1px solid rgba(244, 185, 79, 0.22);
}

.status-icon.is-danger {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.09);
  border: 1px solid rgba(255, 122, 122, 0.22);
}

.status-title {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.015em;
}

.status-text {
  margin: 0 auto;
  max-width: 300px;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--d-muted);
}

.status-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 16px;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--d-line-strong);
  background: rgba(255, 255, 255, 0.05);
  color: var(--d-text-soft);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    color 150ms ease;
}

.btn:hover {
  background: rgba(255, 255, 255, 0.09);
  color: var(--d-text);
}

.btn.primary {
  background: var(--d-accent);
  border-color: var(--d-accent);
  color: #06221e;
}

.btn.primary:hover {
  background: var(--d-accent-strong);
  border-color: var(--d-accent-strong);
}

.btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.status-foot {
  margin: 14px 0 0;
  font-size: 10px;
  color: var(--d-faint);
}

.install-progress {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 13px;
  font-size: 9.5px;
  color: var(--d-muted);
}

.progress-track {
  flex: 1;
  height: 4px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--d-accent);
  transition: width 220ms ease;
}

.feed-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 3;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 10px 0 12px;
  background: linear-gradient(180deg, transparent, rgba(2, 5, 9, 0.78));
  pointer-events: none;
}

.feed-meta,
.feed-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  pointer-events: auto;
}

.feed-meta {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.74);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.7);
}

.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #eafff9;
  font-weight: 600;
}

.live-pill.pending {
  color: rgba(255, 255, 255, 0.7);
}

.live-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--d-ok);
  box-shadow: 0 0 8px rgba(71, 219, 160, 0.8);
}

.live-pill.pending .live-dot {
  background: var(--d-warn);
  box-shadow: 0 0 8px rgba(244, 185, 79, 0.6);
}

.feed-sep {
  width: 1px;
  height: 9px;
  background: rgba(255, 255, 255, 0.22);
}

.dim {
  color: rgba(255, 255, 255, 0.58);
}

.feed-codec-warn {
  color: #ffd28a;
}

.motion-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #d9fff9;
  font-weight: 600;
  white-space: nowrap;
}

.motion-pill svg {
  flex: none;
}

@property --motion-angle {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}

.motion-frame {
  position: absolute;
  inset: 0;
  z-index: 4;
  border-radius: 16px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 220ms ease;
}

.motion-frame.is-active {
  opacity: 1;
}

.motion-frame::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1.6px;
  background: conic-gradient(
    from var(--motion-angle),
    transparent 0deg 248deg,
    rgba(53, 214, 194, 0.18) 282deg,
    var(--d-accent) 326deg,
    #f3fffd 345deg,
    transparent 360deg
  );
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  animation: motion-walk 2.2s linear infinite;
  filter: drop-shadow(0 0 4px rgba(53, 214, 194, 0.5));
}

.motion-frame.type-sound::before {
  background: conic-gradient(
    from var(--motion-angle),
    transparent 0deg 248deg,
    rgba(244, 185, 79, 0.18) 282deg,
    var(--d-warn) 326deg,
    #fff4d6 345deg,
    transparent 360deg
  );
  filter: drop-shadow(0 0 4px rgba(244, 185, 79, 0.5));
}

.motion-frame.type-tamper::before {
  background: conic-gradient(
    from var(--motion-angle),
    transparent 0deg 248deg,
    rgba(255, 122, 122, 0.18) 282deg,
    var(--d-danger) 326deg,
    #ffe4e4 345deg,
    transparent 360deg
  );
  filter: drop-shadow(0 0 4px rgba(255, 122, 122, 0.5));
}

@keyframes motion-walk {
  to {
    --motion-angle: 360deg;
  }
}

.feed-btn {
  width: 25px;
  height: 25px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  background: rgba(6, 10, 15, 0.42);
  color: rgba(255, 255, 255, 0.72);
  cursor: pointer;
  backdrop-filter: blur(6px);
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.feed-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.feed-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
