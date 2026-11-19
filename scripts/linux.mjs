import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const task = process.argv[2] ?? 'all'
const allowed = new Set(['test', 'dist', 'verify', 'packaged', 'all'])

if (!allowed.has(task)) {
  console.error(`Tarefa inválida: ${task}. Use test, dist, verify, packaged ou all.`)
  process.exit(1)
}

const root = process.cwd()
const script = join(root, 'scripts', 'linux', 'build-linux.sh')

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} saiu com código ${code}`))
    })
  })
}

function wslPath(path) {
  const normalized = path.replace(/\\/g, '/')
  const result = spawnSync('wsl.exe', ['wslpath', '-a', normalized], { encoding: 'utf8' })
  if (result.status !== 0 || !result.stdout.trim()) {
    throw new Error(`Não foi possível converter o caminho para WSL: ${path}`)
  }
  return result.stdout.trim()
}

if (!existsSync(script)) {
  console.error(`Script Linux não encontrado: ${script}`)
  process.exit(1)
}

if (process.platform === 'linux') {
  await run('bash', [script, task], {
    env: { ...process.env, DOCKIOT_SOURCE_DIR: root }
  })
} else if (process.platform === 'win32') {
  const wslRoot = wslPath(root)
  const wslScript = wslPath(script)
  const wslOutput = wslPath(join(root, 'release', 'linux'))

  await run(
    'wsl.exe',
    ['bash', wslScript, task],
    {
      env: {
        ...process.env,
        DOCKIOT_SOURCE_DIR: wslRoot,
        DOCKIOT_OUTPUT_DIR: wslOutput
      }
    }
  )
} else {
  console.error('Este script suporta Windows (via WSL) ou Linux nativo.')
  process.exit(1)
}
