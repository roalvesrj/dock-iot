<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import {
  BellRing,
  Cable,
  Cloud,
  Pencil,
  PlugZap,
  Radar,
  Radio,
  Satellite,
  Tv,
  X
} from '@lucide/vue'
import ToggleSwitch from '../ToggleSwitch.vue'
import type {
  Device,
  DeviceCategory,
  DeviceInput,
  SmartTvProvider,
  SourceType
} from '@shared/types'
import {
  CATEGORY_LABELS,
  DEVICE_CATEGORY,
  SMART_TV_PORTS,
  SOURCE_TYPE,
  STARLINK_GRPC_PORT
} from '@shared/constants'
import { SMART_TV_PROVIDERS } from '@shared/types'
import { CATEGORY_ICONS, categorySingular } from '../../utils/device'
import { useToast } from '../../composables/useToast'

const open = defineModel<boolean>({ default: false })

const props = defineProps<{
  device: Device | null
  defaultCategory?: DeviceCategory
}>()

const emit = defineEmits<{
  saved: [device: Device, created: boolean]
}>()

const { push } = useToast()

const saving = shallowRef(false)
const testing = shallowRef(false)
const rokuSearching = shallowRef(false)
const saveError = shallowRef<string | null>(null)

const form = reactive({
  name: '',
  location: '',
  category: DEVICE_CATEGORY.CAMERA as DeviceCategory,
  sourceType: SOURCE_TYPE.RTSP as SourceType,
  streamUrl: '',
  snapshotUrl: '',
  host: '',
  port: '',
  username: '',
  password: '',
  clearPassword: false,
  forceH264: false,
  transcodeAudio: false,
  motionAlerts: true
})

const isEditing = computed(() => Boolean(props.device))
const isDemo = computed(() => Boolean(props.device?.isDemo))
const isTuya = computed(() => props.device?.sourceType === SOURCE_TYPE.TUYA)
const isCamera = computed(() => form.category === DEVICE_CATEGORY.CAMERA)
const isMedia = computed(() => form.category === DEVICE_CATEGORY.MEDIA)
const isNetwork = computed(() => form.category === DEVICE_CATEGORY.NETWORK)
const isRoku = computed(() => form.sourceType === SOURCE_TYPE.ROKU)
const isStarlink = computed(() => form.sourceType === SOURCE_TYPE.STARLINK)
const hasStoredPassword = computed(() => Boolean(props.device?.hasPassword))
const isUnifiLink = computed(() => form.streamUrl.toLowerCase().includes('enablesrtp'))

const categoryItems = (Object.keys(CATEGORY_LABELS) as DeviceCategory[]).map((category) => ({
  title: categorySingular(category),
  value: category
}))

const smartTvItems = [
  { title: 'Roku', value: SOURCE_TYPE.ROKU },
  { title: 'Samsung (Tizen)', value: SOURCE_TYPE.SAMSUNG },
  { title: 'LG (webOS)', value: SOURCE_TYPE.LG },
  { title: 'Android TV / Google TV', value: SOURCE_TYPE.ANDROID_TV },
  { title: 'Apple TV', value: SOURCE_TYPE.APPLE_TV }
]

const networkTypeItems = [
  { title: 'Genérico (status por TCP)', value: SOURCE_TYPE.VIRTUAL },
  { title: 'Starlink', value: SOURCE_TYPE.STARLINK }
]

const portPlaceholder = computed(() => {
  if (isStarlink.value) return String(STARLINK_GRPC_PORT)
  return isMedia.value
    ? String(SMART_TV_PORTS[form.sourceType as SmartTvProvider] ?? SMART_TV_PORTS.roku)
    : '80'
})

const streamPlaceholder = computed(() =>
  form.sourceType === SOURCE_TYPE.RTSP
    ? 'rtsp://192.168.1.10:554/stream1'
    : 'http://192.168.1.10/video.mjpg'
)

const tvProviderLabel = computed(() => {
  switch (form.sourceType) {
    case SOURCE_TYPE.SAMSUNG:
      return 'Samsung'
    case SOURCE_TYPE.LG:
      return 'LG'
    case SOURCE_TYPE.APPLE_TV:
      return 'Apple TV'
    case SOURCE_TYPE.ROKU:
      return 'Roku'
    default:
      return 'Android TV'
  }
})

const dialogTitle = computed(() => {
  if (isDemo.value) return 'Editar demonstração'
  if (form.category === DEVICE_CATEGORY.MEDIA) {
    return isEditing.value ? 'Editar Smart TV' : 'Adicionar Smart TV'
  }
  if (isStarlink.value) return isEditing.value ? 'Editar Starlink' : 'Adicionar Starlink'
  if (isEditing.value) return `Editar ${categorySingular(form.category).toLowerCase()}`
  return form.category === DEVICE_CATEGORY.CAMERA ? 'Adicionar câmera' : 'Adicionar dispositivo'
})

const dialogCopy = computed(() =>
  isDemo.value
    ? 'Renomeie ou mude o local. Os dados continuam simulados.'
    : 'Tudo fica neste computador: endereço, credenciais e preferências.'
)

const dialogIcon = computed(() => (isDemo.value ? Pencil : CATEGORY_ICONS[form.category]))

const canTest = computed(() => isDemo.value || Boolean(form.streamUrl.trim() || form.host.trim()))

function resetForm(): void {
  const device = props.device
  saveError.value = null

  if (device) {
    form.name = device.name
    form.location = typeof device.metadata.location === 'string' ? device.metadata.location : ''
    form.category = device.category
    form.sourceType = device.sourceType
    form.streamUrl = device.streamUrl ?? ''
    form.snapshotUrl = device.snapshotUrl ?? ''
    form.host = device.host ?? ''
    form.port = device.port ? String(device.port) : ''
    form.username = device.username ?? ''
    form.password = ''
    form.clearPassword = false
    form.forceH264 = device.metadata.forceH264 === true
    form.transcodeAudio = device.metadata.transcodeAudio === true
    form.motionAlerts = device.metadata.motionAlerts !== false
    return
  }

  const category = props.defaultCategory ?? DEVICE_CATEGORY.CAMERA
  form.name = ''
  form.location = ''
  form.category = category
  form.sourceType =
    category === DEVICE_CATEGORY.CAMERA
      ? SOURCE_TYPE.RTSP
      : category === DEVICE_CATEGORY.MEDIA
        ? SOURCE_TYPE.ROKU
        : SOURCE_TYPE.VIRTUAL
  form.streamUrl = ''
  form.snapshotUrl = ''
  form.host = ''
  form.port = category === DEVICE_CATEGORY.MEDIA ? String(SMART_TV_PORTS.roku) : ''
  form.username = ''
  form.password = ''
  form.clearPassword = false
  form.forceH264 = false
  form.transcodeAudio = false
  form.motionAlerts = true
}

watch(
  () => [open.value, props.device, props.defaultCategory] as const,
  () => {
    if (open.value) resetForm()
  },
  { immediate: true }
)

function handleCategoryChange(value: unknown): void {
  const category = value as DeviceCategory
  if (!category) return
  const previousCategory = form.category
  form.category = category
  if (category === DEVICE_CATEGORY.MEDIA) {
    form.sourceType = SOURCE_TYPE.ROKU
    form.streamUrl = ''
    form.snapshotUrl = ''
    form.port = String(SMART_TV_PORTS.roku)
    return
  }
  if (previousCategory === DEVICE_CATEGORY.MEDIA) {
    if ((SMART_TV_PROVIDERS as readonly string[]).includes(form.sourceType)) {
      form.sourceType = SOURCE_TYPE.VIRTUAL
    }
    if (Object.values(SMART_TV_PORTS).map(String).includes(form.port.trim())) form.port = ''
    form.streamUrl = ''
    form.snapshotUrl = ''
  }
  if (previousCategory === DEVICE_CATEGORY.NETWORK && form.sourceType === SOURCE_TYPE.STARLINK) {
    if (form.port === String(STARLINK_GRPC_PORT)) form.port = ''
    form.sourceType = SOURCE_TYPE.VIRTUAL
  }
  if (form.sourceType === SOURCE_TYPE.ROKU) form.sourceType = SOURCE_TYPE.VIRTUAL
  if (category !== DEVICE_CATEGORY.CAMERA) {
    form.sourceType = SOURCE_TYPE.VIRTUAL
    form.streamUrl = ''
    form.snapshotUrl = ''
  } else if (form.sourceType === SOURCE_TYPE.VIRTUAL) {
    form.sourceType = SOURCE_TYPE.RTSP
  }
}

function handleTvProviderChange(value: unknown): void {
  const provider = value as SmartTvProvider
  if (!provider) return
  form.sourceType = provider
  form.port = String(SMART_TV_PORTS[provider])
}

function handleNetworkTypeChange(value: unknown): void {
  const source = value as SourceType
  if (source !== SOURCE_TYPE.STARLINK && source !== SOURCE_TYPE.VIRTUAL) return
  form.sourceType = source
  form.port = source === SOURCE_TYPE.STARLINK ? String(STARLINK_GRPC_PORT) : ''
  if (source === SOURCE_TYPE.STARLINK) {
    form.streamUrl = ''
    form.snapshotUrl = ''
  }
}

function handleSourceChange(source: SourceType): void {
  form.sourceType = source
}

function setForceH264(value: boolean): void {
  form.forceH264 = value
}

function setTranscodeAudio(value: boolean): void {
  form.transcodeAudio = value
}

function setMotionAlerts(value: boolean): void {
  form.motionAlerts = value
}

const eventStatus = computed(() => {
  const device = props.device
  if (!device || device.isDemo || device.category !== DEVICE_CATEGORY.CAMERA) return null
  const { eventsState, eventsSource, eventsError } = device.status

  if (eventsState === 'subscribed') {
    return {
      tone: 'ok',
      text:
        eventsSource === 'dahua' ? 'Eventos nativos Dahua/Intelbras ativos' : 'Eventos ONVIF ativos'
    }
  }
  if (eventsState === 'video') {
    return { tone: 'ok', text: 'Detecção de movimento por vídeo ativa' }
  }
  if (eventsState === 'connecting') {
    return { tone: 'muted', text: 'Conectando ao serviço de eventos…' }
  }
  if (eventsState === 'unsupported') {
    return { tone: 'muted', text: 'Sem eventos nativos; a janela da câmera usa detecção por vídeo' }
  }
  if (eventsState === 'error') {
    return { tone: 'warn', text: eventsError ?? 'Falha no serviço de eventos' }
  }
  return { tone: 'muted', text: 'Aguardando conexão para eventos' }
})

function validate(): string | null {
  if (!form.name.trim()) return 'Informe um nome para o dispositivo.'
  if (isDemo.value) return null

  if (isCamera.value && !isTuya.value) {
    if (!form.streamUrl.trim()) return 'Informe o endereço do stream da câmera.'
    if (!/^(rtsp|rtsps|rtspx|http|https):\/\//i.test(form.streamUrl.trim())) {
      return 'O endereço precisa começar com rtsp://, rtsps://, rtspx://, http:// ou https://.'
    }
  } else if (!form.host.trim()) {
    return 'Informe o endereço ou IP do dispositivo.'
  }

  if (form.port.trim()) {
    const port = Number(form.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return 'A porta deve ficar entre 1 e 65535.'
  }

  return null
}

const hostValue = computed({
  get: () => form.host,
  set: (value: string) => {
    form.host = value
  }
})

const portValue = computed({
  get: () => form.port,
  set: (value: string) => {
    form.port = value
  }
})

async function searchRoku(): Promise<void> {
  if (rokuSearching.value) return
  rokuSearching.value = true
  try {
    const results = await window.dockiot.roku.discover()
    if (!results.length) {
      push('Nenhum Roku encontrado na rede local', 'info')
      return
    }
    const first = results[0]
    form.host = first.host
    form.port = String(first.port)
    if (!form.name.trim()) form.name = first.info.name
    if (!form.location.trim()) form.location = first.info.name
    push(
      results.length === 1
        ? `Roku encontrado: ${first.info.name}`
        : `${results.length} Rokus encontrados; usando ${first.info.name}`,
      'success'
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao procurar o Roku', 'error')
  } finally {
    rokuSearching.value = false
  }
}

async function testConnection(): Promise<void> {
  if (testing.value) return
  testing.value = true

  try {
    if (isDemo.value) {
      push('Demonstração sempre disponível', 'success')
      return
    }

    if (isRoku.value) {
      const host = form.host.trim()
      if (!host) {
        push('Informe o IP do Roku', 'error')
        return
      }
      const result = await window.dockiot.roku.probe({
        host,
        port: form.port.trim() ? Number(form.port) : SMART_TV_PORTS.roku
      })
      push(result.message, result.ok ? 'success' : 'error')
      return
    }

    const result = await window.dockiot.devices.testInput({
      host: form.host.trim() || null,
      port: form.port.trim() ? Number(form.port) : null,
      streamUrl: isCamera.value ? form.streamUrl.trim() || null : null
    })
    push(result.message, result.ok ? 'success' : 'error')
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao testar', 'error')
  } finally {
    testing.value = false
  }
}

async function save(): Promise<void> {
  if (saving.value) return
  const validation = validate()
  if (validation) {
    saveError.value = validation
    return
  }

  saving.value = true
  saveError.value = null

  try {
    const device = props.device
    const mediaProvider = isMedia.value ? (form.sourceType as SmartTvProvider) : null
    const metadata = {
      ...(device?.metadata ?? {}),
      location: form.location.trim() || undefined,
      forceH264: form.forceH264 ? true : undefined,
      transcodeAudio: form.transcodeAudio ? true : undefined,
      motionAlerts:
        form.category === DEVICE_CATEGORY.CAMERA && !form.motionAlerts ? false : undefined,
      smartTv: mediaProvider
        ? {
            ...(device?.metadata.smartTv ?? {}),
            provider: mediaProvider,
            controllable: mediaProvider === SOURCE_TYPE.ROKU,
            discoveredBy: device?.metadata.smartTv?.discoveredBy ?? 'manual'
          }
        : undefined
    }

    const input: DeviceInput = isDemo.value
      ? {
          name: form.name.trim(),
          category: device!.category,
          sourceType: SOURCE_TYPE.DEMO,
          metadata
        }
      : {
          name: form.name.trim(),
          category: form.category,
          sourceType: isTuya.value
            ? SOURCE_TYPE.TUYA
            : form.category === DEVICE_CATEGORY.CAMERA ||
                form.category === DEVICE_CATEGORY.MEDIA ||
                isStarlink.value
              ? form.sourceType
              : SOURCE_TYPE.VIRTUAL,
          streamUrl:
            !isTuya.value && form.category === DEVICE_CATEGORY.CAMERA
              ? form.streamUrl.trim() || null
              : null,
          snapshotUrl:
            isTuya.value || form.category !== DEVICE_CATEGORY.CAMERA
              ? null
              : form.sourceType === SOURCE_TYPE.MJPEG
                ? form.snapshotUrl.trim() || null
                : (device?.snapshotUrl ?? null),
          host: isTuya.value ? (device?.host ?? null) : form.host.trim() || null,
          port: isTuya.value
            ? (device?.port ?? null)
            : form.port.trim()
              ? Number(form.port)
              : isStarlink.value
                ? STARLINK_GRPC_PORT
                : form.category === DEVICE_CATEGORY.MEDIA
                  ? (SMART_TV_PORTS[form.sourceType as SmartTvProvider] ?? null)
                  : null,
          username: isTuya.value ? (device?.username ?? null) : form.username.trim() || null,
          password: isTuya.value ? undefined : form.password || undefined,
          clearPassword: isTuya.value ? false : form.clearPassword,
          onvifXaddr: device?.onvifXaddr ?? null,
          profileToken: device?.profileToken ?? null,
          metadata
        }

    const saved = device
      ? await window.dockiot.devices.update({ ...input, id: device.id })
      : await window.dockiot.devices.create(input)

    push(device ? 'Dispositivo atualizado' : 'Dispositivo adicionado', 'success')
    emit('saved', saved, !device)
    open.value = false
  } catch (error) {
    saveError.value =
      error instanceof Error ? error.message : 'Não foi possível salvar o dispositivo'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <VDialog v-model="open" max-width="620" :persistent="saving">
    <div class="device-dialog">
      <header class="dialog-head">
        <span class="dialog-icon" aria-hidden="true">
          <component :is="dialogIcon" :size="18" :stroke-width="1.8" />
        </span>
        <div class="dialog-head-copy">
          <h2 class="dialog-title">{{ dialogTitle }}</h2>
          <p class="dialog-copy">{{ dialogCopy }}</p>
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
        <!-- prettier-ignore -->
        <div v-if="isDemo" class="inline-note is-warn demo-note">
          <Radio :size="13" :stroke-width="1.9" />
          <span>Este é um dispositivo de demonstração. Para conectar hardware real, adicione um novo dispositivo.</span>
        </div>

        <div class="field-grid">
          <div>
            <label class="field-label" for="device-name">Nome</label>
            <VTextField
              id="device-name"
              v-model="form.name"
              placeholder="Ex.: Entrada, Sala, Rack"
              :disabled="saving"
              autocomplete="off"
            />
          </div>
          <div>
            <label class="field-label" for="device-location">Local</label>
            <VTextField
              id="device-location"
              v-model="form.location"
              placeholder="Ex.: Portão principal"
              :disabled="saving"
              autocomplete="off"
            />
          </div>
        </div>

        <template v-if="!isDemo">
          <div class="field-grid" :class="{ 'field-grid-one': !isMedia && !isNetwork }">
            <div>
              <label class="field-label" for="device-category">Categoria</label>
              <VSelect
                id="device-category"
                :model-value="form.category"
                :items="categoryItems"
                :disabled="saving"
                @update:model-value="handleCategoryChange"
              />
            </div>
            <div v-if="isMedia">
              <label class="field-label" for="device-tv-provider">Tipo de Smart TV</label>
              <VSelect
                id="device-tv-provider"
                :model-value="form.sourceType"
                :items="smartTvItems"
                :disabled="saving"
                @update:model-value="handleTvProviderChange"
              />
            </div>
            <div v-else-if="isNetwork">
              <label class="field-label" for="device-network-type">Tipo</label>
              <VSelect
                id="device-network-type"
                :model-value="form.sourceType"
                :items="networkTypeItems"
                :disabled="saving"
                @update:model-value="handleNetworkTypeChange"
              />
            </div>
          </div>

          <div v-if="isTuya && isCamera" class="inline-note tuya-note">
            <Cloud :size="13" :stroke-width="1.9" />
            <span>
              Câmera sincronizada da Tuya. A reprodução local ainda não é suportada; nome, local e
              categoria continuam editáveis.
            </span>
          </div>

          <template v-if="isCamera && !isTuya">
            <label class="field-label">Fonte de vídeo</label>
            <div class="segmented" role="group" aria-label="Fonte de vídeo">
              <button
                type="button"
                :class="{ 'is-active': form.sourceType === SOURCE_TYPE.RTSP }"
                :aria-pressed="form.sourceType === SOURCE_TYPE.RTSP"
                @click="handleSourceChange(SOURCE_TYPE.RTSP)"
              >
                RTSP / ONVIF
              </button>
              <button
                type="button"
                :class="{ 'is-active': form.sourceType === SOURCE_TYPE.MJPEG }"
                :aria-pressed="form.sourceType === SOURCE_TYPE.MJPEG"
                @click="handleSourceChange(SOURCE_TYPE.MJPEG)"
              >
                MJPEG (HTTP)
              </button>
            </div>

            <label class="field-label" for="device-stream">
              {{ form.sourceType === SOURCE_TYPE.RTSP ? 'Endereço RTSP' : 'Endereço MJPEG' }}
            </label>
            <!-- prettier-ignore -->
            <VTextField
              id="device-stream"
              v-model="form.streamUrl"
              :placeholder="streamPlaceholder"
              class="mono-field"
              :disabled="saving"
              autocomplete="off"
              spellcheck="false"
            />
            <p class="field-hint">
              Você pode colar o endereço com usuário e senha embutidos; o Dock IoT move as
              credenciais para o cofre local.
            </p>

            <div v-if="isUnifiLink" class="inline-note is-warn unifi-note">
              <span>
                Link UniFi Protect detectado. O Dock IoT remove o <code>?enableSrtp</code> e usa
                <code>rtspx://</code> internamente para evitar a imagem verde/criptografada.
              </span>
            </div>

            <div class="field-grid">
              <div>
                <label class="field-label" for="device-user">Usuário</label>
                <VTextField
                  id="device-user"
                  v-model="form.username"
                  placeholder="admin"
                  :disabled="saving"
                  autocomplete="off"
                />
              </div>
              <div>
                <label class="field-label" for="device-password">Senha</label>
                <VTextField
                  id="device-password"
                  v-model="form.password"
                  type="password"
                  :placeholder="hasStoredPassword ? 'Senha salva — deixe em branco' : 'Opcional'"
                  :disabled="saving || form.clearPassword"
                  autocomplete="new-password"
                />
              </div>
            </div>

            <div v-if="hasStoredPassword" class="password-state">
              <span class="inline-note is-success password-note">
                <PlugZap :size="12" :stroke-width="1.9" />
                Senha guardada no cofre do sistema
              </span>
              <button
                type="button"
                class="text-action"
                @click="form.clearPassword = !form.clearPassword"
              >
                {{ form.clearPassword ? 'Manter senha salva' : 'Remover senha salva' }}
              </button>
            </div>

            <template v-if="form.sourceType === SOURCE_TYPE.MJPEG">
              <label class="field-label" for="device-snapshot">URL do snapshot (opcional)</label>
              <VTextField
                id="device-snapshot"
                v-model="form.snapshotUrl"
                placeholder="http://192.168.1.10/snapshot.jpg"
                class="mono-field"
                :disabled="saving"
                autocomplete="off"
                spellcheck="false"
              />
            </template>

            <div v-if="form.sourceType === SOURCE_TYPE.RTSP" class="compat-section">
              <span class="compat-heading">Compatibilidade</span>
              <div class="compat-grid">
                <div class="compat-item">
                  <div class="compat-copy">
                    <span class="compat-title">Forçar H.264</span>
                    <span class="compat-desc">HEVC/UniFi · requer ffmpeg</span>
                  </div>
                  <ToggleSwitch
                    :model-value="form.forceH264"
                    label="Forçar H.264"
                    @update:model-value="setForceH264"
                  />
                </div>
                <div class="compat-item">
                  <div class="compat-copy">
                    <span class="compat-title">Transcodificar áudio</span>
                    <span class="compat-desc">AAC → Opus · requer ffmpeg</span>
                  </div>
                  <ToggleSwitch
                    :model-value="form.transcodeAudio"
                    label="Transcodificar áudio"
                    @update:model-value="setTranscodeAudio"
                  />
                </div>
              </div>
            </div>

            <div class="event-section">
              <span class="compat-heading">Eventos</span>
              <div class="compat-item event-item">
                <div class="compat-copy">
                  <span class="compat-title event-title">
                    <BellRing :size="11" :stroke-width="1.9" />
                    Alerta de movimento
                  </span>
                  <span class="compat-desc">Som e notificação do sistema</span>
                </div>
                <ToggleSwitch
                  :model-value="form.motionAlerts"
                  label="Alerta de movimento"
                  @update:model-value="setMotionAlerts"
                />
              </div>
              <div v-if="eventStatus" class="event-status" :class="`is-${eventStatus.tone}`">
                <i class="event-dot" aria-hidden="true" />
                <span>{{ eventStatus.text }}</span>
              </div>
            </div>
          </template>

          <template v-if="!isCamera">
            <div v-if="isTuya" class="inline-note tuya-note">
              <Cloud :size="13" :stroke-width="1.9" />
              <span>
                Dispositivo sincronizado da Tuya. IP, porta, local key e node ID são gravados
                automaticamente (local key criptografada no cofre local). A categoria é recalculada
                na próxima sincronização.
              </span>
            </div>
            <template v-else>
              <div v-if="isStarlink" class="inline-note media-note">
                <Satellite :size="13" :stroke-width="1.9" />
                <span>
                  Starlink somente leitura via gRPC-Web. O endereço padrão do dish é
                  <code>192.168.100.1</code> na porta <code>9201</code>; o computador precisa estar
                  na rede do equipamento.
                </span>
              </div>
              <div v-if="isRoku" class="inline-note media-note">
                <Tv :size="13" :stroke-width="1.9" />
                <span>
                  Roku via ECP na porta 8060. Para controle remoto e lista de apps, ative
                  <strong
                    >Settings → System → Advanced system settings → Control by mobile apps → Network
                    access → Default</strong
                  >
                  no Roku.
                </span>
              </div>
              <div v-else-if="isMedia" class="inline-note media-note">
                <Tv :size="13" :stroke-width="1.9" />
                <span>
                  Smart TV {{ tvProviderLabel }} identificada na rede local. Nesta versão o Dock IoT
                  mostra o status; o controle remoto desta marca entra em uma próxima etapa.
                </span>
              </div>
              <label class="field-label" for="device-host">Endereço do dispositivo</label>
              <VTextField
                id="device-host"
                v-model="hostValue"
                :placeholder="
                  isStarlink ? '192.168.100.1' : isMedia ? '192.168.0.40' : '192.168.1.20'
                "
                class="mono-field"
                :disabled="saving"
                autocomplete="off"
                spellcheck="false"
              />
              <p class="field-hint">
                <template v-if="isStarlink">
                  Informe o IPv4 do dish na rede local. O Dock IoT lê status e histórico; comandos
                  de reboot, stow e configuração não são expostos.
                </template>
                <template v-else-if="isMedia">
                  O Dock IoT fala diretamente com a Smart TV na rede local, sem nuvem e sem senha.
                </template>
                <template v-else>
                  O Dock IoT abre uma conexão TCP nesta porta para indicar disponibilidade.
                  Integrações específicas de sensores, luzes e clima chegam nas próximas versões.
                </template>
              </p>
              <button
                v-if="isRoku"
                type="button"
                class="btn sm"
                :disabled="saving || rokuSearching"
                @click="searchRoku"
              >
                <Radar :size="12" :stroke-width="1.9" />
                {{ rokuSearching ? 'Procurando…' : 'Procurar Roku na rede' }}
              </button>
              <div v-if="!isCamera" class="field-grid">
                <div>
                  <label class="field-label" for="device-port-2">Porta</label>
                  <VTextField
                    id="device-port-2"
                    v-model="portValue"
                    :placeholder="portPlaceholder"
                    inputmode="numeric"
                    :disabled="saving"
                  />
                </div>
              </div>
            </template>
          </template>
        </template>

        <div v-if="saveError" class="inline-note is-error save-error" role="alert">
          <span>{{ saveError }}</span>
        </div>
      </div>

      <footer class="dialog-foot">
        <button
          type="button"
          class="btn sm"
          :disabled="testing || saving || !canTest"
          @click="testConnection"
        >
          <Cable :size="13" :stroke-width="1.9" />
          {{ testing ? 'Testando…' : 'Testar conexão' }}
        </button>

        <div class="dialog-actions">
          <button type="button" class="btn ghost" :disabled="saving" @click="open = false">
            Cancelar
          </button>
          <button type="button" class="btn primary" :disabled="saving" @click="save">
            {{ saving ? 'Salvando…' : isEditing ? 'Salvar alterações' : 'Adicionar dispositivo' }}
          </button>
        </div>
      </footer>
    </div>
  </VDialog>
</template>

<style scoped>
.device-dialog {
  background: var(--d-panel);
  border-radius: var(--d-radius-xl);
  overflow: hidden;
}

.dialog-head-copy {
  min-width: 0;
}

.demo-note {
  margin: 4px 0 8px;
}

.tuya-note {
  margin: 4px 0 8px;
  border-color: var(--d-accent-line);
  background: var(--d-accent-soft);
  color: var(--d-text-soft);
}

.field-label {
  display: block;
  margin: 13px 0 6px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--d-muted);
}

.field-grid .field-label {
  margin-top: 13px;
}

.field-grid-one {
  grid-template-columns: 1fr;
}

.mono-field :deep(input) {
  font-family: var(--d-mono);
  font-size: 12px;
}

.password-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
}

.password-note {
  padding: 5px 8px;
  font-size: 9.5px;
}

.text-action {
  border: 0;
  background: transparent;
  color: var(--d-muted);
  font-size: 9.5px;
  text-decoration: underline;
  cursor: pointer;
  padding: 0;
  white-space: nowrap;
}

.text-action:hover {
  color: var(--d-text);
}

.unifi-note {
  margin-top: 8px;
  font-size: 9.5px;
}

.unifi-note code {
  font-family: var(--d-mono);
  font-size: 9.5px;
  color: var(--d-warn);
}

.compat-section {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--d-line);
}

.compat-heading {
  display: block;
  font-size: 10px;
  font-weight: 600;
  color: var(--d-muted);
}

.compat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 8px;
}

.compat-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid var(--d-line);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.014);
}

.compat-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.compat-title {
  font-size: 10.5px;
  font-weight: 550;
  color: var(--d-text-soft);
  white-space: nowrap;
}

.event-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.compat-desc {
  font-size: 10px;
  line-height: 1.3;
  color: var(--d-faint);
  white-space: nowrap;
}

.event-section {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--d-line);
}

.event-item {
  margin-top: 8px;
}

.event-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  font-size: 9.5px;
  line-height: 1.35;
  color: var(--d-faint);
}

.event-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  flex: none;
  background: currentColor;
  opacity: 0.8;
}

.event-status.is-ok {
  color: var(--d-accent);
}

.event-status.is-warn {
  color: var(--d-warn);
}

.save-error {
  margin-top: 12px;
}

.dialog-foot {
  justify-content: space-between;
}

.dialog-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
