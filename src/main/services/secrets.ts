import { safeStorage } from 'electron'

const SAFE_PREFIX = 'safe:'
const PLAIN_PREFIX = 'plain:'

export function encryptSecret(value: string | null | undefined): string | null {
  if (!value) return null

  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(value)
    return `${SAFE_PREFIX}${encrypted.toString('base64')}`
  }

  return `${PLAIN_PREFIX}${Buffer.from(value, 'utf8').toString('base64')}`
}

export function decryptSecret(encoded: string | null | undefined): string | null {
  if (!encoded) return null

  if (encoded.startsWith(SAFE_PREFIX)) {
    try {
      const buffer = Buffer.from(encoded.slice(SAFE_PREFIX.length), 'base64')
      return safeStorage.decryptString(buffer)
    } catch {
      return null
    }
  }

  if (encoded.startsWith(PLAIN_PREFIX)) {
    try {
      return Buffer.from(encoded.slice(PLAIN_PREFIX.length), 'base64').toString('utf8')
    } catch {
      return null
    }
  }

  // Compatibilidade com valores antigos sem prefixo.
  return encoded
}
