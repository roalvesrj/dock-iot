<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { useTheme } from 'vuetify'
import type { Bootstrap, ThemeName, WindowRole } from '@shared/types'
import AppLogo from './components/AppLogo.vue'
import ToastStack from './components/ToastStack.vue'
import { bootMessages, normalizeLocale } from './i18n'
import DockView from './views/DockView.vue'
import DeviceView from './views/DeviceView.vue'
import SettingsView from './views/SettingsView.vue'

const bootstrap = shallowRef<Bootstrap | null>(null)
const failure = shallowRef<string | null>(null)
const role = shallowRef<WindowRole>('dock')
const unsubscribers: Array<() => void> = []
const vuetifyTheme = useTheme()
const boot = computed(() =>
  bootMessages(normalizeLocale(bootstrap.value?.locale ?? navigator.language))
)

function applyTheme(targetRole: WindowRole, themeName: ThemeName): void {
  document.documentElement.dataset.theme = themeName
  document.documentElement.dataset.role = targetRole
  vuetifyTheme.global.name.value = themeName
}

onMounted(async () => {
  try {
    const data = await window.dockiot.bootstrap()
    bootstrap.value = data
    role.value = data.role
    document.documentElement.lang = normalizeLocale(data.locale)
    applyTheme(data.role, data.settings.theme)
    unsubscribers.push(
      window.dockiot.settings.onChanged((settings) => {
        applyTheme(data.role, settings.theme)
      })
    )
  } catch (error) {
    failure.value =
      error instanceof Error
        ? error.message
        : bootMessages(normalizeLocale(navigator.language)).failureFallback
  }
})

onBeforeUnmount(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
})
</script>

<template>
  <div class="app-root" :class="`role-${role}`">
    <DockView v-if="bootstrap && role === 'dock'" :bootstrap="bootstrap" />
    <DeviceView v-else-if="bootstrap && role === 'device'" :bootstrap="bootstrap" />
    <SettingsView v-else-if="bootstrap && role === 'settings'" :bootstrap="bootstrap" />

    <div v-else-if="failure" class="boot-error">
      <div class="boot-error-card">
        <AppLogo :size="30" />
        <div>
          <p class="boot-error-title">{{ boot.title }}</p>
          <p class="boot-error-message">{{ failure }}</p>
        </div>
      </div>
    </div>

    <div v-else-if="role !== 'dock'" class="boot-loading">
      <AppLogo :size="34" class="boot-logo" />
      <span>{{ boot.loading }}</span>
    </div>

    <ToastStack />
  </div>
</template>

<style scoped>
.app-root {
  height: 100%;
  width: 100%;
  position: relative;
}

.role-settings {
  background: var(--d-bg);
}

.boot-loading {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: var(--d-muted);
  font-size: 12.5px;
  letter-spacing: 0.01em;
}

.boot-logo {
  animation: boot-breathe 2.4s ease-in-out infinite;
}

@keyframes boot-breathe {
  0%,
  100% {
    opacity: 0.6;
    transform: scale(0.98);
  }
  50% {
    opacity: 1;
    transform: scale(1);
  }
}

.boot-error {
  height: 100%;
  display: grid;
  place-items: center;
  padding: 16px;
  background: var(--d-bg);
}

.boot-error-card {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding: 18px;
  max-width: 520px;
  background: var(--d-panel);
  border: 1px solid rgba(255, 122, 122, 0.25);
  border-radius: var(--d-radius-lg);
}

.boot-error-title {
  margin: 0 0 4px;
  font-weight: 650;
  font-size: 13.5px;
  color: var(--d-text);
}

.boot-error-message {
  margin: 0;
  font-size: 12px;
  color: var(--d-muted);
}
</style>
