<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import { Blocks, Cloud, PlugZap, RefreshCw, X } from '@lucide/vue'
import type {
  ApiAuthType,
  ApiFieldFormat,
  ApiFieldPreview,
  ApiPreviewResult,
  Device,
  DeviceInput
} from '@shared/types'
import { useToast } from '../../composables/useToast'

const open = defineModel<boolean>({ default: false })

const props = defineProps<{
  device: Device | null
  defaultType?: 'api' | 'tuya'
}>()

const emit = defineEmits<{
  saved: [device: Device, created: boolean]
}>()

const { push } = useToast()

const kind = shallowRef<'api' | 'tuya'>('api')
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
const selected = shallowRef<string[]>([])
const primary = shallowRef<string | null>(null)
const labels = reactive<Record<string, string>>({})
const units = reactive<Record<string, string>>({})
const formats = reactive<Record<string, ApiFieldFormat>>({})

const isEditing = computed(() => Boolean(props.device))
const hasStoredSecret = computed(() => Boolean(props.device?.hasPassword))
const typeItems = [
  { title: 'API HTTP (JSON)', value: 'api' },
  { title: 'Conta Tuya', value: 'tuya' }
]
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

function reset(): void {
  error.value = null
  preview.value = null
  selected.value = []
  primary.value = null
  password.value = ''
  for (const key of Object.keys(labels)) delete labels[key]
  for (const key of Object.keys(units)) delete units[key]
  for (const key of Object.keys(formats)) delete formats[key]

  const device = props.device
  if (device) {
    kind.value = device.sourceType === 'tuya-account' ? 'tuya' : 'api'
    name.value = device.name
    location.value = typeof device.metadata.location === 'string' ? device.metadata.location : ''
    const api = device.metadata.api
    url.value = api?.url ?? ''
    authType.value = api?.authType ?? 'none'
    authHeader.value = api?.authHeader ?? 'X-API-Key'
    username.value = device.username ?? ''
    for (const field of api?.fields ?? []) {
      selected.value = [...selected.value, field.path]
      labels[field.path] = field.label
      units[field.path] = field.unit ?? ''
      formats[field.path] = field.format ?? 'text'
    }
    primary.value = selected.value[0] ?? null
    return
  }

  kind.value = props.defaultType ?? 'api'
  name.value = ''
  location.value = ''
  url.value = ''
  authType.value = 'none'
  authHeader.value = 'X-API-Key'
  username.value = ''
}

watch(
  () => [open.value, props.device, props.defaultType] as const,
  () => {
    if (open.value) reset()
  },
  { immediate: true }
)

function defaultFormat(field: ApiFieldPreview): ApiFieldFormat {
  if (field.type === 'number') return 'number'
  if (field.type === 'boolean') return 'boolean'
  return 'text'
}

function toggleField(field: ApiFieldPreview, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  if (checked) {
    if (selected.value.includes(field.path) || selected.value.length >= 6) return
    selected.value = [...selected.value, field.path]
    labels[field.path] = labels[field.path] || field.label
    units[field.path] = units[field.path] ?? ''
    formats[field.path] = formats[field.path] ?? defaultFormat(field)
    if (!primary.value) primary.value = field.path
    return
  }

  selected.value = selected.value.filter((path) => path !== field.path)
  if (primary.value === field.path) primary.value = selected.value[0] ?? null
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
  try {
    const result = await window.dockiot.api.preview({
      deviceId: props.device?.id,
      url: url.value.trim(),
      authType: authType.value,
      authHeader: authType.value === 'header' ? authHeader.value : null,
      username: username.value.trim() || null,
      password: password.value || null
    })
    preview.value = result
    if (!result.ok) {
      error.value = result.message
      return
    }
    // Mantém apenas seleções que ainda existem na resposta.
    const paths = new Set(result.fields.map((field) => field.path))
    selected.value = selected.value.filter((path) => paths.has(path))
    if (primary.value && !paths.has(primary.value)) primary.value = selected.value[0] ?? null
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
  if (kind.value === 'api' && !url.value.trim()) {
    error.value = 'Informe o endereço da API.'
    return
  }
  if (kind.value === 'api' && !selected.value.length) {
    error.value = 'Escolha pelo menos um campo para exibir.'
    return
  }
  if (
    kind.value === 'api' &&
    authType.value !== 'none' &&
    !password.value &&
    !hasStoredSecret.value
  ) {
    error.value = 'Informe o token ou a senha da API.'
    return
  }

  saving.value = true
  error.value = null
  try {
    const device = props.device
    let input: DeviceInput
    if (kind.value === 'tuya') {
      input = {
        name: name.value.trim(),
        category: 'integration',
        sourceType: 'tuya-account',
        metadata: { location: location.value.trim() || undefined }
      }
    } else {
      const ordered = primary.value
        ? [primary.value, ...selected.value.filter((path) => path !== primary.value)]
        : selected.value
      input = {
        name: name.value.trim(),
        category: 'integration',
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
            fields: ordered.map((path) => ({
              path,
              label: (labels[path] || path).trim(),
              unit: units[path]?.trim() || undefined,
              format: formats[path] ?? 'text'
            }))
          }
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

function openTuya(): void {
  open.value = false
  void window.dockiot.settings.navigate({ tab: 'tuya' })
}
</script>

<template>
  <VDialog v-model="open" max-width="720" :persistent="saving">
    <div class="int-dialog">
      <header class="int-head">
        <span class="int-icon" aria-hidden="true">
          <Cloud v-if="kind === 'tuya'" :size="18" :stroke-width="1.8" />
          <Blocks v-else :size="18" :stroke-width="1.8" />
        </span>
        <div class="int-head-copy">
          <h2 class="int-title">
            {{ isEditing ? 'Editar integração' : 'Adicionar integração' }}
          </h2>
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

        <div v-if="!isEditing" class="int-type">
          <label class="field-label" for="integration-kind">Tipo</label>
          <VSelect id="integration-kind" v-model="kind" :items="typeItems" :disabled="saving" />
        </div>

        <template v-if="kind === 'tuya'">
          <div class="int-note">
            <Cloud :size="14" :stroke-width="1.9" />
            <span>
              Usa a conta Tuya já conectada na aba Tuya. O card mostra o estado da conta e um
              resumo; as luzes, sensores e o clima continuam nas categorias próprias.
            </span>
          </div>
          <button type="button" class="btn sm" @click="openTuya">
            <PlugZap :size="12" :stroke-width="2" />
            Abrir aba Tuya
          </button>
        </template>

        <template v-else>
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
          </div>

          <div v-if="availableFields.length" class="int-fields">
            <div class="int-fields-head">
              <span class="field-label">Campos encontrados</span>
              <span class="int-count">{{ selected.length }}/6 selecionados</span>
            </div>
            <div class="int-field-list" role="group" aria-label="Campos da API">
              <label
                v-for="field in availableFields"
                :key="field.path"
                class="int-field-row"
                :class="{ 'is-selected': selected.includes(field.path) }"
              >
                <input
                  type="checkbox"
                  :checked="selected.includes(field.path)"
                  :disabled="saving || (!selected.includes(field.path) && selected.length >= 6)"
                  @change="toggleField(field, $event)"
                />
                <span class="int-field-copy">
                  <span class="int-field-name">{{ field.label }}</span>
                  <span class="int-field-path mono">{{ field.path }}</span>
                  <span class="int-field-sample mono">{{ field.type }} · {{ field.sample }}</span>
                </span>
              </label>
            </div>
          </div>

          <div v-if="selected.length" class="int-mapping">
            <span class="field-label">Como exibir</span>
            <div v-for="path in selected" :key="path" class="int-map-row">
              <label class="int-primary">
                <input
                  type="radio"
                  name="api-primary"
                  :checked="primary === path"
                  @change="primary = path"
                />
                Principal
              </label>
              <VTextField
                v-model="labels[path]"
                placeholder="Rótulo"
                :disabled="saving"
                density="compact"
                hide-details
              />
              <VTextField
                v-model="units[path]"
                placeholder="Unidade"
                :disabled="saving"
                density="compact"
                hide-details
              />
              <VSelect
                v-model="formats[path]"
                :items="formatItems"
                :disabled="saving"
                density="compact"
                hide-details
              />
            </div>
          </div>
          <p v-else class="int-hint">
            Leia os dados e escolha até 6 campos. O primeiro selecionado vira a métrica principal;
            você pode trocar pelo botão “Principal”.
          </p>
        </template>

        <div v-if="error" class="int-error" role="alert">{{ error }}</div>
      </div>

      <footer class="int-foot">
        <button type="button" class="btn ghost" :disabled="saving" @click="open = false">
          Cancelar
        </button>
        <button type="button" class="btn primary" :disabled="saving" @click="save">
          {{ saving ? 'Salvando…' : isEditing ? 'Salvar alterações' : 'Adicionar integração' }}
        </button>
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
  flex-direction: column;
  gap: 12px;
}

.int-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.int-type {
  max-width: 260px;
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

.int-field-list {
  max-height: 210px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  border-radius: 9px;
  border: 1px solid var(--d-line);
  background: rgba(0, 0, 0, 0.12);
}

.int-field-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 7px;
  border-radius: 7px;
  cursor: pointer;
  min-height: 24px;
}

.int-field-row:hover,
.int-field-row.is-selected {
  background: rgba(255, 255, 255, 0.04);
}

.int-field-row input {
  margin-top: 2px;
  accent-color: var(--d-accent);
}

.int-field-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.int-field-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--d-text-soft);
}

.int-field-path,
.int-field-sample {
  font-size: 9.5px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.int-mapping {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.int-map-row {
  display: grid;
  grid-template-columns: 92px minmax(0, 1.2fr) 90px 120px;
  gap: 6px;
  align-items: center;
}

.int-primary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 24px;
  font-size: 10.5px;
  color: var(--d-muted);
  cursor: pointer;
}

.int-primary input {
  accent-color: var(--d-accent);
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
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px 16px;
  border-top: 1px solid var(--d-line);
}
</style>
