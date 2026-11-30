<script setup lang="ts">
import { computed } from 'vue'
import type { DeviceCategory } from '@shared/types'
import { CATEGORY_ICONS, categoryLabel } from '../../utils/device'

const props = defineProps<{
  category: DeviceCategory
  active: boolean
  count: number
  offline: boolean
  showLabel: boolean
  motion: boolean
}>()

defineEmits<{ select: [] }>()

const ACCENTS: Record<DeviceCategory, string> = {
  camera: '#35d6c2',
  sensor: '#b39cff',
  lighting: '#f4b94f',
  climate: '#7fb7ff',
  network: '#5ad9a4',
  media: '#ff8a5c'
}

const icon = computed(() => CATEGORY_ICONS[props.category])
const label = computed(() => categoryLabel(props.category))
const accent = computed(() => ACCENTS[props.category])

const accessibleLabel = computed(() =>
  props.showLabel
    ? undefined
    : `Abrir ${label.value} (${props.count} ${props.count === 1 ? 'dispositivo' : 'dispositivos'})`
)

const titleText = computed(() => {
  const parts = [
    `${label.value} · ${props.count} ${props.count === 1 ? 'dispositivo' : 'dispositivos'}`
  ]
  if (props.active) parts.push('janelas abertas')
  if (props.offline) parts.push('há dispositivos offline')
  return parts.join(' · ')
})
</script>

<template>
  <button
    type="button"
    class="cat no-drag"
    :class="{ 'is-active': active, 'is-motion': motion, 'no-label': !showLabel }"
    :style="{ '--tile': accent }"
    :aria-label="accessibleLabel"
    :aria-pressed="active"
    :title="titleText"
    @click="$emit('select')"
  >
    <span class="cat-tile">
      <component :is="icon" :size="16" :stroke-width="1.9" aria-hidden="true" />
      <span v-if="offline" class="cat-offline" title="Há dispositivos offline" />
      <span v-if="count > 0" class="cat-count mono">{{ count }}</span>
    </span>
    <span v-if="showLabel" class="cat-label">{{ label }}</span>
  </button>
</template>

<style scoped>
.cat {
  width: 54px;
  height: 46px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--tile);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
  transition:
    color 170ms ease,
    background-color 170ms ease,
    transform 170ms var(--d-ease);
}

.cat.no-label {
  width: 38px;
}

.cat:hover {
  background: rgba(255, 255, 255, 0.035);
}

.cat:active {
  transform: scale(0.96);
}

.cat:disabled {
  opacity: 0.55;
  cursor: default;
}

.cat:focus-visible {
  outline: 2px solid var(--tile);
  outline-offset: 1px;
}

.cat-tile {
  position: relative;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: color-mix(in srgb, var(--tile) 86%, white);
  background: color-mix(in srgb, var(--tile) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--tile) 20%, transparent);
  transition:
    background-color 170ms ease,
    border-color 170ms ease,
    color 170ms ease,
    transform 170ms var(--d-ease),
    box-shadow 170ms ease;
}

.cat:hover .cat-tile {
  background: color-mix(in srgb, var(--tile) 17%, transparent);
  border-color: color-mix(in srgb, var(--tile) 32%, transparent);
  transform: translateY(-1px);
}

.cat.is-active .cat-tile {
  color: #05130f;
  background: var(--tile);
  border-color: color-mix(in srgb, var(--tile) 80%, white);
  box-shadow:
    0 3px 12px color-mix(in srgb, var(--tile) 26%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 0.28);
}

.cat.is-active .cat-label {
  color: color-mix(in srgb, var(--tile) 78%, white);
}

.cat-label {
  max-width: 54px;
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.005em;
  line-height: 1;
  color: var(--d-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color 170ms ease;
}

.cat-count {
  position: absolute;
  top: -3px;
  right: -4px;
  min-width: 13px;
  height: 13px;
  padding: 0 3px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  font-size: 7.5px;
  line-height: 1;
  color: color-mix(in srgb, var(--tile) 85%, white);
  background: rgba(4, 8, 12, 0.9);
  border: 1px solid color-mix(in srgb, var(--tile) 28%, transparent);
}

.cat.is-active .cat-count {
  color: var(--tile);
  background: #07120f;
}

.cat.is-motion .cat-tile::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 13px;
  border: 1px solid var(--d-accent);
  animation: cat-motion 1.4s ease-out infinite;
  pointer-events: none;
}

@keyframes cat-motion {
  0% {
    opacity: 0.9;
    transform: scale(0.9);
  }
  100% {
    opacity: 0;
    transform: scale(1.16);
  }
}

.cat-offline {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--d-danger);
  box-shadow: 0 0 0 2px rgba(9, 14, 20, 0.95);
}
</style>
