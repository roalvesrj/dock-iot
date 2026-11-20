import { isIPv4 } from 'node:net'
import TuyaDevice from 'tuyapi'

const DISCOVERY_KEY = '0123456789abcdef'

/**
 * Descoberta UDP do protocolo Tuya (portas 6666/6667).
 * Retorna o IP de LAN de cada dispositivo encontrado, indexado pelo device id.
 */
export async function discoverLanDevices(timeoutSec = 6): Promise<Map<string, string>> {
  const scanner = new TuyaDevice({
    id: 'dockiot-discovery',
    key: DISCOVERY_KEY,
    version: '3.3'
  })
  try {
    const found = (await scanner.find({ all: true, timeout: timeoutSec })) as unknown
    const hosts = new Map<string, string>()
    if (Array.isArray(found)) {
      for (const item of found as Array<{ id?: string; ip?: string }>) {
        if (item?.id && item?.ip) hosts.set(item.id, item.ip)
      }
    }
    return hosts
  } catch {
    return new Map()
  }
}

/**
 * Só aceita IPv4 literal em faixas privadas/loopback. Prefixos de texto eram
 * exploráveis: `10.evil.com` e `192.168.1.1@evil.com` passavam na checagem e o
 * host interpolado em `http://${host}/` apontava para a internet.
 */
export function isPrivateHost(host: string | null | undefined): boolean {
  if (!host) return false
  const value = host.trim()
  if (!isIPv4(value)) return false

  const [first, second] = value.split('.').map(Number)
  if (first === 10) return true
  if (first === 172 && second >= 16 && second <= 31) return true
  if (first === 192 && second === 168) return true
  if (first === 127) return true
  return false
}

/**
 * Procura um dispositivo específico na LAN e devolve IP + versão de protocolo.
 * Versões 3.4/3.5 são atualizadas pelo próprio `find` a partir do broadcast.
 */
export interface LanDevice {
  ip: string
  version: string
}

export async function findLanDevice(
  id: string,
  key: string,
  timeoutSec = 1.5
): Promise<LanDevice | null> {
  if (!id || key.length !== 16) return null
  const scanner = new TuyaDevice({ id, key, version: '3.3' })
  try {
    await scanner.find({ timeout: timeoutSec })
    const device = (scanner as unknown as { device?: { ip?: string; version?: string } }).device
    if (typeof device?.ip !== 'string') return null
    return {
      ip: device.ip,
      version: typeof device.version === 'string' ? device.version : '3.3'
    }
  } catch {
    return null
  }
}

export async function findLanHost(
  id: string,
  key: string,
  timeoutSec = 1.5
): Promise<string | null> {
  const found = await findLanDevice(id, key, timeoutSec)
  return found?.ip ?? null
}
