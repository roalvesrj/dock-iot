import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { DevicesRepository } from './devices'
import { SettingsRepository } from './settings'
import { WindowLayoutsRepository } from './windowLayouts'
import { runMigrations } from './migrations'

function createDatabase(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON;')
  runMigrations(db)
  return db
}

describe('banco local', () => {
  it('aplica migrações e persiste dispositivos', () => {
    const db = createDatabase()
    const devices = new DevicesRepository(db)

    const created = devices.create(
      {
        name: 'Entrada',
        category: 'camera',
        sourceType: 'rtsp',
        streamUrl: 'rtsp://10.0.0.10/live',
        username: 'admin',
        host: '10.0.0.10',
        port: 554,
        metadata: { location: 'Portão' }
      },
      'safe:abc',
      false,
      'device-1'
    )

    expect(created.id).toBe('device-1')
    expect(devices.count()).toBe(1)
    expect(devices.get('device-1')?.metadata.location).toBe('Portão')

    devices.update(
      'device-1',
      {
        name: 'Entrada principal',
        category: 'camera',
        sourceType: 'rtsp',
        streamUrl: 'rtsp://10.0.0.10/live2',
        host: '10.0.0.10',
        port: 554,
        metadata: { location: 'Rua' }
      },
      undefined
    )

    const updated = devices.get('device-1')
    expect(updated?.name).toBe('Entrada principal')
    expect(updated?.passwordEnc).toBe('safe:abc')
    expect(updated?.streamUrl).toContain('/live2')
  })

  it('remove dispositivos de demonstração sem afetar os reais', () => {
    const db = createDatabase()
    const devices = new DevicesRepository(db)

    devices.create(
      {
        name: 'Demo',
        category: 'camera',
        sourceType: 'demo',
        metadata: { demoVariant: 'entrada' }
      },
      null,
      true,
      'demo-1'
    )
    devices.create(
      {
        name: 'Real',
        category: 'network',
        sourceType: 'virtual',
        host: '192.168.0.1',
        metadata: {}
      },
      null,
      false,
      'real-1'
    )

    expect(devices.removeDemos()).toBe(1)
    expect(devices.get('demo-1')).toBeNull()
    expect(devices.get('real-1')).not.toBeNull()
  })

  it('mantém layouts de janela por dispositivo', () => {
    const db = createDatabase()
    const devices = new DevicesRepository(db)
    const layouts = new WindowLayoutsRepository(db)

    devices.create(
      { name: 'Sala', category: 'camera', sourceType: 'demo', metadata: {} },
      null,
      true,
      'demo-sala'
    )

    layouts.save('demo-sala', { x: 10, y: 20, width: 540, height: 416, open: true, pinned: true })
    const saved = layouts.get('demo-sala')
    expect(saved?.open).toBe(true)
    expect(saved?.pinned).toBe(true)

    layouts.markClosed('demo-sala')
    expect(layouts.get('demo-sala')?.open).toBe(false)
  })

  it('persiste preferências como JSON', () => {
    const db = createDatabase()
    const settings = new SettingsRepository(db)

    settings.setJson('app.settings', { theme: 'graphite' })
    expect(settings.getJson<{ theme: string }>('app.settings')?.theme).toBe('graphite')
    settings.delete('app.settings')
    expect(settings.get('app.settings')).toBeNull()
  })
})
