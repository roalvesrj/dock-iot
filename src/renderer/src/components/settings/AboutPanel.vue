<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowUpRight,
  CloudOff,
  Database,
  ExternalLink,
  FolderOpen,
  Keyboard,
  Lock,
  Network,
  Video
} from '@lucide/vue'
import type { AppPaths, ShortcutState, UpdateStatus, VideoEngineStatus } from '@shared/types'
import { UPDATE_PHASE } from '@shared/constants'
import AppLogo from '../AppLogo.vue'

const props = defineProps<{
  version: string
  platform: string
  arch: string
  paths: AppPaths
  shortcut: ShortcutState
  engine: VideoEngineStatus
  update: UpdateStatus
}>()

const emit = defineEmits<{
  'open-update': []
  'check-update': []
}>()

const platformLabel = computed(() => {
  if (props.platform === 'win32') return 'Windows'
  if (props.platform === 'darwin') return 'macOS'
  if (props.platform === 'linux') return 'Linux'
  return props.platform
})

const updateMessage = computed(() => {
  switch (props.update.phase) {
    case UPDATE_PHASE.AVAILABLE:
      return `Nova versão v${props.update.latestVersion} disponível`
    case UPDATE_PHASE.CHECKING:
      return 'Verificando atualizações…'
    case UPDATE_PHASE.DOWNLOADING:
      return 'Baixando atualização…'
    case UPDATE_PHASE.READY:
      return 'Atualização pronta'
    case UPDATE_PHASE.UP_TO_DATE:
      return 'Você está na versão mais recente'
    case UPDATE_PHASE.ERROR:
      return props.update.error ?? 'Não foi possível verificar atualizações'
    case UPDATE_PHASE.UNSUPPORTED:
      return props.update.error ?? 'Atualização não disponível para este sistema'
    default:
      return 'Verifique se há uma nova versão'
  }
})

const stack = [
  'Electron',
  'Vue 3',
  'TypeScript',
  'Vuetify 3',
  'SQLite',
  'ONVIF',
  'go2rtc',
  'Lucide'
]

function openExternal(url: string): void {
  void window.dockiot.app.openExternal(url)
}

async function openPath(kind: 'data' | 'logs'): Promise<void> {
  await window.dockiot.app.openPath(kind)
}
</script>

<template>
  <div class="about">
    <header class="about-hero">
      <AppLogo :size="46" />
      <div class="hero-copy">
        <div class="hero-title-line">
          <h2 class="hero-title">Dock IoT</h2>
          <span class="tag accent">v{{ version }}</span>
          <div class="update-note" :class="`phase-${update.phase}`" role="status">
            <span>{{ updateMessage }}</span>
            <button
              v-if="update.phase === UPDATE_PHASE.AVAILABLE || update.phase === UPDATE_PHASE.READY"
              type="button"
              class="update-link"
              @click="emit('open-update')"
            >
              {{ update.phase === UPDATE_PHASE.AVAILABLE ? 'Ver novidades' : 'Abrir atualização' }}
            </button>
            <button
              v-else-if="update.phase !== UPDATE_PHASE.DOWNLOADING"
              type="button"
              class="update-link"
              @click="emit('check-update')"
            >
              Verificar
            </button>
          </div>
        </div>
        <p class="hero-tagline">
          Um dock local para as câmeras, sensores, luzes e a rede da sua casa — sempre à mão, sem
          depender de nuvem.
        </p>
        <p class="hero-platform mono">{{ platformLabel }} · {{ arch }}</p>
      </div>
    </header>

    <div class="principles">
      <div class="principle">
        <span class="principle-icon"><CloudOff :size="16" :stroke-width="1.8" /></span>
        <div>
          <span class="principle-title">Sem nuvem</span>
          <span class="principle-copy">Configuração, banco e vídeo ficam neste computador.</span>
        </div>
      </div>
      <div class="principle">
        <span class="principle-icon"><Lock :size="16" :stroke-width="1.8" /></span>
        <div>
          <span class="principle-title">Credenciais locais</span>
          <span class="principle-copy">Senhas cifradas pelo cofre do sistema operacional.</span>
        </div>
      </div>
      <div class="principle">
        <span class="principle-icon"><Network :size="16" :stroke-width="1.8" /></span>
        <div>
          <span class="principle-title">Rede local</span>
          <span class="principle-copy"
            >Descoberta ONVIF e streams sem intermediários externos.</span
          >
        </div>
      </div>
    </div>

    <section class="about-section">
      <h3 class="about-heading">Como o vídeo chega à tela</h3>
      <div class="pipeline">
        <span class="pipe-node"><Video :size="13" :stroke-width="1.8" /> Câmera IP</span>
        <span class="pipe-arrow">→</span>
        <span class="pipe-node">ONVIF / RTSP</span>
        <span class="pipe-arrow">→</span>
        <span class="pipe-node accent">
          go2rtc{{ engine.version ? ` v${engine.version}` : '' }}
        </span>
        <span class="pipe-arrow">→</span>
        <span class="pipe-node">WebRTC</span>
        <span class="pipe-arrow">→</span>
        <span class="pipe-node">Dock IoT</span>
      </div>
      <p class="about-copy">
        O Chromium não reproduz RTSP nativamente. O motor go2rtc, executado localmente, negocia o
        fluxo e entrega vídeo de baixa latência por WebRTC. O tráfego de mídia não passa por
        servidores externos.
      </p>
    </section>

    <section class="about-section">
      <h3 class="about-heading">Tecnologias</h3>
      <div class="stack-chips">
        <span v-for="item in stack" :key="item" class="stack-chip">{{ item }}</span>
      </div>
      <p class="about-copy">
        O armazenamento usa SQLite nativo do Node.js, as janelas são independentes e frameless, e o
        empacotamento usa Electron Builder para Windows, macOS e Linux.
      </p>
    </section>

    <section class="about-section">
      <h3 class="about-heading">Atalhos</h3>
      <div class="shortcut-table">
        <div class="shortcut-row">
          <span class="shortcut-label"
            ><Keyboard :size="12" :stroke-width="1.8" /> Mostrar ou ocultar o dock</span
          >
          <span class="kbd">{{ shortcut.accelerator }}</span>
        </div>
        <div class="shortcut-row">
          <span class="shortcut-label">Tela cheia da câmera</span>
          <span class="shortcut-hint">duplo clique no vídeo</span>
        </div>
        <div class="shortcut-row">
          <span class="shortcut-label">Sair da tela cheia</span>
          <span class="kbd">Esc</span>
        </div>
        <div class="shortcut-row">
          <span class="shortcut-label">Abrir configurações</span>
          <span class="shortcut-hint">engrenagem no dock</span>
        </div>
      </div>
      <p v-if="!shortcut.registered" class="inline-note is-warn shortcut-note">
        {{ shortcut.error ?? 'O atalho global não está registrado.' }}
      </p>
    </section>

    <section class="about-section">
      <h3 class="about-heading">Arquivos locais</h3>
      <div class="path-list">
        <div class="path-row">
          <span class="path-icon"><Database :size="13" :stroke-width="1.8" /></span>
          <div class="path-copy">
            <span class="path-label">Dados</span>
            <span class="path-value mono" :title="paths.data">{{ paths.data }}</span>
          </div>
          <button
            type="button"
            class="icon-button"
            title="Abrir pasta de dados"
            aria-label="Abrir pasta de dados"
            @click="openPath('data')"
          >
            <FolderOpen :size="13" :stroke-width="1.9" />
          </button>
        </div>
        <div class="path-row">
          <span class="path-icon"><FolderOpen :size="13" :stroke-width="1.8" /></span>
          <div class="path-copy">
            <span class="path-label">Logs</span>
            <span class="path-value mono" :title="paths.logs">{{ paths.logs }}</span>
          </div>
          <button
            type="button"
            class="icon-button"
            title="Abrir logs"
            aria-label="Abrir logs"
            @click="openPath('logs')"
          >
            <FolderOpen :size="13" :stroke-width="1.9" />
          </button>
        </div>
      </div>
    </section>

    <div class="about-links">
      <button
        type="button"
        class="link-btn"
        @click="openExternal('https://github.com/AlexxIT/go2rtc')"
      >
        go2rtc <ExternalLink :size="11" :stroke-width="1.9" />
      </button>
      <button type="button" class="link-btn" @click="openExternal('https://www.onvif.org/')">
        ONVIF <ExternalLink :size="11" :stroke-width="1.9" />
      </button>
      <button type="button" class="link-btn" @click="openExternal('https://www.electronjs.org/')">
        Electron <ExternalLink :size="11" :stroke-width="1.9" />
      </button>
      <button type="button" class="link-btn" @click="openExternal('https://lucide.dev/')">
        Lucide <ArrowUpRight :size="11" :stroke-width="1.9" />
      </button>
      <span class="about-license mono">Apache-2.0 · 100% local</span>
    </div>
  </div>
</template>

<style scoped>
.about-hero {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding-bottom: 24px;
  border-bottom: 1px solid var(--d-line);
}

.hero-copy {
  min-width: 0;
}

.hero-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
}

.hero-title {
  margin: 0;
  font-size: 25px;
  font-weight: 660;
  letter-spacing: -0.035em;
}

.hero-tagline {
  margin: 4px 0 0;
  max-width: 64ch;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--d-muted);
}

.hero-platform {
  margin: 6px 0 0;
  font-size: 9.5px;
  color: var(--d-faint);
}

.update-note {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: var(--d-muted);
}

.update-note.phase-available,
.update-note.phase-ready {
  color: var(--d-accent-strong);
}

.update-note.phase-error {
  color: var(--d-danger);
}

.update-link {
  min-height: 24px;
  padding: 2px 7px;
  border: 1px solid var(--d-line-strong);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
}

.update-link:hover {
  border-color: var(--d-accent-line);
  background: var(--d-accent-soft);
}

.principles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
  padding: 22px 0;
  border-bottom: 1px solid var(--d-line);
}

.principle {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.principle-icon {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 8px;
  color: var(--d-accent);
  background: var(--d-accent-soft);
  border: 1px solid rgba(53, 214, 194, 0.15);
}

.principle-title {
  display: block;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--d-text-soft);
}

.principle-copy {
  display: block;
  margin-top: 2px;
  font-size: 9.5px;
  line-height: 1.45;
  color: var(--d-faint);
}

.about-section {
  padding: 22px 0;
  border-bottom: 1px solid var(--d-line);
}

.about-heading {
  margin: 0 0 10px;
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: -0.005em;
  color: var(--d-text);
}

.about-copy {
  margin: 10px 0 0;
  max-width: 76ch;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--d-muted);
}

.pipeline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 11px 12px;
  border: 1px solid var(--d-line);
  border-radius: 9px;
  background: rgba(0, 0, 0, 0.16);
}

.pipe-node {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 23px;
  padding: 0 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid var(--d-line);
  font-family: var(--d-mono);
  font-size: 9.5px;
  color: var(--d-text-soft);
  white-space: nowrap;
}

.pipe-node.accent {
  color: var(--d-accent);
  border-color: var(--d-accent-line);
  background: var(--d-accent-soft);
}

.pipe-arrow {
  color: var(--d-faint);
  font-size: 10px;
}

.stack-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.stack-chip {
  font-size: 10px;
  color: var(--d-muted);
  border: 1px solid var(--d-line);
  border-radius: 5px;
  padding: 2px 6px;
  background: rgba(255, 255, 255, 0.02);
}

.shortcut-table {
  border: 1px solid var(--d-line);
  border-radius: 9px;
  overflow: hidden;
}

.shortcut-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 38px;
  padding: 0 11px;
  border-bottom: 1px solid var(--d-line);
}

.shortcut-row:last-child {
  border-bottom: 0;
}

.shortcut-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  color: var(--d-text-soft);
}

.shortcut-hint {
  font-size: 9.5px;
  color: var(--d-faint);
}

.shortcut-note {
  margin-top: 9px;
}

.path-list {
  border: 1px solid var(--d-line);
  border-radius: 9px;
  overflow: hidden;
}

.path-row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 44px;
  padding: 0 8px 0 11px;
  border-bottom: 1px solid var(--d-line);
}

.path-row:last-child {
  border-bottom: 0;
}

.path-icon {
  color: var(--d-faint);
  display: grid;
  place-items: center;
}

.path-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.path-label {
  font-size: 10px;
  color: var(--d-faint);
}

.path-value {
  font-size: 9.5px;
  color: var(--d-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.about-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  padding-top: 18px;
}

.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 24px;
  border: 0;
  background: transparent;
  color: var(--d-muted);
  font-size: 10.5px;
  cursor: pointer;
  padding: 2px 4px;
}

.link-btn:hover {
  color: var(--d-accent);
}

.about-license {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--d-faint);
}

@media (max-width: 1040px) {
  .principles {
    grid-template-columns: 1fr;
    gap: 12px;
  }
}
</style>
