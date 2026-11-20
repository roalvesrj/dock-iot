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

export function isPrivateHost(host: string | null | undefined): boolean {
  if (!host) return false
  if (host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('127.')) {
    return true
  }
  const match = /^172\.(\d{1,3})\./.exec(host)
  if (match) {
    const second = Number(match[1])
    return second >= 16 && second <= 31
  }
  return false
}

/**
 * Procura o IP de LAN de um dispositivo específico quando a varredura geral
 * não o encontrou (ex.: dispositivo que responde à nuvem com IP público).
 */
export async function findLanHost(
  id: string,
  key: string,
  timeoutSec = 3
): Promise<string | null> {
  if (!id || key.length !== 16) return null
  const scanner = new TuyaDevice({ id, key, version: '3.3' })
  try {
    await scanner.find({ timeout: timeoutSec })
    const device = (scanner as unknown as { device?: { ip?: string } }).device
    return typeof device?.ip === 'string' ? device.ip : null
  } catch {
    return null
  }
}
