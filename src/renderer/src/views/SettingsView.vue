<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { Cloud, Info, LayoutGrid, Minus, ScanSearch, SlidersHorizontal, X } from '@lucide/vue'
import type {
  AppSettings,
  Bootstrap,
  Device,
  DeviceCategory,
  DeviceStatus,
  DiscoveryState,
  SettingsTarget,
  ShortcutState,
  UpdateStatus,
  VideoEngineStatus
} from '@shared/types'
import AppLogo from '../components/AppLogo.vue'
import StatusDot from '../components/StatusDot.vue'
import DevicesPanel from '../components/settings/DevicesPanel.vue'
import IntegrationsPanel from '../components/settings/IntegrationsPanel.vue'
import DiscoveryPanel from '../components/settings/DiscoveryPanel.vue'
import PreferencesPanel from '../components/settings/PreferencesPanel.vue'
import AboutPanel from '../components/settings/AboutPanel.vue'
import UpdateDialog from '../components/settings/UpdateDialog.vue'
import { useToast } from '../composables/useToast'

const props = defineProps<{ bootstrap: Bootstrap }>()

const { push } = useToast()

type Tab = 'devices' | 'integrations' | 'discovery' | 'preferences' | 'about'

interface NavigateTarget {
  seq: number
  category?: DeviceCategory
  deviceId?: string
}

const tabs = [
  { id: 'devices' as const, label: 'Dispositivos', icon: LayoutGrid },
  { id: 'integrations' as const, label: 'Integrações', icon: Cloud },
  { id: 'discovery' as const, label: 'Descoberta', icon: ScanSearch },
  { id: 'preferences' as const, label: 'Preferências', icon: SlidersHorizontal },
  { id: 'about' as const, label: 'Sobre', icon: Info }
]

const initialTarget = props.bootstrap.settingsTarget
const tab = shallowRef<Tab>(initialTarget?.tab ?? 'devices')
const devices = shallowRef<Device[]>([...props.bootstrap.devices])
const settings = shallowRef<AppSettings>(props.bootstrap.settings)
const engine = shallowRef<VideoEngineStatus>(props.bootstrap.engine)
const shortcut = shallowRef<ShortcutState>(props.bootstrap.shortcut)
const updateStatus = shallowRef<UpdateStatus>(props.bootstrap.update)
const updateDialogOpen = ref(Boolean(initialTarget?.update))
const discovery = shallowRef<DiscoveryState>({
  scanning: false,
  startedAt: null,
  results: [],
  error: null
})
const target = shallowRef<NavigateTarget>({
  seq: 0,
  category: initialTarget?.category,
  deviceId: initialTarget?.deviceId
})
const unsubscribers: Array<() => void> = []

const pageCopy = computed(() => {
  switch (tab.value) {
    case 'devices':
      return {
        title: 'Dispositivos',
        subtitle: 'Cadastre, teste e abra as janelas dos equipamentos da sua rede.'
      }
    case 'integrations':
      return {
        title: 'Integrações',
        subtitle:
          'Conta Tuya e APIs HTTP no mesmo lugar; escolha em qual categoria do dock cada card aparece.'
      }
    case 'discovery':
      return {
        title: 'Descoberta',
        subtitle:
          'Encontre Smart TVs, câmeras ONVIF, dispositivos Tuya e Starlink automaticamente na rede local.'
      }
    case 'preferences':
      return {
        title: 'Preferências',
        subtitle: 'Ajuste o dock, o monitoramento e o motor de vídeo local.'
      }
    case 'about':
      return {
        title: 'Sobre',
        subtitle: 'Como o Dock IoT funciona — e o que fica no seu computador.'
      }
    default:
      return { title: 'Dock IoT', subtitle: '' }
  }
})

const metaLabel = computed(() => {
  switch (tab.value) {
    case 'devices':
      return `${devices.value.length} ${devices.value.length === 1 ? 'dispositivo' : 'dispositivos'}`
    case 'integrations': {
      const count = devices.value.filter((device) => device.sourceType === 'api').length
      return `${count} ${count === 1 ? 'API' : 'APIs'} + Tuya`
    }
    case 'discovery':
      return 'Smart TV · ONVIF · Tuya · Starlink'
    case 'preferences':
      return `v${props.bootstrap.version}`
    case 'about':
      return `${props.bootstrap.platform} · ${props.bootstrap.arch}`
    default:
      return ''
  }
})

const engineState = computed(() => {
  switch (engine.value.state) {
    case 'ready':
      return { label: 'pronto', dot: 'online' as const }
    case 'starting':
      return { label: 'iniciando', dot: 'pending' as const }
    case 'idle':
      return { label: 'parado', dot: 'pending' as const }
    case 'error':
      return { label: 'indisponível', dot: 'error' as const }
    default:
      return { label: 'não instalado', dot: 'pending' as const }
  }
})

const demoCount = computed(() => devices.value.filter((device) => device.isDemo).length)

function selectTab(next: Tab): void {
  tab.value = next
}

function handleNavigate(payload: SettingsTarget): void {
  if (payload.tab) tab.value = payload.tab
  if (payload.update) updateDialogOpen.value = true
  target.value = {
    seq: target.value.seq + 1,
    category: payload.category,
    deviceId: payload.deviceId
  }
}

function afterDiscoverySaved(device: Device): void {
  tab.value = 'devices'
  target.value = { seq: target.value.seq + 1, category: device.category }
}

function patchDeviceStatus(deviceId: string, status: DeviceStatus): void {
  const index = devices.value.findIndex((device) => device.id === deviceId)
  if (index === -1) return
  const copy = [...devices.value]
  copy[index] = { ...copy[index], status }
  devices.value = copy
}

function clearTarget(): void {
  target.value = { seq: target.value.seq }
}

async function checkUpdate(): Promise<void> {
  try {
    updateStatus.value = await window.dockiot.updates.check()
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao verificar atualizações', 'error')
  }
}

async function installUpdate(): Promise<void> {
  try {
    updateStatus.value = await window.dockiot.updates.install()
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao baixar a atualização', 'error')
  }
}

async function openRelease(): Promise<void> {
  const url = updateStatus.value.releaseUrl
  if (!url) return
  try {
    await window.dockiot.app.openExternal(url)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível abrir a release', 'error')
  }
}

function minimize(): void {
  void window.dockiot.windows.minimize()
}

function close(): void {
  void window.dockiot.settings.close()
}

onMounted(() => {
  unsubscribers.push(
    window.dockiot.devices.onChanged(({ devices: next }) => {
      devices.value = [...next]
    }),
    window.dockiot.devices.onStatus(({ deviceId, status }) => {
      patchDeviceStatus(deviceId, status)
    }),
    window.dockiot.settings.onChanged((next) => {
      settings.value = next
    }),
    window.dockiot.engine.onStatus((next) => {
      engine.value = next
    }),
    window.dockiot.updates.onStatus((next) => {
      updateStatus.value = next
    }),
    window.dockiot.app.onShortcut((next) => {
      shortcut.value = next
    }),
    window.dockiot.discovery.onChanged((next) => {
      discovery.value = next
    }),
    window.dockiot.settings.onNavigate((payload) => {
      handleNavigate(payload)
    })
  )

  void window.dockiot.discovery.state().then((state) => {
    discovery.value = state
  })
})

onBeforeUnmount(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
})
</script>

<template>
  <div class="settings-window">
    <a class="skip-link" href="#settings-main">Pular para o conteúdo</a>
    <header class="titlebar drag-region">
      <div class="title-brand">
        <AppLogo :size="21" />
        <span class="title-name">Dock IoT</span>
        <span class="title-sep">/</span>
        <span class="title-section">Configurações</span>
      </div>

      <div class="title-actions no-drag">
        <button
          type="button"
          class="title-btn"
          title="Minimizar"
          aria-label="Minimizar"
          @click="minimize"
        >
          <Minus :size="14" :stroke-width="2.1" />
        </button>
        <button
          type="button"
          class="title-btn close"
          title="Fechar"
          aria-label="Fechar configurações"
          @click="close"
        >
          <X :size="14" :stroke-width="2.1" />
        </button>
      </div>
    </header>

    <div class="settings-body">
      <aside class="sidebar">
        <nav class="nav" aria-label="Seções de configuração">
          <button
            v-for="item in tabs"
            :key="item.id"
            type="button"
            class="nav-item"
            :class="{ active: tab === item.id }"
            :aria-current="tab === item.id ? 'page' : undefined"
            @click="selectTab(item.id)"
          >
            <component :is="item.icon" :size="16" :stroke-width="1.8" />
            <span>{{ item.label }}</span>
            <span v-if="item.id === 'devices'" class="nav-count mono">{{ devices.length }}</span>
          </button>
        </nav>

        <div class="sidebar-footer">
          <button type="button" class="engine-mini" @click="selectTab('preferences')">
            <StatusDot :state="engineState.dot" :size="6" />
            <span class="engine-mini-label">Motor de vídeo</span>
            <span class="engine-mini-state mono">{{ engineState.label }}</span>
          </button>
          <div class="sidebar-meta mono">v{{ bootstrap.version }} · local only</div>
        </div>
      </aside>

      <main id="settings-main" class="main" tabindex="-1">
        <header class="page-head">
          <div>
            <h1 class="page-title">{{ pageCopy.title }}</h1>
            <p class="page-sub">{{ pageCopy.subtitle }}</p>
          </div>
          <span class="page-meta mono">{{ metaLabel }}</span>
        </header>

        <div class="page-scroll">
          <div class="page-inner">
            <DevicesPanel
              v-if="tab === 'devices'"
              :devices="devices"
              :target="target"
              @navigate="handleNavigate"
              @consumed="clearTarget"
            />
            <IntegrationsPanel v-else-if="tab === 'integrations'" :devices="devices" />
            <DiscoveryPanel
              v-else-if="tab === 'discovery'"
              :state="discovery"
              @navigate="handleNavigate"
              @saved="afterDiscoverySaved"
            />
            <PreferencesPanel
              v-else-if="tab === 'preferences'"
              :settings="settings"
              :engine="engine"
              :shortcut="shortcut"
              :demo-count="demoCount"
              :total-devices="devices.length"
            />
            <AboutPanel
              v-else-if="tab === 'about'"
              :version="bootstrap.version"
              :platform="bootstrap.platform"
              :arch="bootstrap.arch"
              :paths="bootstrap.paths"
              :shortcut="shortcut"
              :engine="engine"
              :update="updateStatus"
              @open-update="updateDialogOpen = true"
              @check-update="checkUpdate"
            />
          </div>
        </div>
      </main>
    </div>

    <UpdateDialog
      v-model="updateDialogOpen"
      :status="updateStatus"
      @install="installUpdate"
      @check="checkUpdate"
      @open-release="openRelease"
    />
  </div>
</template>

<style scoped>
.settings-window {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--d-bg);
  color: var(--d-text);
}

.skip-link {
  position: absolute;
  top: -40px;
  left: 12px;
  z-index: 60;
  padding: 6px 10px;
  border-radius: var(--d-radius-sm);
  background: var(--d-accent);
  color: var(--d-bg);
  font-size: 12px;
  font-weight: 650;
  text-decoration: none;
}

.skip-link:focus-visible {
  top: 8px;
}

.main:focus-visible {
  outline: none;
}

.titlebar {
  height: 39px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 0 13px;
  background: #080c11;
  border-bottom: 1px solid var(--d-line);
  user-select: none;
}

.title-brand {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 10.5px;
}

.title-name {
  font-weight: 650;
  color: var(--d-text-soft);
  letter-spacing: -0.01em;
}

.title-sep {
  color: var(--d-faint);
}

.title-section {
  color: var(--d-muted);
}

.title-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.title-btn {
  width: 30px;
  height: 26px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--d-faint);
  cursor: pointer;
}

.title-btn:hover {
  background: rgba(255, 255, 255, 0.07);
  color: var(--d-text);
}

.title-btn.close:hover {
  background: rgba(255, 90, 90, 0.72);
  color: #fff;
}

.settings-body {
  flex: 1;
  min-height: 0;
  display: flex;
}

.sidebar {
  width: 214px;
  flex: none;
  display: flex;
  flex-direction: column;
  padding: 16px 12px 14px;
  background: var(--d-bg-soft);
  border-right: 1px solid var(--d-line);
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 35px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--d-muted);
  font-size: 11.5px;
  font-weight: 550;
  cursor: pointer;
  text-align: left;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.04);
  color: var(--d-text-soft);
}

.nav-item.active {
  background: var(--d-accent-soft);
  color: var(--d-accent-strong);
}

.nav-item.active::before {
  content: '';
  position: absolute;
  left: -12px;
  top: 9px;
  bottom: 9px;
  width: 2px;
  border-radius: 0 2px 2px 0;
  background: var(--d-accent);
}

.nav-count {
  margin-left: auto;
  font-size: 10px;
  color: var(--d-faint);
}

.nav-item.active .nav-count {
  color: var(--d-accent);
}

.sidebar-footer {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--d-line);
}

.engine-mini {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--d-muted);
  cursor: pointer;
  font-size: 9.5px;
  text-align: left;
}

.engine-mini:hover {
  background: rgba(255, 255, 255, 0.04);
}

.engine-mini-label {
  color: var(--d-muted);
}

.engine-mini-state {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--d-faint);
}

.sidebar-meta {
  padding: 6px 8px 0;
  font-size: 9.5px;
  color: var(--d-faint);
}

.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}

.main::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: radial-gradient(circle, rgba(255, 255, 255, 0.055) 0.7px, transparent 0.9px);
  background-size: 22px 22px;
  opacity: 0.32;
  pointer-events: none;
  mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.6), transparent 55%);
}

.page-head {
  position: relative;
  flex: none;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding: 22px 30px 18px;
}

.page-title {
  margin: 0;
  font-size: 21px;
  font-weight: 660;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.page-sub {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--d-muted);
  max-width: 60ch;
}

.page-meta {
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
  padding-bottom: 2px;
}

.main :deep(.page-scroll) {
  position: relative;
}

@media (max-width: 980px) {
  .sidebar {
    width: 180px;
    padding-inline: 8px;
  }

  .page-head {
    padding: 16px 18px 14px;
  }
}

@media (max-width: 760px) {
  .sidebar {
    width: 64px;
    padding-inline: 6px;
  }

  .nav-item {
    justify-content: center;
    padding-inline: 4px;
  }

  .nav-item span:not(.nav-count),
  .engine-mini-label,
  .sidebar-meta {
    display: none;
  }

  .engine-mini {
    justify-content: center;
  }
}
</style>
