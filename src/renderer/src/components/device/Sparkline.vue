<script setup lang="ts">
import { computed, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    values: number[]
    height?: number
    color?: string
  }>(),
  { height: 52, color: 'var(--d-accent)' }
)

const gradientId = useId()

const points = computed(() => {
  const values = props.values.length >= 2 ? props.values : [0, 0]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1

  return values.map((value, index) => {
    const x = (index / (values.length - 1)) * 100
    const y = 38 - ((value - min) / range) * 32
    return { x, y }
  })
})

const linePath = computed(() =>
  points.value
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ')
)

const areaPath = computed(() => `${linePath.value} L100,40 L0,40 Z`)

const lastPoint = computed(() => points.value[points.value.length - 1])
</script>

<template>
  <svg
    class="sparkline"
    viewBox="0 0 100 40"
    preserveAspectRatio="none"
    :style="{ height: `${height}px` }"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" :stop-color="color" stop-opacity="0.24" />
        <stop offset="1" :stop-color="color" stop-opacity="0" />
      </linearGradient>
    </defs>
    <path :d="areaPath" :fill="`url(#${gradientId})`" />
    <path
      :d="linePath"
      fill="none"
      :stroke="color"
      stroke-width="1.4"
      vector-effect="non-scaling-stroke"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <circle
      :cx="lastPoint.x"
      :cy="lastPoint.y"
      r="1.8"
      :fill="color"
      vector-effect="non-scaling-stroke"
    />
  </svg>
</template>

<style scoped>
.sparkline {
  display: block;
  width: 100%;
  overflow: visible;
}
</style>
