import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runMigrations } from './migrations'

let database: DatabaseSync | null = null

export function openDatabase(userDataPath: string): DatabaseSync {
  if (database) return database

  const file = join(userDataPath, 'dockiot.db')
  mkdirSync(dirname(file), { recursive: true })

  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec('PRAGMA busy_timeout = 5000;')
  runMigrations(db)

  database = db
  return db
}

export function getDatabase(): DatabaseSync {
  if (!database) throw new Error('Banco de dados não inicializado')
  return database
}

export function closeDatabase(): void {
  if (!database) return
  database.close()
  database = null
}
