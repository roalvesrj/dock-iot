import { describe, expect, it } from 'vitest'
import { parseProbeMatch } from './discovery'

const probeMatch = `<?xml version="1.0" encoding="UTF-8"?>
<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"
  xmlns:wsa="http://schemas.xmlsoap.org/ws/2004/08/addressing"
  xmlns:wsd="http://schemas.xmlsoap.org/ws/2005/04/discovery"
  xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
  <env:Header />
  <env:Body>
    <wsd:ProbeMatches>
      <wsd:ProbeMatch>
        <wsa:EndpointReference>
          <wsa:Address>urn:uuid:8f6d8b1a-04e2-4c1f-9a7a-123456789abc</wsa:Address>
        </wsa:EndpointReference>
        <wsd:Types>dn:NetworkVideoTransmitter</wsd:Types>
        <wsd:Scopes>onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/name/Port%C3%A3o onvif://www.onvif.org/hardware/IPC-HFW1230S onvif://www.onvif.org/manufacturer/Dahua</wsd:Scopes>
        <wsd:XAddrs>http://192.168.1.64/onvif/device_service</wsd:XAddrs>
        <wsd:MetadataVersion>1</wsd:MetadataVersion>
      </wsd:ProbeMatch>
    </wsd:ProbeMatches>
  </env:Body>
</env:Envelope>`

describe('parseProbeMatch', () => {
  it('extrai câmera, host e escopos da resposta WS-Discovery', () => {
    const results = parseProbeMatch(probeMatch)

    expect(results).toHaveLength(1)
    expect(results[0].name).toBe('Portão')
    expect(results[0].host).toBe('192.168.1.64')
    expect(results[0].xaddr).toBe('http://192.168.1.64/onvif/device_service')
    expect(results[0].manufacturer).toBe('Dahua')
    expect(results[0].model).toBe('IPC-HFW1230S')
  })

  it('ignora mensagens que não são ProbeMatches', () => {
    expect(parseProbeMatch('<Envelope><Body><Hello /></Body></Envelope>')).toEqual([])
    expect(parseProbeMatch('não é xml')).toEqual([])
  })

  it('suporta múltiplos XAddrs no mesmo match', () => {
    const xml = probeMatch.replace(
      '<wsd:XAddrs>http://192.168.1.64/onvif/device_service</wsd:XAddrs>',
      '<wsd:XAddrs>http://192.168.1.64/onvif/device_service https://192.168.1.64/onvif/device_service</wsd:XAddrs>'
    )
    expect(parseProbeMatch(xml)).toHaveLength(2)
  })
})
