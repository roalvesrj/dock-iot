<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{
  url: string
}>()

const emit = defineEmits<{
  connecting: []
  live: []
  error: [message: string]
}>()

const failed = ref(false)
let timeout: number | null = null

function handleLoad(): void {
  if (timeout) window.clearTimeout(timeout)
  timeout = null
  failed.value = false
  emit('live')
}

function handleError(): void {
  if (timeout) window.clearTimeout(timeout)
  failed.value = true
  emit('error', 'A câmera não entregou a imagem MJPEG')
}

onMounted(() => {
  emit('connecting')
  timeout = window.setTimeout(() => {
    if (!failed.value) emit('error', 'Tempo esgotado ao carregar o MJPEG')
  }, 12_000)
})

onBeforeUnmount(() => {
  if (timeout) window.clearTimeout(timeout)
})
</script>

<template>
  <img
    v-show="!failed"
    :src="props.url"
    class="mjpeg"
    alt="Stream MJPEG da câmera"
    draggable="false"
    @load="handleLoad"
    @error="handleError"
  />
</template>

<style scoped>
.mjpeg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #03060a;
}
</style>
