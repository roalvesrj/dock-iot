/**
 * Verificação ponta a ponta do pipeline RTSP -> go2rtc -> WebRTC -> <video>.
 *
 * Requisitos:
 * - ffmpeg/ffprobe no PATH
 * - go2rtc em resources/bin (npm run go2rtc:fetch) ou build já empacotado
 *
 * O script sobe uma instância externa do go2rtc como "câmera" RTSP, publica um
 * testsrc H.264 via ffmpeg, abre o app, cria um dispositivo RTSP temporário e
 * verifica se o elemento <video> recebeu quadros.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const root = process.cwd()
const workDir = join(root, '.tmp', 'rtsp-e2e')
const profile = join(workDir, 'profile')
const go2rtcConfig = join(workDir, 'go2rtc.yaml')
const go2rtcLog = join(workDir, 'go2rtc.log')

rmSync(workDir, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })
mkdirSync(workDir, { recursive: true })

writeFileSync(
  go2rtcConfig,
  [
    'log:',
    '  level: debug',
    'api:',
    '  listen: "127.0.0.1:19900"',
    'rtsp:',
    '  listen: "127.0.0.1:8554"',
    'webrtc:',
    '  listen: "127.0.0.1:19901"',
    'streams:',
    '  test:',
    ''
  ].join('\n'),
  'utf8'
)

const go2rtcPath = join(root, 'resources', 'bin', process.platform === 'win32' ? 'go2rtc.exe' : 'go2rtc')
const children = []

function start(command, args, options = {}) {
  const child = spawn(command, args, { windowsHide: true, ...options })
  children.push(child)
  return child
}

const go2rtc = start(go2rtcPath, ['-config', go2rtcConfig], {
  cwd: workDir,
  stdio: ['ignore', 'pipe', 'pipe']
})
let go2rtcOutput = ''
go2rtc.stdout?.on('data', (chunk) => {
  go2rtcOutput += chunk.toString()
})
go2rtc.stderr?.on('data', (chunk) => {
  go2rtcOutput += chunk.toString()
})

function cleanup() {
  for (const child of children) {
    if (!child.killed) child.kill()
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function findRole(app, role) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const actual = await page.evaluate(async () => (await window.dockiot.bootstrap()).role)
        if (actual === role) return page
      } catch {
        // carregando
      }
    }
    await wait(250)
  }
  return null
}

try {
  await wait(1800)
  const api = await fetch('http://127.0.0.1:19900/api').catch(() => null)
  if (!api?.ok) throw new Error('go2rtc externo não respondeu em 127.0.0.1:19900')

  start(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-re',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=960x540:rate=25',
      '-re',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000',
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'zerolatency',
      '-g',
      '50',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '64k',
      '-rtsp_transport',
      'tcp',
      '-f',
      'rtsp',
      'rtsp://127.0.0.1:8554/test'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  )

  await wait(4500)

  const probe = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-rtsp_transport',
      'tcp',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,width,height',
      '-of',
      'json',
      'rtsp://127.0.0.1:8554/test'
    ],
    { encoding: 'utf8', timeout: 12000 }
  )
  if (probe.status !== 0) {
    throw new Error(`ffprobe falhou no stream de teste: ${probe.stderr}`)
  }
  console.log('Stream RTSP de teste:', probe.stdout.trim())

  const app = await electron.launch({
    args: ['.'],
    cwd: root,
    env: { ...process.env, DOCKIOT_USER_DATA: profile }
  })
  children.push({ killed: false, kill: () => app.close() })

  const dock = await findRole(app, 'dock')
  if (!dock) throw new Error('Dock não abriu')

  await dock.evaluate(async () => {
    const device = await window.dockiot.devices.create({
      name: 'Câmera RTSP de teste',
      category: 'camera',
      sourceType: 'rtsp',
      streamUrl: 'rtsp://127.0.0.1:8554/test',
      metadata: { location: 'Loopback' }
    })
    await window.dockiot.devices.open(device.id)
  })

  let devicePage = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const data = await page.evaluate(async () => {
          const bootstrap = await window.dockiot.bootstrap()
          return { role: bootstrap.role, name: bootstrap.device?.name ?? null }
        })
        if (data.role === 'device' && data.name === 'Câmera RTSP de teste') {
          devicePage = page
          break
        }
      } catch {
        // carregando
      }
    }
    if (devicePage) break
    await wait(250)
  }
  if (!devicePage) throw new Error('Janela da câmera de teste não abriu')

  let metrics = null
  for (let attempt = 0; attempt < 60; attempt += 1) {
    metrics = await devicePage.evaluate(() => {
      const video = document.querySelector('video')
      return {
        readyState: video?.readyState ?? -1,
        currentTime: video?.currentTime ?? 0,
        paused: video?.paused ?? true,
        width: video?.videoWidth ?? 0,
        height: video?.videoHeight ?? 0,
        error: video?.error?.message ?? null,
        stateText: document.querySelector('.chrome')?.textContent?.trim() ?? ''
      }
    })
    if (metrics.readyState >= 2 && metrics.currentTime > 0.3) break
    await wait(500)
  }

  console.log('Estado do vídeo:', JSON.stringify(metrics, null, 2))
  if (!metrics || metrics.readyState < 2 || metrics.currentTime <= 0.3) {
    console.log('--- log go2rtc externo ---')
    console.log(go2rtcOutput.slice(-4000))
    throw new Error('O vídeo não recebeu quadros')
  }

  const snapshot = await devicePage.evaluate(async () => {
    const bootstrap = await window.dockiot.bootstrap()
    return bootstrap.deviceId ? window.dockiot.devices.snapshot(bootstrap.deviceId) : null
  })
  console.log(
    'Snapshot:',
    snapshot ? `${snapshot.slice(0, 30)}… (${snapshot.length} bytes)` : 'não gerado'
  )
  if (!snapshot?.startsWith('data:image/jpeg;base64,')) {
    throw new Error('Snapshot RTSP inválido')
  }

  await wait(3600)
  const unavailableAudio = await devicePage.evaluate(() => {
    const button = document.querySelector('button[data-audio-state="unavailable"]')
    return button instanceof HTMLButtonElement ? button.disabled : false
  })
  console.log('Áudio indisponível desabilita o botão:', unavailableAudio)
  if (!unavailableAudio) {
    throw new Error('O botão de áudio deveria ficar desabilitado quando não há faixa de áudio')
  }

  await devicePage.screenshot({ path: join(workDir, 'rtsp-live.png') })
  console.log('OK: WebRTC recebeu vídeo em', join(workDir, 'rtsp-live.png'))

  await dock.evaluate(async () => {
    const device = await window.dockiot.devices.create({
      name: 'Câmera H264 forçado',
      category: 'camera',
      sourceType: 'rtsp',
      streamUrl: 'rtsp://127.0.0.1:8554/test',
      metadata: { location: 'Transcode', forceH264: true, transcodeAudio: true }
    })
    await window.dockiot.devices.open(device.id)
  })

  let forcedPage = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    for (const page of app.windows()) {
      try {
        const data = await page.evaluate(async () => {
          const bootstrap = await window.dockiot.bootstrap()
          return { role: bootstrap.role, name: bootstrap.device?.name ?? null }
        })
        if (data.role === 'device' && data.name === 'Câmera H264 forçado') {
          forcedPage = page
          break
        }
      } catch {
        // carregando
      }
    }
    if (forcedPage) break
    await wait(250)
  }
  if (!forcedPage) throw new Error('Janela com transcodificação não abriu')

  let forcedMetrics = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    forcedMetrics = await forcedPage.evaluate(() => {
      const video = document.querySelector('video')
      const stream = video?.srcObject
      const audioTracks =
        stream instanceof MediaStream
          ? stream.getAudioTracks().map((track) => ({
              kind: track.kind,
              muted: track.muted,
              enabled: track.enabled,
              state: track.readyState
            }))
          : []
      return {
        readyState: video?.readyState ?? -1,
        currentTime: video?.currentTime ?? 0,
        paused: video?.paused ?? true,
        width: video?.videoWidth ?? 0,
        height: video?.videoHeight ?? 0,
        audioTracks: audioTracks.length,
        audio: audioTracks
      }
    })
    if (
      forcedMetrics.readyState >= 2 &&
      forcedMetrics.currentTime > 0.3 &&
      forcedMetrics.audioTracks > 0
    ) {
      break
    }
    await wait(500)
  }

  console.log('Force H.264 + áudio Opus:', JSON.stringify(forcedMetrics))
  if (!forcedMetrics || forcedMetrics.readyState < 2 || forcedMetrics.currentTime <= 0.3) {
    throw new Error('Transcodificação H.264 não entregou vídeo')
  }
  if (forcedMetrics.audioTracks < 1) {
    throw new Error('Transcodificação de áudio não entregou faixa Opus')
  }

  const availableAudio = await forcedPage.evaluate(() => {
    const button = document.querySelector('button[data-audio-state="available"]')
    return button instanceof HTMLButtonElement && !button.disabled
  })
  console.log('Áudio disponível habilita o botão:', availableAudio)
  if (!availableAudio) {
    throw new Error('O botão de áudio deveria ficar habilitado quando há faixa Opus')
  }

  await app.close()
} finally {
  cleanup()
}
