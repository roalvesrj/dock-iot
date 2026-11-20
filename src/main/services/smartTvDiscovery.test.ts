import { describe, expect, it } from 'vitest'
import { parseSsdpHeaders, parseTvDescription, providerForSsdp } from './smartTvDiscovery'

describe('Smart TV discovery parsing', () => {
  it('lê cabeçalhos SSDP sem depender de maiúsculas', () => {
    const headers = parseSsdpHeaders(
      'HTTP/1.1 200 OK\r\n' +
        'LOCATION: http://192.168.0.40:8001/api/v2/\r\n' +
        'ST: urn:samsung.com:device:RemoteControlReceiver:1\r\n' +
        'SERVER: Samsung UPnP/1.0\r\n\r\n'
    )
    expect(headers.LOCATION).toBe('http://192.168.0.40:8001/api/v2/')
    expect(headers.ST).toContain('samsung.com')
    expect(providerForSsdp(headers)).toBe('samsung')
  })

  it('identifica LG e DIAL', () => {
    expect(
      providerForSsdp({
        ST: 'urn:lge-com:service:webos-second-screen:1',
        SERVER: 'WebOS/1.0'
      })
    ).toBe('lg')
    expect(
      providerForSsdp({
        ST: 'urn:dial-multiscreen-org:service:dial:1',
        SERVER: 'Google/1.0'
      })
    ).toBe('androidtv')
    expect(providerForSsdp({ ST: 'upnp:rootdevice' })).toBeNull()
  })

  it('lê friendlyName, modelName e manufacturer do XML de descrição', () => {
    const xml = `<?xml version="1.0"?>
      <root xmlns="urn:schemas-upnp-org:device-1-0">
        <device>
          <friendlyName>Sala</friendlyName>
          <manufacturer>Samsung Electronics</manufacturer>
          <modelName>Q80</modelName>
        </device>
      </root>`
    expect(parseTvDescription(xml)).toEqual({
      name: 'Sala',
      model: 'Q80',
      manufacturer: 'Samsung Electronics'
    })
  })

  it('lê descrição DIAL/WebOS sem namespace', () => {
    const xml = `<root><device><friendlyName>TV Cozinha</friendlyName><modelName>OLED55</modelName></device></root>`
    expect(parseTvDescription(xml)).toMatchObject({
      name: 'TV Cozinha',
      model: 'OLED55'
    })
  })
})
