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
  power: { label: 'Energia' },
  brightness: { label: 'Brilho', unit: '%' },
  watts: { label: 'Consumo', unit: 'W' },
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
  sensor: ['contact', 'battery', 'temperature'],
  lighting: ['power', 'brightness', 'watts'],
  climate: ['temperature', 'humidity', 'co2'],
  network: ['downloadMbps', 'clients', 'uploadMbps', 'uptimeHours']
}

const values = computed(() => props.device.telemetry?.values ?? {})
const keys = computed(() => Object.keys(values.value))

const primaryKey = computed(() => {
  const preferred = PREFERRED[props.device.category].find((key) => key in values.value)
  return preferred ?? keys.value[0] ?? null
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

const chartKey = computed(() => {
  if (primaryNumeric.value !== null) return primaryKey.value
  return (
    keys.value.find((key) => key !== 'power' && typeof values.value[key] === 'number') ?? null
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

const primaryDisplay = computed(() => {
  if (primaryValue.value === null || primaryValue.value === undefined) return '—'
  if (primaryValue.value === true) return 'Ligado'
  if (primaryValue.value === false) return 'Desligado'
  return formatMetricValue(primaryValue.value)
})

const secondary = computed(() =>
  keys.value
    .filter((key) => key !== primaryKey.value)
    .map((key) => ({
      key,
      label: METRIC_META[key]?.label ?? key,
      unit: METRIC_META[key]?.unit ?? '',
      value: formatMetricValue(values.value[key])
    }))
)

const pauseWarning = computed(() => {
  if (props.device.isDemo) return 'Dados simulados para explorar a interface'
  if (keys.value.length === 0) return 'Sem métricas — monitorando apenas a disponibilidade'
  return null
})

const powerOn = computed(() => {
  const value = values.value.power
  if (typeof value === 'boolean') return value
  return props.device.metadata.power !== false
})

const showPower = computed(
  () =>
    props.device.category === 'lighting' &&
    (props.device.isDemo || props.device.sourceType === 'tuya') &&
    'power' in values.value
)

const address = computed(() => deviceAddress(props.device))
const icon = computed(() => CATEGORY_ICONS[props.device.category])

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

async function togglePower(value: boolean | null): Promise<void> {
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
  <div class="panel">
    <div class="panel-head">
      <span class="category-tile" aria-hidden="true">
        <component :is="icon" :size="16" :stroke-width="1.8" />
      </span>
      <div class="panel-status">
        <StatusDot :state="device.status.online === true ? 'online' : device.status.online === false ? 'offline' : 'pending'" :size="7" />
        <span>{{ statusText(device.status) }}</span>
        <span class="divider" />
        <span class="mono">{{ formatLatency(device.status.latencyMs) }}</span>
      </div>
    </div>

    <div v-if="primaryMeta" class="reading">
      <span class="reading-label">{{ primaryMeta.label }}</span>
      <div class="reading-value mono">
        <span>{{ primaryDisplay }}</span>
        <span v-if="primaryMeta.unit" class="reading-unit">{{ primaryMeta.unit }}</span>
      </div>
    </div>

    <div v-else class="reading empty">
      <span class="reading-label">{{ device.category === 'camera' ? 'Fluxo de vídeo' : 'Disponibilidade' }}</span>
      <div class="reading-value mono">{{ device.status.online ? 'Online' : 'Aguardando' }}</div>
    </div>

    <div v-if="chartNumeric !== null" class="chart">
      <Sparkline :values="history.length ? history : [chartNumeric, chartNumeric]" :height="54" />
      <span class="chart-caption mono">
        {{ chartLabel }} · {{ history.length === 1 ? '1 amostra' : `${history.length} amostras` }}
      </span>
    </div>

    <div v-if="secondary.length" class="metrics">
      <div v-for="metric in secondary" :key="metric.key" class="metric">
        <span class="metric-label">{{ metric.label }}</span>
        <span class="metric-value mono">{{ metric.value }}<span v-if="metric.unit" class="metric-unit">{{ metric.unit }}</span></span>
      </div>
    </div>

    <div v-if="showPower" class="power-row">
      <div>
        <span class="power-label">Acionar luz</span>
        <span class="power-hint">
          {{ device.isDemo ? 'Comando local de demonstração' : 'Comando local Tuya' }}
        </span>
      </div>
      <ToggleSwitch
        :model-value="powerOn"
        :disabled="busy"
        label="Acionar luz"
        @update:model-value="togglePower"
      />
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

.panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 22px;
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

.demo-tag {
  margin-left: auto;
  font-size: 7.5px;
  letter-spacing: 0.1em;
  color: var(--d-warn);
  border: 1px solid rgba(244, 185, 79, 0.26);
  border-radius: 4px;
  padding: 0 3px;
  line-height: 1.6;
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

.chart {
  margin-top: 10px;
  display: flex;
  align-items: flex-end;
  gap: 10px;
}

.chart :deep(.sparkline) {
  flex: 1;
}

.chart-caption {
  font-size: 8.5px;
  color: var(--d-faint);
  white-space: nowrap;
  padding-bottom: 2px;
}

.metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin-top: 16px;
  padding-top: 13px;
  border-top: 1px solid var(--d-line);
}

.metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 88px;
  padding: 0 18px 0 0;
  margin-right: 18px;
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
  font-size: 14px;
  color: var(--d-text-soft);
}

.metric-unit {
  margin-left: 3px;
  font-size: 9px;
  color: var(--d-faint);
}

.power-row {
  margin-top: 16px;
  padding-top: 13px;
  border-top: 1px solid var(--d-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.power-label {
  display: block;
  font-size: 11.5px;
  color: var(--d-text-soft);
  font-weight: 550;
}

.power-hint {
  display: block;
  font-size: 9.5px;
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
