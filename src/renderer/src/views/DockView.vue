<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'
import { ChevronUp, Download, Settings2, X } from '@lucide/vue'
import type {
  AppSettings,
  Bootstrap,
  CameraEventPayload,
  Device,
  DeviceCategory,
  UpdateStatus
} from '@shared/types'
import { CATEGORY_ORDER, UPDATE_PHASE } from '@shared/constants'
import { playEventSound, primeAudio } from '../utils/sound'
import AppLogo from '../components/AppLogo.vue'
import StatusDot from '../components/StatusDot.vue'
import CategoryButton from '../components/dock/CategoryButton.vue'

const props = defineProps<{ bootstrap: Bootstrap }>()

const devices = shallowRef<Device[]>([...props.bootstrap.devices])
const settings = shallowRef<AppSettings>(props.bootstrap.settings)
const update = shallowRef<UpdateStatus>(props.bootstrap.update)
const openIds = shallowRef<string[]>([...props.bootstrap.openDeviceIds])
const motionIds = shallowRef<string[]>([])
const busy = shallowRef<DeviceCategory | null>(null)
const dockEl = useTemplateRef<HTMLElement>('dock')
const unsubscribers: Array<() => void> = []
const soundingIds = new Set<string>()

let resizeObserver: ResizeObserver | null = null
let reportFrame = 0
let lastWidth = 0
let lastHeight = 0

const onlineCount = computed(
  () => devices.value.filter((device) => device.status.online === true).length
)
const isCloudOnly = (device: Device): boolean => device.metadata.tuya?.supportLocal === false
const cloudOnlyCount = computed(() => devices.value.filter(isCloudOnly).length)
const pendingCount = computed(
  () =>
    devices.value.filter((device) => device.status.online === null && !isCloudOnly(device)).length
)
const allDemo = computed(
  () => devices.value.length > 0 && devices.value.every((device) => device.isDemo)
)
const hasUpdate = computed(() => update.value.phase === UPDATE_PHASE.AVAILABLE)
const openDevices = computed(() =>
  devices.value.filter((device) => openIds.value.includes(device.id))
)
const presenceState = computed<'online' | 'pending' | 'cloud' | 'offline'>(() => {
  if (onlineCount.value > 0) return 'online'
  if (pendingCount.value > 0) return 'pending'
  if (cloudOnlyCount.value > 0) return 'cloud'
  return 'offline'
})
const presenceLabel = computed(() => {
  switch (presenceState.value) {
    case 'online':
      return 'Dispositivos online'
    case 'pending':
      return 'Verificando dispositivos'
    case 'cloud':
      return 'Somente nuvem'
    default:
      return 'Todos offline'
  }
})
const brandTitle = computed(() => {
  if (!devices.value.length) return 'DockIoT — nenhum dispositivo cadastrado'
  const cloud = cloudOnlyCount.value > 0 ? ` · ${cloudOnlyCount.value} na nuvem` : ''
  return `DockIoT — ${onlineCount.value} de ${devices.value.length} online${cloud}${allDemo.value ? ' · demonstração' : ''}`
})

const categories = computed(() =>
  CATEGORY_ORDER.map((category) => {
    const items = devices.value.filter((device) => device.category === category)
    return {
      category,
      count: items.length,
      offline: items.some((device) => device.status.online === false),
      active: items.some((device) => openIds.value.includes(device.id)),
      motion: items.some((device) => motionIds.value.includes(device.id))
    }
  })
)

function patchDevice(deviceId: string, patch: Partial<Device>): void {
  const index = devices.value.findIndex((device) => device.id === deviceId)
  if (index === -1) return
  const copy = [...devices.value]
  copy[index] = { ...copy[index], ...patch }
  devices.value = copy
}

function handleCameraEvent(payload: CameraEventPayload): void {
  const device = devices.value.find((item) => item.id === payload.deviceId)

  if (payload.active) {
    if (!motionIds.value.includes(payload.deviceId)) {
      motionIds.value = [...motionIds.value, payload.deviceId]
    }
    if (!soundingIds.has(payload.deviceId)) {
      soundingIds.add(payload.deviceId)
      const category = device?.category
      const alert = category ? settings.value.categoryAlerts[category] : null
      if (device?.metadata.motionAlerts !== false && alert && alert.sound !== 'off') {
        playEventSound(alert.sound, settings.value.eventSoundVolume)
      }
    }
    return
  }

  soundingIds.delete(payload.deviceId)
  motionIds.value = motionIds.value.filter((id) => id !== payload.deviceId)
}

function primeDockAudio(): void {
  primeAudio()
}

async function activate(category: DeviceCategory, count: number): Promise<void> {
  if (busy.value) return
  busy.value = category
  try {
    if (count === 0) {
      await window.dockiot.settings.open({ tab: 'devices', category })
    } else {
      await window.dockiot.devices.openCategory(category)
    }
  } finally {
    busy.value = null
  }
}

async function collapseAll(): Promise<void> {
  await Promise.all(openIds.value.map((id) => window.dockiot.devices.close(id)))
}

function openSettings(): void {
  void window.dockiot.settings.open()
}

function openUpdate(): void {
  void window.dockiot.updates.open()
}

function hideDock(): void {
  void window.dockiot.dock.hide()
}

function reportSize(): void {
  const element = dockEl.value
  if (!element) return
  const width = element.offsetWidth
  const height = element.offsetHeight
  if (!width || !height) return
  if (Math.abs(width - lastWidth) <= 1 && Math.abs(height - lastHeight) <= 1) return
  lastWidth = width
  lastHeight = height
  void window.dockiot.dock.resize({ width, height })
}

function scheduleReport(): void {
  if (reportFrame) cancelAnimationFrame(reportFrame)
  reportFrame = requestAnimationFrame(() => {
    reportFrame = 0
    reportSize()
  })
}

onMounted(() => {
  unsubscribers.push(
    window.dockiot.devices.onChanged(({ devices: next }) => {
      devices.value = [...next]
      const ids = new Set(next.map((device) => device.id))
      motionIds.value = motionIds.value.filter((id) => ids.has(id))
      for (const id of [...soundingIds]) {
        if (!ids.has(id)) soundingIds.delete(id)
      }
    }),
    window.dockiot.devices.onStatus(({ deviceId, status }) => {
      patchDevice(deviceId, { status })
    }),
    window.dockiot.devices.onTelemetry(({ deviceId, telemetry }) => {
      patchDevice(deviceId, { telemetry })
    }),
    window.dockiot.devices.onEvent(handleCameraEvent),
    window.dockiot.windows.onOpenWindows(({ deviceIds }) => {
      openIds.value = [...deviceIds]
    }),
    window.dockiot.settings.onChanged((next) => {
      settings.value = next
    }),
    window.dockiot.updates.onStatus((next) => {
      update.value = next
    })
  )

  resizeObserver = new ResizeObserver(scheduleReport)
  if (dockEl.value) resizeObserver.observe(dockEl.value)
  void document.fonts.ready.then(scheduleReport)
  void nextTick(scheduleReport)

  window.addEventListener('pointerdown', primeDockAudio, { once: true })
  window.addEventListener('keydown', primeDockAudio, { once: true })
})

onBeforeUnmount(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  resizeObserver?.disconnect()
  if (reportFrame) cancelAnimationFrame(reportFrame)
  window.removeEventListener('pointerdown', primeDockAudio)
  window.removeEventListener('keydown', primeDockAudio)
})
</script>

<template>
  <div class="dock-shell" :style="{ opacity: settings.dockOpacity }">
    <div ref="dock" class="dock drag-region">
      <div class="brand" :title="brandTitle">
        <span class="brand-logo">
          <AppLogo :size="27" />
          <StatusDot
            v-if="devices.length > 0"
            class="brand-presence"
            :state="presenceState"
            :size="5"
            :pulse="onlineCount > 0"
            :label="presenceLabel"
          />
        </span>
        <span class="brand-name">DockIoT</span>
      </div>

      <span class="rule" aria-hidden="true" />

      <nav class="categories" aria-label="Categorias de dispositivos">
        <CategoryButton
          v-for="item in categories"
          :key="item.category"
          :category="item.category"
          :active="item.active"
          :count="item.count"
          :offline="item.offline"
          :show-label="settings.showCategoryLabels"
          :motion="item.motion"
          :disabled="busy === item.category"
          @select="activate(item.category, item.count)"
        />
      </nav>

      <span class="rule" aria-hidden="true" />

      <div class="trailing">
        <button
          v-if="openDevices.length > 0"
          type="button"
          class="collapse-pill no-drag"
          :title="`Fechar ${openDevices.length} ${openDevices.length === 1 ? 'janela aberta' : 'janelas abertas'}`"
          :aria-label="`Fechar ${openDevices.length} janelas abertas`"
          @click="collapseAll"
        >
          <X :size="10" :stroke-width="2.3" />
          <span class="mono">{{ openDevices.length }}</span>
        </button>

        <button
          v-if="hasUpdate"
          type="button"
          class="update-pill no-drag"
          :title="`Atualização disponível: v${update.latestVersion}`"
          :aria-label="`Atualização disponível: versão ${update.latestVersion}. Ver novidades`"
          @click.stop="openUpdate"
        >
          <Download :size="11" :stroke-width="2.1" />
          <span class="mono">v{{ update.latestVersion }}</span>
        </button>

        <button
          type="button"
          class="icon-btn no-drag"
          title="Configurações"
          aria-label="Abrir configurações"
          @click="openSettings"
        >
          <Settings2 :size="17" :stroke-width="1.8" />
        </button>

        <button
          type="button"
          class="icon-btn hide-btn no-drag"
          title="Ocultar dock — reabra pela bandeja ou pelo atalho global"
          aria-label="Ocultar dock"
          @click="hideDock"
        >
          <ChevronUp :size="15" :stroke-width="2" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dock-shell {
  width: max-content;
  height: max-content;
  transition: opacity 200ms ease;
}

.dock {
  position: relative;
  width: max-content;
  height: 58px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 8px;
  border-radius: 18px;
  overflow: hidden;
  background:
    radial-gradient(130% 180% at 12% -30%, rgba(94, 234, 212, 0.055), transparent 55%),
    linear-gradient(180deg, rgba(26, 35, 46, 0.84), rgba(9, 14, 20, 0.92));
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.07);
  backdrop-filter: blur(22px) saturate(140%);
  animation: dock-in 420ms var(--d-ease) both;
}

.dock::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 1px;
  background: linear-gradient(
    90deg,
    transparent 6%,
    rgba(255, 255, 255, 0.16) 38%,
    rgba(94, 234, 212, 0.2) 64%,
    transparent 94%
  );
}

@keyframes dock-in {
  from {
    opacity: 0;
    transform: translateY(-6px) scale(0.994);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 40px;
  padding: 0 5px 0 2px;
  border-radius: 9px;
  user-select: none;
}

.brand-logo {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
}

.brand-presence {
  position: absolute;
  right: -2px;
  bottom: -2px;
  box-shadow: 0 0 0 2px rgba(9, 14, 20, 0.96);
}

.brand-name {
  font-size: 13.5px;
  font-weight: 680;
  letter-spacing: -0.025em;
  line-height: 1;
  color: var(--d-text);
  white-space: nowrap;
}

.rule {
  width: 1px;
  height: 24px;
  flex: none;
  background: linear-gradient(180deg, transparent, var(--d-line-strong), transparent);
  opacity: 0.8;
}

.categories {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}

.trailing {
  display: flex;
  align-items: center;
  gap: 2px;
}

.icon-btn {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--d-muted);
  cursor: pointer;
  transition:
    color 160ms ease,
    background-color 160ms ease,
    transform 160ms var(--d-ease);
}

.icon-btn:hover {
  color: var(--d-text);
  background: rgba(255, 255, 255, 0.055);
}

.icon-btn:active {
  transform: scale(0.96);
}

.hide-btn {
  width: 24px;
  opacity: 0.55;
}

.hide-btn:hover {
  opacity: 1;
}

.update-pill {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  margin-right: 2px;
  border: 1px solid var(--d-accent-line);
  border-radius: 8px;
  background: var(--d-accent-soft);
  color: var(--d-accent-strong);
  font-size: 9.5px;
  font-weight: 650;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    transform 120ms ease;
}

.update-pill:hover {
  background: color-mix(in srgb, var(--d-accent) 20%, transparent);
  border-color: var(--d-accent);
}

.update-pill:active {
  transform: scale(0.96);
}

.update-pill:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 2px;
}

.collapse-pill {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  padding: 0 7px;
  margin-right: 3px;
  border: 1px solid var(--d-line);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.03);
  color: var(--d-muted);
  font-size: 9.5px;
  line-height: 1;
  cursor: pointer;
  transition:
    color 150ms ease,
    background-color 150ms ease,
    border-color 150ms ease;
}

.collapse-pill:hover {
  color: var(--d-text-soft);
  background: rgba(255, 255, 255, 0.06);
  border-color: var(--d-line-strong);
}
</style>
