<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { Blocks, RefreshCw, X } from '@lucide/vue'
import type {
  ApiAuthType,
  ApiCardRole,
  ApiCardType,
  ApiFieldFormat,
  ApiFieldPreview,
  ApiPreviewResult,
  Device,
  DeviceCategory,
  DeviceInput
} from '@shared/types'
import { categorySingular } from '../../utils/device'
import { useToast } from '../../composables/useToast'

const open = defineModel<boolean>({ default: false })

interface SelectedField {
  path: string
  label: string
  unit: string
  format: ApiFieldFormat
  role: ApiCardRole
}

const props = defineProps<{
  device: Device | null
  defaultCategory?: DeviceCategory
}>()

const emit = defineEmits<{
  saved: [device: Device, created: boolean]
}>()

const { push } = useToast()

const displayCategory = shallowRef<DeviceCategory>('network')
const cardType = shallowRef<ApiCardType>('generic')
const cardTypeTouched = ref(false)
const fieldSearch = shallowRef('')
const onlyMetrics = shallowRef(false)
const name = shallowRef('')
const location = shallowRef('')
const url = shallowRef('')
const authType = shallowRef<ApiAuthType>('none')
const authHeader = shallowRef('X-API-Key')
const username = shallowRef('')
const password = shallowRef('')
const preview = shallowRef<ApiPreviewResult | null>(null)
const loading = shallowRef(false)
const saving = shallowRef(false)
const error = shallowRef<string | null>(null)
const selected = shallowRef<SelectedField[]>([])
const fieldsSection = ref<HTMLElement | null>(null)
let requestVersion = 0

const isEditing = computed(() => Boolean(props.device))
const hasStoredSecret = computed(() => Boolean(props.device?.hasPassword))
const authItems = [
  { title: 'Sem autenticação', value: 'none' },
  { title: 'Bearer token', value: 'bearer' },
  { title: 'Basic (usuário e senha)', value: 'basic' },
  { title: 'API key em header', value: 'header' }
]
const formatItems = [
  { title: 'Texto', value: 'text' },
  { title: 'Número', value: 'number' },
  { title: 'Porcentagem', value: 'percent' },
  { title: 'Data/hora', value: 'date' },
  { title: 'Sim/Não', value: 'boolean' }
]
const cardTypeItems = [
  { title: 'Personalizado', value: 'generic' },
  { title: 'Clima', value: 'climate' },
  { title: 'Chuva', value: 'rain' }
]

const ROLE_SEQUENCES: Record<ApiCardType, ApiCardRole[]> = {
  generic: ['primary', 'secondary'],
  climate: ['temperature', 'humidity', 'pressure', 'secondary'],
  rain: ['rainTotal', 'rainRate', 'rainYesterday', 'rain7d', 'rain30d', 'secondary']
}

const ROLE_LABELS: Record<ApiCardRole, string> = {
  primary: 'Principal',
  secondary: 'Secundário',
  temperature: 'Temperatura',
  humidity: 'Umidade',
  pressure: 'Pressão',
  rainTotal: 'Chuva total',
  rainRate: 'Taxa de chuva',
  rainYesterday: 'Chuva ontem',
  rain7d: 'Chuva 7 dias',
  rain30d: 'Chuva 30 dias'
}

const roleOptions = computed(() =>
  ROLE_SEQUENCES[cardType.value]
    .filter((role, index, list) => list.indexOf(role) === index)
    .map((role) => ({ title: ROLE_LABELS[role], value: role }))
)

const maxFields = computed(() => (cardType.value === 'rain' ? 5 : 6))

const cardTypeHint = computed(() => {
  switch (cardType.value) {
    case 'rain':
      return 'Sugerido pelos campos de chuva. Use os papéis Total, Taxa, Ontem, 7 dias e 30 dias.'
    case 'climate':
      return 'Sugerido pelos campos de clima. Temperatura/umidade em destaque; pressão abaixo.'
    default:
      return 'Layout personalizado: uma métrica principal e as demais em grade.'
  }
})

const DISPLAY_CATEGORIES: DeviceCategory[] = ['sensor', 'lighting', 'climate', 'network', 'media']
const displayItems = DISPLAY_CATEGORIES.map((category) => ({
  title: categorySingular(category),
  value: category
}))

const existingFields = computed(() => props.device?.metadata.api?.fields ?? [])

const availableFields = computed<ApiFieldPreview[]>(() => {
  const map = new Map<string, ApiFieldPreview>()
  for (const field of preview.value?.fields ?? []) map.set(field.path, field)
  for (const field of existingFields.value) {
    if (map.has(field.path)) continue
    map.set(field.path, {
      path: field.path,
      label: field.label,
      type:
        field.format === 'number' || field.format === 'percent'
          ? 'number'
          : field.format === 'boolean'
            ? 'boolean'
            : 'string',
      sample: ''
    })
  }
  return [...map.values()]
})

const passwordPlaceholder = computed(() =>
  hasStoredSecret.value ? 'Token salvo — deixe em branco para manter' : 'Token ou senha'
)

const filteredFields = computed(() => {
  const query = fieldSearch.value.trim().toLowerCase()
  const rank = (field: ApiFieldPreview): number =>
    field.type === 'number' || field.type === 'boolean' ? 0 : field.type === 'string' ? 1 : 2
  return availableFields.value
    .filter((field) => !onlyMetrics.value || field.type === 'number' || field.type === 'boolean')
    .filter(
      (field) =>
        !query ||
        field.label.toLowerCase().includes(query) ||
        field.path.toLowerCase().includes(query)
    )
    .sort((a, b) => rank(a) - rank(b))
})

function fieldTypeLabel(type: ApiFieldPreview['type']): string {
  switch (type) {
    case 'number':
      return 'Número'
    case 'boolean':
      return 'Sim/Não'
    case 'string':
      return 'Texto'
    case 'null':
      return 'Nulo'
    default:
      return 'Objeto'
  }
}

function unitForRole(role: ApiCardRole, current = ''): string {
  if (current) return current
  if (role === 'rainRate') return 'mm/h'
  if (role.startsWith('rain')) return 'mm'
  return ''
}

function assignDefaultRoles(): void {
  const sequence = ROLE_SEQUENCES[cardType.value]
  selected.value = selected.value.map((item, index) => {
    const role = sequence[index] ?? 'secondary'
    return { ...item, role, unit: unitForRole(role, item.unit) }
  })
}

function handleCardTypeChange(value: unknown): void {
  const next = value as ApiCardType
  if (!ROLE_SEQUENCES[next]) return
  cardTypeTouched.value = true
  cardType.value = next
  assignDefaultRoles()
}

function suggestCardType(fields: Array<{ path: string; label: string }>): ApiCardType {
  const text = fields
    .map((field) => `${field.path} ${field.label}`)
    .join(' ')
    .toLowerCase()
  if (/(chuva|rain|precip|pluvio|\bmm\b)/.test(text)) return 'rain'
  if (/(temperatura|temperature|umidade|humidity|pressao|pressure|clima)/.test(text)) {
    return 'climate'
  }
  return 'generic'
}

function applySuggestedCardType(fields: Array<{ path: string; label: string }>): void {
  if (cardTypeTouched.value || fields.length === 0) return
  const suggested = suggestCardType(fields)
  if (suggested === cardType.value) return
  cardType.value = suggested
  assignDefaultRoles()
}

function reset(): void {
  error.value = null
  preview.value = null
  selected.value = []
  fieldSearch.value = ''
  onlyMetrics.value = false
  password.value = ''

  const device = props.device
  if (device) {
    displayCategory.value = DISPLAY_CATEGORIES.includes(device.category)
      ? device.category
      : 'network'
    name.value = device.name
    location.value = typeof device.metadata.location === 'string' ? device.metadata.location : ''
    const api = device.metadata.api
    cardType.value = api?.cardType ?? 'generic'
    cardTypeTouched.value = Boolean(api?.cardType)
    url.value = api?.url ?? ''
    authType.value = api?.authType ?? 'none'
    authHeader.value = api?.authHeader ?? 'X-API-Key'
    username.value = device.username ?? ''
    const sequence = ROLE_SEQUENCES[cardType.value]
    for (const [index, field] of (api?.fields ?? []).entries()) {
      const role = field.role ?? sequence[index] ?? 'secondary'
      selected.value = [
        ...selected.value,
        {
          path: field.path,
          label: field.label,
          unit: unitForRole(role, field.unit ?? ''),
          format: field.format ?? 'text',
          role
        }
      ]
    }
    // Ao editar, busca a API de novo para mostrar todos os campos disponíveis.
    if (api) void loadData()
    return
  }

  displayCategory.value =
    props.defaultCategory && DISPLAY_CATEGORIES.includes(props.defaultCategory)
      ? props.defaultCategory
      : 'network'
  cardType.value = 'generic'
  cardTypeTouched.value = false
  name.value = ''
  location.value = ''
  url.value = ''
  authType.value = 'none'
  authHeader.value = 'X-API-Key'
  username.value = ''
}

watch(
  () => [open.value, props.device, props.defaultCategory] as const,
  () => {
    if (open.value) reset()
  },
  { immediate: true }
)

watch([url, authType, authHeader, username], () => {
  // Invalida um preview em voo quando o alvo/autenticação muda.
  requestVersion += 1
  preview.value = null
})

function defaultFormat(field: ApiFieldPreview): ApiFieldFormat {
  if (field.type === 'number') return 'number'
  if (field.type === 'boolean') return 'boolean'
  return 'text'
}

function isSelected(path: string): boolean {
  return selected.value.some((item) => item.path === path)
}

async function scrollToFields(): Promise<void> {
  await nextTick()
  const section = fieldsSection.value
  const body = section?.closest('.int-body') as HTMLElement | null
  if (!section || !body) return
  const bodyRect = body.getBoundingClientRect()
  const sectionRect = section.getBoundingClientRect()
  body.scrollTop += sectionRect.top - bodyRect.top - 8
}

function toggleField(field: ApiFieldPreview, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  const exists = selected.value.some((item) => item.path === field.path)
  if (checked) {
    if (exists || selected.value.length >= maxFields.value) return
    const sequence = ROLE_SEQUENCES[cardType.value]
    const used = new Set(selected.value.map((item) => item.role))
    const role = sequence.find((entry) => entry !== 'secondary' && !used.has(entry)) ?? 'secondary'
    selected.value = [
      ...selected.value,
      {
        path: field.path,
        label: field.label,
        unit: unitForRole(role),
        format: defaultFormat(field),
        role
      }
    ]
    applySuggestedCardType(selected.value.map((item) => ({ path: item.path, label: item.label })))
    return
  }

  selected.value = selected.value.filter((item) => item.path !== field.path)
  applySuggestedCardType(selected.value.map((item) => ({ path: item.path, label: item.label })))
}

async function loadData(): Promise<void> {
  if (loading.value) return
  if (!url.value.trim()) {
    error.value = 'Informe o endereço da API.'
    return
  }
  if (authType.value !== 'none' && !password.value && !hasStoredSecret.value) {
    error.value = 'Informe o token ou a senha da API.'
    return
  }

  loading.value = true
  error.value = null
  const version = ++requestVersion
  try {
    const result = await window.dockiot.api.preview({
      deviceId: props.device?.id,
      url: url.value.trim(),
      authType: authType.value,
      authHeader: authType.value === 'header' ? authHeader.value : null,
      username: username.value.trim() || null,
      password: password.value || null
    })
    if (version !== requestVersion) return
    preview.value = result
    if (!result.ok) {
      error.value = result.message
      return
    }
    // Mantém apenas seleções que ainda existem na resposta.
    const paths = new Set(result.fields.map((field) => field.path))
    selected.value = selected.value.filter((item) => paths.has(item.path))
    applySuggestedCardType(result.fields)
    await scrollToFields()
    push(`${result.fields.length} campo(s) encontrados`, 'success')
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : 'Falha ao ler a API'
  } finally {
    loading.value = false
  }
}

async function save(): Promise<void> {
  if (saving.value) return
  if (!name.value.trim()) {
    error.value = 'Informe um nome para a integração.'
    return
  }
  if (!url.value.trim()) {
    error.value = 'Informe o endereço da API.'
    return
  }
  if (!selected.value.length) {
    error.value = 'Escolha pelo menos um campo para exibir.'
    await scrollToFields()
    return
  }
  if (authType.value !== 'none' && !password.value && !hasStoredSecret.value) {
    error.value = 'Informe o token ou a senha da API.'
    return
  }

  saving.value = true
  error.value = null
  try {
    const device = props.device
    const input: DeviceInput = {
      name: name.value.trim(),
      category: displayCategory.value,
      sourceType: 'api',
      username: authType.value === 'basic' ? username.value.trim() || null : null,
      password: authType.value === 'none' ? undefined : password.value || undefined,
      clearPassword: authType.value === 'none' ? Boolean(device?.hasPassword) : false,
      metadata: {
        ...(device?.metadata ?? {}),
        location: location.value.trim() || undefined,
        api: {
          url: url.value.trim(),
          authType: authType.value,
          authHeader: authType.value === 'header' ? authHeader.value.trim() : undefined,
          pollSeconds: device?.metadata.api?.pollSeconds ?? 30,
          cardType: cardType.value,
          fields: selected.value.map((item) => ({
            path: item.path,
            label: item.label.trim() || item.path,
            unit: item.unit.trim() || undefined,
            format: item.format,
            role: item.role
          }))
        }
      }
    }

    const saved = device
      ? await window.dockiot.devices.update({ ...input, id: device.id })
      : await window.dockiot.devices.create(input)
    push(device ? 'Integração atualizada' : 'Integração adicionada', 'success')
    emit('saved', saved, !device)
    open.value = false
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : 'Não foi possível salvar a integração'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <VDialog v-model="open" max-width="720" :persistent="saving">
    <div class="int-dialog">
      <header class="int-head">
        <span class="int-icon" aria-hidden="true">
          <Blocks :size="18" :stroke-width="1.8" />
        </span>
        <div class="int-head-copy">
          <h2 class="int-title">{{ isEditing ? 'Editar API' : 'Adicionar API' }}</h2>
          <p class="int-copy">
            A leitura acontece no processo principal. Tokens ficam no cofre do sistema e nunca vão
            para a interface.
          </p>
        </div>
        <button type="button" class="icon-button" aria-label="Fechar" @click="open = false">
          <X :size="15" :stroke-width="2" />
        </button>
      </header>

      <div class="int-body">
        <div class="int-grid">
          <div>
            <label class="field-label" for="integration-name">Nome</label>
            <VTextField
              id="integration-name"
              v-model="name"
              placeholder="Ex.: Clima da estação, Proxmox"
              :disabled="saving"
              autocomplete="off"
            />
          </div>
          <div>
            <label class="field-label" for="integration-location">Local</label>
            <VTextField
              id="integration-location"
              v-model="location"
              placeholder="Opcional"
              :disabled="saving"
              autocomplete="off"
            />
          </div>
        </div>

        <div class="int-type">
          <label class="field-label" for="integration-category">Onde exibir</label>
          <VSelect
            id="integration-category"
            v-model="displayCategory"
            :items="displayItems"
            :disabled="saving"
          />
          <p class="int-hint">O card aparece nesta categoria do dock.</p>
        </div>

        <div class="api-form">
          <div>
            <label class="field-label" for="integration-url">Endereço da API</label>
            <VTextField
              id="integration-url"
              v-model="url"
              placeholder="https://api.exemplo.com/status"
              class="mono-field"
              :disabled="saving"
              autocomplete="off"
              spellcheck="false"
            />
            <p class="int-hint">
              Somente GET e JSON. Não inclua token na URL; use a autenticação abaixo. HTTP com
              credenciais é aceito apenas em rede local.
            </p>
          </div>

          <div class="int-grid">
            <div>
              <label class="field-label" for="integration-auth">Autenticação</label>
              <VSelect
                id="integration-auth"
                v-model="authType"
                :items="authItems"
                :disabled="saving"
              />
            </div>
            <div v-if="authType === 'header'">
              <label class="field-label" for="integration-header">Nome do header</label>
              <VTextField
                id="integration-header"
                v-model="authHeader"
                placeholder="X-API-Key"
                :disabled="saving"
                autocomplete="off"
              />
            </div>
          </div>

          <div v-if="authType === 'basic'" class="int-grid">
            <div>
              <label class="field-label" for="integration-user">Usuário</label>
              <VTextField
                id="integration-user"
                v-model="username"
                :disabled="saving"
                autocomplete="off"
              />
            </div>
            <div>
              <label class="field-label" for="integration-password">Senha</label>
              <VTextField
                id="integration-password"
                v-model="password"
                type="password"
                :placeholder="passwordPlaceholder"
                :disabled="saving"
                autocomplete="new-password"
              />
            </div>
          </div>

          <div v-else-if="authType !== 'none'">
            <label class="field-label" for="integration-token">Token</label>
            <VTextField
              id="integration-token"
              v-model="password"
              type="password"
              :placeholder="passwordPlaceholder"
              :disabled="saving"
              autocomplete="new-password"
            />
          </div>

          <div class="int-actions">
            <button
              type="button"
              class="btn primary"
              :disabled="loading || saving"
              @click="loadData"
            >
              <RefreshCw :size="13" :stroke-width="2" />
              {{ loading ? 'Lendo…' : 'Testar e ler dados' }}
            </button>
            <span v-if="preview?.ok" class="int-ok" role="status">
              {{ preview.message }}
            </span>
            <span v-if="preview?.ok && !selected.length" class="int-hint">
              Escolha até {{ maxFields }} campos abaixo.
            </span>
          </div>

          <div v-if="availableFields.length" ref="fieldsSection" class="int-fields">
            <div class="int-fields-head">
              <span class="field-label">Campos encontrados</span>
              <span class="int-count">{{ selected.length }}/{{ maxFields }} selecionados</span>
            </div>
            <div class="int-card-type">
              <div class="int-type">
                <label class="field-label" for="integration-card-type">Tipo de card</label>
                <VSelect
                  id="integration-card-type"
                  :model-value="cardType"
                  :items="cardTypeItems"
                  :disabled="saving"
                  @update:model-value="handleCardTypeChange"
                />
              </div>
              <p class="int-hint">{{ cardTypeHint }}</p>
            </div>
            <div class="int-fields-tools">
              <VTextField
                v-model="fieldSearch"
                placeholder="Buscar por nome ou caminho"
                aria-label="Buscar campo"
                density="compact"
                hide-details
                :disabled="saving"
              />
              <label class="int-metrics-toggle">
                <input v-model="onlyMetrics" type="checkbox" :disabled="saving" />
                Só números e Sim/Não
              </label>
            </div>
            <div class="int-field-list" role="group" aria-label="Campos da API">
              <label
                v-for="field in filteredFields"
                :key="field.path"
                class="int-field-row"
                :class="{ 'is-selected': isSelected(field.path) }"
              >
                <input
                  type="checkbox"
                  :checked="isSelected(field.path)"
                  :disabled="saving || (!isSelected(field.path) && selected.length >= maxFields)"
                  @change="toggleField(field, $event)"
                />
                <span class="int-field-copy">
                  <span class="int-field-name">{{ field.label }}</span>
                  <span class="int-field-path mono">{{ field.path }}</span>
                </span>
                <span class="int-field-type">{{ fieldTypeLabel(field.type) }}</span>
                <span class="int-field-sample mono">{{ field.sample }}</span>
              </label>
              <p v-if="filteredFields.length === 0" class="int-empty-fields">
                Nenhum campo corresponde ao filtro.
              </p>
            </div>
          </div>

          <div v-if="selected.length" class="int-mapping">
            <span class="field-label">Como exibir</span>
            <div v-for="item in selected" :key="item.path" class="int-map-card">
              <span class="int-map-path mono">{{ item.path }}</span>
              <div class="int-map-row">
                <VSelect
                  v-model="item.role"
                  :items="roleOptions"
                  :disabled="saving"
                  density="compact"
                  hide-details
                  aria-label="Papel no card"
                  @update:model-value="cardTypeTouched = true"
                />
                <VTextField
                  v-model="item.label"
                  placeholder="Rótulo"
                  aria-label="Rótulo do campo"
                  :disabled="saving"
                  density="compact"
                  hide-details
                />
                <VTextField
                  v-model="item.unit"
                  placeholder="Unidade"
                  aria-label="Unidade do campo"
                  :disabled="saving"
                  density="compact"
                  hide-details
                />
                <VSelect
                  v-model="item.format"
                  :items="formatItems"
                  :disabled="saving"
                  density="compact"
                  hide-details
                  aria-label="Formato"
                />
              </div>
            </div>
          </div>
          <p v-else class="int-hint">
            Leia os dados e escolha até {{ maxFields }} campos. O papel define onde cada valor
            aparece no card.
          </p>
        </div>
      </div>

      <footer class="int-foot">
        <div v-if="error" class="int-error" role="alert">{{ error }}</div>
        <div class="int-foot-actions">
          <button type="button" class="btn ghost" :disabled="saving" @click="open = false">
            Cancelar
          </button>
          <button type="button" class="btn primary" :disabled="saving" @click="save">
            {{ saving ? 'Salvando…' : isEditing ? 'Salvar alterações' : 'Adicionar API' }}
          </button>
        </div>
      </footer>
    </div>
  </VDialog>
</template>

<style scoped>
.int-dialog {
  background: var(--d-panel);
  border-radius: var(--d-radius-xl);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  max-height: 86vh;
}

.int-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--d-line);
}

.int-icon {
  width: 34px;
  height: 34px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  color: var(--d-accent);
  background: color-mix(in srgb, var(--d-accent) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--d-accent) 22%, transparent);
}

.int-head-copy {
  min-width: 0;
  flex: 1;
}

.int-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--d-text);
}

.int-copy {
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.45;
  color: var(--d-muted);
}

.int-body {
  padding: 14px 18px;
  overflow-y: auto;
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
}

.int-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.api-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.int-type {
  max-width: 260px;
}

.int-card-type {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 8px 9px;
  border-radius: 9px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.02);
}

.int-card-type .int-type {
  flex: none;
  width: 220px;
}

.int-card-type .int-hint {
  flex: 1;
  margin-top: 2px;
}

.field-label {
  display: block;
  margin-bottom: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--d-muted);
}

.int-hint {
  margin-top: 4px;
  font-size: 10.5px;
  line-height: 1.45;
  color: var(--d-faint);
}

.int-note {
  display: flex;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 9px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--d-muted);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--d-line);
}

.int-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.int-ok {
  font-size: 10.5px;
  color: var(--d-ok);
}

.int-fields {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.int-fields-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.int-count {
  font-size: 10px;
  color: var(--d-faint);
}

.int-fields-tools {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
}

.int-metrics-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 24px;
  font-size: 10.5px;
  color: var(--d-muted);
  white-space: nowrap;
  cursor: pointer;
}

.int-metrics-toggle input {
  accent-color: var(--d-accent);
}

.int-field-list {
  max-height: 320px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border-radius: 9px;
  border: 1px solid var(--d-line);
  background: rgba(0, 0, 0, 0.12);
}

.int-field-row {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto minmax(40px, 110px);
  align-items: center;
  gap: 8px;
  padding: 5px 7px;
  border-radius: 7px;
  cursor: pointer;
  min-height: 34px;
}

.int-field-row:hover,
.int-field-row.is-selected {
  background: rgba(255, 255, 255, 0.04);
}

.int-field-row input {
  margin: 0;
  accent-color: var(--d-accent);
}

.int-field-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  line-height: 1.3;
}

.int-field-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--d-text-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.int-field-path {
  font-size: 9.5px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.int-field-type {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 999px;
  border: 1px solid var(--d-line);
  color: var(--d-faint);
  white-space: nowrap;
}

.int-field-sample {
  font-size: 9.5px;
  color: var(--d-faint);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.int-empty-fields {
  padding: 10px;
  font-size: 10.5px;
  color: var(--d-faint);
  text-align: center;
}

.int-mapping {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.int-map-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 8px;
  border-radius: 9px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.02);
}

.int-map-path {
  font-size: 9.5px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.int-map-row {
  display: grid;
  grid-template-columns: 132px minmax(0, 1fr) 78px 104px;
  gap: 6px;
  align-items: center;
}

.int-error {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 10.5px;
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.08);
  border: 1px solid rgba(255, 122, 122, 0.2);
}

.int-foot {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 18px 16px;
  border-top: 1px solid var(--d-line);
}

.int-foot-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
