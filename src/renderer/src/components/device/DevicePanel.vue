<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Device, DeviceCategory } from '@shared/types'
import { deviceAddress, formatLatency, formatMetricValue, relativeTime, CATEGORY_ICONS, statusText } from '../../utils/device'
import { useToast } from '../../composables/useToast'
import Sparkline from './Sparkline.vue'
import StatusDot from '../StatusDot.vue'
import ToggleSwitch from '../ToggleSwitch.vue'

const props = defineProps<{ device: Device }>()

const { push } = useToast()
const busy = ref(false)
const history = ref<number[]>([])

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
  sensor: ['contact', 'motion', 'smoke', 'smoke_state', 'temperature', 'co2', 'battery'],
  lighting: ['power', 'brightness', 'watts'],
  climate: ['temperature', 'humidity', 'co2'],
  network: ['downloadMbps', 'clients', 'uploadMbps', 'uptimeHours']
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
const isSensor = computed(() => props.device.category === 'sensor')
const isTuya = computed(() => props.device.sourceType === 'tuya')
const isLighting = computed(() => props.device.category === 'lighting')

const primaryKey = computed(() => {
  const preferred = PREFERRED[props.device.category].find((key) => key in values.value)
  if (preferred) return preferred
  return keys.value.find((key) => !PRIMARY_HIDDEN.has(key)) ?? keys.value[0] ?? null
})

const primaryValue = computed(() =>
  primaryKey.value ? values.value[primaryKey.value] : null
)
const primaryMeta = computed(() =>
  primaryKey.value ? (METRIC_META[primaryKey.value] ?? { label: primaryKey.value }) : null
)
const primaryNumeric = computed(() =>
  typeof primaryValue.value === 'number' ? primaryValue.value : null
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
    if (typeof value === 'string') return value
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

const showBigReading = computed(() => {
  if (!isSensor.value) return true
  return primaryKey.value === 'temperature' || primaryKey.value === 'co2'
})

const chartKey = computed(() => {
  if (primaryNumeric.value !== null && primaryKey.value !== 'battery') return primaryKey.value
  return (
    keys.value.find(
      (key) =>
        key !== 'power' &&
        key !== 'battery' &&
        SECONDARY_METRICS.has(key) &&
        typeof values.value[key] === 'number'
    ) ?? null
  )
})

const chartNumeric = computed(() => {
  if (!chartKey.value) return null
  const value = values.value[chartKey.value]
  return typeof value === 'number' ? value : null
})

const chartLabel = computed(() =>
  chartKey.value ? (METRIC_META[chartKey.value]?.label ?? chartKey.value) : ''
)

const chartValues = computed(() => {
  if (chartNumeric.value === null) return []
  return history.value.length >= 2
    ? history.value
    : [chartNumeric.value, chartNumeric.value]
})

const showChart = computed(
  () =>
    chartNumeric.value !== null &&
    chartKey.value !== 'battery' &&
    !(isSensor.value && !showBigReading.value)
)

const secondary = computed(() =>
  keys.value
    .filter(
      (key) =>
        SECONDARY_METRICS.has(key) &&
        key !== primaryKey.value &&
        (!showChart.value || key !== chartKey.value)
    )
    .map((key) => ({
      key,
      label: METRIC_META[key]?.label ?? key,
      unit: METRIC_META[key]?.unit ?? '',
      value: formatMetricValue(values.value[key])
    }))
)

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
      label: dps.length > 1 ? `Canal ${index + 1}` : 'Acionar',
      value,
      main
    }
  })
})

const showTuyaSwitches = computed(() => switchControls.value.length > 0)
const showDemoPower = computed(
  () => props.device.isDemo && isLighting.value && 'power' in values.value
)

const powerOn = computed(() => {
  const value = values.value.power
  if (typeof value === 'boolean') return value
  return props.device.metadata.power !== false
})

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

const pauseWarning = computed(() => {
  if (isCloudOnly.value) {
    return 'Fora da rede local: o catálogo e o estado vêm apenas da nuvem.'
  }
  if (props.device.status.error) return props.device.status.error
  if (props.device.isDemo) {
    return isSensor.value ? null : 'Dados simulados para explorar a interface'
  }
  if (keys.value.length === 0) return 'Sem métricas — monitorando apenas a disponibilidade'
  return null
})

let lastChartKey: string | null = null

watch(
  () => [props.device.telemetry, chartKey.value] as const,
  ([telemetry, key]) => {
    if (!telemetry || !key) {
      history.value = []
      lastChartKey = null
      return
    }
    if (key !== lastChartKey) {
      history.value = []
      lastChartKey = key
    }
    const value = telemetry.values[key]
    if (typeof value !== 'number') {
      history.value = []
      return
    }
    history.value = [...history.value, value].slice(-30)
  },
  { immediate: true }
)

async function toggleControl(control: SwitchControl, value: boolean | null): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    await window.dockiot.devices.command(
      props.device.id,
      control.main
        ? { type: 'set-power', value: Boolean(value) }
        : { type: 'set-dp', dp: control.dp, code: control.code, value: Boolean(value) }
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível alterar o dispositivo', 'error')
  } finally {
    busy.value = false
  }
}

async function toggleDemo(value: boolean | null): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    await window.dockiot.devices.command(props.device.id, {
      type: 'set-power',
      value: Boolean(value)
    })
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível alterar a luz', 'error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="panel" :class="{ 'is-compact': isSensor }">
    <div class="panel-head">
      <span class="category-tile" aria-hidden="true">
        <component :is="icon" :size="16" :stroke-width="1.8" />
      </span>
      <div class="panel-status">
        <StatusDot :state="dotState" :size="7" />
        <span>{{ statusLabel }}</span>
        <span class="divider" />
        <span class="mono">{{ formatLatency(device.status.latencyMs) }}</span>
      </div>
    </div>

    <div v-if="primaryMeta" class="reading" :class="`is-${primaryTone}`">
      <span class="reading-label">{{ primaryMeta.label }}</span>
      <div v-if="showBigReading" class="reading-value mono">
        <span>{{ primaryDisplay }}</span>
        <span v-if="primaryMeta.unit" class="reading-unit">{{ primaryMeta.unit }}</span>
      </div>
      <div v-else class="state-chip" :class="`is-${primaryTone}`">
        <span class="state-dot" aria-hidden="true" />
        {{ primaryDisplay }}
      </div>
    </div>

    <div v-else class="reading empty">
      <span class="reading-label">{{ device.category === 'camera' ? 'Fluxo de vídeo' : 'Disponibilidade' }}</span>
      <div class="reading-value mono">{{ device.status.online ? 'Online' : 'Aguardando' }}</div>
    </div>

    <div v-if="showTuyaSwitches" class="switches">
      <div v-for="control in switchControls" :key="control.dp" class="switch-row">
        <div class="switch-copy">
          <span class="switch-label">{{ control.label }}</span>
          <span class="switch-hint">Comando local Tuya</span>
        </div>
        <ToggleSwitch
          :model-value="control.value"
          :disabled="busy"
          :label="control.label"
          @update:model-value="toggleControl(control, $event)"
        />
      </div>
    </div>

    <div v-else-if="showDemoPower" class="switches">
      <div class="switch-row">
        <div class="switch-copy">
          <span class="switch-label">Acionar luz</span>
          <span class="switch-hint">Comando local de demonstração</span>
        </div>
        <ToggleSwitch
          :model-value="powerOn"
          :disabled="busy"
          label="Acionar luz"
          @update:model-value="toggleDemo"
        />
      </div>
    </div>

    <div v-if="batteryLevel !== null" class="battery-card" :class="`is-${batteryTone}`">
      <div class="battery-head">
        <span class="battery-label">Bateria</span>
        <span class="battery-value mono">{{ batteryLevel }}<small>%</small></span>
      </div>
      <div class="battery-track" aria-hidden="true">
        <span class="battery-fill" :style="{ width: `${batteryLevel}%` }" />
      </div>
    </div>

    <div v-if="showChart" class="chart">
      <div class="chart-head">
        <span class="chart-label">{{ chartLabel }}</span>
      </div>
      <Sparkline
        :values="chartValues"
        :height="isSensor ? 26 : 42"
      />
    </div>

    <div v-if="secondary.length" class="metrics">
      <div v-for="metric in secondary" :key="metric.key" class="metric">
        <span class="metric-label">{{ metric.label }}</span>
        <span class="metric-value mono">{{ metric.value }}<span v-if="metric.unit" class="metric-unit">{{ metric.unit }}</span></span>
      </div>
    </div>

    <div class="panel-foot">
      <span class="foot-address mono">{{ address }}</span>
      <span class="foot-seen">Atualizado {{ relativeTime(device.telemetry?.updatedAt ?? device.status.lastSeenAt) }}</span>
    </div>

    <p v-if="pauseWarning" class="pause-warning">{{ pauseWarning }}</p>
  </div>
</template>

<style scoped>
.panel {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px 18px 14px;
  background:
    radial-gradient(90% 120% at 100% 0%, rgba(53, 214, 194, 0.07), transparent 55%),
    linear-gradient(180deg, #0e161f, #090e14);
  overflow: auto;
}

.panel.is-compact {
  padding: 12px 14px 11px;
}

.panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 18px;
}

.is-compact .panel-head {
  margin-bottom: 12px;
}

.category-tile {
  width: 27px;
  height: 27px;
  border-radius: 8px;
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
  gap: 6px;
  font-size: 10.5px;
  color: var(--d-muted);
  min-width: 0;
}

.divider {
  width: 1px;
  height: 10px;
  background: var(--d-line);
}

.reading {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.reading-label {
  font-size: 11px;
  color: var(--d-muted);
}

.reading-value {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 44px;
  line-height: 1.05;
  letter-spacing: -0.04em;
  color: var(--d-text);
  font-weight: 500;
}

.is-compact .reading-value {
  font-size: 30px;
}

.reading.empty .reading-value {
  font-size: 28px;
  letter-spacing: -0.02em;
}

.reading-unit {
  font-size: 14px;
  letter-spacing: 0;
  color: var(--d-accent);
  font-weight: 500;
}

.state-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  align-self: flex-start;
  margin-top: 2px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--d-line-strong);
  background: rgba(255, 255, 255, 0.04);
  color: var(--d-text-soft);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.state-chip.is-ok {
  border-color: rgba(71, 219, 160, 0.28);
  background: rgba(71, 219, 160, 0.1);
  color: var(--d-ok);
}

.state-chip.is-warn {
  border-color: rgba(244, 185, 79, 0.3);
  background: rgba(244, 185, 79, 0.1);
  color: var(--d-warn);
}

.state-chip.is-danger {
  border-color: rgba(255, 122, 122, 0.3);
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

.switches {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 14px;
}

.is-compact .switches {
  margin-top: 10px;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--d-line);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.018);
}

.switch-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.switch-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--d-text);
}

.switch-hint {
  font-size: 8.5px;
  color: var(--d-faint);
}

.battery-card {
  margin-top: 14px;
  padding: 9px 10px 6px;
  border: 1px solid var(--d-line);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.018);
}

.is-compact .battery-card {
  margin-top: 10px;
}

.battery-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 2px;
}

.battery-label {
  font-size: 9.5px;
  color: var(--d-muted);
}

.battery-value {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--d-text);
}

.battery-value small {
  margin-left: 1px;
  font-size: 9px;
  color: var(--d-faint);
}

.battery-card.is-ok .battery-value {
  color: var(--d-ok);
}

.battery-card.is-warn .battery-value {
  color: var(--d-warn);
}

.battery-card.is-danger .battery-value {
  color: var(--d-danger);
}

.battery-track {
  height: 4px;
  margin-top: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.battery-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--d-accent);
  transition: width 320ms var(--d-ease);
}

.battery-card.is-ok .battery-fill {
  background: var(--d-ok);
}

.battery-card.is-warn .battery-fill {
  background: var(--d-warn);
}

.battery-card.is-danger .battery-fill {
  background: var(--d-danger);
}

.chart {
  margin-top: 12px;
}

.chart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 3px;
}

.chart-label {
  font-size: 9px;
  color: var(--d-faint);
}

.metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin-top: 14px;
  padding-top: 11px;
  border-top: 1px solid var(--d-line);
}

.is-compact .metrics {
  margin-top: 10px;
  padding-top: 9px;
}

.metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 78px;
  padding: 0 16px 0 0;
  margin-right: 16px;
  border-right: 1px solid var(--d-line);
}

.metric:last-child {
  border-right: 0;
  margin-right: 0;
  padding-right: 0;
}

.metric-label {
  font-size: 9.5px;
  color: var(--d-faint);
}

.metric-value {
  font-size: 13px;
  color: var(--d-text-soft);
}

.metric-unit {
  margin-left: 3px;
  font-size: 9px;
  color: var(--d-faint);
}

.panel-foot {
  margin-top: auto;
  padding-top: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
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

.pause-warning {
  margin: 8px 0 0;
  font-size: 9.5px;
  color: var(--d-faint);
}
</style>
