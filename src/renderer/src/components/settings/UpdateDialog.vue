<script setup lang="ts">
import { computed } from 'vue'
import { Download, ExternalLink, RefreshCw, Sparkles, X } from '@lucide/vue'
import type { UpdateStatus } from '@shared/types'
import { UPDATE_PHASE } from '@shared/constants'

const open = defineModel<boolean>({ default: false })

const props = defineProps<{ status: UpdateStatus }>()

const emit = defineEmits<{
  install: []
  check: []
  'open-release': []
}>()

const title = computed(() => {
  switch (props.status.phase) {
    case UPDATE_PHASE.AVAILABLE:
      return `Dock IoT v${props.status.latestVersion} disponível`
    case UPDATE_PHASE.DOWNLOADING:
      return 'Baixando atualização'
    case UPDATE_PHASE.READY:
      return 'Atualização pronta'
    case UPDATE_PHASE.UP_TO_DATE:
      return 'Dock IoT está atualizado'
    case UPDATE_PHASE.ERROR:
      return 'Falha na atualização'
    case UPDATE_PHASE.UNSUPPORTED:
      return 'Atualização indisponível'
    default:
      return 'Atualizações'
  }
})

const canInstall = computed(
  () =>
    Boolean(props.status.latestVersion) &&
    props.status.phase !== UPDATE_PHASE.CHECKING &&
    props.status.phase !== UPDATE_PHASE.DOWNLOADING &&
    props.status.phase !== UPDATE_PHASE.UP_TO_DATE
)

const progressPercent = computed(() =>
  props.status.downloadProgress === null ? 0 : Math.round(props.status.downloadProgress * 100)
)

const publishedLabel = computed(() => {
  if (!props.status.publishedAt) return null
  const date = new Date(props.status.publishedAt)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('pt-BR')
})

const sizeLabel = computed(() => {
  if (!props.status.assetSize) return null
  const mb = props.status.assetSize / (1024 * 1024)
  return `${mb.toFixed(1).replace('.', ',')} MB`
})

function install(): void {
  emit('install')
}
</script>

<template>
  <VDialog
    v-model="open"
    max-width="640"
    aria-label="Atualização do Dock IoT"
    :persistent="status.phase === UPDATE_PHASE.DOWNLOADING"
  >
    <div class="update-dialog">
      <header class="update-head">
        <span class="update-icon" aria-hidden="true">
          <Download :size="18" :stroke-width="1.9" />
        </span>
        <div class="update-head-copy">
          <h2 class="update-title">{{ title }}</h2>
          <p class="update-copy">
            Versão atual <strong>v{{ status.currentVersion }}</strong>
            <template v-if="status.latestVersion">
              · mais recente <strong>v{{ status.latestVersion }}</strong>
            </template>
          </p>
        </div>
        <button type="button" class="icon-button" aria-label="Fechar" @click="open = false">
          <X :size="15" :stroke-width="2" />
        </button>
      </header>

      <div class="update-body">
        <div v-if="status.phase === UPDATE_PHASE.CHECKING" class="update-state" role="status">
          <RefreshCw :size="18" :stroke-width="2" class="spin" />
          <span>Consultando a release mais recente no GitHub…</span>
        </div>

        <template v-else>
          <div v-if="status.phase === UPDATE_PHASE.AVAILABLE" class="update-badge">
            <Sparkles :size="13" :stroke-width="2" />
            <span>Uma nova versão está pronta para instalar.</span>
          </div>

          <div
            v-if="status.phase === UPDATE_PHASE.ERROR || status.phase === UPDATE_PHASE.UNSUPPORTED"
            class="inline-note is-error"
            role="alert"
          >
            {{ status.error }}
          </div>

          <div v-if="status.phase === UPDATE_PHASE.DOWNLOADING" class="download-state">
            <div
              class="progress-track"
              role="progressbar"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="progressPercent"
              aria-label="Progresso do download"
            >
              <div class="progress-fill" :style="{ width: `${progressPercent}%` }" />
            </div>
            <span class="mono">{{ progressPercent }}%</span>
          </div>

          <div
            v-if="status.phase === UPDATE_PHASE.READY"
            class="inline-note is-success"
            role="status"
          >
            A atualização foi baixada. No AppImage o app é substituído e relançado; nos
            instaladores, siga as instruções do sistema para concluir.
          </div>

          <div v-if="status.latestVersion" class="update-meta">
            <span v-if="publishedLabel">Publicada em {{ publishedLabel }}</span>
            <span v-if="status.assetName" class="mono">{{ status.assetName }}</span>
            <span v-if="sizeLabel" class="mono">{{ sizeLabel }}</span>
          </div>

          <section
            v-if="status.releaseNotes"
            class="release-notes"
            aria-label="Novidades da versão"
          >
            <h3 class="release-title">Novidades</h3>
            <div class="release-body">{{ status.releaseNotes }}</div>
          </section>
        </template>
      </div>

      <footer class="update-foot">
        <button type="button" class="btn ghost" @click="open = false">Fechar</button>
        <div class="update-actions">
          <button v-if="status.releaseUrl" type="button" class="btn" @click="emit('open-release')">
            <ExternalLink :size="13" :stroke-width="1.9" />
            Ver no GitHub
          </button>
          <button
            v-if="status.phase === UPDATE_PHASE.UP_TO_DATE || status.phase === UPDATE_PHASE.ERROR"
            type="button"
            class="btn"
            @click="emit('check')"
          >
            <RefreshCw :size="13" :stroke-width="2" />
            Verificar de novo
          </button>
          <button
            v-if="canInstall"
            type="button"
            class="btn primary"
            :disabled="status.phase === UPDATE_PHASE.DOWNLOADING"
            @click="install"
          >
            <Download :size="13" :stroke-width="2" />
            {{
              status.phase === UPDATE_PHASE.READY
                ? 'Abrir atualização'
                : status.phase === UPDATE_PHASE.DOWNLOADING
                  ? 'Baixando…'
                  : 'Baixar e instalar'
            }}
          </button>
        </div>
      </footer>
    </div>
  </VDialog>
</template>

<style scoped>
.update-dialog {
  display: flex;
  flex-direction: column;
  max-height: 86vh;
  background: var(--d-panel);
  border-radius: var(--d-radius-xl);
  overflow: hidden;
}

.update-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--d-line);
}

.update-icon {
  width: 34px;
  height: 34px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  color: var(--d-accent);
  background: var(--d-accent-soft);
  border: 1px solid var(--d-accent-line);
}

.update-head-copy {
  min-width: 0;
  flex: 1;
}

.update-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--d-text);
}

.update-copy {
  margin-top: 3px;
  font-size: 11px;
  line-height: 1.45;
  color: var(--d-muted);
}

.update-body {
  padding: 14px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.update-state {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 11.5px;
  color: var(--d-muted);
}

.update-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--d-accent-line);
  background: var(--d-accent-soft);
  color: var(--d-accent-strong);
  font-size: 10.5px;
  font-weight: 600;
}

.update-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  font-size: 10px;
  color: var(--d-faint);
}

.release-notes {
  border-top: 1px solid var(--d-line);
  padding-top: 12px;
}

.release-title {
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 650;
  color: var(--d-text-soft);
}

.release-body {
  max-height: 260px;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 11px;
  line-height: 1.55;
  color: var(--d-muted);
}

.download-state {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 10px;
  color: var(--d-muted);
}

.progress-track {
  flex: 1;
  height: 5px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--d-accent);
  transition: width 180ms ease;
}

.update-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 18px 16px;
  border-top: 1px solid var(--d-line);
}

.update-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.spin {
  animation: update-spin 1s linear infinite;
}

@keyframes update-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
