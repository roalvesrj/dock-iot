<script setup lang="ts">
type StatusState = 'online' | 'offline' | 'pending' | 'error' | 'live' | 'cloud'

withDefaults(
  defineProps<{
    state: StatusState
    size?: number
    pulse?: boolean
    label?: string
  }>(),
  { size: 8, pulse: false, label: '' }
)

const DEFAULT_LABELS: Record<StatusState, string> = {
  online: 'Online',
  offline: 'Offline',
  pending: 'Verificando',
  error: 'Erro',
  live: 'Ao vivo',
  cloud: 'Somente nuvem'
}
</script>

<template>
  <span
    class="status-dot"
    :class="[`is-${state}`, { 'is-pulse': pulse || state === 'live' }]"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :title="label || DEFAULT_LABELS[state]"
    role="img"
    :aria-label="label || DEFAULT_LABELS[state]"
  />
</template>

<style scoped>
.status-dot {
  display: inline-block;
  flex: none;
  border-radius: 999px;
  background: var(--d-faint);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
}

.is-online,
.is-live {
  background: var(--d-ok);
  box-shadow:
    0 0 0 3px rgba(71, 219, 160, 0.1),
    0 0 12px rgba(71, 219, 160, 0.55);
}

.is-offline {
  background: var(--d-danger);
  box-shadow: 0 0 0 3px rgba(255, 122, 122, 0.08);
}

.is-error {
  background: var(--d-danger);
}

.is-pending {
  background: var(--d-warn);
}

.is-cloud {
  background: var(--d-humidity, var(--d-accent));
  box-shadow: 0 0 0 3px rgba(111, 183, 255, 0.1);
}

.is-pulse {
  animation: dot-pulse 2.4s ease-in-out infinite;
}

@keyframes dot-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.55;
  }
}
</style>
