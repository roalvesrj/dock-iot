<script setup lang="ts">
import { computed } from 'vue'
import { Blocks, Droplet, Droplets, Gauge, Thermometer } from '@lucide/vue'
import type { ApiCardRole, ApiFieldMapping, Device } from '@shared/types'
import { deviceAddress, relativeTime, statusText } from '../../utils/device'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{ device: Device }>()

interface Entry {
  field: ApiFieldMapping
  index: number
  label: string
  value: string
}

interface SummaryCell {
  label: string
  entry: Entry
}

const metadata = computed(() => props.device.metadata.api)
const fields = computed<ApiFieldMapping[]>(() => metadata.value?.fields ?? [])
const values = computed(() => props.device.telemetry?.values ?? {})
const isOffline = computed(() => props.device.status.online === false)
const statusLabel = computed(() =>
  isOffline.value ? 'Sem resposta' : statusText(props.device.status)
)
const authLabel = computed(() => {
  switch (metadata.value?.authType) {
    case 'bearer':
      return 'Bearer'
    case 'basic':
      return 'Basic'
    case 'header':
      return metadata.value?.authHeader ?? 'API key'
    default:
      return 'sem autenticação'
  }
})
const updatedAt = computed(() => relativeTime(props.device.telemetry?.updatedAt ?? null))
const error = computed(() => props.device.status.error)
const cardType = computed(() => metadata.value?.cardType ?? 'generic')

const entries = computed<Entry[]>(() =>
  fields.value.map((field, index) => ({
    field,
    index,
    label: field.label,
    value: formatValue(values.value[`api${index}`], field)
  }))
)

const hasRainRoles = computed(() =>
  entries.value.some((entry) => entry.field.role?.startsWith('rain'))
)
const hasClimateRoles = computed(() =>
  entries.value.some(
    (entry) =>
      entry.field.role === 'temperature' ||
      entry.field.role === 'humidity' ||
      entry.field.role === 'pressure'
  )
)

function byRole(role: ApiCardRole): Entry | null {
  return entries.value.find((entry) => entry.field.role === role) ?? null
}

const primary = computed(() => byRole('primary') ?? entries.value[0] ?? null)
const secondary = computed(() =>
  entries.value.filter((entry) => entry !== primary.value && entry.field.role !== 'primary')
)

const temperature = computed(
  () => byRole('temperature') ?? (hasClimateRoles.value ? null : (entries.value[0] ?? null))
)
const humidity = computed(
  () => byRole('humidity') ?? (hasClimateRoles.value ? null : (entries.value[1] ?? null))
)
const pressure = computed(() => byRole('pressure'))
const climateExtras = computed(() =>
  entries.value.filter(
    (entry) => entry !== temperature.value && entry !== humidity.value && entry !== pressure.value
  )
)

const rainTotal = computed(
  () => byRole('rainTotal') ?? (hasRainRoles.value ? null : (entries.value[0] ?? null))
)
const rainRate = computed(
  () => byRole('rainRate') ?? (hasRainRoles.value ? null : (entries.value[1] ?? null))
)
const rainSummary = computed<SummaryCell[]>(() => {
  const cells: Array<{ label: string; role: ApiCardRole; fallback: number }> = [
    { label: 'Ontem', role: 'rainYesterday', fallback: 2 },
    { label: '7 dias', role: 'rain7d', fallback: 3 },
    { label: '30 dias', role: 'rain30d', fallback: 4 }
  ]
  return cells
    .map((cell) => ({
      label: cell.label,
      entry:
        byRole(cell.role) ?? (hasRainRoles.value ? null : (entries.value[cell.fallback] ?? null))
    }))
    .filter((cell): cell is SummaryCell => Boolean(cell.entry))
})

function defaultUnit(role: ApiCardRole | undefined): string {
  if (role === 'rainRate') return 'mm/h'
  if (role?.startsWith('rain')) return 'mm'
  return ''
}

function formatValue(value: unknown, field: ApiFieldMapping): string {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (typeof value === 'number') {
    const rain = field.role?.startsWith('rain') === true
    const decimals = rain ? 2 : 1
    const text = Number.isInteger(value) ? value.toFixed(rain ? 2 : 0) : value.toFixed(decimals)
    const localized = text.replace('.', ',')
    if (field.format === 'percent') return `${localized}%`
    const unit = field.unit || defaultUnit(field.role)
    return unit ? `${localized} ${unit}` : localized
  }
  if (typeof value === 'string' && value) {
    if (field.format === 'date') {
      const date = new Date(value)
      if (!Number.isNaN(date.getTime())) {
        return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
      }
    }
    const unit = field.unit || defaultUnit(field.role)
    return unit ? `${value} ${unit}` : value
  }
  return '—'
}
</script>

<template>
  <div class="api-panel">
    <header class="api-head">
      <span class="api-icon" aria-hidden="true">
        <Droplet v-if="cardType === 'rain'" :size="17" :stroke-width="1.8" />
        <Thermometer v-else-if="cardType === 'climate'" :size="17" :stroke-width="1.8" />
        <Blocks v-else :size="16" :stroke-width="1.8" />
      </span>
      <div class="api-copy">
        <span class="api-name">{{ device.name }}</span>
        <span class="api-meta mono">{{ authLabel }}</span>
      </div>
      <span class="api-status">
        <StatusDot
          :state="isOffline ? 'offline' : props.device.status.online ? 'online' : 'pending'"
          :size="6"
          :label="statusLabel"
        />
        {{ statusLabel }}
      </span>
    </header>

    <div v-if="!entries.length" class="api-empty">
      <span>Nenhum campo mapeado nesta integração.</span>
      <span class="mono">{{ deviceAddress(device) }}</span>
    </div>

    <template v-else-if="cardType === 'rain' && rainTotal">
      <div class="rain-main">
        <span class="rain-icon" aria-hidden="true">
          <Droplet :size="28" :stroke-width="1.6" />
        </span>
        <div class="rain-total">
          <span class="api-label">{{ rainTotal.label }}</span>
          <span class="rain-value">{{ rainTotal.value }}</span>
        </div>
        <div v-if="rainRate" class="rain-rate">
          <span class="api-label">{{ rainRate.label }}</span>
          <span class="rain-rate-value">{{ rainRate.value }}</span>
        </div>
      </div>

      <div v-if="rainSummary.length" class="rain-summary">
        <div v-for="cell in rainSummary" :key="cell.label" class="rain-cell">
          <span class="rain-cell-label">{{ cell.label }}</span>
          <span class="rain-cell-value">{{ cell.entry.value }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="cardType === 'climate' && (temperature || humidity)">
      <div class="climate-main">
        <div v-if="temperature" class="climate-metric">
          <span class="climate-icon" aria-hidden="true">
            <Thermometer :size="14" :stroke-width="1.9" />
          </span>
          <span class="api-label">{{ temperature.label }}</span>
          <span class="climate-value">{{ temperature.value }}</span>
        </div>
        <div v-if="humidity" class="climate-metric">
          <span class="climate-icon" aria-hidden="true">
            <Droplets :size="14" :stroke-width="1.9" />
          </span>
          <span class="api-label">{{ humidity.label }}</span>
          <span class="climate-value">{{ humidity.value }}</span>
        </div>
      </div>

      <div v-if="pressure || climateExtras.length" class="api-grid">
        <div v-if="pressure" class="api-metric">
          <span class="api-label">
            <Gauge :size="10" :stroke-width="2" aria-hidden="true" />
            {{ pressure.label }}
          </span>
          <span class="api-metric-value">{{ pressure.value }}</span>
        </div>
        <div v-for="item in climateExtras" :key="item.label" class="api-metric">
          <span class="api-label">{{ item.label }}</span>
          <span class="api-metric-value">{{ item.value }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="primary">
      <div class="api-primary">
        <span class="api-label">{{ primary.label }}</span>
        <span class="api-value">{{ primary.value }}</span>
      </div>

      <div class="api-grid">
        <div v-for="item in secondary" :key="item.label" class="api-metric">
          <span class="api-label">{{ item.label }}</span>
          <span class="api-metric-value">{{ item.value }}</span>
        </div>
      </div>
    </template>

    <div v-if="error && isOffline" class="api-error" role="status">{{ error }}</div>

    <footer class="api-foot">
      <span class="mono api-address">{{ deviceAddress(device) }}</span>
      <span class="mono">{{ updatedAt }}</span>
    </footer>
  </div>
</template>

<style scoped>
.api-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  overflow: hidden;
}

.api-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.api-icon {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: var(--d-accent);
  background: color-mix(in srgb, var(--d-accent) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-accent) 22%, transparent);
}

.api-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.api-name {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--d-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.api-meta,
.api-status {
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
}

.api-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.api-primary {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--d-accent) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-accent) 20%, transparent);
}

.api-label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--d-text-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.api-value {
  font-size: 20px;
  font-weight: 700;
  line-height: 1.1;
  color: var(--d-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.api-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.api-metric {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.api-metric-value {
  font-size: 12px;
  font-weight: 650;
  color: var(--d-text-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rain-main {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--d-humidity) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-humidity) 20%, transparent);
}

.rain-icon {
  width: 46px;
  height: 46px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 12px;
  color: var(--d-humidity);
  background: color-mix(in srgb, var(--d-humidity) 12%, transparent);
}

.rain-total {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.rain-value {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.05;
  color: var(--d-text);
  white-space: nowrap;
}

.rain-rate {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  flex: none;
}

.rain-rate-value {
  font-size: 14px;
  font-weight: 650;
  color: var(--d-text-soft);
  white-space: nowrap;
}

.rain-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.rain-cell {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.rain-cell-label {
  font-size: 9.5px;
  color: var(--d-faint);
  white-space: nowrap;
}

.rain-cell-value {
  font-size: 12px;
  font-weight: 650;
  color: var(--d-text-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.climate-main {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.climate-metric {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.climate-icon {
  color: var(--d-muted);
}

.climate-value {
  font-size: 19px;
  font-weight: 700;
  line-height: 1.1;
  color: var(--d-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.api-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 11px;
  color: var(--d-muted);
  text-align: center;
}

.api-error {
  padding: 5px 8px;
  border-radius: 7px;
  font-size: 10px;
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.08);
  border: 1px solid rgba(255, 122, 122, 0.2);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.api-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  color: var(--d-faint);
}

.api-address {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
