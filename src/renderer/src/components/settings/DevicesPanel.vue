<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import {
  EllipsisVertical,
  FlaskConical,
  Maximize2,
  Pencil,
  Plus,
  Radar,
  Search,
  Sparkles,
  Trash2,
  X
} from '@lucide/vue'
import type { Device, DeviceCategory, SettingsTarget } from '@shared/types'
import { CATEGORY_ORDER } from '@shared/constants'
import {
  CATEGORY_ICONS,
  categoryLabel,
  deviceAddress,
  deviceSubtitle,
  formatLatency,
  statusText
} from '../../utils/device'
import { useToast } from '../../composables/useToast'
import StatusDot from '../StatusDot.vue'
import DeviceFormDialog from './DeviceFormDialog.vue'
import IntegrationFormDialog from './IntegrationFormDialog.vue'

const props = defineProps<{
  devices: Device[]
  target: { seq: number; category?: DeviceCategory; deviceId?: string }
}>()

const emit = defineEmits<{
  navigate: [payload: SettingsTarget]
  consumed: []
}>()

const { push } = useToast()

const search = shallowRef('')
const filter = shallowRef<DeviceCategory | 'all'>('all')

function clearFilters(): void {
  search.value = ''
  filter.value = 'all'
}
const formOpen = ref(false)
const editingDevice = shallowRef<Device | null>(null)
const defaultCategory = shallowRef<DeviceCategory>('camera')
const integrationOpen = ref(false)
const integrationDevice = shallowRef<Device | null>(null)
const integrationType = shallowRef<'api' | 'tuya'>('api')
const deleteTarget = shallowRef<Device | null>(null)
const deleting = shallowRef(false)

const demoCount = computed(() => props.devices.filter((device) => device.isDemo).length)
const allDemo = computed(() => props.devices.length > 0 && demoCount.value === props.devices.length)

const filters = computed(() => {
  const base = [
    { key: 'all' as const, label: 'Todos', count: props.devices.length },
    ...CATEGORY_ORDER.map((category) => ({
      key: category,
      label: categoryLabel(category),
      count: props.devices.filter((device) => device.category === category).length
    }))
  ]
  return base
})

const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  return props.devices.filter((device) => {
    if (filter.value !== 'all' && device.category !== filter.value) return false
    if (!query) return true
    const haystack = [
      device.name,
      deviceSubtitle(device),
      deviceAddress(device),
      categoryLabel(device.category)
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(query)
  })
})

function openForm(category: DeviceCategory, device: Device | null = null): void {
  if (
    category === 'integration' ||
    device?.sourceType === 'api' ||
    device?.sourceType === 'tuya-account'
  ) {
    integrationDevice.value = device
    integrationType.value = device?.sourceType === 'tuya-account' ? 'tuya' : 'api'
    integrationOpen.value = true
    return
  }
  editingDevice.value = device
  defaultCategory.value = category
  formOpen.value = true
}

function editDevice(device: Device): void {
  openForm(device.category, device)
}

async function openDevice(device: Device): Promise<void> {
  try {
    await window.dockiot.devices.open(device.id)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível abrir a janela', 'error')
  }
}

async function testDevice(device: Device): Promise<void> {
  push(`Testando ${device.name}…`, 'info')
  try {
    const result = await window.dockiot.devices.test(device.id)
    push(result.message, result.ok ? 'success' : 'error')
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha no teste', 'error')
  }
}

async function confirmDelete(): Promise<void> {
  const device = deleteTarget.value
  if (!device) return
  deleting.value = true
  try {
    await window.dockiot.devices.remove(device.id)
    push(`${device.name} removido`, 'success')
    deleteTarget.value = null
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível remover', 'error')
  } finally {
    deleting.value = false
  }
}

async function removeDemos(): Promise<void> {
  try {
    const removed = await window.dockiot.devices.removeDemos()
    push(
      `${removed} ${removed === 1 ? 'dispositivo de demonstração removido' : 'dispositivos de demonstração removidos'}`,
      'success'
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao remover a demonstração', 'error')
  }
}

function handleSaved(device: Device, created: boolean): void {
  if (
    created &&
    (device.category === 'camera' ||
      device.category === 'media' ||
      device.category === 'integration')
  ) {
    void openDevice(device)
  }
}

function handleTarget(): void {
  if (!props.target.category && !props.target.deviceId) return

  if (props.target.category) filter.value = props.target.category
  if (props.target.deviceId) {
    const device = props.devices.find((item) => item.id === props.target.deviceId)
    if (device) editDevice(device)
  }
  emit('consumed')
}

watch(() => props.target.seq, handleTarget)

onMounted(handleTarget)
</script>

<template>
  <div>
    <div class="toolbar">
      <div class="filter-scroll">
        <button
          v-for="item in filters"
          :key="item.key"
          type="button"
          class="filter"
          :class="{ active: filter === item.key }"
          @click="filter = item.key"
        >
          {{ item.label }}
          <span class="filter-count mono">{{ item.count }}</span>
        </button>
      </div>

      <div class="toolbar-actions">
        <VTextField
          v-model="search"
          class="search-field"
          placeholder="Buscar dispositivo"
          density="compact"
          :prepend-inner-icon="Search"
          hide-details
        />
        <VMenu location="bottom end" :width="248" content-class="app-menu">
          <template #activator="{ props: menuProps }">
            <button type="button" class="btn primary" v-bind="menuProps">
              <Plus :size="14" :stroke-width="2.2" />
              Adicionar
            </button>
          </template>
          <VList density="compact">
            <VListItem @click="openForm('camera')">
              <template #prepend>
                <component :is="CATEGORY_ICONS.camera" :size="15" :stroke-width="1.8" />
              </template>
              <VListItemTitle class="menu-title">Câmera IP</VListItemTitle>
              <VListItemSubtitle>RTSP ou MJPEG</VListItemSubtitle>
            </VListItem>
            <VListItem @click="emit('navigate', { tab: 'discovery' })">
              <template #prepend>
                <Radar :size="15" :stroke-width="1.8" />
              </template>
              <VListItemTitle class="menu-title">Descobrir na rede</VListItemTitle>
              <VListItemSubtitle>Smart TVs, câmeras ONVIF, Tuya e Starlink</VListItemSubtitle>
            </VListItem>
            <VListItem @click="openForm('network')">
              <template #prepend>
                <component :is="CATEGORY_ICONS.network" :size="15" :stroke-width="1.8" />
              </template>
              <VListItemTitle class="menu-title">Outro dispositivo</VListItemTitle>
              <VListItemSubtitle>Sensor, luz, clima ou rede</VListItemSubtitle>
            </VListItem>
            <VListItem @click="openForm('media')">
              <template #prepend>
                <component :is="CATEGORY_ICONS.media" :size="15" :stroke-width="1.8" />
              </template>
              <VListItemTitle class="menu-title">Smart TV</VListItemTitle>
              <VListItemSubtitle>Roku, Samsung, LG, Android TV e Apple TV</VListItemSubtitle>
            </VListItem>
            <VListItem @click="openForm('integration')">
              <template #prepend>
                <component :is="CATEGORY_ICONS.integration" :size="15" :stroke-width="1.8" />
              </template>
              <VListItemTitle class="menu-title">Integração</VListItemTitle>
              <VListItemSubtitle>Conta Tuya ou API HTTP</VListItemSubtitle>
            </VListItem>
          </VList>
        </VMenu>
      </div>
    </div>

    <div v-if="demoCount > 0" class="demo-banner">
      <span class="demo-icon" aria-hidden="true"><Sparkles :size="15" :stroke-width="1.8" /></span>
      <div class="demo-copy">
        <span class="demo-title">{{
          allDemo ? 'Você está no modo demonstração' : `${demoCount} dispositivos de demonstração`
        }}</span>
        <span class="demo-text">
          {{
            allDemo
              ? 'Câmeras e leituras simuladas para explorar o dock. Adicione hardware real quando quiser.'
              : 'Dispositivos simulados convivendo com os seus dispositivos reais.'
          }}
        </span>
      </div>
      <button type="button" class="btn sm" @click="removeDemos">Remover demonstração</button>
    </div>

    <div v-if="devices.length === 0" class="empty-block">
      <span class="empty-icon"><Plus :size="20" :stroke-width="1.7" /></span>
      <h3 class="empty-title">Seu dock está vazio</h3>
      <p class="empty-copy">
        Adicione uma câmera IP ou descubra câmeras ONVIF na rede. Também é possível cadastrar
        sensores, luzes, clima e dispositivos de rede.
      </p>
      <div class="empty-actions">
        <button type="button" class="btn primary" @click="openForm('camera')">
          Adicionar câmera
        </button>
        <button type="button" class="btn" @click="emit('navigate', { tab: 'discovery' })">
          Descobrir na rede
        </button>
      </div>
    </div>

    <div v-else-if="filtered.length === 0" class="empty-block compact">
      <span class="empty-icon"><Search :size="19" :stroke-width="1.8" /></span>
      <h3 class="empty-title">Nenhum dispositivo encontrado</h3>
      <p class="empty-copy">Ajuste a busca ou selecione outra categoria.</p>
      <button type="button" class="btn" @click="clearFilters">
        <X :size="13" :stroke-width="2" />
        Limpar filtros
      </button>
    </div>

    <div v-else class="device-table">
      <div class="table-head">
        <span class="col-name">Dispositivo</span>
        <span class="col-category">Categoria</span>
        <span class="col-address">Endereço</span>
        <span class="col-status">Status</span>
        <span class="col-actions" />
      </div>

      <div
        v-for="device in filtered"
        :key="device.id"
        class="device-row"
        @click="openDevice(device)"
      >
        <div class="col-name name-cell">
          <span class="device-avatar" aria-hidden="true">
            <component :is="CATEGORY_ICONS[device.category]" :size="16" :stroke-width="1.8" />
          </span>
          <div class="name-copy">
            <span class="name-line">
              <span class="device-name">{{ device.name }}</span>
              <span v-if="device.isDemo" class="tag demo">demo</span>
            </span>
            <span class="device-sub">{{ deviceSubtitle(device) }}</span>
          </div>
        </div>

        <span class="col-category category-text">{{ categoryLabel(device.category) }}</span>
        <span class="col-address mono address-text">{{ deviceAddress(device) }}</span>

        <div class="col-status status-cell">
          <StatusDot
            :state="
              device.status.online === true
                ? 'online'
                : device.status.online === false
                  ? 'offline'
                  : 'pending'
            "
            :size="6"
          />
          <span class="status-label">{{ statusText(device.status) }}</span>
          <span class="status-latency mono">{{ formatLatency(device.status.latencyMs) }}</span>
        </div>

        <div class="col-actions row-actions">
          <button
            type="button"
            class="icon-button"
            title="Abrir janela"
            aria-label="Abrir janela"
            @click.stop="openDevice(device)"
          >
            <Maximize2 :size="13" :stroke-width="2" />
          </button>
          <button
            type="button"
            class="icon-button"
            title="Editar"
            aria-label="Editar dispositivo"
            @click.stop="editDevice(device)"
          >
            <Pencil :size="13" :stroke-width="1.9" />
          </button>

          <VMenu location="bottom end" :width="184" content-class="app-menu">
            <template #activator="{ props: menuProps }">
              <button
                type="button"
                class="icon-button"
                title="Mais ações"
                aria-label="Mais ações"
                v-bind="menuProps"
                @click.stop
              >
                <EllipsisVertical :size="14" :stroke-width="2" />
              </button>
            </template>
            <VList density="compact">
              <VListItem @click="openDevice(device)">
                <template #prepend><Maximize2 :size="14" :stroke-width="1.9" /></template>
                <VListItemTitle class="menu-title">Abrir janela</VListItemTitle>
              </VListItem>
              <VListItem @click="editDevice(device)">
                <template #prepend><Pencil :size="14" :stroke-width="1.9" /></template>
                <VListItemTitle class="menu-title">Editar</VListItemTitle>
              </VListItem>
              <VListItem @click="testDevice(device)">
                <template #prepend><FlaskConical :size="14" :stroke-width="1.9" /></template>
                <VListItemTitle class="menu-title">Testar conexão</VListItemTitle>
              </VListItem>
              <VDivider class="menu-divider" />
              <VListItem @click="deleteTarget = device">
                <template #prepend><Trash2 :size="14" :stroke-width="1.9" /></template>
                <VListItemTitle class="menu-title danger">Remover</VListItemTitle>
              </VListItem>
            </VList>
          </VMenu>
        </div>
      </div>
    </div>

    <DeviceFormDialog
      v-model="formOpen"
      :device="editingDevice"
      :default-category="defaultCategory"
      @saved="handleSaved"
    />

    <IntegrationFormDialog
      v-model="integrationOpen"
      :device="integrationDevice"
      :default-type="integrationType"
      @saved="handleSaved"
    />

    <VDialog
      :model-value="Boolean(deleteTarget)"
      max-width="440"
      @update:model-value="deleteTarget = null"
    >
      <div class="confirm-dialog">
        <header class="dialog-head">
          <span class="dialog-icon danger-icon" aria-hidden="true">
            <Trash2 :size="17" :stroke-width="1.9" />
          </span>
          <div>
            <h2 class="dialog-title">Remover dispositivo?</h2>
            <p class="dialog-copy">
              {{ deleteTarget?.name }} sai do dock, a janela é fechada e o layout salvo é
              descartado. A câmera ou equipamento continua intacto na rede.
            </p>
          </div>
        </header>
        <footer class="dialog-foot">
          <button type="button" class="btn ghost" :disabled="deleting" @click="deleteTarget = null">
            Cancelar
          </button>
          <button type="button" class="btn danger" :disabled="deleting" @click="confirmDelete">
            {{ deleting ? 'Removendo…' : 'Remover' }}
          </button>
        </footer>
      </div>
    </VDialog>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 14px;
}

.filter-scroll {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  padding-bottom: 2px;
}

.filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--d-muted);
  font-size: 10.5px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
}

.filter:hover {
  background: rgba(255, 255, 255, 0.04);
  color: var(--d-text-soft);
}

.filter.active {
  background: rgba(255, 255, 255, 0.07);
  color: var(--d-text);
}

.filter-count {
  font-size: 8.5px;
  color: var(--d-faint);
}

.filter.active .filter-count {
  color: var(--d-accent);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.search-field {
  width: 214px;
}

.search-field :deep(.v-field) {
  min-height: 34px;
  height: 34px;
}

.search-field :deep(.v-field__input) {
  font-size: 11.5px;
}

.search-field :deep(.v-icon) {
  font-size: 15px;
  opacity: 0.7;
}

.demo-banner {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  margin-bottom: 18px;
  border-radius: 10px;
  border: 1px solid rgba(244, 185, 79, 0.18);
  background: linear-gradient(90deg, rgba(244, 185, 79, 0.06), rgba(244, 185, 79, 0.015));
}

.demo-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--d-warn);
  background: rgba(244, 185, 79, 0.1);
  flex: none;
}

.demo-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1;
  min-width: 0;
}

.demo-title {
  font-size: 10.5px;
  font-weight: 600;
  color: #f6d9a3;
}

.demo-text {
  font-size: 9.5px;
  line-height: 1.45;
  color: var(--d-muted);
}

.device-table {
  border: 1px solid var(--d-line);
  border-radius: var(--d-radius-md);
  overflow: hidden;
  background: rgba(255, 255, 255, 0.012);
}

.table-head,
.device-row {
  display: grid;
  grid-template-columns: minmax(220px, 1.7fr) 100px minmax(120px, 1fr) 132px 96px;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
}

.table-head {
  height: 30px;
  font-size: 9px;
  color: var(--d-faint);
  border-bottom: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.018);
}

.device-row {
  min-height: 52px;
  border-bottom: 1px solid var(--d-line);
  cursor: pointer;
  transition: background-color 140ms ease;
}

.device-row:last-child {
  border-bottom: 0;
}

.device-row:hover {
  background: rgba(255, 255, 255, 0.032);
}

.device-row:focus-visible {
  outline-offset: -2px;
}

.name-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.device-avatar {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 8px;
  color: var(--d-text-soft);
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid var(--d-line);
}

.name-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.device-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--d-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.device-sub {
  font-size: 9.5px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.category-text {
  font-size: 10px;
  color: var(--d-muted);
}

.address-text {
  font-size: 9.5px;
  color: var(--d-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.status-label {
  font-size: 9.5px;
  color: var(--d-text-soft);
  white-space: nowrap;
}

.status-latency {
  font-size: 8.5px;
  color: var(--d-faint);
  white-space: nowrap;
}

.row-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 1px;
  opacity: 0.55;
  transition: opacity 140ms ease;
}

.device-row:hover .row-actions,
.device-row:focus-within .row-actions {
  opacity: 1;
}

.empty-actions {
  display: flex;
  gap: 8px;
}

.empty-block.compact {
  padding: 42px 20px;
}

.confirm-dialog {
  background: var(--d-panel);
  border-radius: var(--d-radius-xl);
  overflow: hidden;
}

.danger-icon {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.09);
  border-color: rgba(255, 122, 122, 0.22);
}

.confirm-dialog .dialog-head {
  padding-bottom: 4px;
}

.confirm-dialog .dialog-foot {
  margin-top: 16px;
}

.menu-title {
  font-size: 11px;
  font-weight: 550;
}

.menu-title.danger {
  color: var(--d-danger);
}

.menu-divider {
  margin: 4px 0;
  border-color: var(--d-line);
}

@media (max-width: 1080px) {
  .col-address {
    display: none;
  }

  .table-head,
  .device-row {
    grid-template-columns: minmax(200px, 1.8fr) 100px 132px 96px;
  }

  .search-field {
    width: 180px;
  }
}
</style>
