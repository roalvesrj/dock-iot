<script setup lang="ts">
const model = defineModel<boolean>({ default: false })

const props = withDefaults(
  defineProps<{
    disabled?: boolean
    label?: string
  }>(),
  { disabled: false, label: '' }
)
</script>

<template>
  <button
    type="button"
    class="toggle"
    :class="{ 'is-on': model }"
    role="switch"
    :aria-checked="model"
    :aria-label="props.label || undefined"
    :disabled="disabled"
    @click="model = !model"
  >
    <span class="toggle-thumb" aria-hidden="true" />
  </button>
</template>

<style scoped>
.toggle {
  position: relative;
  width: 40px;
  height: 22px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.09);
  cursor: pointer;
  transition:
    background-color 180ms ease,
    border-color 180ms ease;
  flex: none;
}

.toggle:hover {
  background: rgba(255, 255, 255, 0.14);
}

.toggle.is-on {
  background: var(--d-accent);
  border-color: var(--d-accent);
}

.toggle-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #f4f8fb;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  transition: transform 200ms var(--d-ease);
}

.toggle.is-on .toggle-thumb {
  transform: translateX(18px);
  background: #06221e;
}

.toggle:disabled {
  opacity: 0.5;
  cursor: default;
}

.toggle:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 2px;
}
</style>
