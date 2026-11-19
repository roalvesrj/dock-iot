import type { DeviceInput, DeviceMetadata, DeviceTelemetry } from '@shared/types'

export interface DemoDefinition {
  id: string
  input: DeviceInput
}

const baseMetadata = {
  capabilities: [] as string[]
}

export const DEMO_DEVICES: DemoDefinition[] = [
  {
    id: 'demo-camera-entrada',
    input: {
      name: 'Entrada',
      category: 'camera',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'entrada',
        location: 'Portão principal',
        resolution: '1080p',
        capabilities: ['video', 'snapshot']
      }
    }
  },
  {
    id: 'demo-camera-jardim',
    input: {
      name: 'Jardim',
      category: 'camera',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'jardim',
        location: 'Área externa',
        resolution: '1080p',
        capabilities: ['video', 'snapshot']
      }
    }
  },
  {
    id: 'demo-camera-sala',
    input: {
      name: 'Sala',
      category: 'camera',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'sala',
        location: 'Interior',
        resolution: '1080p',
        capabilities: ['video', 'snapshot']
      }
    }
  },
  {
    id: 'demo-sensor-porta',
    input: {
      name: 'Porta de entrada',
      category: 'sensor',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'sensor',
        location: 'Hall',
        capabilities: ['contact', 'battery']
      }
    }
  },
  {
    id: 'demo-luz-varanda',
    input: {
      name: 'Luz da varanda',
      category: 'lighting',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'light',
        location: 'Varanda',
        power: true,
        capabilities: ['power', 'brightness']
      }
    }
  },
  {
    id: 'demo-clima-sala',
    input: {
      name: 'Clima interno',
      category: 'climate',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'climate',
        location: 'Sala',
        capabilities: ['temperature', 'humidity', 'co2']
      }
    }
  },
  {
    id: 'demo-rede-roteador',
    input: {
      name: 'Roteador principal',
      category: 'network',
      sourceType: 'demo',
      metadata: {
        ...baseMetadata,
        demoVariant: 'network',
        location: 'Rack',
        capabilities: ['clients', 'throughput']
      }
    }
  }
]

function jitter(base: number, spread: number, decimals = 0): number {
  const value = base + (Math.random() - 0.5) * spread
  return Number(value.toFixed(decimals))
}

function now(): string {
  return new Date().toISOString()
}

export function buildDemoTelemetry(metadata: DeviceMetadata): DeviceTelemetry {
  const variant = metadata.demoVariant

  switch (variant) {
    case 'sensor':
      return {
        values: {
          contact: 'Fechada',
          battery: jitter(92, 2),
          temperature: jitter(22.8, 0.8, 1)
        },
        updatedAt: now()
      }
    case 'light':
      return {
        values: {
          power: metadata.power !== false,
          brightness: jitter(64, 6),
          watts: metadata.power === false ? 0 : jitter(8.4, 0.6, 1)
        },
        updatedAt: now()
      }
    case 'climate':
      return {
        values: {
          temperature: jitter(23.6, 0.5, 1),
          humidity: jitter(48, 3),
          co2: jitter(612, 40)
        },
        updatedAt: now()
      }
    case 'network':
      return {
        values: {
          clients: jitter(14, 2),
          downloadMbps: jitter(320, 24),
          uploadMbps: jitter(48, 6),
          uptimeHours: 284
        },
        updatedAt: now()
      }
    case 'entrada':
    case 'jardim':
    case 'sala':
      return {
        values: {
          bitrateMbps: jitter(2.4, 0.4, 1),
          fps: 25,
          codec: 'H.264'
        },
        updatedAt: now()
      }
    default:
      return { values: {}, updatedAt: now() }
  }
}
