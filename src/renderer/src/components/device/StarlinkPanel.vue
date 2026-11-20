<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink, Satellite } from '@lucide/vue'
import type { Device } from '@shared/types'
import { deviceAddress, formatLatency, statusText } from '../../utils/device'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{ device: Device }>()

const values = computed(() => props.device.telemetry?.values ?? {})
const statusLabel = computed(() => {
  const status = values.value.starlinkStatus
  return typeof status === 'string' && status ? status : statusText(props.device.status)
})
const dotState = computed(() =>
  props.device.status.online === true
    ? 'online'
    : props.device.status.online === false
      ? 'offline'
      : 'pending'
)
const download = computed(() => formatNumber(values.value.downloadMbps, 2))
const upload = computed(() => formatNumber(values.value.uploadMbps, 2))
const latency = computed(() => {
  const value = values.value.latencyMs
  return typeof value === 'number'
    ? `${Math.round(value)} ms`
    : formatLatency(props.device.status.latencyMs)
})
const obstruction = computed(() => formatNumber(values.value.obstructionPercent, 2))
const dropRate = computed(() => formatNumber(values.value.dropRatePercent, 1))
const power = computed(() => {
  const value = values.value.powerWatts
  return typeof value === 'number' && value > 0 ? `${Math.round(value)} W` : '—'
})
const download15 = computed(() => formatNumber(values.value.downloadMb15m, 1))
const upload15 = computed(() => formatNumber(values.value.uploadMb15m, 1))
const avgLatency = computed(() => {
  const value = values.value.avgLatency5m
  return typeof value === 'number' && value > 0 ? `${Math.round(value)} ms` : '—'
})
const avgDrop = computed(() => formatNumber(values.value.avgDropRate5m, 1))
const uptime = computed(() => {
  const value = values.value.uptimeHours
  if (typeof value !== 'number') return '—'
  if (value < 24) return `${value.toFixed(1).replace('.', ',')} h`
  return `${Math.floor(value / 24)} d ${Math.round(value % 24)} h`
})
const hardware = computed(() => {
  const value = values.value.starlinkHardware
  return typeof value === 'string' && value ? value : 'Starlink'
})
const software = computed(() => {
  const value = values.value.starlinkSoftware
  return typeof value === 'string' && value ? value : null
})
const alerts = computed(() => {
  const value = values.value.starlinkAlerts
  return typeof value === 'string' && value ? value : 'Nenhum alerta'
})
const ethSpeed = computed(() => {
  const value = values.value.starlinkEthMbps
  return typeof value === 'number' && value > 0 ? `${value} Mbps` : null
})
const hasWarnings = computed(() => !['', 'Nenhum', 'Nenhum alerta'].includes(alerts.value))
const obstructionTone = computed(() => {
  const value = values.value.obstructionPercent
  if (typeof value !== 'number') return 'ok'
  if (value >= 10) return 'danger'
  if (value >= 3) return 'warn'
  return 'ok'
})

function formatNumber(value: unknown, decimals: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return value.toFixed(decimals).replace('.', ',')
}

function openDiagnostics(): void {
  if (!props.device.host) return
  void window.dockiot.app.openExternal(`http://${props.device.host}/`)
}
</script>

<template>
  <div class="starlink-panel">
    <header class="sl-head">
      <span class="sl-icon" aria-hidden="true">
        <Satellite :size="16" :stroke-width="1.8" />
      </span>
      <div class="sl-copy">
        <span class="sl-name">{{ device.name }}</span>
        <span class="sl-meta mono">
          {{ hardware }}
          <template v-if="software"> · {{ software }}</template>
        </span>
      </div>
      <span class="sl-status">
        <StatusDot :state="dotState" :size="6" :label="statusLabel" />
        {{ statusLabel }}
      </span>
    </header>

    <div class="sl-metrics">
      <div class="sl-metric">
        <span class="sl-label">Download</span>
        <span class="sl-value">{{ download }} <small>Mbps</small></span>
      </div>
      <div class="sl-metric">
        <span class="sl-label">Upload</span>
        <span class="sl-value">{{ upload }} <small>Mbps</small></span>
      </div>
      <div class="sl-metric">
        <span class="sl-label">Latência</span>
        <span class="sl-value">{{ latency }}</span>
        <span class="sl-sub mono">{{ avgLatency }} · 5 min</span>
      </div>
      <div class="sl-metric">
        <span class="sl-label">Obstrução</span>
        <span class="sl-value" :class="`is-${obstructionTone}`">
          {{ obstruction }} <small>%</small>
        </span>
      </div>
      <div class="sl-metric">
        <span class="sl-label">Potência</span>
        <span class="sl-value">{{ power }}</span>
      </div>
      <div class="sl-metric">
        <span class="sl-label">Uptime</span>
        <span class="sl-value sl-value-sm">{{ uptime }}</span>
      </div>
    </div>

    <div class="sl-foot">
      <span class="mono">15 min ↓ {{ download15 }} MB · ↑ {{ upload15 }} MB</span>
      <span v-if="ethSpeed" class="mono">eth {{ ethSpeed }}</span>
      <span
        class="sl-drop"
        :class="{ 'is-warn': hasWarnings }"
        :title="`Média de 5 min: ${avgDrop}%`"
      >
        {{ hasWarnings ? alerts : `queda ${dropRate}%` }}
      </span>
    </div>

    <footer class="sl-footer">
      <span class="mono sl-address">{{ deviceAddress(device) }}</span>
      <button type="button" class="text-action" @click="openDiagnostics">
        <ExternalLink :size="11" :stroke-width="2" />
        Diagnóstico
      </button>
    </footer>
  </div>
</template>

<style scoped>
.starlink-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  overflow: hidden;
}

.sl-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sl-icon {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: #9fc7ff;
  background: rgba(111, 183, 255, 0.1);
  border: 1px solid rgba(111, 183, 255, 0.22);
}

.sl-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.sl-name {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--d-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-meta,
.sl-status {
  font-size: 9px;
  color: var(--d-faint);
  white-space: nowrap;
}

.sl-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.sl-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.sl-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.sl-label {
  font-size: 8px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--d-faint);
}

.sl-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--d-text);
  line-height: 1.1;
}

.sl-value small {
  font-size: 9px;
  font-weight: 500;
  color: var(--d-muted);
}

.sl-value-sm {
  font-size: 11px;
}

.sl-sub {
  font-size: 7.5px;
  color: var(--d-faint);
  white-space: nowrap;
}

.sl-value.is-warn {
  color: var(--d-warn);
}

.sl-value.is-danger {
  color: var(--d-danger);
}

.sl-foot {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 8.5px;
  color: var(--d-faint);
}

.sl-drop {
  margin-left: auto;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid var(--d-line);
}

.sl-drop.is-warn {
  color: var(--d-warn);
  border-color: rgba(244, 185, 79, 0.25);
  background: rgba(244, 185, 79, 0.08);
}

.sl-footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 8.5px;
  color: var(--d-faint);
}

.sl-address {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.text-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: transparent;
  color: var(--d-muted);
  font-size: 9px;
  cursor: pointer;
}

.text-action:hover {
  color: var(--d-text);
}
</style>
