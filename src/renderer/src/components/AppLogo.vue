<script setup lang="ts">
import { useId } from 'vue'

withDefaults(
  defineProps<{
    size?: number
    muted?: boolean
  }>(),
  { size: 32, muted: false }
)

const gradientId = useId()
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="Dock IoT"
    class="logo"
    :class="{ muted }"
  >
    <defs>
      <linearGradient :id="gradientId" x1="4" y1="2" x2="29" y2="31" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#5eead4" />
        <stop offset="0.55" stop-color="#2dd4bf" />
        <stop offset="1" stop-color="#0f8d97" />
      </linearGradient>
    </defs>
    <rect x="1" y="1" width="30" height="30" rx="9" :fill="`url(#${gradientId})`" />
    <rect x="1.5" y="1.5" width="29" height="29" rx="8.5" stroke="rgba(255,255,255,.28)" />
    <g fill="#06211e">
      <rect x="8" y="15" width="3" height="8" rx="1.5" />
      <rect x="14.5" y="10.5" width="3" height="12.5" rx="1.5" />
      <rect x="21" y="17" width="3" height="6" rx="1.5" />
      <rect x="7" y="23.5" width="18" height="2.1" rx="1.05" opacity="0.82" />
    </g>
    <circle cx="24.1" cy="9.2" r="1.7" fill="#ecfffb" opacity="0.95" />
  </svg>
</template>

<style scoped>
.logo {
  display: block;
  flex: none;
  filter: drop-shadow(0 4px 12px rgba(45, 212, 191, 0.22));
}

.logo.muted {
  filter: grayscale(0.55) opacity(0.7);
}
</style>
