import type { DatabaseSync } from 'node:sqlite'
import type { WindowLayout, WindowLayoutUpdate } from '@shared/types'

interface LayoutRow {
  device_id: string
  x: number | null
  y: number | null
  width: number | null
  height: number | null
  pinned: number
  is_open: number
  updated_at: string
}

function mapRow(row: LayoutRow): WindowLayout {
  return {
    deviceId: row.device_id,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    pinned: row.pinned === 1,
    open: row.is_open === 1,
    updatedAt: row.updated_at
  }
}

export class WindowLayoutsRepository {
  constructor(private readonly db: DatabaseSync) {}

  get(deviceId: string): WindowLayout | null {
    const row = this.db
      .prepare('SELECT * FROM window_layouts WHERE device_id = ?')
      .get(deviceId) as LayoutRow | undefined
    return row ? mapRow(row) : null
  }

  listOpen(): WindowLayout[] {
    const rows = this.db
      .prepare('SELECT * FROM window_layouts WHERE is_open = 1')
      .all() as unknown as LayoutRow[]
    return rows.map(mapRow)
  }

  save(deviceId: string, patch: WindowLayoutUpdate): WindowLayout {
    const current = this.get(deviceId)
    const now = new Date().toISOString()

    const next = {
      x: patch.x === undefined ? (current?.x ?? null) : patch.x,
      y: patch.y === undefined ? (current?.y ?? null) : patch.y,
      width: patch.width === undefined ? (current?.width ?? null) : patch.width,
      height: patch.height === undefined ? (current?.height ?? null) : patch.height,
      pinned: patch.pinned === undefined ? (current?.pinned ?? false) : patch.pinned,
      open: patch.open === undefined ? (current?.open ?? false) : patch.open
    }

    this.db
      .prepare(
        `INSERT INTO window_layouts (device_id, x, y, width, height, pinned, is_open, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(device_id) DO UPDATE SET
           x = excluded.x, y = excluded.y, width = excluded.width, height = excluded.height,
           pinned = excluded.pinned, is_open = excluded.is_open, updated_at = excluded.updated_at`
      )
      .run(
        deviceId,
        next.x,
        next.y,
        next.width,
        next.height,
        next.pinned ? 1 : 0,
        next.open ? 1 : 0,
        now
      )

    return this.get(deviceId) as WindowLayout
  }

  markClosed(deviceId: string): void {
    if (!this.get(deviceId)) return
    this.save(deviceId, { open: false })
  }

  removeForDevice(deviceId: string): void {
    this.db.prepare('DELETE FROM window_layouts WHERE device_id = ?').run(deviceId)
  }
}
