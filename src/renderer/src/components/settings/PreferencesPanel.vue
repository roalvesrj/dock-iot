<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { BellRing, FileText, FolderOpen, RotateCcw, Sparkles, Trash2 } from '@lucide/vue'
import type {
  AppSettings,
  CameraWindowSize,
  CategoryAlertSettings,
  DeviceCategory,
  ShortcutState,
  VideoEngineStatus
} from '@shared/types'
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  EVENT_SOUND,
  MONITOR_INTERVALS,
  SHORTCUT_PRESETS,
  THEME_NAME
} from '@shared/constants'
import { useToast } from '../../composables/useToast'
import { CATEGORY_ICONS } from '../../utils/device'
import { playEventSound, primeAudio } from '../../utils/sound'
import SettingRow from './SettingRow.vue'
import EngineCard from './EngineCard.vue'
import ToggleSwitch from '../ToggleSwitch.vue'

const props = defineProps<{
  settings: AppSettings
  engine: VideoEngineStatus
  shortcut: ShortcutState
  demoCount: number
  totalDevices: number
}>()

const { push } = useToast()
const latestSettings = shallowRef(props.settings)
const opacity = ref(Math.round(props.settings.dockOpacity * 100))
const eventVolume = ref(Math.round(props.settings.eventSoundVolume * 100))
const testingEvent = shallowRef(false)
const busy = shallowRef<'remove-demos' | 'restore-demos' | null>(null)

const eventSoundItems = [
  { title: 'Desligado', value: EVENT_SOUND.OFF },
  { title: 'Suave', value: EVENT_SOUND.SOFT },
  { title: 'Alerta', value: EVENT_SOUND.ALERT }
] as const

const categoryAlertItems = computed(() =>
  CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category],
    icon: CATEGORY_ICONS[category]
  }))
)

const soundPreview = computed(() => {
  const cameraSound = latestSettings.value.categoryAlerts.camera.sound
  if (cameraSound !== EVENT_SOUND.OFF) return cameraSound
  return (
    CATEGORY_ORDER.map((category) => latestSettings.value.categoryAlerts[category].sound).find(
      (sound) => sound !== EVENT_SOUND.OFF
    ) ?? EVENT_SOUND.OFF
  )
})

const shortcutItems = computed(() => {
  const presets: string[] = [...SHORTCUT_PRESETS]
  if (!presets.includes(props.settings.globalShortcut)) {
    presets.unshift(props.settings.globalShortcut)
  }
  return presets.map((preset) => ({
    title: preset
      .replace('Alt', 'Alt')
      .replace('Shift', 'Shift')
      .replace('Ctrl', 'Ctrl')
      .replace(/\+/g, ' + '),
    value: preset
  }))
})

const intervalItems = MONITOR_INTERVALS.map((seconds) => ({
  title: `${seconds} segundos`,
  value: seconds
}))

watch(
  () => props.settings,
  (value) => {
    latestSettings.value = value
  },
  { immediate: true }
)

watch(
  () => props.settings.dockOpacity,
  (value) => {
    opacity.value = Math.round(value * 100)
  }
)

watch(
  () => props.settings.eventSoundVolume,
  (value) => {
    eventVolume.value = Math.round(value * 100)
  }
)

async function update(patch: Partial<AppSettings>): Promise<void> {
  latestSettings.value = { ...latestSettings.value, ...patch }
  try {
    latestSettings.value = await window.dockiot.settings.update(patch)
  } catch (error) {
    latestSettings.value = props.settings
    push(error instanceof Error ? error.message : 'Não foi possível salvar a preferência', 'error')
  }
}

function setBoolean(
  key: 'launchAtLogin' | 'restoreOpenWindows' | 'alwaysOnTop' | 'showCategoryLabels',
  value: unknown
): void {
  void update({ [key]: Boolean(value) } as Partial<AppSettings>)
}

function commitOpacity(): void {
  void update({ dockOpacity: opacity.value / 100 })
}

function setCameraWindowSize(value: CameraWindowSize): void {
  void update({ cameraWindowSize: value })
}

function setCategoryNotify(category: DeviceCategory, value: unknown): void {
  const current = latestSettings.value.categoryAlerts
  const next = {
    ...current,
    [category]: { ...current[category], notify: Boolean(value) }
  }
  void update({ categoryAlerts: next })
}

function setCategorySound(category: DeviceCategory, value: unknown): void {
  const sound = (value ?? EVENT_SOUND.OFF) as CategoryAlertSettings['sound']
  const current = latestSettings.value.categoryAlerts
  const next = {
    ...current,
    [category]: { ...current[category], sound }
  }
  void update({ categoryAlerts: next })
  if (sound === EVENT_SOUND.OFF) return
  primeAudio()
  playEventSound(sound, eventVolume.value / 100, { force: true })
}

function commitEventVolume(): void {
  const volume = eventVolume.value / 100
  void update({ eventSoundVolume: volume })
  if (soundPreview.value === 'off') return
  primeAudio()
  playEventSound(soundPreview.value, volume, { force: true })
}

async function testEvent(): Promise<void> {
  if (testingEvent.value) return
  testingEvent.value = true
  primeAudio()

  try {
    const triggered = await window.dockiot.events.test()
    push(
      triggered
        ? 'Alerta disparado nas câmeras abertas'
        : 'Adicione uma câmera para testar o alerta',
      triggered ? 'success' : 'error'
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível testar o alerta', 'error')
  } finally {
    testingEvent.value = false
  }
}

async function openFolder(kind: 'data' | 'logs'): Promise<void> {
  try {
    await window.dockiot.app.openPath(kind)
  } catch (error) {
    push(error instanceof Error ? error.message : 'Não foi possível abrir a pasta', 'error')
  }
}

async function removeDemos(): Promise<void> {
  if (busy.value) return
  busy.value = 'remove-demos'
  try {
    const removed = await window.dockiot.devices.removeDemos()
    push(
      `${removed} ${removed === 1 ? 'dispositivo removido' : 'dispositivos removidos'}`,
      'success'
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao remover', 'error')
  } finally {
    busy.value = null
  }
}

async function restoreDemos(): Promise<void> {
  if (busy.value) return
  busy.value = 'restore-demos'
  try {
    const inserted = await window.dockiot.devices.restoreDemos()
    push(
      inserted > 0
        ? `${inserted} ${inserted === 1 ? 'dispositivo restaurado' : 'dispositivos restaurados'}`
        : 'Os dispositivos de demonstração já estão presentes',
      'success'
    )
  } catch (error) {
    push(error instanceof Error ? error.message : 'Falha ao restaurar', 'error')
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div>
    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Inicialização</h2>
          <p class="section-copy">Como o Dock IoT se comporta quando você entra no sistema.</p>
        </div>
      </div>

      <SettingRow
        label="Iniciar com o sistema"
        description="Abre o dock junto com o sistema operacional. No Linux, cria um arquivo em ~/.config/autostart."
      >
        <ToggleSwitch
          :model-value="settings.launchAtLogin"
          label="Iniciar com o sistema"
          @update:model-value="setBoolean('launchAtLogin', $event)"
        />
      </SettingRow>

      <SettingRow
        label="Reabrir dispositivos ao iniciar"
        description="Restaura as janelas que estavam abertas, com posição e tamanho salvos."
      >
        <ToggleSwitch
          :model-value="settings.restoreOpenWindows"
          label="Reabrir dispositivos ao iniciar"
          @update:model-value="setBoolean('restoreOpenWindows', $event)"
        />
      </SettingRow>
    </section>

    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Dock</h2>
          <p class="section-copy">Ajuste a presença do dock no desktop.</p>
        </div>
      </div>

      <SettingRow
        label="Sempre visível"
        description="Mantém o dock acima das outras janelas, inclusive em tela cheia no macOS."
      >
        <ToggleSwitch
          :model-value="settings.alwaysOnTop"
          label="Sempre visível"
          @update:model-value="setBoolean('alwaysOnTop', $event)"
        />
      </SettingRow>

      <SettingRow
        label="Rótulos das categorias"
        description="Mostra o nome abaixo de cada ícone. Desligue para um dock mais compacto."
      >
        <ToggleSwitch
          :model-value="settings.showCategoryLabels"
          label="Rótulos das categorias"
          @update:model-value="setBoolean('showCategoryLabels', $event)"
        />
      </SettingRow>

      <SettingRow
        label="Tamanho das janelas de câmera"
        description="Aplicado ao abrir uma câmera e ao clicar em Câmeras. No tamanho pequeno o vídeo usa ajuste completo para não cortar."
        stacked
      >
        <div class="size-toggle">
          <button
            type="button"
            class="size-option"
            :class="{ active: settings.cameraWindowSize === 'large' }"
            :aria-pressed="settings.cameraWindowSize === 'large'"
            @click="setCameraWindowSize('large')"
          >
            <span class="size-preview size-large" aria-hidden="true"><i /></span>
            <span class="size-copy">
              <span class="size-title">Grande</span>
              <span class="size-meta mono">540 × 416</span>
            </span>
          </button>
          <button
            type="button"
            class="size-option"
            :class="{ active: settings.cameraWindowSize === 'small' }"
            :aria-pressed="settings.cameraWindowSize === 'small'"
            @click="setCameraWindowSize('small')"
          >
            <span class="size-preview size-small" aria-hidden="true"><i /></span>
            <span class="size-copy">
              <span class="size-title">Pequeno</span>
              <span class="size-meta mono">360 × 280</span>
            </span>
          </button>
        </div>
      </SettingRow>

      <SettingRow
        label="Opacidade do dock"
        description="Deixa o dock mais discreto sobre o wallpaper."
        stacked
      >
        <div class="slider-row">
          <VSlider
            v-model="opacity"
            aria-label="Opacidade do dock"
            :min="75"
            :max="100"
            :step="1"
            hide-details
            @end="commitOpacity"
          />
          <span class="slider-value mono">{{ opacity }}%</span>
        </div>
      </SettingRow>

      <SettingRow
        label="Atalho global"
        description="Mostra ou oculta o dock de qualquer aplicativo."
      >
        <VSelect
          :model-value="settings.globalShortcut"
          :items="shortcutItems"
          aria-label="Atalho global"
          density="compact"
          hide-details
          class="shortcut-select"
          @update:model-value="update({ globalShortcut: $event })"
        />
      </SettingRow>

      <div v-if="!shortcut.registered" class="inline-note is-warn shortcut-warning">
        {{
          shortcut.error ??
          'O atalho não foi registrado. Outro aplicativo pode estar usando a combinação.'
        }}
      </div>

      <SettingRow label="Tema" description="A identidade visual do dock e das janelas." stacked>
        <div class="theme-grid">
          <button
            type="button"
            class="theme-card"
            :class="{ active: settings.theme === THEME_NAME.MIDNIGHT }"
            :aria-pressed="settings.theme === THEME_NAME.MIDNIGHT"
            @click="update({ theme: THEME_NAME.MIDNIGHT })"
          >
            <span class="theme-preview theme-midnight">
              <span class="preview-dock"><i /><i /><i /></span>
            </span>
            <span class="theme-copy">
              <span class="theme-name">Midnight</span>
              <span class="theme-desc">Grafite frio com sinal turquesa</span>
            </span>
          </button>
          <button
            type="button"
            class="theme-card"
            :class="{ active: settings.theme === THEME_NAME.GRAPHITE }"
            :aria-pressed="settings.theme === THEME_NAME.GRAPHITE"
            @click="update({ theme: THEME_NAME.GRAPHITE })"
          >
            <span class="theme-preview theme-graphite">
              <span class="preview-dock"><i /><i /><i /></span>
            </span>
            <span class="theme-copy">
              <span class="theme-name">Graphite</span>
              <span class="theme-desc">Neutro quente com sinal azul aço</span>
            </span>
          </button>
        </div>
      </SettingRow>
    </section>

    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Monitoramento</h2>
          <p class="section-copy">
            Frequência com que o Dock IoT verifica a disponibilidade dos dispositivos.
          </p>
        </div>
      </div>

      <SettingRow
        label="Intervalo de verificação"
        description="Uma conexão TCP local, sem enviar dados para fora."
      >
        <VSelect
          :model-value="settings.monitorIntervalSec"
          :items="intervalItems"
          aria-label="Intervalo de verificação"
          density="compact"
          hide-details
          class="interval-select"
          @update:model-value="update({ monitorIntervalSec: $event })"
        />
      </SettingRow>
    </section>

    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Eventos</h2>
          <p class="section-copy">
            Cada categoria pode mostrar uma notificação do sistema e tocar um som no dock. A borda e
            a pílula na janela da câmera continuam como alerta visual.
          </p>
        </div>
      </div>

      <SettingRow
        label="Alertas por categoria"
        description="Notificação = toast do sistema. O som toca apenas no dock deste computador."
        stacked
      >
        <div class="category-alerts-panel">
          <div class="category-alerts">
            <div class="category-alert-head">
              <span>Categoria</span>
              <span>Notificação</span>
              <span>Som</span>
            </div>
            <div v-for="item in categoryAlertItems" :key="item.category" class="category-alert-row">
              <span class="category-alert-name">
                <component :is="item.icon" :size="14" :stroke-width="1.8" />
                {{ item.label }}
              </span>
              <div class="category-alert-toggle">
                <ToggleSwitch
                  :model-value="settings.categoryAlerts[item.category].notify"
                  :label="`Notificação de ${item.label}`"
                  @update:model-value="setCategoryNotify(item.category, $event)"
                />
              </div>
              <VSelect
                :model-value="settings.categoryAlerts[item.category].sound"
                :items="eventSoundItems"
                :aria-label="`Som de ${item.label}`"
                density="compact"
                hide-details
                class="category-sound-select"
                @update:model-value="setCategorySound(item.category, $event)"
              />
            </div>
          </div>

          <div class="event-test-row">
            <span class="event-test-hint">Dispara o alerta nas câmeras abertas.</span>
            <button type="button" class="btn sm" :disabled="testingEvent" @click="testEvent">
              <BellRing :size="12" :stroke-width="1.9" />
              {{ testingEvent ? 'Disparando…' : 'Testar alerta' }}
            </button>
          </div>
        </div>
      </SettingRow>

      <SettingRow
        label="Volume do alerta"
        description="Aplicado a todos os sons de categoria."
        stacked
      >
        <div class="slider-row">
          <VSlider
            v-model="eventVolume"
            aria-label="Volume do alerta"
            :min="0"
            :max="100"
            :step="5"
            :disabled="soundPreview === EVENT_SOUND.OFF"
            hide-details
            @end="commitEventVolume"
          />
          <span class="slider-value mono">{{ eventVolume }}%</span>
        </div>
      </SettingRow>
    </section>

    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Motor de vídeo</h2>
          <p class="section-copy">
            RTSP não é reproduzido nativamente pelo Chromium. O go2rtc converte o stream em WebRTC
            dentro deste computador.
          </p>
        </div>
      </div>
      <EngineCard :engine="engine" />
    </section>

    <section class="section">
      <div class="section-heading">
        <div>
          <h2 class="section-title">Dados</h2>
          <p class="section-copy">Arquivos locais, logs e dispositivos de demonstração.</p>
        </div>
      </div>

      <SettingRow
        label="Pasta de dados"
        description="Banco SQLite, layouts de janelas e configuração do motor."
      >
        <button type="button" class="btn sm" @click="openFolder('data')">
          <FolderOpen :size="12" :stroke-width="1.9" />
          Abrir
        </button>
      </SettingRow>

      <SettingRow
        label="Logs do motor"
        description="Útil para investigar falhas de conexão com câmeras."
      >
        <button type="button" class="btn sm" @click="openFolder('logs')">
          <FileText :size="12" :stroke-width="1.9" />
          Abrir
        </button>
      </SettingRow>

      <SettingRow
        label="Dispositivos de demonstração"
        :description="`${demoCount} de ${totalDevices} dispositivos são simulados. Remover não afeta hardware real.`"
      >
        <div class="demo-actions">
          <button
            type="button"
            class="btn sm"
            :disabled="Boolean(busy) || demoCount === 0"
            @click="removeDemos"
          >
            <Trash2 :size="12" :stroke-width="1.9" />
            Remover
          </button>
          <button type="button" class="btn sm" :disabled="Boolean(busy)" @click="restoreDemos">
            <RotateCcw v-if="demoCount > 0" :size="12" :stroke-width="1.9" />
            <Sparkles v-else :size="12" :stroke-width="1.9" />
            Restaurar
          </button>
        </div>
      </SettingRow>
    </section>
  </div>
</template>

<style scoped>
.slider-row {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
}

.slider-row :deep(.v-slider) {
  flex: 1;
}

.slider-value {
  width: 38px;
  text-align: right;
  font-size: 10px;
  color: var(--d-muted);
}

.shortcut-select,
.interval-select {
  width: 190px;
}

.size-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  width: 100%;
}

.size-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--d-line);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.014);
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms ease,
    background-color 150ms ease;
}

.size-option:hover {
  border-color: var(--d-line-strong);
  background: rgba(255, 255, 255, 0.03);
}

.size-option.active {
  border-color: var(--d-accent-line);
  background: var(--d-accent-soft);
}

.size-preview {
  display: grid;
  place-items: center;
  flex: none;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
}

.size-large {
  width: 50px;
  height: 38px;
}

.size-small {
  width: 36px;
  height: 28px;
}

.size-preview i {
  display: block;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.16);
}

.size-large i {
  width: 38px;
  height: 27px;
}

.size-small i {
  width: 24px;
  height: 18px;
}

.size-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.size-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--d-text);
}

.size-meta {
  font-size: 9.5px;
  color: var(--d-faint);
}

.category-alerts-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
}

.category-alerts {
  width: 100%;
  border: 1px solid var(--d-line);
  border-radius: 10px;
  overflow: hidden;
}

.category-alert-head,
.category-alert-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 80px 118px;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
}

.category-alert-head {
  border-bottom: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.02);
  font-size: 10px;
  color: var(--d-faint);
}

.category-alert-head span:nth-child(2),
.category-alert-head span:nth-child(3) {
  text-align: center;
}

.category-alert-row + .category-alert-row {
  border-top: 1px solid var(--d-line);
}

.category-alert-name {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 10.5px;
  color: var(--d-text-soft);
}

.category-alert-name svg {
  flex: none;
  color: var(--d-muted);
}

.category-alert-toggle {
  justify-self: center;
}

.category-sound-select {
  width: 100%;
}

.category-sound-select :deep(.v-field) {
  min-height: 30px;
}

.category-sound-select :deep(.v-field__input) {
  font-size: 10.5px;
  min-height: 30px;
  padding-top: 0;
  padding-bottom: 0;
}

.event-test-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  margin-top: 10px;
}

.event-test-hint {
  font-size: 9.5px;
  color: var(--d-faint);
}

.shortcut-select :deep(.v-field),
.interval-select :deep(.v-field) {
  min-height: 34px;
}

.shortcut-warning {
  margin-top: 8px;
  font-size: 9.5px;
}

.theme-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  width: 100%;
}

.theme-card {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px;
  border-radius: 10px;
  border: 1px solid var(--d-line);
  background: rgba(255, 255, 255, 0.014);
  cursor: pointer;
  text-align: left;
  transition:
    border-color 150ms ease,
    background-color 150ms ease;
}

.theme-card:hover {
  border-color: var(--d-line-strong);
  background: rgba(255, 255, 255, 0.03);
}

.theme-card.active {
  border-color: var(--d-accent-line);
  background: var(--d-accent-soft);
}

.theme-preview {
  width: 72px;
  height: 44px;
  border-radius: 7px;
  flex: none;
  position: relative;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.theme-midnight {
  background:
    radial-gradient(90% 80% at 20% 0%, rgba(94, 234, 212, 0.16), transparent 60%),
    linear-gradient(160deg, #101b26, #070b10);
}

.theme-graphite {
  background:
    radial-gradient(90% 80% at 20% 0%, rgba(143, 186, 255, 0.16), transparent 60%),
    linear-gradient(160deg, #1c1f24, #0b0c0e);
}

.preview-dock {
  position: absolute;
  left: 50%;
  top: 9px;
  transform: translateX(-50%);
  width: 44px;
  height: 15px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.14);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
}

.theme-midnight .preview-dock i {
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: #35d6c2;
  opacity: 0.7;
}

.theme-graphite .preview-dock i {
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: #8fbaff;
  opacity: 0.72;
}

.theme-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.theme-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--d-text);
}

.theme-desc {
  font-size: 9.5px;
  color: var(--d-faint);
}

.demo-actions {
  display: flex;
  gap: 6px;
}
</style>
