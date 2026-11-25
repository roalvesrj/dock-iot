<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { Cloud, RefreshCw, Settings2 } from '@lucide/vue'
import type { Device, TuyaCloudStatus } from '@shared/types'
import { relativeTime } from '../../utils/device'
import { useToast } from '../../composables/useToast'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{ device: Device }>()

const { push } = useToast()
const status = shallowRef<TuyaCloudStatus | null>(null)
const loading = shallowRef(true)
const syncing = shallowRef(false)
const error = shallowRef<string | null>(null)
let unsubscribe: (() => void) | null = null

const connected = computed(() => status.value?.authenticated === true)
const state = computed<'online' | 'offline' | 'pending'>(() => {
  if (!status.value) return 'pending'
  if (status.value.state === 'error') return 'offline'
  return status.value.authenticated ? 'online' : 'offline'
})
const label = computed(() => {
  if (!status.value) return 'Verificando'
  if (status.value.state === 'error') return 'Erro'
  if (status.value.authenticated) return 'Conectada'
  return 'Não conectada'
})
const lastSync = computed(() => relativeTime(status.value?.lastSyncAt ?? null))

async function load(): Promise<void> {
  try {
    status.value = await window.dockiot.integrations.tuyaStatus(props.device.id)
    error.value = null
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : 'Falha ao ler a conta Tuya'
  } finally {
    loading.value = false
  }
}

async function syncNow(): Promise<void> {
  if (syncing.value) return
  syncing.value = true
  error.value = null
  try {
    const result = await window.dockiot.integrations.syncTuya(props.device.id)
    await load()
    push(
      `Tuya sincronizada: ${result.created} novo(s), ${result.updated} atualizado(s), ${result.removed} removido(s)`,
      'success'
    )
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : 'Falha ao sincronizar a Tuya'
    error.value = message
    push(message, 'error')
  } finally {
    syncing.value = false
  }
}

function openTuya(): void {
  void window.dockiot.settings.open({ tab: 'tuya' })
}

onMounted(() => {
  void load()
  unsubscribe = window.dockiot.tuya.onStatus((next) => {
    status.value = next
    error.value = next.lastError
  })
})

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <div class="tuya-panel">
    <header class="tuya-head">
      <span class="tuya-icon" aria-hidden="true">
        <Cloud :size="16" :stroke-width="1.8" />
      </span>
      <div class="tuya-copy">
        <span class="tuya-name">{{ device.name }}</span>
        <span class="tuya-meta mono">Conta Tuya · nuvem só para sincronizar</span>
      </div>
      <span class="tuya-status">
        <StatusDot :state="state" :size="6" :label="label" />
        {{ label }}
      </span>
    </header>

    <div class="tuya-metrics">
      <div class="tuya-metric">
        <span class="tuya-label">Dispositivos</span>
        <span class="tuya-value">{{ status?.deviceCount ?? '—' }}</span>
      </div>
      <div class="tuya-metric">
        <span class="tuya-label">Online local</span>
        <span class="tuya-value">{{ status?.localOnline ?? '—' }}</span>
      </div>
      <div class="tuya-metric">
        <span class="tuya-label">Última sync</span>
        <span class="tuya-value tuya-value-sm">{{ lastSync }}</span>
      </div>
      <div class="tuya-metric">
        <span class="tuya-label">Cofre</span>
        <span class="tuya-value tuya-value-sm">{{
          status?.secureStorage ? 'Ativo' : 'Sessão temporária'
        }}</span>
      </div>
    </div>

    <div v-if="error" class="tuya-error" role="alert">{{ error }}</div>
    <div v-else-if="!loading && !connected" class="tuya-note">
      Conecte a conta na aba Tuya para importar luzes, sensores e clima.
    </div>

    <div class="tuya-actions">
      <button type="button" class="btn sm" :disabled="syncing || !connected" @click="syncNow">
        <RefreshCw :size="12" :stroke-width="2" />
        {{ syncing ? 'Sincronizando…' : 'Sincronizar' }}
      </button>
      <button type="button" class="btn sm" @click="openTuya">
        <Settings2 :size="12" :stroke-width="2" />
        Abrir Tuya
      </button>
    </div>

    <footer class="tuya-foot">
      <span class="mono">Luzes e sensores continuam nas categorias próprias.</span>
    </footer>
  </div>
</template>

<style scoped>
.tuya-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  overflow: hidden;
}

.tuya-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tuya-icon {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: var(--d-humidity);
  background: color-mix(in srgb, var(--d-humidity) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-humidity) 22%, transparent);
}

.tuya-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.tuya-name {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--d-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tuya-meta,
.tuya-status {
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
}

.tuya-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.tuya-metrics {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.tuya-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid var(--d-line);
}

.tuya-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--d-faint);
}

.tuya-value {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.1;
  color: var(--d-text);
}

.tuya-value-sm {
  font-size: 11px;
  font-weight: 600;
}

.tuya-error,
.tuya-note {
  padding: 5px 8px;
  border-radius: 7px;
  font-size: 10px;
  line-height: 1.4;
}

.tuya-error {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.08);
  border: 1px solid rgba(255, 122, 122, 0.2);
}

.tuya-note {
  color: var(--d-muted);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--d-line);
}

.tuya-actions {
  display: flex;
  gap: 6px;
}

.tuya-actions .btn {
  flex: 1;
  justify-content: center;
}

.tuya-foot {
  margin-top: auto;
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
