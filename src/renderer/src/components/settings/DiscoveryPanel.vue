<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { Cable, Cloud, Radar, Satellite, ScanSearch, Square, Tv, Wifi, WifiOff } from '@lucide/vue'
import type {
  Device,
  DiscoveryState,
  OnvifDiscoveryResult,
  SettingsTarget,
  SmartTvDiscoveryResult,
  StarlinkDiscoveryResult,
  TuyaLanDevice
} from '@shared/types'
import { useToast } from '../../composables/useToast'
import { STARLINK_GRPC_PORT } from '@shared/constants'
import OnvifSetupDialog from './OnvifSetupDialog.vue'

const props = defineProps<{
  state: DiscoveryState
}>()

const emit = defineEmits<{
  navigate: [payload: SettingsTarget]
  saved: [device: Device]
}>()

const { push } = useToast()
const selected = shallowRef<OnvifDiscoveryResult | null>(null)
const setupOpen = ref(false)
const busy = shallowRef(false)
const rokuScanning = shallowRef(false)
const tvResults = shallowRef<SmartTvDiscoveryResult[]>([])
const tvError = shallowRef<string | null>(null)
const tuyaScanning = shallowRef(false)
const tuyaResults = shallowRef<TuyaLanDevice[]>([])
const tuyaError = shallowRef<string | null>(null)
const starlinkScanning = shallowRef(false)
const starlinkResult = shallowRef<StarlinkDiscoveryResult | null>(null)
const starlinkError = shallowRef<string | null>(null)
const existingSmartTvs = shallowRef<Set<string>>(new Set())
const existingTuyaIds = shallowRef<Set<string>>(new Set())
const existingStarlink = shallowRef<Set<string>>(new Set())
const addingKey = shallowRef<string | null>(null)
let scanToken = 0

const scanning = computed(
  () => props.state.scanning || rokuScanning.value || tuyaScanning.value || starlinkScanning.value
)
const resultCount = computed(() => props.state.results.length)
const tvCount = computed(() => tvResults.value.length)
const tuyaCount = computed(() => tuyaResults.value.length)
const starlinkCount = computed(() => (starlinkResult.value ? 1 : 0))
const totalCount = computed(
  () => resultCount.value + tvCount.value + tuyaCount.value + starlinkCount.value
)

function tvKey(result: SmartTvDiscoveryResult): string {
  return `${result.sourceType}:${result.host}`
}

function tvProviderLabel(result: SmartTvDiscoveryResult): string {
  switch (result.provider) {
    case 'roku':
      return 'Roku'
    case 'samsung':
      return 'Samsung'
    case 'lg':
      return 'LG'
    case 'androidtv':
      return 'Android TV'
    case 'appletv':
      return 'Apple TV'
  }
}

async function scanTv(): Promise<void> {
  const token = ++scanToken
  rokuScanning.value = true
  tvError.value = null
  try {
    const results = await window.dockiot.smartTv.discover()
    if (token !== scanToken) return
    tvResults.value = results
  } catch (error) {
    if (token !== scanToken) return
    tvError.value = error instanceof Error ? error.message : 'Falha ao procurar Smart TVs'
  } finally {
    if (token === scanToken) rokuScanning.value = false
  }
}

async function scanTuya(): Promise<void> {
  const token = scanToken
  tuyaScanning.value = true
  tuyaError.value = null
  try {
    const results = await window.dockiot.tuya.discoverLan()
    if (token !== scanToken) return
    tuyaResults.value = results
  } catch (error) {
    if (token !== scanToken) return
    tuyaError.value = error instanceof Error ? error.message : 'Falha ao procurar Tuya'
  } finally {
    if (token === scanToken) tuyaScanning.value = false
  }
}

async function scanStarlink(): Promise<void> {
  const token = scanToken
  starlinkScanning.value = true
  starlinkError.value = null
  try {
    const result = await window.dockiot.starlink.discover()
    if (token !== scanToken) return
    starlinkResult.value = result
  } catch (error) {
    if (token !== scanToken) return
    starlinkError.value = error instanceof Error ? error.message : 'Falha ao procurar Starlink'
  } finally {
    if (token === scanToken) starlinkScanning.value = false
  }
}

async function start(): Promise<void> {
  if (busy.value || scanning.value) return
  busy.value = true
  try {
    void scanTv()
    void scanTuya()
    void scanStarlink()
    await window.dockiot.discovery.start()
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível iniciar a busca', 'error')
  } finally {
    busy.value = false
  }
}

async function stop(): Promise<void> {
  scanToken += 1
  rokuScanning.value = false
  tuyaScanning.value = false
  starlinkScanning.value = false
  try {
    await window.dockiot.discovery.stop()
  } catch {
    // ignora
  }
}

function configure(result: OnvifDiscoveryResult): void {
  selected.value = result
  setupOpen.value = true
}

function handleSaved(device: Device): void {
  emit('saved', device)
}

async function addSmartTv(result: SmartTvDiscoveryResult): Promise<void> {
  const key = tvKey(result)
  if (addingKey.value) return
  addingKey.value = key
  try {
    const device = await window.dockiot.devices.create({
      name: result.name || `${result.brand} TV`,
      category: 'media',
      sourceType: result.sourceType,
      host: result.host,
      port: result.port,
      metadata: {
        location: result.name,
        smartTv: {
          provider: result.provider,
          brand: result.brand,
          model: result.model ?? undefined,
          protocol: result.protocol,
          controllable: result.controllable,
          discoveredBy: result.protocol.startsWith('mDNS')
            ? 'mdns'
            : result.protocol.startsWith('SSDP')
              ? 'ssdp'
              : 'tcp'
        }
      }
    })
    existingSmartTvs.value = new Set([...existingSmartTvs.value, key])
    push(`${device.name} adicionada`, 'success')
    emit('saved', device)
    await window.dockiot.devices.open(device.id)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível adicionar a Smart TV', 'error')
  } finally {
    addingKey.value = null
  }
}

async function addStarlink(): Promise<void> {
  const result = starlinkResult.value
  if (!result || addingKey.value) return
  addingKey.value = 'starlink'
  try {
    const device = await window.dockiot.devices.create({
      name: 'Starlink',
      category: 'network',
      sourceType: 'starlink',
      host: result.host,
      port: STARLINK_GRPC_PORT,
      metadata: {
        location: 'Starlink',
        starlink: {
          id: result.info.id,
          hardwareVersion: result.info.hardwareVersion,
          softwareVersion: result.info.softwareVersion,
          countryCode: result.info.countryCode,
          routerId: result.info.routerId ?? undefined
        }
      }
    })
    existingStarlink.value = new Set([...existingStarlink.value, result.host])
    push('Starlink adicionada', 'success')
    emit('saved', device)
    await window.dockiot.devices.open(device.id)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível adicionar a Starlink', 'error')
  } finally {
    addingKey.value = null
  }
}

async function loadExistingDevices(): Promise<void> {
  try {
    const devices = await window.dockiot.devices.list()
    existingSmartTvs.value = new Set(
      devices
        .filter((device) => device.category === 'media' && device.host)
        .map((device) => `${device.sourceType}:${device.host}`)
    )
    existingTuyaIds.value = new Set(
      devices
        .map((device) => device.metadata.tuya?.deviceId)
        .filter((id): id is string => Boolean(id))
    )
    existingStarlink.value = new Set(
      devices
        .filter((device) => device.sourceType === 'starlink' && device.host)
        .map((device) => device.host as string)
    )
  } catch {
    // lista indisponível: permite adicionar mesmo assim
  }
}

function maskId(id: string): string {
  if (id.length <= 10) return id
  return `${id.slice(0, 6)}…${id.slice(-4)}`
}

onMounted(() => {
  void loadExistingDevices()
})
</script>

<template>
  <div>
    <div class="scan-banner" :class="{ scanning }">
      <div class="radar" aria-hidden="true">
        <span class="radar-ring ring-1" />
        <span class="radar-ring ring-2" />
        <span class="radar-ring ring-3" />
        <span class="radar-core">
          <Radar :size="18" :stroke-width="1.8" />
        </span>
      </div>

      <div class="scan-copy" role="status" aria-live="polite">
        <span class="scan-title">
          {{
            scanning
              ? 'Procurando Smart TVs, câmeras, Tuya e Starlink…'
              : 'Descoberta na rede local'
          }}
        </span>
        <span class="scan-text">
          {{
            scanning
              ? 'Smart TVs (ECP/SSDP/mDNS), câmeras ONVIF, Tuya e Starlink (gRPC-Web 9201). Isso leva alguns segundos.'
              : 'O Dock IoT procura tudo o que suporta na rede local: Smart TVs, câmeras ONVIF, dispositivos Tuya e Starlink.'
          }}
        </span>
      </div>

      <div class="scan-actions">
        <button v-if="!scanning" type="button" class="btn primary" :disabled="busy" @click="start">
          <ScanSearch :size="14" :stroke-width="1.9" />
          Escanear rede
        </button>
        <button v-else type="button" class="btn" @click="stop">
          <Square :size="12" :stroke-width="2.2" />
          Parar
        </button>
      </div>
    </div>

    <div v-if="state.error" class="inline-note is-error scan-error" role="alert">
      {{ state.error }}
    </div>
    <div v-if="tvError" class="inline-note is-error scan-error" role="alert">
      {{ tvError }}
    </div>
    <div v-if="tuyaError" class="inline-note is-error scan-error" role="alert">
      {{ tuyaError }}
    </div>
    <div v-if="starlinkError" class="inline-note is-error scan-error" role="alert">
      {{ starlinkError }}
    </div>

    <div v-if="resultCount > 0" class="results-head">
      <span class="results-title"
        >{{ resultCount }}
        {{ resultCount === 1 ? 'câmera encontrada' : 'câmeras encontradas' }}</span
      >
      <span class="results-meta mono">probe ONVIF</span>
    </div>

    <div v-if="resultCount > 0" class="result-list" role="list">
      <div v-for="result in state.results" :key="result.id" class="result-row" role="listitem">
        <span class="result-icon" aria-hidden="true"><Wifi :size="16" :stroke-width="1.8" /></span>
        <div class="result-copy">
          <span class="result-name">{{ result.name }}</span>
          <span class="result-detail">
            {{ result.manufacturer ?? 'Câmera ONVIF' }}
            <template v-if="result.model"> · {{ result.model }}</template>
            · {{ result.host }}
          </span>
          <span class="result-xaddr mono">{{ result.xaddr }}</span>
        </div>
        <button type="button" class="btn sm" @click="configure(result)">Configurar</button>
      </div>
    </div>

    <div v-if="tvCount > 0" class="results-head">
      <span class="results-title"
        >{{ tvCount }} {{ tvCount === 1 ? 'Smart TV encontrada' : 'Smart TVs encontradas' }}</span
      >
      <span class="results-meta mono">ECP · SSDP · mDNS</span>
    </div>

    <div v-if="tvCount > 0" class="result-list" role="list">
      <div v-for="result in tvResults" :key="tvKey(result)" class="result-row" role="listitem">
        <span class="result-icon is-media" aria-hidden="true">
          <Tv :size="16" :stroke-width="1.8" />
        </span>
        <div class="result-copy">
          <span class="result-name">{{ result.name }}</span>
          <span class="result-detail">
            {{ tvProviderLabel(result) }}
            <template v-if="result.model"> · {{ result.model }}</template>
            · {{ result.host }}:{{ result.port }}
            <template v-if="!result.controllable"> · somente status</template>
          </span>
          <span class="result-xaddr mono">{{ result.protocol }}</span>
        </div>
        <span v-if="existingSmartTvs.has(tvKey(result))" class="result-added">Já adicionado</span>
        <button
          v-else
          type="button"
          class="btn sm"
          :disabled="addingKey === tvKey(result)"
          @click="addSmartTv(result)"
        >
          {{ addingKey === tvKey(result) ? 'Adicionando…' : 'Adicionar' }}
        </button>
      </div>
    </div>

    <div v-if="tuyaCount > 0" class="results-head">
      <span class="results-title"
        >{{ tuyaCount }}
        {{
          tuyaCount === 1 ? 'dispositivo Tuya encontrado' : 'dispositivos Tuya encontrados'
        }}</span
      >
      <span class="results-meta mono">UDP 6666/6667</span>
    </div>

    <div v-if="tuyaCount > 0" class="result-list" role="list">
      <div v-for="result in tuyaResults" :key="result.id" class="result-row" role="listitem">
        <span class="result-icon is-tuya" aria-hidden="true">
          <Cloud :size="16" :stroke-width="1.8" />
        </span>
        <div class="result-copy">
          <span class="result-name">Dispositivo Tuya</span>
          <span class="result-detail">{{ result.ip }} · id {{ maskId(result.id) }}</span>
          <span class="result-xaddr mono">
            {{
              existingTuyaIds.has(result.id)
                ? 'já sincronizado na aba Integrações'
                : 'importe pela aba Integrações para obter a local key'
            }}
          </span>
        </div>
        <span v-if="existingTuyaIds.has(result.id)" class="result-added">Já sincronizado</span>
        <button
          v-else
          type="button"
          class="btn sm"
          @click="emit('navigate', { tab: 'integrations' })"
        >
          Abrir integrações
        </button>
      </div>
    </div>

    <div v-if="starlinkCount > 0 && starlinkResult" class="results-head">
      <span class="results-title">Starlink encontrada</span>
      <span class="results-meta mono">gRPC-Web · TCP {{ STARLINK_GRPC_PORT }}</span>
    </div>

    <div v-if="starlinkCount > 0 && starlinkResult" class="result-list" role="list">
      <div class="result-row" role="listitem">
        <span class="result-icon is-starlink" aria-hidden="true">
          <Satellite :size="16" :stroke-width="1.8" />
        </span>
        <div class="result-copy">
          <span class="result-name">Starlink</span>
          <span class="result-detail">
            {{ starlinkResult.info.hardwareVersion || 'Dish' }} ·
            {{ starlinkResult.host }}
          </span>
          <span class="result-xaddr mono">
            {{ starlinkResult.info.softwareVersion || 'gRPC-Web' }}
          </span>
        </div>
        <span v-if="existingStarlink.has(starlinkResult.host)" class="result-added"
          >Já adicionada</span
        >
        <button
          v-else
          type="button"
          class="btn sm"
          :disabled="addingKey === 'starlink'"
          @click="addStarlink"
        >
          {{ addingKey === 'starlink' ? 'Adicionando…' : 'Adicionar' }}
        </button>
      </div>
    </div>

    <div v-if="scanning && totalCount === 0" class="scan-wait">
      <div class="scan-pulse" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p class="scan-wait-title">Aguardando respostas</p>
      <p class="scan-wait-copy">
        Se o dispositivo não aparecer, confirme que ele está na mesma rede e que multicast/ECP não
        estão bloqueados.
      </p>
    </div>

    <div
      v-else-if="
        !scanning && totalCount === 0 && !state.error && !tvError && !tuyaError && !starlinkError
      "
      class="empty-block discovery-empty"
    >
      <span class="empty-icon"><WifiOff :size="20" :stroke-width="1.7" /></span>
      <h3 class="empty-title">Nenhuma varredura em andamento</h3>
      <p class="empty-copy">
        Inicie a descoberta para listar Smart TVs, câmeras ONVIF, dispositivos Tuya e Starlink. Se
        sua câmera não suportar descoberta automática, cadastre o endereço RTSP manualmente.
      </p>
      <div class="empty-actions">
        <button type="button" class="btn primary" @click="start">
          <ScanSearch :size="14" :stroke-width="1.9" />
          Escanear rede
        </button>
        <button
          type="button"
          class="btn"
          @click="emit('navigate', { tab: 'devices', category: 'camera' })"
        >
          <Cable :size="13" :stroke-width="1.9" />
          Adicionar manualmente
        </button>
      </div>
    </div>

    <div class="discovery-notes">
      <div class="note-item">
        <span class="note-dot" />
        <div>
          <span class="note-title">Sem nuvem</span>
          <span class="note-copy"
            >A busca usa apenas a rede local: ECP/SSDP/mDNS para Smart TVs, WS-Discovery para
            câmeras, UDP 6666/6667 para Tuya e gRPC-Web 9201 para Starlink.</span
          >
        </div>
      </div>
      <div class="note-item">
        <span class="note-dot" />
        <div>
          <span class="note-title">Credenciais no cofre</span>
          <span class="note-copy"
            >Usuário e senha de câmeras são cifrados com o cofre do sistema operacional quando
            disponível.</span
          >
        </div>
      </div>
      <div class="note-item">
        <span class="note-dot" />
        <div>
          <span class="note-title">Smart TVs</span>
          <span class="note-copy"
            >Roku, Samsung, LG, Android TV e Apple TV são identificadas por ECP, SSDP ou mDNS. O
            controle remoto varia por marca e será habilitado por etapa.</span
          >
        </div>
      </div>
      <div class="note-item">
        <span class="note-dot" />
        <div>
          <span class="note-title">Tuya na rede</span>
          <span class="note-copy"
            >A descoberta UDP encontra o IP dos dispositivos Tuya; conecte a conta e sincronize para
            obter as local keys e controlar.</span
          >
        </div>
      </div>
    </div>

    <OnvifSetupDialog v-model="setupOpen" :result="selected" @saved="handleSaved" />
  </div>
</template>

<style scoped>
.scan-banner {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px;
  border-radius: var(--d-radius-lg);
  border: 1px solid var(--d-line);
  background:
    radial-gradient(90% 160% at 0% 50%, rgba(53, 214, 194, 0.07), transparent 55%),
    rgba(255, 255, 255, 0.014);
}

.radar {
  position: relative;
  width: 52px;
  height: 52px;
  flex: none;
  display: grid;
  place-items: center;
}

.radar-ring {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  border: 1px solid rgba(53, 214, 194, 0.24);
  opacity: 0.5;
}

.ring-2 {
  inset: 8px;
}

.ring-3 {
  inset: 16px;
}

.scanning .ring-1 {
  animation: radar-ping 2.2s ease-out infinite;
}

.scanning .ring-2 {
  animation: radar-ping 2.2s ease-out 0.5s infinite;
}

.scanning .ring-3 {
  animation: radar-ping 2.2s ease-out 1s infinite;
}

@keyframes radar-ping {
  0% {
    transform: scale(0.7);
    opacity: 0.9;
  }
  100% {
    transform: scale(1.25);
    opacity: 0;
  }
}

.radar-core {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  color: var(--d-accent);
  background: var(--d-accent-soft);
  border: 1px solid rgba(53, 214, 194, 0.22);
  z-index: 1;
}

.scan-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.scan-title {
  font-size: 12px;
  font-weight: 650;
  color: var(--d-text);
}

.scan-text {
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--d-muted);
  max-width: 60ch;
}

.scan-actions {
  flex: none;
}

.scan-error {
  margin-top: 12px;
}

.results-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 22px 0 8px;
}

.results-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--d-text-soft);
}

.results-meta {
  font-size: 9.5px;
  color: var(--d-faint);
}

.result-list {
  border: 1px solid var(--d-line);
  border-radius: var(--d-radius-md);
  overflow: hidden;
}

.result-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.012);
}

.result-row:last-child {
  border-bottom: 0;
}

.result-row:hover {
  background: rgba(255, 255, 255, 0.03);
}

.result-icon {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 8px;
  color: var(--d-accent);
  background: var(--d-accent-soft);
  border: 1px solid rgba(53, 214, 194, 0.16);
}

.result-icon.is-media {
  color: #ffb08c;
  background: rgba(255, 138, 92, 0.1);
  border-color: rgba(255, 138, 92, 0.2);
}

.result-icon.is-tuya {
  color: #c3a6ff;
  background: rgba(195, 166, 255, 0.1);
  border-color: rgba(195, 166, 255, 0.2);
}

.result-icon.is-starlink {
  color: #9fc7ff;
  background: rgba(111, 183, 255, 0.1);
  border-color: rgba(111, 183, 255, 0.22);
}

.result-added {
  flex: none;
  font-size: 10px;
  color: var(--d-faint);
  white-space: nowrap;
}

.result-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.result-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--d-text);
}

.result-detail {
  font-size: 9.5px;
  color: var(--d-muted);
}

.result-xaddr {
  font-size: 9.5px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scan-wait {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 46px 20px;
}

.scan-pulse {
  display: flex;
  gap: 5px;
  margin-bottom: 14px;
}

.scan-pulse span {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--d-accent);
  animation: dot-bounce 1.2s ease-in-out infinite;
}

.scan-pulse span:nth-child(2) {
  animation-delay: 0.15s;
}

.scan-pulse span:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes dot-bounce {
  0%,
  100% {
    opacity: 0.3;
    transform: translateY(0);
  }
  50% {
    opacity: 1;
    transform: translateY(-3px);
  }
}

.scan-wait-title {
  margin: 0 0 4px;
  font-size: 12px;
  font-weight: 600;
}

.scan-wait-copy {
  margin: 0;
  max-width: 46ch;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--d-muted);
}

.discovery-empty {
  margin-top: 18px;
}

.discovery-notes {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
  margin-top: 26px;
  padding-top: 18px;
  border-top: 1px solid var(--d-line);
}

.note-item {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}

.note-dot {
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: var(--d-faint);
  margin-top: 6px;
  flex: none;
}

.note-title {
  display: block;
  font-size: 10px;
  font-weight: 600;
  color: var(--d-text-soft);
}

.note-copy {
  display: block;
  margin-top: 2px;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--d-faint);
}

@media (max-width: 1040px) {
  .discovery-notes {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
