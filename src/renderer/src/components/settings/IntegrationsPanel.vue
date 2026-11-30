<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Blocks, Copy, ExternalLink, Pencil, Plus, Trash2 } from '@lucide/vue'
import type { Device, DeviceCategory } from '@shared/types'
import { categoryLabel, statusText } from '../../utils/device'
import { useToast } from '../../composables/useToast'
import StatusDot from '../StatusDot.vue'
import IntegrationFormDialog from './IntegrationFormDialog.vue'
import TuyaPanel from './TuyaPanel.vue'

const props = defineProps<{ devices: Device[] }>()

const { push } = useToast()
const formOpen = ref(false)
const editing = shallowRef<Device | null>(null)
const defaultCategory = shallowRef<DeviceCategory>('network')
const deleteTarget = shallowRef<Device | null>(null)
const deleting = shallowRef(false)
const duplicating = shallowRef<string | null>(null)

const integrations = computed(() => props.devices.filter((device) => device.sourceType === 'api'))

function openForm(device: Device | null = null): void {
  editing.value = device
  defaultCategory.value = device?.category ?? 'network'
  formOpen.value = true
}

function handleSaved(device: Device, created: boolean): void {
  formOpen.value = false
  if (created) void openCard(device)
}

function detail(device: Device): string {
  return device.metadata.api?.url ?? 'API HTTP'
}

function status(device: Device): 'online' | 'offline' | 'pending' {
  if (device.status.online === true) return 'online'
  if (device.status.online === false) return 'offline'
  return 'pending'
}

async function openCard(device: Device): Promise<void> {
  try {
    await window.dockiot.devices.open(device.id)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível abrir o card', 'error')
  }
}

async function duplicate(device: Device): Promise<void> {
  if (duplicating.value) return
  duplicating.value = device.id
  try {
    const copy = await window.dockiot.devices.duplicate(device.id)
    push(`${copy.name} criado; ajuste os campos`, 'success')
    openForm(copy)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível duplicar o card', 'error')
  } finally {
    duplicating.value = null
  }
}

async function confirmDelete(): Promise<void> {
  const device = deleteTarget.value
  if (!device || deleting.value) return
  deleting.value = true
  try {
    await window.dockiot.devices.remove(device.id)
    push(`${device.name} removida`, 'success')
    deleteTarget.value = null
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível remover', 'error')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="integrations-panel">
    <section class="src-box tuya-box" aria-label="Conta Tuya">
      <TuyaPanel />
    </section>

    <section class="src-box api-box" aria-label="APIs HTTP">
      <header class="box-head">
        <div>
          <h3 class="box-title">APIs HTTP</h3>
          <p class="box-copy">
            Leia um endpoint JSON e escolha até 6 campos para o card. O token fica no cofre do
            sistema.
          </p>
        </div>
        <button type="button" class="btn primary" @click="openForm()">
          <Plus :size="14" :stroke-width="2.2" />
          Adicionar API
        </button>
      </header>

      <div v-if="!integrations.length" class="int-empty">
        <span class="int-empty-icon" aria-hidden="true">
          <Blocks :size="22" :stroke-width="1.7" />
        </span>
        <h3 class="int-empty-title">Nenhuma API configurada</h3>
        <p class="int-empty-copy">
          Adicione um endpoint HTTP para transformar a resposta JSON em um card do dock.
        </p>
        <button type="button" class="btn primary" @click="openForm()">
          <Plus :size="13" :stroke-width="2.2" />
          Adicionar API
        </button>
      </div>

      <div v-else class="int-list" role="list">
        <div v-for="device in integrations" :key="device.id" class="int-row" role="listitem">
          <span class="int-row-icon">
            <Blocks :size="16" :stroke-width="1.8" />
          </span>

          <div class="int-row-copy">
            <span class="int-row-name">{{ device.name }}</span>
            <span class="int-row-detail">{{ detail(device) }}</span>
            <span class="int-row-destination">
              Card em <strong>{{ categoryLabel(device.category) }}</strong>
            </span>
          </div>

          <span class="int-row-status">
            <StatusDot :state="status(device)" :size="6" :label="statusText(device.status)" />
            {{ statusText(device.status) }}
          </span>

          <div class="int-row-actions">
            <button
              type="button"
              class="icon-action"
              title="Abrir card"
              aria-label="Abrir card"
              @click="openCard(device)"
            >
              <ExternalLink :size="14" :stroke-width="1.9" />
            </button>
            <button
              type="button"
              class="icon-action"
              title="Editar API"
              aria-label="Editar API"
              @click="openForm(device)"
            >
              <Pencil :size="14" :stroke-width="1.9" />
            </button>
            <button
              type="button"
              class="icon-action"
              title="Criar outro card com esta API"
              aria-label="Criar outro card com esta API"
              :disabled="duplicating === device.id"
              @click="duplicate(device)"
            >
              <Copy :size="14" :stroke-width="1.9" />
            </button>
            <button
              type="button"
              class="icon-action is-danger"
              title="Remover API"
              aria-label="Remover API"
              @click="deleteTarget = device"
            >
              <Trash2 :size="14" :stroke-width="1.9" />
            </button>
          </div>
        </div>
      </div>
    </section>

    <IntegrationFormDialog
      v-model="formOpen"
      :device="editing"
      :default-category="defaultCategory"
      @saved="handleSaved"
    />

    <VDialog
      :model-value="Boolean(deleteTarget)"
      max-width="420"
      @update:model-value="deleteTarget = null"
    >
      <div class="int-confirm">
        <h3>Remover integração?</h3>
        <p>
          O card de <strong>{{ deleteTarget?.name }}</strong> sai do dock, mas o dispositivo ou a
          API continuam intactos.
        </p>
        <div class="int-confirm-actions">
          <button type="button" class="btn ghost" @click="deleteTarget = null">Cancelar</button>
          <button type="button" class="btn danger" :disabled="deleting" @click="confirmDelete">
            {{ deleting ? 'Removendo…' : 'Remover' }}
          </button>
        </div>
      </div>
    </VDialog>
  </div>
</template>

<style scoped>
.integrations-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.src-box {
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.018);
}

.tuya-box :deep(.section) {
  padding: 0;
  border-top: 0;
}

.box-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 10px;
}

.box-title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--d-text);
}

.box-copy {
  margin-top: 3px;
  max-width: 58ch;
  font-size: 11px;
  line-height: 1.5;
  color: var(--d-muted);
}

.int-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 38px 24px;
  text-align: center;
  border-radius: 12px;
  border: 1px dashed var(--d-line-strong);
  background: rgba(255, 255, 255, 0.018);
}

.int-empty-icon {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  color: var(--d-accent);
  background: color-mix(in srgb, var(--d-accent) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-accent) 22%, transparent);
}

.int-empty-title {
  font-size: 13px;
  font-weight: 650;
  color: var(--d-text);
}

.int-empty-copy {
  max-width: 48ch;
  font-size: 11px;
  line-height: 1.5;
  color: var(--d-muted);
}

.int-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.int-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid var(--d-line);
}

.int-row-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: var(--d-accent);
  background: color-mix(in srgb, var(--d-accent) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-accent) 20%, transparent);
}

.int-row-icon.is-tuya {
  color: var(--d-humidity);
  background: color-mix(in srgb, var(--d-humidity) 9%, transparent);
  border-color: color-mix(in srgb, var(--d-humidity) 20%, transparent);
}

.int-row-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.int-row-name {
  font-size: 12px;
  font-weight: 650;
  color: var(--d-text);
}

.int-row-detail,
.int-row-destination {
  font-size: 10.5px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.int-row-destination strong {
  font-weight: 600;
  color: var(--d-muted);
}

.int-row-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  font-size: 10.5px;
  color: var(--d-faint);
}

.int-row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.icon-action {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--d-muted);
  cursor: pointer;
}

.icon-action:hover {
  color: var(--d-text);
  background: rgba(255, 255, 255, 0.06);
}

.icon-action.is-danger:hover {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.1);
}

.icon-action:focus-visible {
  outline: 2px solid var(--d-accent);
  outline-offset: 1px;
}

.int-confirm {
  padding: 20px;
  border-radius: var(--d-radius-lg);
  background: var(--d-panel);
  border: 1px solid var(--d-line);
}

.int-confirm h3 {
  font-size: 15px;
  color: var(--d-text);
}

.int-confirm p {
  margin-top: 6px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--d-muted);
}

.int-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
