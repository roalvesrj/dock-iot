<script setup lang="ts">
import { computed } from 'vue'
import { Blocks } from '@lucide/vue'
import type { ApiFieldMapping, Device } from '@shared/types'
import { deviceAddress, relativeTime, statusText } from '../../utils/device'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{ device: Device }>()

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
const primary = computed(() => (fields.value.length ? renderField(0, fields.value[0]) : null))
const secondary = computed(() =>
  fields.value.slice(1).map((field, index) => renderField(index + 1, field))
)
const error = computed(() => props.device.status.error)

function renderField(index: number, field: ApiFieldMapping): { label: string; value: string } {
  const raw = values.value[`api${index}`]
  return { label: field.label, value: formatValue(raw, field) }
}

function formatValue(value: unknown, field: ApiFieldMapping): string {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (typeof value === 'number') {
    const text = Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',')
    if (field.format === 'percent') return `${text}%`
    return field.unit ? `${text} ${field.unit}` : text
  }
  if (typeof value === 'string' && value) {
    if (field.format === 'date') {
      const date = new Date(value)
      if (!Number.isNaN(date.getTime())) {
        return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
      }
    }
    return field.unit ? `${value} ${field.unit}` : value
  }
  return '—'
}
</script>

<template>
  <div class="api-panel">
    <header class="api-head">
      <span class="api-icon" aria-hidden="true">
        <Blocks :size="16" :stroke-width="1.8" />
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

    <div v-if="!fields.length || !primary" class="api-empty">
      <span>Nenhum campo mapeado nesta integração.</span>
      <span class="mono">{{ deviceAddress(device) }}</span>
    </div>

    <template v-else>
      <div class="api-primary" :class="{ 'is-offline': isOffline }">
        <span class="api-label">{{ primary.label }}</span>
        <span class="api-value">{{ primary.value }}</span>
      </div>

      <div class="api-grid" :class="{ 'is-offline': isOffline }">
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
