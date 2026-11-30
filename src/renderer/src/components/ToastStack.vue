<script setup lang="ts">
import { Check, Info, TriangleAlert, X } from '@lucide/vue'
import { useToast } from '../composables/useToast'

const { toasts, dismiss } = useToast()
</script>

<template>
  <div class="toast-stack" aria-live="polite" aria-atomic="false">
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="toast"
        :class="`tone-${toast.tone}`"
        role="status"
      >
        <span class="toast-icon" aria-hidden="true">
          <Check v-if="toast.tone === 'success'" :size="14" :stroke-width="2.4" />
          <TriangleAlert v-else-if="toast.tone === 'error'" :size="14" :stroke-width="2.2" />
          <Info v-else :size="14" :stroke-width="2.2" />
        </span>
        <span class="toast-message">{{ toast.message }}</span>
        <button
          type="button"
          class="toast-close"
          aria-label="Fechar aviso"
          @click="dismiss(toast.id)"
        >
          <X :size="12" :stroke-width="2.4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  z-index: 9999;
  pointer-events: none;
  max-width: min(520px, calc(100vw - 32px));
}

.toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px 9px 12px;
  border-radius: 11px;
  background: rgba(18, 27, 38, 0.97);
  border: 1px solid var(--d-line-strong);
  box-shadow: var(--d-shadow-soft);
  font-size: 12.5px;
  color: var(--d-text-soft);
  max-width: 100%;
}

.tone-success {
  border-color: rgba(71, 219, 160, 0.28);
}

.tone-error {
  border-color: rgba(255, 122, 122, 0.34);
}

.toast-icon {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--d-muted);
  flex: none;
}

.tone-success .toast-icon {
  color: var(--d-ok);
  background: rgba(71, 219, 160, 0.1);
}

.tone-error .toast-icon {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.1);
}

.toast-message {
  line-height: 1.35;
}

.toast-close {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--d-faint);
  cursor: pointer;
  flex: none;
}

.toast-close:hover {
  background: rgba(255, 255, 255, 0.06);
  color: var(--d-text);
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms var(--d-ease),
    transform 220ms var(--d-ease);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
}
</style>
