<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'

const props = defineProps<{
  deviceId: string
  muted: boolean
  detectMotion?: boolean
}>()

const emit = defineEmits<{
  connecting: []
  live: []
  error: [message: string]
  audio: [available: boolean]
  motion: [active: boolean]
  stats: [
    payload: {
      kbps: number | null
      fps: number | null
      width: number | null
      height: number | null
      codec: string | null
    }
  ]
}>()

const videoRef = useTemplateRef<HTMLVideoElement>('video')

let peer: RTCPeerConnection | null = null
let mediaStream: MediaStream | null = null
let disposed = false
let statsTimer: number | null = null
let connectTimer: number | null = null
let disconnectTimer: number | null = null
let audioTimer: number | null = null
let audioSeen = false
let lastBytes = 0
let lastStatsAt = 0
let live = false
let motionTimer: number | null = null
let motionCanvas: HTMLCanvasElement | null = null
let previousLuma: Uint8Array | null = null
let motionReported = false
let lastMotionAt = 0

function cleanup(): void {
  if (statsTimer) window.clearInterval(statsTimer)
  if (connectTimer) window.clearTimeout(connectTimer)
  if (disconnectTimer) window.clearTimeout(disconnectTimer)
  if (audioTimer) window.clearTimeout(audioTimer)
  stopMotionDetection()
  statsTimer = null
  connectTimer = null
  disconnectTimer = null
  audioTimer = null
  if (peer) {
    peer.onconnectionstatechange = null
    peer.ontrack = null
    peer.close()
    peer = null
  }
  mediaStream?.getTracks().forEach((track) => track.stop())
  mediaStream = null
  const video = videoRef.value
  if (video) {
    video.srcObject = null
  }
}

function stopWithError(message: string): void {
  if (disposed) return
  cleanup()
  emit('error', message)
}

function sampleMotion(): void {
  const video = videoRef.value
  if (!video || video.readyState < 2 || !video.videoWidth) return

  if (!motionCanvas) {
    motionCanvas = document.createElement('canvas')
    motionCanvas.width = 64
    motionCanvas.height = 36
  }

  const context = motionCanvas.getContext('2d', { willReadFrequently: true })
  if (!context) return

  try {
    context.drawImage(video, 0, 0, 64, 36)
    const frame = context.getImageData(0, 0, 64, 36).data
    const luma = new Uint8Array(64 * 36)

    for (let index = 0; index < luma.length; index += 1) {
      const offset = index * 4
      luma[index] = Math.round(
        frame[offset] * 0.299 + frame[offset + 1] * 0.587 + frame[offset + 2] * 0.114
      )
    }

    if (!previousLuma) {
      previousLuma = luma
      return
    }

    let changed = 0
    for (let index = 0; index < luma.length; index += 1) {
      if (Math.abs(luma[index] - previousLuma[index]) > 16) changed += 1
    }
    previousLuma = luma

    const active = changed / luma.length > 0.02
    if (active) {
      lastMotionAt = Date.now()
      motionReported = true
      emit('motion', true)
    } else if (motionReported && Date.now() - lastMotionAt > 3500) {
      motionReported = false
      emit('motion', false)
    }
  } catch {
    // canvas pode estar bloqueado; detecção local é opcional
  }
}

function startMotionDetection(): void {
  if (motionTimer) return
  previousLuma = null
  lastMotionAt = Date.now()
  motionTimer = window.setInterval(sampleMotion, 1200)
}

function stopMotionDetection(): void {
  if (motionTimer) window.clearInterval(motionTimer)
  motionTimer = null
  previousLuma = null
  motionReported = false
  lastMotionAt = 0
}

watch(
  () => props.detectMotion,
  (enabled) => {
    if (enabled && live) startMotionDetection()
    else stopMotionDetection()
  }
)

function startStats(): void {
  if (statsTimer) window.clearInterval(statsTimer)
  lastBytes = 0
  lastStatsAt = performance.now()

  statsTimer = window.setInterval(async () => {
    if (!peer || disposed) return
    try {
      const report = await peer.getStats()
      const codecs = new Map<string, string>()
      const inboundVideos: RTCInboundRtpStreamStats[] = []

      report.forEach((stat) => {
        if (stat.type === 'codec') {
          const mime = (stat as RTCStats & { mimeType?: string }).mimeType ?? ''
          codecs.set(stat.id, mime)
        }
        if (stat.type === 'inbound-rtp' && (stat as RTCInboundRtpStreamStats).kind === 'video') {
          inboundVideos.push(stat as RTCInboundRtpStreamStats)
        }
      })

      const inbound = inboundVideos[0]
      if (!inbound) return

      const mime = inbound.codecId ? (codecs.get(inbound.codecId) ?? '') : ''
      const codec = mime.includes('/') ? (mime.split('/')[1]?.toUpperCase() ?? null) : null
      const bytes = inbound.bytesReceived ?? 0
      const now = performance.now()
      const elapsed = (now - lastStatsAt) / 1000
      const kbps = lastBytes > 0 && elapsed > 0 ? ((bytes - lastBytes) * 8) / 1000 / elapsed : null
      lastBytes = bytes
      lastStatsAt = now

      emit('stats', {
        kbps: kbps !== null ? Math.max(0, Math.round(kbps)) : null,
        fps: inbound.framesPerSecond ?? null,
        width: inbound.frameWidth ?? null,
        height: inbound.frameHeight ?? null,
        codec
      })
    } catch {
      // estatísticas são opcionais
    }
  }, 2000)
}

async function waitForIce(connection: RTCPeerConnection): Promise<void> {
  if (connection.iceGatheringState === 'complete') return

  await new Promise<void>((resolve) => {
    const finish = (): void => {
      window.clearTimeout(timeout)
      connection.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    const check = (): void => {
      if (connection.iceGatheringState === 'complete') finish()
    }
    const timeout = window.setTimeout(finish, 1600)
    connection.addEventListener('icegatheringstatechange', check)
  })
}

async function connect(): Promise<void> {
  emit('connecting')

  const connection = new RTCPeerConnection({ iceServers: [] })
  peer = connection

  connection.addTransceiver('video', { direction: 'recvonly' })
  connection.addTransceiver('audio', { direction: 'recvonly' })

  connection.ontrack = (event) => {
    const video = videoRef.value
    if (!video) return

    if (!mediaStream) mediaStream = new MediaStream()
    if (!mediaStream.getTracks().some((track) => track.id === event.track.id)) {
      mediaStream.addTrack(event.track)
    }
    if (video.srcObject !== mediaStream) video.srcObject = mediaStream

    if (event.track.kind === 'audio') {
      audioSeen = true
      if (audioTimer) window.clearTimeout(audioTimer)
      audioTimer = null
      emit('audio', true)
    }

    void video.play().catch(() => {
      // autoplay bloqueado; o usuário pode clicar no vídeo
    })
  }

  connection.onconnectionstatechange = () => {
    if (disposed) return
    const state = connection.connectionState

    if (state === 'connected') {
      if (connectTimer) window.clearTimeout(connectTimer)
      if (disconnectTimer) window.clearTimeout(disconnectTimer)
      connectTimer = null
      disconnectTimer = null
      if (!live) {
        live = true
        emit('live')
        startStats()
        if (!audioSeen) {
          audioTimer = window.setTimeout(() => {
            if (!disposed && !audioSeen) emit('audio', false)
          }, 3200)
        }
        if (props.detectMotion) startMotionDetection()
      }
      return
    }

    if (state === 'failed') {
      stopWithError('A conexão com o motor de vídeo falhou')
      return
    }

    if (state === 'disconnected') {
      if (disconnectTimer) window.clearTimeout(disconnectTimer)
      disconnectTimer = window.setTimeout(() => {
        if (!live) stopWithError('O stream foi interrompido')
      }, 4000)
    }
  }

  connectTimer = window.setTimeout(() => {
    if (!live) stopWithError('Tempo esgotado ao conectar ao stream')
  }, 22_000)

  try {
    const offer = await connection.createOffer()
    await connection.setLocalDescription(offer)
    await waitForIce(connection)

    const sdp = connection.localDescription?.sdp ?? offer.sdp
    if (!sdp) throw new Error('Não foi possível gerar a oferta WebRTC')

    const answer = await window.dockiot.streams.offer(props.deviceId, sdp)
    if (disposed) return

    await connection.setRemoteDescription({ type: 'answer', sdp: answer })
    const video = videoRef.value
    if (video) {
      video.muted = props.muted
      void video.play().catch(() => undefined)
    }
  } catch (error) {
    stopWithError(error instanceof Error ? error.message : 'Falha ao iniciar o WebRTC')
  }
}

watch(
  () => props.muted,
  (muted) => {
    if (videoRef.value) videoRef.value.muted = muted
  }
)

onMounted(() => {
  void connect()
})

onBeforeUnmount(() => {
  disposed = true
  cleanup()
})
</script>

<template>
  <video
    ref="video"
    class="webrtc-video"
    :muted="muted"
    autoplay
    playsinline
    aria-label="Vídeo ao vivo da câmera"
    @click="videoRef?.paused && videoRef?.play()"
  />
</template>

<style scoped>
.webrtc-video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #03060a;
}
</style>
