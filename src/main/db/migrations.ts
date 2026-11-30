import type { DatabaseSync } from 'node:sqlite'

type Migration = (db: DatabaseSync) => void

const migrations: Migration[] = [
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        source_type TEXT NOT NULL,
        stream_url TEXT,
        snapshot_url TEXT,
        host TEXT,
        port INTEGER,
        username TEXT,
        password_enc TEXT,
        onvif_xaddr TEXT,
        profile_token TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        is_demo INTEGER NOT NULL DEFAULT 0,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_devices_category ON devices(category, position);
      CREATE INDEX IF NOT EXISTS idx_devices_demo ON devices(is_demo);

      CREATE TABLE IF NOT EXISTS window_layouts (
        device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
        x INTEGER,
        y INTEGER,
        width INTEGER,
        height INTEGER,
        pinned INTEGER NOT NULL DEFAULT 0,
        is_open INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)
  },
  (db) => {
    // A categoria "integration" foi um rascunho: integrações agora escolhem
    // uma categoria real do dock e a configuração vive na aba Integrações.
    db.exec("UPDATE devices SET category = 'network' WHERE category = 'integration'")
    // O card separado de conta Tuya também foi substituído pelo box na aba.
    db.exec("DELETE FROM devices WHERE source_type = 'tuya-account'")
  }
]

export function runMigrations(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  const current = row?.user_version ?? 0

  for (let version = current; version < migrations.length; version += 1) {
    db.exec('BEGIN')
    try {
      migrations[version](db)
      db.exec(`PRAGMA user_version = ${version + 1}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
