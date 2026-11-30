<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'
import type { DemoVariant } from '@shared/types'
import entrada from '../../assets/demo/entrada.jpg'
import jardim from '../../assets/demo/jardim.jpg'
import sala from '../../assets/demo/sala.jpg'

const props = defineProps<{
  deviceName: string
  variant: DemoVariant
  resolution: string
  pinned?: boolean
}>()

const assetMap: Record<string, string> = { entrada, jardim, sala }
const image = computed(() => assetMap[props.variant] ?? entrada)
const imageRef = useTemplateRef<HTMLImageElement>('image')

const now = shallowRef(new Date())
let timer: number | null = null

const timeLabel = computed(() =>
  now.value.toLocaleTimeString('pt-BR', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
)
const dateLabel = computed(() =>
  now.value.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
)

onMounted(() => {
  timer = window.setInterval(() => {
    now.value = new Date()
  }, 1000)
})

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer)
})

async function capture(): Promise<string | null> {
  const img = imageRef.value
  if (!img || !img.complete || !img.naturalWidth) return null

  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const context = canvas.getContext('2d')
  if (!context) return null

  const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight)
  const width = img.naturalWidth * scale
  const height = img.naturalHeight * scale
  const x = (canvas.width - width) / 2
  const y = (canvas.height - height) / 2

  context.drawImage(img, x, y, width, height)

  const gradient = context.createLinearGradient(0, canvas.height - 160, 0, canvas.height)
  gradient.addColorStop(0, 'rgba(0,0,0,0)')
  gradient.addColorStop(1, 'rgba(0,0,0,0.66)')
  context.fillStyle = gradient
  context.fillRect(0, canvas.height - 160, canvas.width, 160)

  context.font = '600 26px "Instrument Sans", sans-serif'
  context.fillStyle = 'rgba(255,255,255,0.94)'
  context.fillText(props.deviceName, 40, canvas.height - 48)

  context.font = '400 18px "IBM Plex Mono", monospace'
  context.fillStyle = 'rgba(255,255,255,0.72)'
  context.textAlign = 'right'
  context.fillText(`${dateLabel.value}  ${timeLabel.value}`, canvas.width - 40, canvas.height - 48)

  context.textAlign = 'left'
  context.font = '600 13px "IBM Plex Mono", monospace'
  context.fillStyle = 'rgba(94,234,212,0.9)'
  context.fillText('DEMO', 40, 44)

  return canvas.toDataURL('image/jpeg', 0.9)
}

defineExpose({ capture })
</script>

<template>
  <div class="demo-feed" :class="[`variant-${variant}`, { 'is-pinned': pinned }]">
    <img
      ref="image"
      :src="image"
      :alt="`Imagem de demonstração da câmera ${deviceName}`"
      class="demo-image"
      draggable="false"
    />
    <div class="demo-grade" aria-hidden="true" />
    <div class="demo-scanlines" aria-hidden="true" />

    <div class="demo-hud">
      <span class="demo-chip mono">DEMO</span>
      <div class="demo-clock mono">
        <span>{{ dateLabel }}</span>
        <span>{{ timeLabel }}</span>
      </div>
    </div>

    <div class="demo-corner mono">{{ resolution }} · H.264</div>
  </div>
</template>

<style scoped>
.demo-feed {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #04070b;
  isolation: isolate;
}

.demo-image {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center;
  filter: saturate(1.04) contrast(1.03) brightness(0.94);
  user-select: none;
  pointer-events: none;
}

.demo-grade {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(130% 90% at 50% 20%, transparent 55%, rgba(2, 7, 12, 0.34) 100%),
    linear-gradient(180deg, rgba(7, 19, 28, 0.16), rgba(3, 9, 14, 0.1));
  pointer-events: none;
}

.demo-scanlines {
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    0deg,
    rgba(255, 255, 255, 0.028) 0,
    rgba(255, 255, 255, 0.028) 1px,
    transparent 1px,
    transparent 3px
  );
  opacity: 0.5;
  pointer-events: none;
  animation: scan-drift 7s linear infinite;
}

@keyframes scan-drift {
  from {
    transform: translateY(0);
  }
  to {
    transform: translateY(3px);
  }
}

.demo-feed.is-pinned .demo-hud {
  top: 50px;
}

.demo-feed.is-pinned .demo-chip {
  display: none;
}

.demo-hud {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;
}

.demo-chip {
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: #ffe6b3;
  background: rgba(20, 15, 6, 0.55);
  border: 1px solid rgba(244, 185, 79, 0.4);
  border-radius: 5px;
  padding: 2px 5px;
  backdrop-filter: blur(6px);
}

.demo-clock {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  font-size: 10px;
  line-height: 1.3;
  color: rgba(255, 255, 255, 0.72);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
}

.demo-corner {
  position: absolute;
  left: 12px;
  bottom: 48px;
  font-size: 9.5px;
  letter-spacing: 0.03em;
  color: rgba(255, 255, 255, 0.5);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  pointer-events: none;
}
</style>
