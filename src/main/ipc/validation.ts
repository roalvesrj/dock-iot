import { z } from 'zod'
import { DEVICE_CATEGORIES, ROKU_KEYS, SOURCE_TYPES } from '@shared/types'

const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Identificador inválido')
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional()

export const deviceInputSchema = z.object({
  name: z.string().trim().min(1, 'Informe um nome').max(80),
  category: z.enum(DEVICE_CATEGORIES),
  sourceType: z.enum(SOURCE_TYPES),
  streamUrl: nullableText(2048),
  snapshotUrl: nullableText(2048),
  host: nullableText(255),
  port: z.number().int().min(1).max(65535).nullable().optional(),
  username: nullableText(128),
  password: z.string().max(4096).nullable().optional(),
  clearPassword: z.boolean().optional(),
  onvifXaddr: nullableText(512),
  profileToken: nullableText(128),
  metadata: z.record(z.string(), z.unknown()).optional()
})

export const deviceUpdateSchema = deviceInputSchema.extend({
  id: idSchema
})

export const deviceIdSchema = z.object({
  id: idSchema
})

export const deviceCommandSchema = z.object({
  id: idSchema,
  command: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('set-power'),
      value: z.boolean()
    }),
    z.object({
      type: z.literal('set-dp'),
      dp: z.number().int().min(1).max(999),
      code: z.string().max(64).optional(),
      value: z.union([z.boolean(), z.number(), z.string().max(64)])
    }),
    z.object({
      type: z.literal('roku-key'),
      key: z.enum(ROKU_KEYS)
    }),
    z.object({
      type: z.literal('roku-launch'),
      appId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/)
    })
  ])
})

export const settingsPatchSchema = z.object({
  launchAtLogin: z.boolean().optional(),
  restoreOpenWindows: z.boolean().optional(),
  alwaysOnTop: z.boolean().optional(),
  showCategoryLabels: z.boolean().optional(),
  theme: z.enum(['midnight', 'graphite']).optional(),
  dockOpacity: z.number().min(0.75).max(1).optional(),
  cameraWindowSize: z.enum(['large', 'small']).optional(),
  globalShortcut: z.string().trim().min(3).max(48).optional(),
  monitorIntervalSec: z.number().int().min(5).max(120).optional(),
  categoryAlerts: z
    .object({
      camera: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) }),
      sensor: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) }),
      lighting: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) }),
      climate: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) }),
      network: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) }),
      media: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) }),
      integration: z.object({ notify: z.boolean(), sound: z.enum(['off', 'soft', 'alert']) })
    })
    .optional(),
  eventSoundVolume: z.number().min(0).max(1).optional()
})

export const categorySchema = z.object({
  category: z.enum(DEVICE_CATEGORIES)
})

export const windowBoundsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(200),
  height: z.number().int().min(150)
})

export const dockSizeSchema = z.object({
  width: z.number().int().min(280).max(1400),
  height: z.number().int().min(48).max(140)
})

export const onvifProfilesSchema = z.object({
  xaddr: z.string().trim().min(4).max(512),
  credentials: z.object({
    username: z.string().max(128).optional(),
    password: z.string().max(256).optional()
  }),
  profileToken: z.string().max(128).optional()
})

export const streamIdentitySchema = z.object({
  deviceId: idSchema,
  sdp: z.string().min(20).max(200_000)
})

export const testInputSchema = z.object({
  host: z.string().trim().max(255).nullable().optional(),
  port: z.number().int().min(1).max(65535).nullable().optional(),
  streamUrl: z.string().trim().max(2048).nullable().optional()
})

const httpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), 'Use http:// ou https://')

export const apiRequestSchema = z
  .object({
    deviceId: idSchema.optional(),
    url: httpUrlSchema.optional(),
    authType: z.enum(['none', 'bearer', 'basic', 'header']).optional(),
    authHeader: z.string().trim().max(80).nullable().optional(),
    username: z.string().max(128).nullable().optional(),
    password: z.string().max(4096).nullable().optional()
  })
  .refine((value) => Boolean(value.deviceId || value.url), 'Informe o endereço da API')

export const rokuProbeSchema = z.object({
  host: z.string().trim().min(1).max(255),
  port: z.number().int().min(1).max(65535).nullable().optional()
})

export const videoMotionSchema = z.object({
  deviceId: idSchema,
  active: z.boolean()
})

export const saveSnapshotSchema = z.object({
  dataUrl: z
    .string()
    .max(30_000_000)
    .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/),
  suggestedName: z.string().trim().min(1).max(120)
})

export const externalUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol
      return protocol === 'http:' || protocol === 'https:'
    } catch {
      return false
    }
  }, 'Somente links http(s) são permitidos')
