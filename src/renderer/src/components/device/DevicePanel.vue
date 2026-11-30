<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Droplets, Power, Thermometer } from '@lucide/vue'
import type { Device, DeviceCategory } from '@shared/types'
import { DEVICE_CATEGORY, SOURCE_TYPE } from '@shared/constants'
import {
  deviceAddress,
  formatLatency,
  formatMetricValue,
  relativeTime,
  CATEGORY_ICONS,
  statusText
} from '../../utils/device'
import { useToast } from '../../composables/useToast'
import Sparkline from './Sparkline.vue'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{ device: Device }>()

const { push } = useToast()
const busy = ref(false)
const metricHistory = ref<Record<string, number[]>>({})

const METRIC_META: Record<string, { label: string; unit?: string }> = {
  temperature: { label: 'Temperatura', unit: '°C' },
  humidity: { label: 'Umidade', unit: '%' },
  co2: { label: 'CO₂', unit: 'ppm' },
  battery: { label: 'Bateria', unit: '%' },
  contact: { label: 'Contato' },
  motion: { label: 'Movimento' },
  smoke: { label: 'Fumaça' },
  smoke_state: { label: 'Fumaça' },
  alarm: { label: 'Alarme' },
  power: { label: 'Energia' },
  brightness: { label: 'Brilho', unit: '%' },
  watts: { label: 'Consumo', unit: 'W' },
  volts: { label: 'Tensão', unit: 'V' },
  amps: { label: 'Corrente', unit: 'A' },
  clients: { label: 'Clientes' },
  downloadMbps: { label: 'Download', unit: 'Mbps' },
  uploadMbps: { label: 'Upload', unit: 'Mbps' },
  uptimeHours: { label: 'Uptime', unit: 'h' },
  bitrateMbps: { label: 'Bitrate', unit: 'Mbps' },
  fps: { label: 'Quadros', unit: 'fps' },
  codec: { label: 'Codec' }
}

const PREFERRED: Record<DeviceCategory, string[]> = {
  camera: ['bitrateMbps', 'fps'],
  sensor: ['contact', 'motion', 'smoke', 'smoke_state', 'temperature', 'co2'],
  lighting: ['power', 'brightness', 'watts'],
  climate: ['temperature', 'humidity', 'co2'],
  network: ['downloadMbps', 'clients', 'uploadMbps', 'uptimeHours'],
  media: []
}

const PRIMARY_HIDDEN = new Set(['power', 'battery', 'contact', 'motion', 'smoke', 'smoke_state'])
const SECONDARY_METRICS = new Set([
  'brightness',
  'temperature',
  'humidity',
  'co2',
  'watts',
  'volts',
  'amps',
  'clients',
  'downloadMbps',
  'uploadMbps',
  'uptimeHours',
  'bitrateMbps',
  'fps',
  'codec'
])

const values = computed(() => props.device.telemetry?.values ?? {})
const keys = computed(() => Object.keys(values.value))
const isSensor = computed(() => props.device.category === DEVICE_CATEGORY.SENSOR)
const isTuya = computed(() => props.device.sourceType === SOURCE_TYPE.TUYA)
const isLighting = computed(() => props.device.category === DEVICE_CATEGORY.LIGHTING)

const temperatureValue = computed(() =>
  typeof values.value.temperature === 'number' ? values.value.temperature : null
)
const humidityValue = computed(() =>
  typeof values.value.humidity === 'number' ? values.value.humidity : null
)
const co2Value = computed(() => (typeof values.value.co2 === 'number' ? values.value.co2 : null))
const wattsValue = computed(() =>
  typeof values.value.watts === 'number' ? values.value.watts : null
)

const hasTemperature = computed(() => temperatureValue.value !== null)
const hasHumidity = computed(() => humidityValue.value !== null)

const primaryKey = computed(() => {
  const preferred = PREFERRED[props.device.category].find((key) => key in values.value)
  if (preferred) return preferred
  return keys.value.find((key) => !PRIMARY_HIDDEN.has(key)) ?? keys.value[0] ?? null
})

const layout = computed<'climate' | 'lighting' | 'state' | 'status' | 'default'>(() => {
  if (isLighting.value) return 'lighting'
  if (props.device.category === DEVICE_CATEGORY.CLIMATE) return 'climate'
  if (isSensor.value) {
    const stateKeys = ['contact', 'motion', 'smoke', 'smoke_state', 'alarm']
    if (stateKeys.includes(primaryKey.value ?? '')) return 'state'
    if (hasTemperature.value || hasHumidity.value || co2Value.value !== null) return 'climate'
    return 'state'
  }
  if (hasTemperature.value || hasHumidity.value || co2Value.value !== null) return 'climate'
  if (props.device.category === DEVICE_CATEGORY.NETWORK) return 'status'
  return 'default'
})

const primaryValue = computed(() => (primaryKey.value ? values.value[primaryKey.value] : null))
const primaryMeta = computed(() =>
  primaryKey.value ? (METRIC_META[primaryKey.value] ?? { label: primaryKey.value }) : null
)

const contactOpen = (value: unknown): boolean =>
  value === true || (typeof value === 'string' && /abert/i.test(value))
const motionActive = (value: unknown): boolean =>
  value === true || (typeof value === 'string' && !/sem|nenhum|parado/i.test(value))

const primaryDisplay = computed(() => {
  const key = primaryKey.value
  const value = primaryValue.value
  if (value === null || value === undefined) return '—'
  if (key === 'contact') {
    if (typeof value === 'string') {
      if (/abert/i.test(value)) return 'Aberto'
      if (/fech/i.test(value)) return 'Fechado'
      return value
    }
    return contactOpen(value) ? 'Aberto' : 'Fechado'
  }
  if (key === 'motion') {
    if (typeof value === 'string') return value
    return motionActive(value) ? 'Movimento' : 'Sem movimento'
  }
  if (key === 'smoke' || key === 'smoke_state') {
    return contactOpen(value) ? 'Fumaça detectada' : 'Normal'
  }
  if (key === 'alarm') return contactOpen(value) ? 'Alarme' : 'Normal'
  if (value === true) return 'Ligado'
  if (value === false) return 'Desligado'
  return formatMetricValue(value)
})

const primaryTone = computed(() => {
  const key = primaryKey.value
  const value = primaryValue.value
  if (key === 'contact') return contactOpen(value) ? 'warn' : 'ok'
  if (key === 'motion') return motionActive(value) ? 'warn' : 'ok'
  if (key === 'smoke' || key === 'smoke_state' || key === 'alarm') {
    return contactOpen(value) ? 'danger' : 'ok'
  }
  return 'neutral'
})

const batteryLevel = computed(() =>
  typeof values.value.battery === 'number' ? Math.round(values.value.battery) : null
)
const batteryTone = computed(() => {
  if (batteryLevel.value === null) return 'ok'
  if (batteryLevel.value >= 50) return 'ok'
  if (batteryLevel.value >= 20) return 'warn'
  return 'danger'
})

interface SwitchControl {
  dp: number
  code: string
  label: string
  value: boolean
  main: boolean
}

const switchControls = computed<SwitchControl[]>(() => {
  const tuya = props.device.metadata.tuya
  if (!isTuya.value || !isLighting.value || !tuya) return []
  const dps = (tuya.dps ?? [])
    .filter((dp) => /^switch(_\d+)*$/.test(dp.code) || dp.code === 'switch_led')
    .sort((a, b) => a.id - b.id)
  if (!dps.length) return []
  return dps.map((dp, index) => {
    const main = dp.id === (tuya.powerDp ?? 1)
    const raw = values.value[dp.code]
    const value =
      main && typeof values.value.power === 'boolean'
        ? values.value.power
        : typeof raw === 'boolean'
          ? raw
          : false
    return {
      dp: dp.id,
      code: dp.code,
      label: dps.length > 1 ? `Canal ${index + 1}` : 'Luz',
      value,
      main
    }
  })
})

const showChannels = computed(
  () => switchControls.value.length > 0 || (props.device.isDemo && isLighting.value)
)
const demoPowerOn = computed(() => values.value.power !== false)

const chips = computed(() => {
  const result: Array<{ value: string; unit: string }> = []
  if (layout.value === 'climate') {
    if (co2Value.value !== null) {
      result.push({ value: formatMetricValue(co2Value.value), unit: 'ppm CO₂' })
    }
    return result
  }
  if (layout.value === 'state') {
    if (temperatureValue.value !== null) {
      result.push({ value: formatMetricValue(temperatureValue.value), unit: '°C' })
    }
    if (humidityValue.value !== null) {
      result.push({ value: formatMetricValue(humidityValue.value), unit: '%' })
    }
    return result
  }
  if (layout.value === 'lighting' && wattsValue.value !== null) {
    result.push({ value: formatMetricValue(wattsValue.value), unit: 'W' })
  }
  return result
})

const secondary = computed(() =>
  keys.value
    .filter(
      (key) =>
        SECONDARY_METRICS.has(key) &&
        key !== 'co2' &&
        key !== 'temperature' &&
        key !== 'humidity' &&
        key !== 'watts'
    )
    .map((key) => ({
      key,
      label: METRIC_META[key]?.label ?? key,
      unit: METRIC_META[key]?.unit ?? '',
      value: formatMetricValue(values.value[key])
    }))
)

const address = computed(() => deviceAddress(props.device))
const icon = computed(() => CATEGORY_ICONS[props.device.category])
const isCloudOnly = computed(
  () => isTuya.value && props.device.metadata.tuya?.supportLocal === false
)
const statusLabel = computed(() =>
  isCloudOnly.value ? 'Somente nuvem' : statusText(props.device.status)
)
const dotState = computed(() =>
  props.device.status.online === true
    ? 'online'
    : props.device.status.online === false
      ? 'offline'
      : 'pending'
)
const latency = computed(() =>
  props.device.status.latencyMs === null ? null : formatLatency(props.device.status.latencyMs)
)

const reason = computed(() => {
  if (
    props.device.sourceType === SOURCE_TYPE.TUYA &&
    props.device.category === DEVICE_CATEGORY.CAMERA
  ) {
    return 'Câmera Tuya: reprodução local não suportada nesta versão.'
  }
  if (isCloudOnly.value) return 'Fora da rede local — somente nuvem.'
  return props.device.status.error
})

function historyFor(key: string, fallback: number | null): number[] {
  const history = metricHistory.value[key]
  if (history && history.length >= 2) return history
  if (fallback === null) return [0, 0]
  return [fallback, fallback]
}

const MAX_METRIC_KEYS = 12

watch(
  () => props.device.telemetry,
  (telemetry) => {
    if (!telemetry) return
    const next = { ...metricHistory.value }
    for (const [key, value] of Object.entries(telemetry.values)) {
      if (typeof value === 'number') {
        next[key] = [...(next[key] ?? []), value].slice(-24)
      }
    }
    const keys = Object.keys(next)
    if (keys.length > MAX_METRIC_KEYS) {
      for (const key of keys.slice(0, keys.length - MAX_METRIC_KEYS)) delete next[key]
    }
    metricHistory.value = next
  },
  { immediate: true }
)

async function toggleControl(control: SwitchControl): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    await window.dockiot.devices.command(
      props.device.id,
      control.main
        ? { type: 'set-power', value: !control.value }
        : { type: 'set-dp', dp: control.dp, code: control.code, value: !control.value }
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível alterar o dispositivo', 'error')
  } finally {
    busy.value = false
  }
}

async function toggleDemo(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    await window.dockiot.devices.command(props.device.id, {
      type: 'set-power',
      value: !demoPowerOn.value
    })
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível alterar a luz', 'error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="panel" :class="`layout-${layout}`">
    <header class="panel-head">
      <span class="category-tile" aria-hidden="true">
        <component :is="icon" :size="14" :stroke-width="1.9" />
      </span>
      <div class="panel-status">
        <StatusDot :state="dotState" :size="6" />
        <span>{{ statusLabel }}</span>
        <template v-if="latency">
          <span class="divider" />
          <span class="mono latency">{{ latency }}</span>
        </template>
      </div>
      <div
        v-if="batteryLevel !== null"
        class="battery-pill"
        :class="`is-${batteryTone}`"
        :title="`Bateria ${batteryLevel}%`"
        role="img"
        :aria-label="`Bateria ${batteryLevel}%`"
      >
        <span class="battery-track" aria-hidden="true">
          <span class="battery-fill" :style="{ width: `${batteryLevel}%` }" />
        </span>
        <span class="battery-value mono">{{ batteryLevel }}%</span>
      </div>
    </header>

    <p v-if="reason" class="reason">{{ reason }}</p>

    <div
      v-if="layout === 'climate'"
      class="metric-cards"
      :class="{ 'is-dual': hasTemperature && hasHumidity }"
    >
      <div v-if="hasTemperature" class="metric-card is-temp">
        <div class="metric-card-head">
          <span class="metric-card-label">Temperatura</span>
          <Thermometer :size="12" :stroke-width="2" aria-hidden="true" />
        </div>
        <div class="metric-card-value mono">
          {{ formatMetricValue(temperatureValue ?? 0) }}<small>°C</small>
        </div>
        <Sparkline
          :values="historyFor('temperature', temperatureValue)"
          :height="30"
          color="var(--d-temp)"
        />
      </div>
      <div v-if="hasHumidity" class="metric-card is-humidity">
        <div class="metric-card-head">
          <span class="metric-card-label">Umidade</span>
          <Droplets :size="12" :stroke-width="2" aria-hidden="true" />
        </div>
        <div class="metric-card-value mono">
          {{ formatMetricValue(humidityValue ?? 0) }}<small>%</small>
        </div>
        <Sparkline
          :values="historyFor('humidity', humidityValue)"
          :height="30"
          color="var(--d-humidity)"
        />
      </div>
    </div>

    <div v-else-if="layout === 'lighting'" class="channel-grid">
      <button
        v-for="control in switchControls"
        :key="control.dp"
        type="button"
        class="channel"
        :class="{ 'is-on': control.value }"
        :aria-pressed="control.value"
        :aria-label="`${control.label}: ${control.value ? 'ligado' : 'desligado'}`"
        :disabled="busy"
        @click="toggleControl(control)"
      >
        <Power :size="16" :stroke-width="2.1" aria-hidden="true" />
        <span class="channel-label">{{ control.label }}</span>
      </button>
      <button
        v-if="showChannels && !switchControls.length"
        type="button"
        class="channel"
        :class="{ 'is-on': demoPowerOn }"
        :aria-pressed="demoPowerOn"
        aria-label="Acionar luz"
        :disabled="busy"
        @click="toggleDemo"
      >
        <Power :size="16" :stroke-width="2.1" aria-hidden="true" />
        <span class="channel-label">Luz</span>
      </button>
    </div>

    <div v-else-if="layout === 'state'" class="state-row">
      <span class="state-label">{{ primaryMeta?.label ?? 'Estado' }}</span>
      <span class="state-chip" :class="`is-${primaryTone}`">
        <span class="state-dot" aria-hidden="true" />
        {{ primaryDisplay }}
      </span>
    </div>

    <div v-else-if="layout === 'default'" class="reading empty">
      <span class="reading-label">{{
        device.category === DEVICE_CATEGORY.CAMERA ? 'Fluxo de vídeo' : 'Disponibilidade'
      }}</span>
      <div class="reading-value mono">{{ device.status.online ? 'Online' : 'Aguardando' }}</div>
    </div>

    <div v-if="chips.length" class="chip-row">
      <span v-for="chip in chips" :key="chip.unit" class="mini-chip">
        <b>{{ chip.value }}</b>{{ chip.unit }}
      </span>
    </div>

    <div v-if="secondary.length" class="chip-row">
      <span v-for="metric in secondary" :key="metric.key" class="mini-chip">
        {{ metric.label }} <b>{{ metric.value }}</b>{{ metric.unit }}
      </span>
    </div>

    <footer class="panel-foot">
      <span class="foot-address mono">{{ address }}</span>
      <span class="foot-seen">{{
        relativeTime(device.telemetry?.updatedAt ?? device.status.lastSeenAt)
      }}</span>
    </footer>
  </div>
</template>

<style scoped>
.panel {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 11px 13px 10px;
  background:
    radial-gradient(90% 120% at 100% 0%, rgba(53, 214, 194, 0.06), transparent 55%),
    linear-gradient(180deg, #0e161f, #090e14);
  overflow: hidden;
}

.panel-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}

.category-tile {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  color: var(--d-accent);
  background: var(--d-accent-soft);
  border: 1px solid rgba(53, 214, 194, 0.18);
  flex: none;
}

.panel-status {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--d-muted);
  min-width: 0;
  flex: 1;
}

.panel-status > span:nth-child(2) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.divider {
  width: 1px;
  height: 9px;
  background: var(--d-line);
  flex: none;
}

.latency {
  font-size: 9.5px;
  color: var(--d-faint);
}

.battery-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}

.battery-track {
  display: block;
  width: 28px;
  height: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.09);
  overflow: hidden;
}

.battery-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--d-ok);
  transition: width 320ms var(--d-ease);
}

.battery-value {
  font-size: 10px;
  color: var(--d-muted);
}

.battery-pill.is-ok .battery-value {
  color: var(--d-ok);
}

.battery-pill.is-warn .battery-value,
.battery-pill.is-warn .battery-fill {
  color: var(--d-warn);
  background: var(--d-warn);
}

.battery-pill.is-danger .battery-value,
.battery-pill.is-danger .battery-fill {
  color: var(--d-danger);
  background: var(--d-danger);
}

.reason {
  margin: -4px 0 8px;
  font-size: 9.5px;
  line-height: 1.35;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metric-cards {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}

.metric-cards.is-dual {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.metric-card {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 9px 5px;
  border: 1px solid var(--d-line);
  border-radius: 10px;
  min-width: 0;
}

.metric-card.is-temp {
  border-color: rgba(244, 165, 79, 0.22);
  background: linear-gradient(180deg, rgba(244, 165, 79, 0.09), rgba(244, 165, 79, 0.015));
}

.metric-card.is-humidity {
  border-color: rgba(111, 183, 255, 0.22);
  background: linear-gradient(180deg, rgba(111, 183, 255, 0.09), rgba(111, 183, 255, 0.015));
}

.metric-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: var(--d-muted);
}

.metric-card-label {
  font-size: 10px;
  font-weight: 550;
  letter-spacing: 0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metric-card.is-temp .metric-card-head {
  color: var(--d-temp);
}

.metric-card.is-humidity .metric-card-head {
  color: var(--d-humidity);
}

.metric-card-value {
  display: flex;
  align-items: baseline;
  gap: 3px;
  font-size: 25px;
  line-height: 1.1;
  letter-spacing: -0.03em;
  color: var(--d-text);
}

.metric-card-value small {
  font-size: 10px;
  color: var(--d-muted);
  letter-spacing: 0;
}

.metric-card :deep(.sparkline) {
  margin-top: 2px;
}

.channel-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-content: flex-start;
}

.channel {
  flex: 1 1 70px;
  min-width: 64px;
  min-height: 58px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 4px;
  border: 1px solid var(--d-line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.02);
  color: var(--d-muted);
  cursor: pointer;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    color 160ms ease,
    transform 120ms ease;
}

.channel:hover {
  background: rgba(255, 255, 255, 0.06);
  color: var(--d-text-soft);
}

.channel:active {
  transform: scale(0.97);
}

.channel:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 2px;
}

.channel.is-on {
  color: var(--d-accent-strong);
  border-color: var(--d-accent-line);
  background: var(--d-accent-soft);
  box-shadow: 0 0 14px rgba(53, 214, 194, 0.12);
}

.channel:disabled {
  opacity: 0.55;
  cursor: default;
}

.channel-label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.state-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.state-label {
  font-size: 10.5px;
  color: var(--d-muted);
}

.state-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 13px;
  border-radius: 999px;
  border: 1px solid var(--d-line-strong);
  background: rgba(255, 255, 255, 0.04);
  color: var(--d-text-soft);
  font-size: 16px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.state-chip.is-ok {
  border-color: rgba(71, 219, 160, 0.3);
  background: rgba(71, 219, 160, 0.1);
  color: var(--d-ok);
}

.state-chip.is-warn {
  border-color: rgba(244, 185, 79, 0.32);
  background: rgba(244, 185, 79, 0.1);
  color: var(--d-warn);
}

.state-chip.is-danger {
  border-color: rgba(255, 122, 122, 0.32);
  background: rgba(255, 122, 122, 0.1);
  color: var(--d-danger);
}

.state-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  flex: none;
}

.reading.empty .reading-value {
  font-size: 22px;
  letter-spacing: -0.02em;
}

.reading-label {
  font-size: 10px;
  color: var(--d-muted);
}

.reading-value {
  font-size: 22px;
  color: var(--d-text);
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.mini-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.025);
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
}

.mini-chip b {
  font-family: var(--d-mono);
  font-weight: 500;
  color: var(--d-text-soft);
}

.panel-foot {
  margin-top: auto;
  padding-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 9.5px;
  color: var(--d-faint);
}

.foot-address {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.foot-seen {
  white-space: nowrap;
}
</style>
