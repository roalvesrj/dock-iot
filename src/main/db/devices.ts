import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DeviceCategory, DeviceInput, DeviceMetadata, SourceType } from '@shared/types'

export interface StoredDevice {
  id: string
  name: string
  category: DeviceCategory
  sourceType: SourceType
  streamUrl: string | null
  snapshotUrl: string | null
  host: string | null
  port: number | null
  username: string | null
  passwordEnc: string | null
  onvifXaddr: string | null
  profileToken: string | null
  position: number
  isDemo: boolean
  metadata: DeviceMetadata
  createdAt: string
  updatedAt: string
}

interface DeviceRow {
  id: string
  name: string
  category: string
  source_type: string
  stream_url: string | null
  snapshot_url: string | null
  host: string | null
  port: number | null
  username: string | null
  password_enc: string | null
  onvif_xaddr: string | null
  profile_token: string | null
  position: number
  is_demo: number
  metadata: string
  created_at: string
  updated_at: string
}

function mapRow(row: DeviceRow): StoredDevice {
  let metadata: DeviceMetadata
  try {
    metadata = JSON.parse(row.metadata) as DeviceMetadata
  } catch {
    metadata = {}
  }

  return {
    id: row.id,
    name: row.name,
    category: row.category as DeviceCategory,
    sourceType: row.source_type as SourceType,
    streamUrl: row.stream_url,
    snapshotUrl: row.snapshot_url,
    host: row.host,
    port: row.port,
    username: row.username,
    passwordEnc: row.password_enc,
    onvifXaddr: row.onvif_xaddr,
    profileToken: row.profile_token,
    position: row.position,
    isDemo: row.is_demo === 1,
    metadata,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class DevicesRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(): StoredDevice[] {
    const rows = this.db
      .prepare('SELECT * FROM devices ORDER BY position ASC, created_at ASC')
      .all() as unknown as DeviceRow[]
    return rows.map(mapRow)
  }

  get(id: string): StoredDevice | null {
    const row = this.db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as
      DeviceRow | undefined
    return row ? mapRow(row) : null
  }

  create(
    input: DeviceInput,
    passwordEnc: string | null,
    isDemo = false,
    id: string = randomUUID()
  ): StoredDevice {
    const now = new Date().toISOString()
    const maxRow = this.db
      .prepare('SELECT COALESCE(MAX(position), 0) AS max FROM devices')
      .get() as {
      max: number
    }

    this.db
      .prepare(
        `INSERT INTO devices (
          id, name, category, source_type, stream_url, snapshot_url, host, port,
          username, password_enc, onvif_xaddr, profile_token, position, is_demo,
          metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name,
        input.category,
        input.sourceType,
        input.streamUrl ?? null,
        input.snapshotUrl ?? null,
        input.host ?? null,
        input.port ?? null,
        input.username ?? null,
        passwordEnc,
        input.onvifXaddr ?? null,
        input.profileToken ?? null,
        maxRow.max + 1,
        isDemo ? 1 : 0,
        JSON.stringify(input.metadata ?? {}),
        now,
        now
      )

    return this.get(id) as StoredDevice
  }

  update(
    id: string,
    input: DeviceInput,
    passwordEnc: string | null | undefined
  ): StoredDevice | null {
    const current = this.get(id)
    if (!current) return null

    const now = new Date().toISOString()
    this.db
      .prepare(
        `UPDATE devices SET
          name = ?, category = ?, source_type = ?, stream_url = ?, snapshot_url = ?,
          host = ?, port = ?, username = ?, password_enc = ?, onvif_xaddr = ?,
          profile_token = ?, metadata = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(
        input.name,
        input.category,
        input.sourceType,
        input.streamUrl ?? null,
        input.snapshotUrl ?? null,
        input.host ?? null,
        input.port ?? null,
        input.username ?? null,
        passwordEnc === undefined ? current.passwordEnc : passwordEnc,
        input.onvifXaddr ?? null,
        input.profileToken ?? null,
        JSON.stringify(input.metadata ?? current.metadata),
        now,
        id
      )

    return this.get(id)
  }

  updateDemoMetadata(id: string, metadata: DeviceMetadata): void {
    this.db
      .prepare('UPDATE devices SET metadata = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(metadata), new Date().toISOString(), id)
  }

  remove(id: string): boolean {
    const result = this.db.prepare('DELETE FROM devices WHERE id = ?').run(id)
    return result.changes > 0
  }

  removeDemos(): number {
    const result = this.db.prepare('DELETE FROM devices WHERE is_demo = 1').run()
    return Number(result.changes)
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM devices').get() as { count: number }
    return row.count
  }

  countDemos(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM devices WHERE is_demo = 1')
      .get() as {
      count: number
    }
    return row.count
  }

  updateHost(id: string, host: string | null, port: number | null): void {
    this.db
      .prepare('UPDATE devices SET host = ?, port = ?, updated_at = ? WHERE id = ?')
      .run(host, port, new Date().toISOString(), id)
  }
}
