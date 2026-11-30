import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

export type LogLevel = 'info' | 'warn' | 'error'

export interface DiagnosticsLogger {
  readonly path: string
  info(message: string): void
  warn(message: string): void
  error(message: string): void
}

const MAX_LOG_BYTES = 2 * 1024 * 1024

const SENSITIVE_QUERY_KEYS =
  'token|access_token|refresh_token|password|passwd|pwd|secret|client[-_]?key|local[-_]?key|pairing|signature|sig|auth|code'

export function redactLogText(text: string): string {
  return text
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)([^@\s/]+)@/gi, '$1***@')
    .replace(
      /((?:proxy-)?authorization:\s*(?:bearer|basic|digest|negotiate)?\s*)[^\r\n]*/gi,
      '$1***'
    )
    .replace(new RegExp(`([?&](?:${SENSITIVE_QUERY_KEYS})=)[^&\\s"']+`, 'gi'), '$1***')
    .slice(0, 4000)
}

export function createDiagnosticsLogger(userDataPath: string): DiagnosticsLogger {
  const directory = join(userDataPath, 'logs')
  const file = join(directory, 'dockiot.log')
  let queue = Promise.resolve()
  let directoryReady = false

  const write = (level: LogLevel, message: string): void => {
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${redactLogText(message)}\n`
    queue = queue
      .then(async () => {
        if (!directoryReady) {
          await mkdir(directory, { recursive: true })
          directoryReady = true
        }
        try {
          const current = await stat(file)
          if (current.size > MAX_LOG_BYTES) {
            await rm(`${file}.1`, { force: true })
            await rename(file, `${file}.1`)
          }
        } catch {
          // arquivo ainda não existe
        }
        await appendFile(file, line, { encoding: 'utf8', mode: 0o600 })
      })
      .catch(() => {
        // diagnóstico nunca derruba o app
      })
  }

  return {
    path: file,
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message)
  }
}
