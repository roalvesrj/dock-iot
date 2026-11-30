<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import {
  Check,
  Download,
  ExternalLink,
  FileText,
  FolderCog,
  Play,
  RefreshCw,
  TriangleAlert,
  Video
} from '@lucide/vue'
import type { VideoEngineStatus } from '@shared/types'
import { useToast } from '../../composables/useToast'
import StatusDot from '../StatusDot.vue'

const props = defineProps<{
  engine: VideoEngineStatus
}>()

const { push } = useToast()
const busy = shallowRef<'install' | 'restart' | 'choose' | null>(null)

const state = computed(() => {
  switch (props.engine.state) {
    case 'ready':
      return { label: 'Pronto', dot: 'online' as const, tone: 'ok' }
    case 'starting':
      return { label: 'Iniciando', dot: 'pending' as const, tone: 'warn' }
    case 'idle':
      return { label: 'Parado', dot: 'pending' as const, tone: 'muted' }
    case 'error':
      return { label: 'Indisponível', dot: 'error' as const, tone: 'danger' }
    default:
      return { label: 'Não instalado', dot: 'pending' as const, tone: 'muted' }
  }
})

const progressPercent = computed(() =>
  props.engine.downloadProgress !== null ? Math.round(props.engine.downloadProgress * 100) : 0
)

async function run(action: 'install' | 'restart' | 'choose'): Promise<void> {
  if (busy.value) return
  busy.value = action

  try {
    const status =
      action === 'install'
        ? await window.dockiot.engine.install()
        : action === 'restart'
          ? await window.dockiot.engine.restart()
          : await window.dockiot.engine.chooseBinary()

    if (action === 'choose' && !status.path) return
    push(
      status.state === 'ready' ? 'Motor de vídeo pronto' : (status.message ?? 'Estado atualizado'),
      status.state === 'ready' ? 'success' : 'error'
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao controlar o motor', 'error')
  } finally {
    busy.value = null
  }
}

async function openLogs(): Promise<void> {
  try {
    await window.dockiot.engine.openLogs()
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível abrir os logs', 'error')
  }
}

function openProject(): void {
  void window.dockiot.app.openExternal('https://github.com/AlexxIT/go2rtc')
}
</script>

<template>
  <div class="engine-card">
    <div class="engine-head">
      <span class="engine-icon" aria-hidden="true"><Video :size="17" :stroke-width="1.8" /></span>
      <div class="engine-copy">
        <div class="engine-title-line">
          <span class="engine-title">go2rtc</span>
          <span v-if="engine.version" class="engine-version mono">v{{ engine.version }}</span>
          <span class="tag" :class="state.tone === 'ok' ? 'accent' : ''">
            {{ state.label }}
          </span>
        </div>
        <span class="engine-sub">
          Conversão local de RTSP/ONVIF para WebRTC. O vídeo nunca sai da sua rede.
        </span>
      </div>
      <StatusDot :state="state.dot" :size="7" :pulse="engine.state === 'starting'" />
    </div>

    <div v-if="engine.downloading" class="download-row">
      <div class="progress-track">
        <div class="progress-fill" :style="{ width: `${progressPercent}%` }" />
      </div>
      <span class="mono">{{ progressPercent }}%</span>
    </div>

    <div
      v-if="engine.message && engine.state !== 'ready'"
      class="engine-message"
      :class="state.tone"
    >
      <TriangleAlert v-if="engine.state === 'error'" :size="12" :stroke-width="2" />
      <span>{{ engine.message }}</span>
    </div>

    <div v-if="engine.path" class="engine-path mono" :title="engine.path">{{ engine.path }}</div>

    <div class="engine-actions">
      <button
        v-if="engine.state === 'missing'"
        type="button"
        class="btn primary sm"
        :disabled="Boolean(busy) || engine.downloading"
        @click="run('install')"
      >
        <Download :size="13" :stroke-width="2" />
        {{
          engine.downloading ? 'Baixando…' : busy === 'install' ? 'Instalando…' : 'Instalar motor'
        }}
      </button>

      <template v-else>
        <button
          type="button"
          class="btn sm"
          :disabled="Boolean(busy) || engine.state === 'starting'"
          @click="run('restart')"
        >
          <Play v-if="engine.state === 'idle'" :size="12" :stroke-width="2" />
          <RefreshCw v-else :size="12" :stroke-width="2" />
          {{ engine.state === 'idle' ? 'Iniciar' : 'Reiniciar' }}
        </button>
        <button type="button" class="btn sm" :disabled="Boolean(busy)" @click="run('choose')">
          <FolderCog :size="12" :stroke-width="1.9" />
          Escolher executável
        </button>
        <button
          v-if="engine.state === 'error'"
          type="button"
          class="btn sm"
          :disabled="Boolean(busy) || engine.downloading"
          @click="run('install')"
        >
          <Download :size="12" :stroke-width="2" />
          Reinstalar
        </button>
      </template>

      <button type="button" class="btn ghost sm" @click="openLogs">
        <FileText :size="12" :stroke-width="1.9" />
        Logs
      </button>

      <button
        type="button"
        class="btn ghost sm engine-link"
        title="Abrir o projeto go2rtc no GitHub"
        @click="openProject"
      >
        <ExternalLink :size="11" :stroke-width="1.9" />
        Projeto
      </button>

      <span v-if="engine.state === 'ready'" class="engine-ok">
        <Check :size="11" :stroke-width="2.4" />
        Escutando em 127.0.0.1
      </span>
    </div>
  </div>
</template>

<style scoped>
.engine-card {
  border: 1px solid var(--d-line);
  border-radius: var(--d-radius-md);
  background: rgba(255, 255, 255, 0.014);
  padding: 13px 14px;
}

.engine-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.engine-icon {
  width: 30px;
  height: 30px;
  flex: none;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--d-accent);
  background: var(--d-accent-soft);
  border: 1px solid rgba(53, 214, 194, 0.17);
}

.engine-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.engine-title-line {
  display: flex;
  align-items: center;
  gap: 7px;
}

.engine-title {
  font-size: 11.5px;
  font-weight: 650;
  color: var(--d-text);
}

.engine-version {
  font-size: 9.5px;
  color: var(--d-faint);
}

.engine-sub {
  font-size: 9.5px;
  line-height: 1.45;
  color: var(--d-muted);
}

.download-row {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 11px;
  font-size: 9.5px;
  color: var(--d-muted);
}

.progress-track {
  flex: 1;
  height: 4px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--d-accent);
  border-radius: inherit;
  transition: width 200ms ease;
}

.engine-message {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  padding: 7px 9px;
  border-radius: 7px;
  font-size: 10px;
  line-height: 1.45;
  background: rgba(255, 255, 255, 0.03);
  color: var(--d-muted);
}

.engine-message.danger {
  color: #ffb3b3;
  background: rgba(255, 122, 122, 0.06);
}

.engine-message.warn {
  color: #ffd9a1;
  background: rgba(244, 185, 79, 0.06);
}

.engine-path {
  margin-top: 8px;
  font-size: 8px;
  color: var(--d-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.engine-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--d-line);
}

.engine-link {
  margin-left: auto;
}

.engine-ok {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 8px;
  color: var(--d-ok);
}
</style>
