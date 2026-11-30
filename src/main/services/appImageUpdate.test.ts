import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanupStagedAppImages, replaceFileAtomically, stagedAppImagePath } from './appImageUpdate'

const dir = join(process.cwd(), '.tmp', 'appimage-update-test')

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('atualização atômica do AppImage', () => {
  it('substitui o alvo pelo novo arquivo e remove o temporário', async () => {
    const source = join(dir, 'novo.AppImage')
    const target = join(dir, 'DockIoT.AppImage')
    writeFileSync(source, 'versao-nova')
    writeFileSync(target, 'versao-antiga')

    await replaceFileAtomically(source, target)

    expect(readFileSync(target, 'utf8')).toBe('versao-nova')
    expect(readdirSync(dir).filter((name) => name.includes('.new-'))).toEqual([])
    if (process.platform !== 'win32') {
      expect(statSync(target).mode & 0o777).toBe(0o755)
    }
  })

  it('mantém o alvo intacto e não deixa temporário quando a origem falha', async () => {
    const target = join(dir, 'DockIoT.AppImage')
    writeFileSync(target, 'versao-antiga')

    await expect(replaceFileAtomically(join(dir, 'inexistente'), target)).rejects.toThrow()

    expect(readFileSync(target, 'utf8')).toBe('versao-antiga')
    expect(readdirSync(dir).filter((name) => name.includes('.new-'))).toEqual([])
  })

  it('gera o temporário no mesmo diretório do alvo', () => {
    const staged = stagedAppImagePath(join(dir, 'DockIoT.AppImage'), 42, 1000)
    expect(staged).toBe(join(dir, '.DockIoT.AppImage.new-42-1000'))
  })

  it('remove temporários antigos e preserva os recentes', async () => {
    const target = join(dir, 'DockIoT.AppImage')
    writeFileSync(target, 'atual')
    const oldStaged = join(dir, '.DockIoT.AppImage.new-1-1')
    const freshStaged = join(dir, '.DockIoT.AppImage.new-2-2')
    writeFileSync(oldStaged, 'resto')
    writeFileSync(freshStaged, 'andamento')
    utimesSync(oldStaged, new Date(0), new Date(0))

    const removed = await cleanupStagedAppImages(target)

    expect(removed).toBe(1)
    expect(readdirSync(dir).sort()).toEqual(['.DockIoT.AppImage.new-2-2', 'DockIoT.AppImage'])
  })
})
