<script setup lang="ts">
withDefaults(
  defineProps<{
    state: 'online' | 'offline' | 'pending' | 'error' | 'live'
    size?: number
    pulse?: boolean
    label?: string
  }>(),
  { size: 8, pulse: false, label: '' }
)
</script>

<template>
  <span
    class="status-dot"
    :class="[`is-${state}`, { 'is-pulse': pulse || state === 'live' }]"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :title="label"
    role="img"
    :aria-label="label || state"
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
