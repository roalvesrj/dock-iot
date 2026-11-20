import { safeStorage } from 'electron'

const SAFE_PREFIX = 'safe:'
const PLAIN_PREFIX = 'plain:'

export class SecretStorageUnavailableError extends Error {
  constructor() {
    super(
      'O cofre de credenciais do sistema não está disponível. ' +
        'Instale um keyring (GNOME Keyring/KWallet) ou remova a senha para salvar sem credenciais.'
    )
    this.name = 'SecretStorageUnavailableError'
  }
}

export function isSecretStorageAvailable(): boolean {
  return safeStorage.isEncryptionAvailable()
}

export function encryptSecret(value: string | null | undefined): string | null {
  if (!value) return null

  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(value)
    return `${SAFE_PREFIX}${encrypted.toString('base64')}`
  }

  // Nunca gravar segredos em base64 puro. Falhar de forma explícita permite que
  // a UI avise o usuário em vez de deixar credenciais legíveis no banco.
  throw new SecretStorageUnavailableError()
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

  // Valores antigos gravados em base64 continuam legíveis para migração.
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
