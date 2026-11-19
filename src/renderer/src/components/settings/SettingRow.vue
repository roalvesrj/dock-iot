<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    description?: string
    stacked?: boolean
  }>(),
  { description: '', stacked: false }
)
</script>

<template>
  <div class="setting-row" :class="{ 'is-stacked': stacked }">
    <div class="setting-info">
      <span class="setting-label">{{ label }}</span>
      <span v-if="description" class="setting-desc">{{ description }}</span>
    </div>
    <div class="setting-control">
      <slot />
    </div>
  </div>
</template>
