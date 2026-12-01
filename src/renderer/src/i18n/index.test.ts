import { describe, expect, it } from 'vitest'
import { bootMessages, deviceMessages, dockMessages, normalizeLocale } from './index'

describe('localização da dock', () => {
  it('normaliza o locale do SO para en ou pt-BR', () => {
    expect(normalizeLocale('pt-BR')).toBe('pt-BR')
    expect(normalizeLocale('pt')).toBe('pt-BR')
    expect(normalizeLocale('pt-PT')).toBe('pt-BR')
    expect(normalizeLocale('en-US')).toBe('en')
    expect(normalizeLocale('fr-FR')).toBe('en')
    expect(normalizeLocale(undefined)).toBe('en')
    expect(normalizeLocale('')).toBe('en')
  })

  it('traduz presença e categorias', () => {
    expect(dockMessages('en').presence.online).toBe('Devices online')
    expect(dockMessages('pt-BR').presence.online).toBe('Dispositivos online')
    expect(dockMessages('en').categories.lighting.plural).toBe('Lighting')
    expect(dockMessages('pt-BR').categories.lighting.plural).toBe('Iluminação')
  })

  it('concorda singular/plural e monta rótulos acessíveis', () => {
    const en = dockMessages('en')
    expect(en.deviceCount(1)).toBe('device')
    expect(en.deviceCount(3)).toBe('devices')
    expect(en.categoryAria('camera', 1)).toBe('Open Cameras (1 device)')
    expect(en.categoryTitle('camera', 2, true, false)).toContain('open windows')

    const pt = dockMessages('pt-BR')
    expect(pt.deviceCount(1)).toBe('dispositivo')
    expect(pt.categoryAria('camera', 1)).toBe('Abrir Câmeras (1 dispositivo)')
    expect(pt.closeWindowsAria(2)).toBe('Fechar 2 janelas abertas')
  })

  it('traduz as mensagens de boot', () => {
    expect(bootMessages('en').loading).toBe('Preparing Dock IoT')
    expect(bootMessages('pt-BR').loading).toBe('Preparando o Dock IoT')
  })

  it('traduz o status da janela de dispositivo', () => {
    expect(deviceMessages('en').live).toBe('Live')
    expect(deviceMessages('pt-BR').live).toBe('Ao vivo')
  })
})
