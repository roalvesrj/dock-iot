<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FastForward,
  Home,
  Info,
  Pause,
  Play,
  PowerOff,
  RefreshCw,
  Rewind,
  Tv,
  Undo2
} from '@lucide/vue'
import type { Device, RokuApp, RokuDeviceInfo, RokuKey, SmartTvProvider } from '@shared/types'
import { deviceAddress, statusText } from '../../utils/device'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{ device: Device }>()

const info = shallowRef<RokuDeviceInfo | null>(null)
const apps = shallowRef<RokuApp[]>([])
const appsError = shallowRef<string | null>(null)
const error = shallowRef<string | null>(null)
const loading = shallowRef(true)
const busy = shallowRef<string | null>(null)
const selectedApp = shallowRef('')

const provider = computed<SmartTvProvider>(() => {
  const meta = props.device.metadata.smartTv?.provider
  if (meta) return meta
  const source = props.device.sourceType
  if (source === 'samsung' || source === 'lg' || source === 'androidtv' || source === 'appletv') {
    return source
  }
  return 'roku'
})
const isRoku = computed(() => provider.value === 'roku')
const providerLabel = computed(
  () =>
    ({
      roku: 'Roku',
      samsung: 'Samsung',
      lg: 'LG',
      androidtv: 'Android TV',
      appletv: 'Apple TV'
    })[provider.value]
)
const providerBrand = computed(() => props.device.metadata.smartTv?.brand ?? providerLabel.value)
const providerModel = computed(
  () =>
    info.value?.model ??
    props.device.metadata.smartTv?.model ??
    props.device.metadata.model ??
    providerLabel.value
)
const protocolLabel = computed(
  () => props.device.metadata.smartTv?.protocol ?? (isRoku.value ? 'ECP' : 'Rede local')
)

const dotState = computed(() =>
  props.device.status.online === true
    ? 'online'
    : props.device.status.online === false
      ? 'offline'
      : 'pending'
)

const telemetryApp = computed(() => {
  const value = props.device.telemetry?.values.rokuApp
  return typeof value === 'string' && value ? value : null
})
const isOffline = computed(() => props.device.status.online === false)
const currentApp = computed(() =>
  isOffline.value
    ? 'Sem resposta'
    : (telemetryApp.value ?? info.value?.activeApp?.name ?? 'Tela inicial')
)
const ecpMode = computed(() => {
  const value = props.device.telemetry?.values.rokuMode
  if (typeof value === 'string' && value) return value
  return info.value?.ecpMode ?? null
})
const limited = computed(() => !isOffline.value && ecpMode.value === 'limited')
const controlsDisabled = computed(() => Boolean(busy.value) || limited.value)
const isTv = computed(() => info.value?.isTv === true)

let infoRefreshTimer: ReturnType<typeof setTimeout> | null = null
function scheduleInfoRefresh(delay: number): void {
  if (infoRefreshTimer) clearTimeout(infoRefreshTimer)
  infoRefreshTimer = setTimeout(() => {
    infoRefreshTimer = null
    void loadInfo()
  }, delay)
}

onBeforeUnmount(() => {
  if (infoRefreshTimer) clearTimeout(infoRefreshTimer)
})

function messageFor(reason: unknown, fallback: string): string {
  const raw = reason instanceof Error ? reason.message : fallback
  const text = raw.replace(/^Error invoking remote method '[^']+':\s*/i, '')
  if (/TimeoutError|aborted due to timeout|timed out|timeout/i.test(text)) {
    return 'O Roku não respondeu. Verifique se ele está ligado e na mesma rede.'
  }
  return text.replace(/^RokuLimitedModeError:\s*/i, '') || fallback
}

async function loadInfo(force = false): Promise<void> {
  if (!isRoku.value) return
  if (isOffline.value && !force) {
    info.value = null
    return
  }
  try {
    info.value = await window.dockiot.roku.info(props.device.id)
    error.value = null
  } catch (reason) {
    error.value = messageFor(reason, 'Não foi possível ler o Roku')
  }
}

async function loadApps(force = false): Promise<void> {
  if (!isRoku.value) return
  if (isOffline.value && !force) {
    apps.value = []
    appsError.value = null
    return
  }
  try {
    apps.value = await window.dockiot.roku.apps(props.device.id)
    const selected = apps.value.find((app) => app.id === selectedApp.value)
    selectedApp.value = selected?.id ?? apps.value[0]?.id ?? ''
    appsError.value = null
  } catch (reason) {
    apps.value = []
    appsError.value = messageFor(reason, 'Não foi possível listar os apps do Roku')
  }
}

async function refresh(force = false): Promise<void> {
  if (!isRoku.value) {
    loading.value = false
    return
  }
  if (isOffline.value && !force) {
    info.value = null
    apps.value = []
    appsError.value = null
    error.value = null
    loading.value = false
    return
  }
  loading.value = true
  try {
    await Promise.all([loadInfo(force), loadApps(force)])
  } finally {
    loading.value = false
  }
}

async function sendKey(key: RokuKey): Promise<void> {
  if (!isRoku.value || busy.value || isOffline.value || limited.value) return
  busy.value = key
  error.value = null
  try {
    await window.dockiot.devices.command(props.device.id, { type: 'roku-key', key })
    scheduleInfoRefresh(500)
  } catch (reason) {
    error.value = messageFor(reason, 'Não foi possível enviar a tecla')
  } finally {
    busy.value = null
  }
}

async function launch(): Promise<void> {
  if (!isRoku.value || !selectedApp.value || busy.value || isOffline.value || limited.value) return
  busy.value = 'launch'
  error.value = null
  try {
    await window.dockiot.devices.command(props.device.id, {
      type: 'roku-launch',
      appId: selectedApp.value
    })
    scheduleInfoRefresh(700)
  } catch (reason) {
    error.value = messageFor(reason, 'Não foi possível abrir o app')
  } finally {
    busy.value = null
  }
}

onMounted(() => {
  if (isOffline.value) {
    loading.value = false
    return
  }
  void refresh()
})

watch(
  () => props.device.status.online,
  (online, previous) => {
    if (online === false) {
      info.value = null
      apps.value = []
      appsError.value = null
      error.value = null
      loading.value = false
      busy.value = null
      return
    }
    if (online === true && previous === false) void refresh()
  }
)

watch(
  () => props.device.telemetry?.values.rokuMode,
  (mode, previous) => {
    if (isOffline.value) return
    if (previous === 'limited' && mode !== 'limited') {
      appsError.value = null
      void loadApps()
    }
  }
)
</script>

<template>
  <div class="media-panel">
    <header class="media-head">
      <span class="media-icon" aria-hidden="true">
        <Tv :size="16" :stroke-width="1.9" />
      </span>
      <div class="media-copy">
        <span class="media-name">{{ info?.name ?? device.name }}</span>
        <span class="media-meta mono">
          {{ providerModel }}
          <template v-if="isRoku && info?.softwareVersion"> · v{{ info.softwareVersion }}</template>
          <template v-else> · {{ protocolLabel }}</template>
        </span>
      </div>
      <span class="provider-pill">{{ providerLabel }}</span>
      <span class="media-status">
        <StatusDot :state="dotState" :size="6" :label="statusText(device.status)" />
        {{ statusText(device.status) }}
      </span>
    </header>

    <div v-if="isRoku" class="active-app">
      <span class="active-label">Agora</span>
      <span class="active-name">{{ currentApp }}</span>
      <span v-if="limited" class="mode-pill">Limited</span>
    </div>

    <div v-if="isOffline" class="offline-state" role="status">
      <span class="offline-icon" aria-hidden="true">
        <PowerOff :size="20" :stroke-width="1.8" />
      </span>
      <strong>{{ providerLabel }} sem resposta</strong>
      <span>Verifique se a Smart TV está ligada e na mesma rede para liberar o controle.</span>
    </div>

    <div v-else-if="!isRoku" class="status-only">
      <span class="status-only-icon" aria-hidden="true">
        <Tv :size="24" :stroke-width="1.7" />
      </span>
      <span class="status-only-title">{{ providerBrand }} · {{ providerModel }}</span>
      <span class="status-only-copy">
        Identificada na rede local via {{ protocolLabel }}. O controle remoto desta marca será
        habilitado em uma próxima versão.
      </span>
      <span class="status-only-address mono">{{ deviceAddress(device) }}</span>
    </div>

    <template v-else>
      <div v-if="limited" class="media-note is-warn" role="status">
        Controle bloqueado pelo modo Limited. No Roku, ative
        <strong
          >Settings → System → Advanced system settings → Control by mobile apps → Network access →
          Default</strong
        >.
      </div>

      <div v-if="error" class="media-note is-error" role="alert">{{ error }}</div>

      <div class="remote" role="group" aria-label="Controle remoto do Roku">
        <button type="button" class="key" :disabled="controlsDisabled" @click="sendKey('Home')">
          <Home :size="14" :stroke-width="2" />
          <span>Home</span>
        </button>
        <button
          type="button"
          class="key"
          aria-label="Acima"
          :disabled="controlsDisabled"
          @click="sendKey('Up')"
        >
          <ChevronUp :size="16" :stroke-width="2.2" />
        </button>
        <button
          type="button"
          class="key"
          aria-label="Voltar"
          :disabled="controlsDisabled"
          @click="sendKey('Back')"
        >
          <Undo2 :size="14" :stroke-width="2" />
          <span>Voltar</span>
        </button>

        <button
          type="button"
          class="key"
          aria-label="Esquerda"
          :disabled="controlsDisabled"
          @click="sendKey('Left')"
        >
          <ChevronLeft :size="16" :stroke-width="2.2" />
        </button>
        <button
          type="button"
          class="key key-ok"
          :disabled="controlsDisabled"
          @click="sendKey('Select')"
        >
          OK
        </button>
        <button
          type="button"
          class="key"
          aria-label="Direita"
          :disabled="controlsDisabled"
          @click="sendKey('Right')"
        >
          <ChevronRight :size="16" :stroke-width="2.2" />
        </button>

        <button
          type="button"
          class="key"
          aria-label="Retroceder"
          :disabled="controlsDisabled"
          @click="sendKey('Rev')"
        >
          <Rewind :size="14" :stroke-width="2" />
        </button>
        <button
          type="button"
          class="key"
          aria-label="Abaixo"
          :disabled="controlsDisabled"
          @click="sendKey('Down')"
        >
          <ChevronDown :size="16" :stroke-width="2.2" />
        </button>
        <button
          type="button"
          class="key"
          aria-label="Avançar"
          :disabled="controlsDisabled"
          @click="sendKey('Fwd')"
        >
          <FastForward :size="14" :stroke-width="2" />
        </button>

        <button
          type="button"
          class="key"
          aria-label="Reproduzir"
          :disabled="controlsDisabled"
          @click="sendKey('Play')"
        >
          <Play :size="14" :stroke-width="2" />
        </button>
        <button
          type="button"
          class="key"
          title="Informações"
          :disabled="controlsDisabled"
          @click="sendKey('Info')"
        >
          <Info :size="14" :stroke-width="2" />
          <span>Info</span>
        </button>
        <button
          type="button"
          class="key"
          aria-label="Pausar"
          :disabled="controlsDisabled"
          @click="sendKey('Pause')"
        >
          <Pause :size="14" :stroke-width="2" />
        </button>
      </div>

      <div v-if="isTv" class="volume" role="group" aria-label="Volume da TV">
        <button
          type="button"
          class="key"
          :disabled="controlsDisabled"
          @click="sendKey('VolumeDown')"
        >
          Vol −
        </button>
        <button
          type="button"
          class="key"
          :disabled="controlsDisabled"
          @click="sendKey('VolumeMute')"
        >
          Mudo
        </button>
        <button type="button" class="key" :disabled="controlsDisabled" @click="sendKey('VolumeUp')">
          Vol +
        </button>
      </div>

      <div v-if="apps.length" class="apps">
        <label class="field-label" for="roku-app">Abrir app</label>
        <div class="apps-row">
          <select
            id="roku-app"
            v-model="selectedApp"
            class="app-select"
            :disabled="controlsDisabled"
          >
            <option v-for="app in apps" :key="app.id" :value="app.id">
              {{ app.name }}
            </option>
          </select>
          <button
            type="button"
            class="btn primary"
            :disabled="!selectedApp || controlsDisabled"
            @click="launch"
          >
            Abrir
          </button>
        </div>
      </div>
      <p v-else-if="appsError && !limited" class="media-foot">{{ appsError }}</p>
      <p v-else-if="loading" class="media-foot">Lendo apps…</p>
    </template>

    <footer class="media-foot">
      <span class="mono">{{ deviceAddress(device) }}</span>
      <button
        v-if="isRoku"
        type="button"
        class="text-action"
        :disabled="loading"
        @click="refresh(true)"
      >
        <RefreshCw :size="11" :stroke-width="2" />
        Atualizar
      </button>
    </footer>
  </div>
</template>

<style scoped>
.media-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  overflow: hidden;
}

.media-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.media-icon {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: var(--d-temp);
  background: color-mix(in srgb, var(--d-temp) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-temp) 22%, transparent);
  flex: none;
}

.media-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.media-name {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--d-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.media-meta,
.media-status {
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
}

.media-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.provider-pill {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--d-muted);
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.status-only {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  padding: 24px 18px;
  border-radius: 12px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.02);
}

.status-only-icon {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  color: var(--d-temp);
  background: color-mix(in srgb, var(--d-temp) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-temp) 22%, transparent);
}

.status-only-title {
  font-size: 12px;
  font-weight: 650;
  color: var(--d-text);
}

.status-only-copy {
  max-width: 34ch;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--d-muted);
}

.status-only-address {
  font-size: 10px;
  color: var(--d-faint);
}

.active-app {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 7px 9px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.active-label {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--d-faint);
  flex: none;
}

.active-name {
  min-width: 0;
  flex: 1;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--d-text-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mode-pill {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--d-warn);
  background: rgba(244, 185, 79, 0.1);
  border: 1px solid rgba(244, 185, 79, 0.25);
}

.media-note {
  padding: 6px 8px;
  border-radius: 8px;
  font-size: 10px;
  line-height: 1.4;
}

.media-note.is-warn {
  color: var(--d-warn);
  background: rgba(244, 185, 79, 0.08);
  border: 1px solid rgba(244, 185, 79, 0.2);
}

.media-note.is-error {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.08);
  border: 1px solid rgba(255, 122, 122, 0.2);
}

.offline-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  padding: 24px 18px;
  border-radius: 12px;
  border: 1px dashed var(--d-line-strong);
  background: rgba(255, 255, 255, 0.02);
  color: var(--d-muted);
}

.offline-icon {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  margin-bottom: 2px;
  border-radius: 999px;
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.08);
  border: 1px solid rgba(255, 122, 122, 0.18);
}

.offline-state strong {
  font-size: 12px;
  color: var(--d-text);
}

.offline-state span {
  max-width: 30ch;
  font-size: 9.5px;
  line-height: 1.5;
}

.remote {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}

.volume {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}

.key {
  min-height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: 8px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.035);
  color: var(--d-text-soft);
  font-size: 9.5px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease,
    border-color 140ms ease;
}

.key:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.075);
  color: var(--d-text);
}

.key:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 1px;
}

.key:disabled {
  opacity: 0.5;
  cursor: default;
}

.key-ok {
  color: #08100f;
  background: var(--d-accent);
  border-color: var(--d-accent);
  font-weight: 750;
}

.key-ok:hover:not(:disabled) {
  color: #08100f;
  background: color-mix(in srgb, var(--d-accent) 88%, white);
}

.apps {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.apps-row {
  display: flex;
  gap: 5px;
}

.app-select {
  min-width: 0;
  flex: 1;
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--d-line);
  background: #0d141c;
  color: var(--d-text-soft);
  font-size: 10px;
}

.app-select:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 1px;
}

.media-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  color: var(--d-faint);
}

.text-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  min-width: 24px;
  padding: 4px 6px;
  border: 0;
  background: transparent;
  color: var(--d-muted);
  font-size: 10px;
  cursor: pointer;
}

.text-action:hover {
  color: var(--d-text);
}
</style>
