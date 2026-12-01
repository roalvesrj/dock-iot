<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Bell, Cloud, CloudOff, QrCode, RefreshCw, ShieldCheck, Unplug } from '@lucide/vue'
import type { Device, TuyaCloudStatus } from '@shared/types'
import { SOURCE_LABELS, SOURCE_TYPE } from '@shared/constants'
import { useToast } from '../../composables/useToast'
import StatusDot from '../StatusDot.vue'

const { push } = useToast()
const status = ref<TuyaCloudStatus>({
  state: 'disabled',
  authenticated: false,
  lastSyncAt: null,
  lastError: null,
  deviceCount: 0,
  localOnline: 0,
  qrCodeDataUrl: null,
  secureStorage: true,
  syncStage: null
})
const userCode = ref('')
const busy = ref<'login' | 'sync' | 'logout' | null>(null)
const localError = ref<string | null>(null)
const tuyaDevices = ref<Device[]>([])
const allDevices = ref<Device[]>([])
let timer: number | null = null
let pollAttempts = 0
let polling = false
let unsubscribers: Array<() => void> = []

const MAX_POLL_ATTEMPTS = 150

const deviceCount = computed(() => tuyaDevices.value.length)
const localOnline = computed(
  () => tuyaDevices.value.filter((device) => device.status.online === true).length
)
const cloudOnly = computed(
  () => tuyaDevices.value.filter((device) => device.metadata.tuya?.supportLocal === false).length
)

function reasonFor(device: Device): string {
  if (device.isDemo) return 'Demonstração'
  if (device.sourceType === 'tuya') {
    if (device.metadata.tuya?.supportLocal === false) {
      return 'Somente nuvem — fora da rede local'
    }
    if (device.status.error) return device.status.error
    if (device.status.online === null) return 'Aguardando primeira leitura local'
    return 'Sem resposta local'
  }
  if (device.status.error) return device.status.error
  if (device.status.online === null) return 'Aguardando sonda de rede'
  return 'Offline'
}

const diagnostics = computed(() =>
  allDevices.value
    .filter(
      (device) =>
        device.sourceType === SOURCE_TYPE.TUYA &&
        (device.status.online !== true || device.metadata.tuya?.supportLocal === false)
    )
    .map((device) => ({ device, reason: reasonFor(device) }))
    .sort((a, b) => {
      const rank = (device: Device): number => {
        if (device.metadata.tuya?.supportLocal === false) return 0
        if (device.status.online === false) return 1
        return 2
      }
      return rank(a.device) - rank(b.device) || a.device.name.localeCompare(b.device.name)
    })
)

function sourceLabel(device: Device): string {
  return SOURCE_LABELS[device.sourceType] ?? device.sourceType
}

const cloudTone = computed(() => {
  switch (status.value.state) {
    case 'authenticated':
      return 'ok'
    case 'awaiting-scan':
    case 'syncing':
      return 'warn'
    case 'error':
      return 'danger'
    default:
      return 'muted'
  }
})

const cloudLabel = computed(() => {
  switch (status.value.state) {
    case 'authenticated':
      return 'Autenticada'
    case 'awaiting-scan':
      return 'Aguardando o QR'
    case 'syncing':
      return 'Sincronizando'
    case 'error':
      return 'Erro'
    default:
      return 'Desligada'
  }
})

const cloudCopy = computed(() => {
  switch (status.value.state) {
    case 'authenticated':
      return 'A Dock IoT só consulta a nuvem quando você pedir uma sincronização. O controle dos dispositivos é local.'
    case 'awaiting-scan':
      return 'Abra o app Tuya ou Smart Life e escaneie o QR abaixo para autorizar esta sessão.'
    case 'syncing':
      return 'Buscando catálogo, schemas, local keys e node IDs. Os dados ficam gravados localmente.'
    case 'error':
      return status.value.lastError ?? 'Não foi possível falar com a nuvem Tuya.'
    default:
      return 'Nenhuma sessão de nuvem ativa. Você ainda pode usar dispositivos importados/localmente configurados.'
  }
})

const lastSyncLabel = computed(() => {
  if (!status.value.lastSyncAt) return 'nunca'
  const date = new Date(status.value.lastSyncAt)
  return Number.isNaN(date.getTime()) ? status.value.lastSyncAt : date.toLocaleString()
})

const syncStageLabel = computed(() => {
  switch (status.value.syncStage) {
    case 'homes':
      return 'Lendo casas e ambientes…'
    case 'schemas':
      return 'Lendo schemas e local keys…'
    case 'probe':
      return 'Sondando dispositivos na rede local…'
    case 'saving':
      return 'Gravando catálogo local…'
    default:
      return null
  }
})

function stopPolling(): void {
  if (timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}

function startPolling(): void {
  stopPolling()
  pollAttempts = 0
  timer = window.setInterval(() => {
    void pollLogin()
  }, 2000)
}

async function refreshStatus(): Promise<void> {
  status.value = await window.dockiot.tuya.status()
  if (status.value.state === 'awaiting-scan') startPolling()
}

async function refreshDevices(): Promise<void> {
  const devices = await window.dockiot.devices.list()
  allDevices.value = devices
  tuyaDevices.value = devices.filter((device) => device.sourceType === 'tuya')
}

async function startLogin(): Promise<void> {
  if (busy.value) return
  if (!userCode.value.trim()) {
    localError.value = 'Informe o User Code do app Tuya/Smart Life antes de gerar o QR.'
    return
  }
  busy.value = 'login'
  localError.value = null
  try {
    status.value = await window.dockiot.tuya.startLogin(userCode.value)
    startPolling()
    push('QR gerado. Escaneie no app Tuya ou Smart Life.', 'success')
  } catch (error) {
    localError.value =
      error instanceof Error ? error.message : 'Não foi possível iniciar o login Tuya'
    push(localError.value, 'error')
  } finally {
    busy.value = null
  }
}

async function pollLogin(): Promise<void> {
  if (busy.value || polling) return
  polling = true
  pollAttempts += 1
  try {
    const next = await window.dockiot.tuya.pollLogin()
    status.value = next
    if (next.state === 'authenticated') {
      stopPolling()
      localError.value = null
      push('Conta Tuya autenticada. Sincronizando o catálogo…', 'success')
      await sync()
      return
    }
    if (pollAttempts >= MAX_POLL_ATTEMPTS) {
      stopPolling()
      status.value = await window.dockiot.tuya.logout()
      localError.value = 'O QR expirou. Gere um novo código para conectar.'
      push(localError.value, 'error')
    }
  } catch (error) {
    stopPolling()
    localError.value = error instanceof Error ? error.message : 'Falha ao confirmar o login Tuya'
    push(localError.value, 'error')
  } finally {
    polling = false
  }
}

async function sync(): Promise<void> {
  if (busy.value) return
  busy.value = 'sync'
  localError.value = null
  try {
    const result = await window.dockiot.tuya.sync()
    status.value = await window.dockiot.tuya.status()
    await refreshDevices()
    push(
      `Sincronizado: ${result.total} dispositivos (${result.created} novos, ${result.updated} atualizados${
        result.removed ? `, ${result.removed} removidos` : ''
      })`,
      'success'
    )
  } catch (error) {
    localError.value = error instanceof Error ? error.message : 'Falha ao sincronizar a Tuya'
    push(localError.value, 'error')
  } finally {
    busy.value = null
  }
}

async function logout(): Promise<void> {
  if (busy.value) return
  busy.value = 'logout'
  localError.value = null
  try {
    status.value = await window.dockiot.tuya.logout()
    stopPolling()
    push('Sessão da nuvem Tuya encerrada. Os dispositivos locais foram mantidos.', 'success')
  } catch (error) {
    localError.value = error instanceof Error ? error.message : 'Falha ao desconectar'
    push(localError.value, 'error')
  } finally {
    busy.value = null
  }
}

onMounted(() => {
  unsubscribers.push(
    window.dockiot.tuya.onStatus((next) => {
      status.value = next
      if (next.state === 'authenticated') stopPolling()
    })
  )
  unsubscribers.push(
    window.dockiot.devices.onChanged(({ devices }) => {
      allDevices.value = devices
      tuyaDevices.value = devices.filter((device) => device.sourceType === 'tuya')
    }),
    window.dockiot.devices.onStatus(({ deviceId, status }) => {
      const allIndex = allDevices.value.findIndex((device) => device.id === deviceId)
      if (allIndex !== -1) {
        const allCopy = [...allDevices.value]
        allCopy[allIndex] = { ...allCopy[allIndex], status }
        allDevices.value = allCopy
      }
      const index = tuyaDevices.value.findIndex((device) => device.id === deviceId)
      if (index === -1) return
      const copy = [...tuyaDevices.value]
      copy[index] = { ...copy[index], status }
      tuyaDevices.value = copy
    })
  )
  void refreshStatus()
  void refreshDevices()
})

onBeforeUnmount(() => {
  stopPolling()
  for (const unsubscribe of unsubscribers) unsubscribe()
  unsubscribers = []
})
</script>

<template>
  <div>
    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Comunicação Tuya</h2>
          <p class="section-copy">
            A nuvem é usada apenas para autorizar e sincronizar o catálogo. Depois disso, os
            dispositivos são lidos e controlados localmente.
          </p>
        </div>
      </div>

      <div class="tuya-status" :class="`is-${cloudTone}`">
        <span class="tuya-status-icon" aria-hidden="true">
          <Cloud v-if="status.state === 'authenticated'" :size="17" :stroke-width="1.8" />
          <CloudOff v-else :size="17" :stroke-width="1.8" />
        </span>
        <div class="tuya-status-copy">
          <span class="tuya-status-title">
            Nuvem: {{ cloudLabel }}
            <span v-if="status.authenticated" class="tuya-status-dot" aria-hidden="true" />
          </span>
          <span class="tuya-status-desc">{{ cloudCopy }}</span>
        </div>
        <div class="tuya-status-meta mono">
          <span>{{ deviceCount }} dispositivos</span>
          <span>local {{ localOnline }}/{{ deviceCount }}</span>
          <span v-if="cloudOnly">{{ cloudOnly }} somente nuvem</span>
          <span>sync {{ lastSyncLabel }}</span>
        </div>
      </div>

      <div v-if="!status.secureStorage" class="inline-note is-warn tuya-note">
        Cofre de credenciais do sistema indisponível: a sessão e as local keys não serão lembradas
        entre execuções. Instale um keyring (GNOME Keyring/KWallet) para persistir com segurança.
      </div>

      <template v-if="status.authenticated">
        <div class="tuya-actions">
          <button type="button" class="btn primary" :disabled="Boolean(busy)" @click="sync">
            <RefreshCw :size="13" :stroke-width="1.9" />
            {{ busy === 'sync' ? 'Sincronizando…' : 'Sincronizar agora' }}
          </button>
          <button type="button" class="btn ghost" :disabled="Boolean(busy)" @click="logout">
            <Unplug :size="13" :stroke-width="1.9" />
            Desconectar
          </button>
          <span class="tuya-actions-note">
            <ShieldCheck :size="12" :stroke-width="1.8" />
            {{
              status.secureStorage
                ? 'Chaves e sessão ficam criptografadas no cofre local.'
                : 'Sessão e chaves ficam apenas nesta execução.'
            }}
          </span>
        </div>

        <p v-if="busy === 'sync' && syncStageLabel" class="tuya-sync-stage mono" aria-live="polite">
          {{ syncStageLabel }}
        </p>

        <div v-if="localError" class="inline-note is-error tuya-error" role="alert">
          <span>{{ localError }}</span>
        </div>

        <div class="inline-note is-success tuya-note">
          Sessão ativa. O catálogo é atualizado somente com <strong>Sincronizar agora</strong>; não
          há polling da nuvem em segundo plano.
        </div>

        <details v-if="diagnostics.length" class="tuya-diag" open>
          <summary>
            <span>Diagnóstico de comunicação</span>
            <span class="mono">{{ diagnostics.length }} pendente(s)</span>
          </summary>
          <ul class="tuya-diag-list">
            <li v-for="item in diagnostics" :key="item.device.id">
              <StatusDot
                :state="
                  item.device.metadata.tuya?.supportLocal === false
                    ? 'cloud'
                    : item.device.status.online === false
                      ? 'offline'
                      : 'pending'
                "
                :size="6"
              />
              <span class="diag-name">{{ item.device.name }}</span>
              <span class="diag-host mono">{{ item.device.host ?? '—' }}</span>
              <span class="diag-state" :title="`${sourceLabel(item.device)} · ${item.reason}`">
                {{ sourceLabel(item.device) }} · {{ item.reason }}
              </span>
            </li>
          </ul>
        </details>
        <div v-else-if="deviceCount" class="inline-note is-success tuya-note">
          Todos os dispositivos estão respondendo localmente.
        </div>
      </template>

      <ol v-else class="tuya-flow">
        <li class="tuya-step">
          <div class="tuya-step-head">
            <span class="tuya-step-num" aria-hidden="true">1</span>
            <span class="tuya-step-title">Informe o User Code do app</span>
          </div>

          <label class="field-label" for="tuya-user-code">
            User Code <span class="tuya-required">obrigatório</span>
          </label>
          <VTextField
            id="tuya-user-code"
            v-model="userCode"
            placeholder="Cole o código aqui"
            density="compact"
            hide-details
            autocomplete="off"
            spellcheck="false"
            :disabled="Boolean(busy)"
            :aria-describedby="
              localError ? 'tuya-user-code-help tuya-user-code-error' : 'tuya-user-code-help'
            "
            @keyup.enter="startLogin"
          />
          <p id="tuya-user-code-help" class="field-hint">
            No app <strong>Tuya Smart</strong> ou <strong>Smart Life</strong>: <strong>Me</strong> →
            engrenagem → <strong>Account and Security</strong> → <strong>User Code</strong>. Não é
            sua senha e pode ser colado.
          </p>

          <div
            v-if="localError"
            id="tuya-user-code-error"
            class="inline-note is-error tuya-error"
            role="alert"
          >
            <span>{{ localError }}</span>
          </div>

          <div class="tuya-step-action">
            <button type="button" class="btn primary" :disabled="Boolean(busy)" @click="startLogin">
              <QrCode :size="13" :stroke-width="1.9" />
              {{ busy === 'login' ? 'Gerando QR…' : 'Gerar QR de autorização' }}
            </button>
            <span class="tuya-step-hint"
              >O QR abaixo é gerado na hora e expira em poucos minutos.</span
            >
          </div>
        </li>

        <li class="tuya-step" :class="{ 'is-pending': !status.qrCodeDataUrl }">
          <div class="tuya-step-head">
            <span class="tuya-step-num" aria-hidden="true">2</span>
            <span class="tuya-step-title">Escaneie o QR no app</span>
          </div>

          <div v-if="status.qrCodeDataUrl" class="tuya-qr">
            <img :src="status.qrCodeDataUrl" alt="QR de autorização da conta Tuya" />
            <div>
              <span class="tuya-qr-title">
                <Bell :size="12" :stroke-width="1.8" />
                Aguardando confirmação
              </span>
              <span class="tuya-qr-copy">
                No app: <strong>+ → Escanear</strong> → confirme o login. A Dock IoT detecta
                automaticamente e já sincroniza o catálogo.
              </span>
            </div>
          </div>
          <p v-else class="tuya-step-placeholder">
            O QR aparece aqui depois que você gerar o código no passo 1.
          </p>
        </li>
      </ol>

      <div class="tuya-security">
        <ShieldCheck :size="12" :stroke-width="1.8" />
        <span>
          A sessão e as local keys ficam criptografadas no cofre local. Os dados da sua conta não
          são enviados para terceiros.
        </span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tuya-status {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--d-line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.015);
}

.tuya-status.is-ok {
  border-color: rgba(71, 219, 160, 0.25);
  background: rgba(71, 219, 160, 0.05);
}

.tuya-status.is-warn {
  border-color: rgba(244, 185, 79, 0.25);
  background: rgba(244, 185, 79, 0.05);
}

.tuya-status.is-danger {
  border-color: rgba(255, 122, 122, 0.28);
  background: rgba(255, 122, 122, 0.05);
}

.tuya-status-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 8px;
  color: var(--d-muted);
  background: rgba(255, 255, 255, 0.05);
}

.tuya-status.is-ok .tuya-status-icon {
  color: var(--d-ok);
  background: rgba(71, 219, 160, 0.1);
}

.tuya-status.is-warn .tuya-status-icon {
  color: var(--d-warn);
  background: rgba(244, 185, 79, 0.1);
}

.tuya-status.is-danger .tuya-status-icon {
  color: var(--d-danger);
  background: rgba(255, 122, 122, 0.1);
}

.tuya-status-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.tuya-status-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 650;
  color: var(--d-text);
}

.tuya-status-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--d-ok);
  box-shadow: 0 0 8px var(--d-ok);
}

.tuya-status-desc {
  font-size: 9.5px;
  line-height: 1.35;
  color: var(--d-muted);
}

.tuya-status-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-end;
  flex: none;
  font-size: 9.5px;
  color: var(--d-faint);
}

.tuya-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.tuya-actions-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  font-size: 9.5px;
  color: var(--d-faint);
}

.tuya-sync-stage {
  margin: 8px 0 0;
  font-size: 9.5px;
  color: var(--d-muted);
}

.tuya-flow {
  list-style: none;
  margin: 16px 0 0;
  padding: 14px 0 0;
  border-top: 1px solid var(--d-line);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.tuya-step {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tuya-step.is-pending {
  opacity: 0.72;
}

.tuya-step-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tuya-step-num {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  flex: none;
  border-radius: 999px;
  border: 1px solid var(--d-accent-line);
  background: var(--d-accent-soft);
  color: var(--d-accent-strong);
  font-family: var(--d-mono);
  font-size: 10px;
  font-weight: 600;
}

.tuya-step-title {
  font-size: 11px;
  font-weight: 650;
  color: var(--d-text);
}

.tuya-required {
  margin-left: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(244, 185, 79, 0.28);
  background: rgba(244, 185, 79, 0.12);
  color: var(--d-warn);
  font-size: 8px;
  font-weight: 650;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.tuya-step-action {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 2px;
}

.tuya-step-hint {
  font-size: 9.5px;
  color: var(--d-faint);
}

.tuya-step-placeholder {
  margin: 0;
  padding: 14px;
  border: 1px dashed var(--d-line-strong);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.012);
  color: var(--d-faint);
  font-size: 9.5px;
}

.tuya-security {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--d-line);
  font-size: 9.5px;
  line-height: 1.4;
  color: var(--d-faint);
}

.tuya-qr {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--d-line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.015);
}

.tuya-qr img {
  width: 132px;
  height: 132px;
  border-radius: 8px;
  background: #fff;
  flex: none;
}

.tuya-qr-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 650;
  color: var(--d-text);
}

.tuya-qr-copy {
  display: block;
  margin-top: 5px;
  font-size: 9.5px;
  line-height: 1.4;
  color: var(--d-muted);
}

.tuya-note {
  margin-top: 12px;
  font-size: 9.5px;
}

.tuya-error {
  margin-top: 10px;
  font-size: 9.5px;
}

.field-hint {
  margin: 6px 0 0;
  font-size: 10px;
  line-height: 1.4;
  color: var(--d-faint);
}

.field-label {
  display: block;
  margin-bottom: 6px;
  font-size: 10px;
  font-weight: 600;
  color: var(--d-muted);
}

.tuya-diag {
  margin-top: 12px;
  border: 1px solid var(--d-line);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.012);
  padding: 8px 10px;
}

.tuya-diag summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
  font-size: 10.5px;
  color: var(--d-text-soft);
  cursor: pointer;
  list-style: none;
}

.tuya-diag summary::-webkit-details-marker {
  display: none;
}

.tuya-diag summary .mono {
  font-size: 9.5px;
  color: var(--d-faint);
}

.tuya-diag-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 8px 0 0;
  border-top: 1px solid var(--d-line);
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 190px;
  overflow: auto;
}

.tuya-diag-list li {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  font-size: 10px;
}

.diag-name {
  color: var(--d-text-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diag-host {
  color: var(--d-faint);
  font-size: 8px;
  white-space: nowrap;
}

.diag-state {
  grid-column: 2 / -1;
  color: var(--d-faint);
  font-size: 9.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
