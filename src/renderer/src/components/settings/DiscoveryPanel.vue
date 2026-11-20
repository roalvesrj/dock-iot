<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Cable, Radar, ScanSearch, Square, Wifi, WifiOff } from '@lucide/vue'
import type { Device, DiscoveryState, OnvifDiscoveryResult, SettingsTarget } from '@shared/types'
import { useToast } from '../../composables/useToast'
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

const scanning = computed(() => props.state.scanning)
const resultCount = computed(() => props.state.results.length)

async function start(): Promise<void> {
  if (busy.value || scanning.value) return
  busy.value = true
  try {
    await window.dockiot.discovery.start()
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível iniciar a busca', 'error')
  } finally {
    busy.value = false
  }
}

async function stop(): Promise<void> {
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

      <div class="scan-copy">
        <span class="scan-title">
          {{ scanning ? 'Procurando câmeras ONVIF…' : 'Descoberta na rede local' }}
        </span>
        <span class="scan-text">
          {{
            scanning
              ? 'Enviando sondas WS-Discovery por multicast. Isso leva alguns segundos.'
              : 'O DockIoT procura câmeras que respondem a WS-Discovery, sem enviar nada para a internet.'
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

    <div v-if="resultCount > 0" class="results-head">
      <span class="results-title"
        >{{ resultCount }}
        {{ resultCount === 1 ? 'câmera encontrada' : 'câmeras encontradas' }}</span
      >
      <span class="results-meta mono">probe ONVIF</span>
    </div>

    <div v-if="resultCount > 0" class="result-list">
      <div v-for="result in state.results" :key="result.id" class="result-row">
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

    <div v-else-if="scanning" class="scan-wait">
      <div class="scan-pulse" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p class="scan-wait-title">Aguardando respostas</p>
      <p class="scan-wait-copy">
        Se a câmera não aparecer, confirme que ela está na mesma rede e que o multicast não está
        bloqueado.
      </p>
    </div>

    <div v-else-if="!state.error" class="empty-block discovery-empty">
      <span class="empty-icon"><WifiOff :size="20" :stroke-width="1.7" /></span>
      <h3 class="empty-title">Nenhuma varredura em andamento</h3>
      <p class="empty-copy">
        Inicie a descoberta para listar câmeras ONVIF. Se sua câmera não suportar descoberta
        automática, cadastre o endereço RTSP manualmente.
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
            >A busca usa apenas a rede local, por UDP multicast na porta 3702.</span
          >
        </div>
      </div>
      <div class="note-item">
        <span class="note-dot" />
        <div>
          <span class="note-title">Credenciais no cofre</span>
          <span class="note-copy"
            >Usuário e senha são cifrados com o cofre do sistema operacional quando
            disponível.</span
          >
        </div>
      </div>
      <div class="note-item">
        <span class="note-dot" />
        <div>
          <span class="note-title">Perfis de vídeo</span>
          <span class="note-copy"
            >O DockIoT lê os perfis ONVIF e prefere H.264 na maior resolução.</span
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
  font-size: 8.5px;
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
  font-size: 8.5px;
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
  grid-template-columns: repeat(3, 1fr);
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
