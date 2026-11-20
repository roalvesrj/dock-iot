<script setup lang="ts">
import { computed } from 'vue'
import { Copy, MapPin, Maximize2, Minimize2, Minus, Pin, Square, X } from '@lucide/vue'
import type { Device } from '@shared/types'

const props = defineProps<{
  device: Device
  fullscreen: boolean
  maximized: boolean
  pinned: boolean
  camera: boolean
}>()

defineEmits<{
  minimize: []
  close: []
  'toggle-fullscreen': []
  'toggle-maximize': []
  'toggle-pin': []
}>()

const location = computed(() =>
  typeof props.device.metadata.location === 'string' ? props.device.metadata.location : null
)

const cloudOnly = computed(
  () => props.device.sourceType === 'tuya' && props.device.metadata.tuya?.supportLocal === false
)
const statusTone = computed(() => {
  if (cloudOnly.value) return 'cloud'
  if (props.device.status.online === true) return 'online'
  if (props.device.status.online === false) return 'offline'
  return 'pending'
})
const statusTitle = computed(() => {
  if (cloudOnly.value) return 'Somente nuvem — fora da rede local'
  const status = props.device.status
  const base =
    status.online === true ? 'Online' : status.online === false ? 'Offline' : 'Verificando'
  const latency = status.latencyMs !== null ? ` · ${Math.round(status.latencyMs)} ms` : ''
  const error = status.error ? ` · ${status.error}` : ''
  return `${base}${latency}${error}`
})
</script>

<template>
  <header class="chrome drag-region">
    <div class="identity">
      <span class="name">
        <span
          v-if="pinned"
          class="pinned-status-dot"
          :class="statusTone"
          :title="statusTitle"
          role="img"
          :aria-label="statusTitle"
        />
        <span class="name-text">{{ device.name }}</span>
      </span>
      <span v-if="location" class="location" :title="location">
        <MapPin :size="10" :stroke-width="1.9" aria-hidden="true" />
        <span>{{ location }}</span>
      </span>
      <span v-if="device.isDemo" class="demo-chip mono">DEMO</span>
    </div>

    <div class="controls no-drag">
      <button
        type="button"
        class="ctl"
        :class="{ active: pinned }"
        :aria-pressed="pinned"
        :aria-label="pinned ? 'Desafixar janela' : 'Fixar acima das outras janelas'"
        :title="pinned ? 'Desafixar janela' : 'Fixar acima das outras janelas'"
        @click="$emit('toggle-pin')"
      >
        <Pin :size="13" :stroke-width="2" />
      </button>
      <button
        type="button"
        class="ctl"
        title="Minimizar"
        aria-label="Minimizar janela"
        @click="$emit('minimize')"
      >
        <Minus :size="14" :stroke-width="2.2" />
      </button>
      <button
        v-if="!fullscreen"
        type="button"
        class="ctl"
        :title="maximized ? 'Restaurar janela' : 'Maximizar janela'"
        :aria-label="maximized ? 'Restaurar janela' : 'Maximizar janela'"
        @click="$emit('toggle-maximize')"
      >
        <Copy v-if="maximized" :size="12" :stroke-width="2.1" />
        <Square v-else :size="11" :stroke-width="2.2" />
      </button>
      <button
        v-if="camera"
        type="button"
        class="ctl"
        :title="fullscreen ? 'Sair da tela cheia (Esc)' : 'Tela cheia'"
        :aria-label="fullscreen ? 'Sair da tela cheia' : 'Tela cheia'"
        @click="$emit('toggle-fullscreen')"
      >
        <Minimize2 v-if="fullscreen" :size="13" :stroke-width="2.2" />
        <Maximize2 v-else :size="13" :stroke-width="2.2" />
      </button>
      <button
        type="button"
        class="ctl ctl-close"
        title="Fechar janela"
        aria-label="Fechar janela"
        @click="$emit('close')"
      >
        <X :size="14" :stroke-width="2.2" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.chrome {
  height: 43px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px 0 13px;
  border-bottom: 1px solid var(--d-line);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.035), transparent);
  user-select: none;
}

.identity {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.name {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--d-text);
}

.name-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pinned-status-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 999px;
  background: var(--d-muted);
}

.pinned-status-dot.online {
  background: var(--d-ok);
  box-shadow: 0 0 6px rgba(71, 219, 160, 0.75);
}

.pinned-status-dot.offline {
  background: var(--d-danger);
}

.pinned-status-dot.pending {
  background: var(--d-warn);
}

.pinned-status-dot.cloud {
  background: var(--d-muted);
}

.location {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: 10.5px;
  color: var(--d-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding-left: 6px;
  border-left: 1px solid var(--d-line);
}

.location span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.location svg {
  flex: none;
  opacity: 0.72;
}

.demo-chip {
  font-size: 7.5px;
  letter-spacing: 0.1em;
  color: var(--d-warn);
  border: 1px solid rgba(244, 185, 79, 0.26);
  border-radius: 4px;
  padding: 0 3px;
  line-height: 1.6;
  flex: none;
}

.controls {
  display: flex;
  align-items: center;
  gap: 1px;
}

.ctl {
  width: 27px;
  height: 27px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--d-faint);
  cursor: pointer;
  transition:
    color 150ms ease,
    background-color 150ms ease;
}

.ctl:hover {
  color: var(--d-text);
  background: rgba(255, 255, 255, 0.07);
}

.ctl:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 2px;
}

.ctl.active {
  color: var(--d-accent);
  background: var(--d-accent-soft);
}

.ctl-close:hover {
  color: #fff;
  background: rgba(255, 90, 90, 0.7);
}
</style>
