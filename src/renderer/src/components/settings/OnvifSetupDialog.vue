<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import { Cctv, KeyRound, Radar, RefreshCw, X } from '@lucide/vue'
import type { Device, DeviceInput, OnvifDiscoveryResult, OnvifProfilesResult } from '@shared/types'
import { useToast } from '../../composables/useToast'

const open = defineModel<boolean>({ default: false })

const props = defineProps<{
  result: OnvifDiscoveryResult | null
}>()

const emit = defineEmits<{
  saved: [device: Device]
}>()

const { push } = useToast()

const credentials = reactive({ username: '', password: '' })
const cameraName = shallowRef('')
const location = shallowRef('')
const loading = shallowRef(false)
const saving = shallowRef(false)
const error = shallowRef<string | null>(null)
const profiles = shallowRef<OnvifProfilesResult | null>(null)
const selectedToken = shallowRef<string | null>(null)

const maskedStream = computed(() => {
  const url = profiles.value?.streamUrl
  if (!url) return null
  return url.replace(/\/\/([^:@/]+):([^@/]+)@/, '//$1:•••@')
})

const profileItems = computed(() =>
  (profiles.value?.profiles ?? []).map((profile) => ({
    title: [
      profile.name,
      profile.width && profile.height ? `${profile.width}×${profile.height}` : null,
      profile.encoding
    ]
      .filter(Boolean)
      .join(' · '),
    value: profile.token
  }))
)

watch(
  () => [open.value, props.result] as const,
  () => {
    if (!open.value || !props.result) return
    cameraName.value = props.result.name
    credentials.username = ''
    credentials.password = ''
    location.value = ''
    profiles.value = null
    selectedToken.value = null
    error.value = null
    loading.value = false
    saving.value = false
  },
  { immediate: true }
)

async function resolveProfiles(token?: string): Promise<void> {
  if (!props.result || loading.value) return
  loading.value = true
  error.value = null

  try {
    const resolved = await window.dockiot.discovery.profiles({
      xaddr: props.result.xaddr,
      credentials: {
        username: credentials.username.trim() || undefined,
        password: credentials.password || undefined
      },
      profileToken: token
    })
    profiles.value = resolved
    selectedToken.value = resolved.selectedProfileToken
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Não foi possível consultar os perfis da câmera'
    profiles.value = null
  } finally {
    loading.value = false
  }
}

function selectProfile(token: string): void {
  if (token === selectedToken.value) return
  selectedToken.value = token
  void resolveProfiles(token)
}

async function save(): Promise<void> {
  if (!props.result || !profiles.value?.streamUrl || saving.value) return
  saving.value = true
  error.value = null

  try {
    const profile = profiles.value.profiles.find((item) => item.token === selectedToken.value)
    const resolution =
      profile?.width && profile.height ? `${profile.width}×${profile.height}` : undefined

    const input: DeviceInput = {
      name: cameraName.value.trim() || props.result.name,
      category: 'camera',
      sourceType: 'rtsp',
      streamUrl: profiles.value.streamUrl,
      snapshotUrl: profiles.value.snapshotUrl,
      username: credentials.username.trim() || null,
      password: credentials.password || undefined,
      onvifXaddr: props.result.xaddr,
      profileToken: selectedToken.value,
      metadata: {
        location: location.value.trim() || undefined,
        manufacturer: profiles.value.device.manufacturer ?? props.result.manufacturer ?? undefined,
        model: profiles.value.device.model ?? props.result.model ?? undefined,
        firmware: profiles.value.device.firmware ?? undefined,
        serial: profiles.value.device.serial ?? undefined,
        resolution,
        capabilities: ['video', 'snapshot', 'onvif']
      }
    }

    const device = await window.dockiot.devices.create(input)
    push(`${device.name} adicionada`, 'success')
    emit('saved', device)
    open.value = false
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Não foi possível salvar a câmera'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <VDialog v-model="open" max-width="640" :persistent="saving">
    <div class="onvif-dialog">
      <header class="dialog-head">
        <span class="dialog-icon" aria-hidden="true"><Cctv :size="18" :stroke-width="1.8" /></span>
        <div class="dialog-head-copy">
          <h2 class="dialog-title">Configurar câmera ONVIF</h2>
          <p class="dialog-copy">{{ result?.host }} · {{ result?.xaddr }}</p>
        </div>
        <button
          type="button"
          class="icon-button dialog-close"
          aria-label="Fechar"
          @click="open = false"
        >
          <X :size="15" :stroke-width="2" />
        </button>
      </header>

      <div class="dialog-body">
        <div class="field-grid">
          <div>
            <label class="field-label" for="onvif-name">Nome</label>
            <VTextField id="onvif-name" v-model="cameraName" :disabled="saving || loading" />
          </div>
          <div>
            <label class="field-label" for="onvif-location">Local</label>
            <VTextField
              id="onvif-location"
              v-model="location"
              placeholder="Ex.: Entrada"
              :disabled="saving || loading"
            />
          </div>
        </div>

        <div class="section-label">
          <KeyRound :size="13" :stroke-width="1.9" />
          Credenciais da câmera
        </div>
        <div class="field-grid">
          <div>
            <label class="field-label" for="onvif-user">Usuário</label>
            <VTextField
              id="onvif-user"
              v-model="credentials.username"
              placeholder="admin"
              :disabled="saving || loading"
              autocomplete="off"
            />
          </div>
          <div>
            <label class="field-label" for="onvif-pass">Senha</label>
            <VTextField
              id="onvif-pass"
              v-model="credentials.password"
              type="password"
              placeholder="Opcional"
              :disabled="saving || loading"
              autocomplete="new-password"
            />
          </div>
        </div>
        <p class="field-hint">
          Muitas câmeras exigem autenticação para listar perfis. As credenciais são guardadas no
          cofre do sistema e usadas apenas localmente.
        </p>

        <div class="resolve-row">
          <button
            type="button"
            class="btn"
            :disabled="loading || saving"
            @click="resolveProfiles()"
          >
            <Radar :size="13" :stroke-width="1.9" />
            {{ loading ? 'Consultando câmera…' : profiles ? 'Atualizar perfis' : 'Buscar perfis' }}
          </button>
          <span v-if="profiles" class="tag accent">ONVIF conectado</span>
        </div>

        <div v-if="error" class="inline-note is-error" role="alert">{{ error }}</div>

        <template v-if="profiles">
          <div class="device-facts">
            <div class="fact">
              <span class="fact-label">Fabricante</span>
              <span class="fact-value">{{
                profiles.device.manufacturer ?? result?.manufacturer ?? '—'
              }}</span>
            </div>
            <div class="fact">
              <span class="fact-label">Modelo</span>
              <span class="fact-value">{{ profiles.device.model ?? result?.model ?? '—' }}</span>
            </div>
            <div class="fact">
              <span class="fact-label">Firmware</span>
              <span class="fact-value mono">{{ profiles.device.firmware ?? '—' }}</span>
            </div>
          </div>

          <label class="field-label" for="onvif-profile">Perfil de vídeo</label>
          <VSelect
            id="onvif-profile"
            :model-value="selectedToken"
            :items="profileItems"
            :disabled="saving || loading"
            @update:model-value="selectProfile"
          />

          <div v-if="maskedStream" class="stream-preview">
            <span class="stream-label">URI RTSP</span>
            <span class="stream-url mono">{{ maskedStream }}</span>
          </div>

          <button type="button" class="refresh-link" :disabled="loading" @click="resolveProfiles()">
            <RefreshCw :size="11" :stroke-width="2" />
            Consultar novamente
          </button>
        </template>

        <p v-else-if="!loading" class="field-hint search-hint">
          Informe as credenciais e busque os perfis para habilitar a criação do dispositivo.
        </p>
      </div>

      <footer class="dialog-foot">
        <button type="button" class="btn ghost" :disabled="saving" @click="open = false">
          Cancelar
        </button>
        <button
          type="button"
          class="btn primary"
          :disabled="saving || loading || !profiles?.streamUrl"
          @click="save"
        >
          {{ saving ? 'Adicionando…' : 'Adicionar câmera' }}
        </button>
      </footer>
    </div>
  </VDialog>
</template>

<style scoped>
.onvif-dialog {
  background: var(--d-panel);
  border-radius: var(--d-radius-xl);
  overflow: hidden;
}

.dialog-head-copy {
  min-width: 0;
  overflow: hidden;
}

.dialog-copy {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--d-mono);
  font-size: 9.5px;
}

.section-label {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 20px 0 2px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--d-text-soft);
}

.resolve-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}

.device-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin: 16px 0 2px;
  padding: 11px 0;
  border-top: 1px solid var(--d-line);
  border-bottom: 1px solid var(--d-line);
}

.fact {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 120px;
  padding-right: 24px;
  margin-right: 24px;
  border-right: 1px solid var(--d-line);
}

.fact:last-child {
  border-right: 0;
  margin-right: 0;
  padding-right: 0;
}

.fact-label {
  font-size: 9.5px;
  color: var(--d-faint);
}

.fact-value {
  font-size: 11px;
  color: var(--d-text-soft);
}

.stream-preview {
  margin-top: 12px;
  padding: 9px 11px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.22);
  border: 1px solid var(--d-line);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stream-label {
  font-size: 8px;
  color: var(--d-faint);
}

.stream-url {
  font-size: 10px;
  color: var(--d-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.refresh-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  margin-top: 9px;
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: var(--d-faint);
  font-size: 10px;
  cursor: pointer;
}

.refresh-link:hover {
  color: var(--d-text-soft);
}

.search-hint {
  margin-top: 14px;
}
</style>
