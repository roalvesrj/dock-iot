import { chmodSync, closeSync, fsyncSync, openSync } from 'node:fs'
import { copyFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

const STAGED_MAX_AGE_MS = 60 * 60 * 1000

/** Caminho temporário no mesmo diretório, para o `rename` ser atômico. */
export function stagedAppImagePath(
  currentPath: string,
  pid: number = process.pid,
  now: number = Date.now()
): string {
  return join(dirname(currentPath), `.${basename(currentPath)}.new-${pid}-${now}`)
}

/**
 * Copia o novo binário para um arquivo temporário ao lado do alvo, ajusta a
 * permissão, força a gravação em disco (`fsync`) e só então troca com `rename`
 * atômico. Em qualquer falha remove o temporário, preservando o AppImage atual
 * intacto — inclusive se houver queda de energia antes do rename.
 */
export async function replaceFileAtomically(sourceFile: string, targetPath: string): Promise<void> {
  const staged = stagedAppImagePath(targetPath)
  try {
    await copyFile(sourceFile, staged)
    chmodSync(staged, 0o755)
    const fd = openSync(staged, 'r+')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    await rename(staged, targetPath)
  } catch (error) {
    await rm(staged, { force: true }).catch(() => undefined)
    throw error
  }
}

/**
 * Remove sobras de uma substituição interrompida (`.DockIoT.AppImage.new-*`)
 * que fiquem ao lado do AppImage atual. Arquivos recentes são preservados para
 * não atrapalhar uma atualização em andamento.
 */
export async function cleanupStagedAppImages(
  currentPath: string,
  maxAgeMs: number = STAGED_MAX_AGE_MS
): Promise<number> {
  const directory = dirname(currentPath)
  const prefix = `.${basename(currentPath)}.new-`
  let removed = 0

  for (const name of await readdir(directory)) {
    if (!name.startsWith(prefix)) continue
    const file = join(directory, name)
    try {
      const info = await stat(file)
      if (Date.now() - info.mtimeMs < maxAgeMs) continue
      await rm(file, { force: true })
      removed += 1
    } catch {
      // arquivo em uso ou já removido por outro processo
    }
  }

  return removed
}
