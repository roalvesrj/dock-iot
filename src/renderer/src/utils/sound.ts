import type { EventSoundKind } from '@shared/types'

let context: AudioContext | null = null
let lastPlayedAt = 0

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!context) {
    const Constructor = window.AudioContext
    if (!Constructor) return null
    context = new Constructor()
  }
  return context
}

export function primeAudio(): void {
  const audio = getContext()
  if (audio && audio.state === 'suspended') {
    void audio.resume()
  }
}

export function playEventSound(
  kind: EventSoundKind,
  volume: number,
  options: { force?: boolean } = {}
): void {
  if (kind === 'off' || volume <= 0) return

  const nowMs = performance.now()
  if (!options.force && nowMs - lastPlayedAt < 1400) return
  lastPlayedAt = nowMs

  const audio = getContext()
  if (!audio) return

  if (audio.state === 'suspended') {
    void audio.resume()
  }

  const notes =
    kind === 'alert'
      ? [
          { frequency: 988, offset: 0, duration: 0.42, gain: 0.16 },
          { frequency: 1318, offset: 0.11, duration: 0.46, gain: 0.14 },
          { frequency: 1760, offset: 0.22, duration: 0.5, gain: 0.12 }
        ]
      : [
          { frequency: 880, offset: 0, duration: 0.48, gain: 0.12 },
          { frequency: 1174, offset: 0.14, duration: 0.62, gain: 0.1 }
        ]

  const master = Math.min(1, Math.max(0, volume))
  const startAt = audio.currentTime + 0.01

  for (const note of notes) {
    const oscillator = audio.createOscillator()
    const envelope = audio.createGain()
    const noteStart = startAt + note.offset
    const peak = note.gain * master

    oscillator.type = kind === 'alert' ? 'triangle' : 'sine'
    oscillator.frequency.setValueAtTime(note.frequency, noteStart)
    envelope.gain.setValueAtTime(0.0001, noteStart)
    envelope.gain.exponentialRampToValueAtTime(peak, noteStart + 0.015)
    envelope.gain.exponentialRampToValueAtTime(0.0001, noteStart + note.duration)

    oscillator.connect(envelope)
    envelope.connect(audio.destination)
    oscillator.start(noteStart)
    oscillator.stop(noteStart + note.duration + 0.05)
  }
}
