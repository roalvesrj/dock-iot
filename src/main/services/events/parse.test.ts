import { describe, expect, it } from 'vitest'
import { parseDahuaEvent, parseOnvifNotificationXml } from './parse'

describe('parseDahuaEvent', () => {
  it('reconhece VideoMotion Start e Stop', () => {
    expect(
      parseDahuaEvent(
        'Code=VideoMotion;action=Start;index=0;data={"Id":[0],"RegionName":["Region1"]}'
      )
    ).toEqual({ type: 'motion', active: true })

    expect(parseDahuaEvent('Code=VideoMotion;action=Stop;index=0;data={"Id":[0]}')).toEqual({
      type: 'motion',
      active: false
    })
  })

  it('reconhece eventos de pessoa, áudio e sabotagem', () => {
    expect(parseDahuaEvent('Code=SmartMotionHuman;action=Start;index=0')).toEqual({
      type: 'person',
      active: true
    })
    expect(parseDahuaEvent('Code=AudioMutation;action=Pulse;index=0')).toEqual({
      type: 'sound',
      active: true
    })
    expect(parseDahuaEvent('Code=VideoBlind;action=Start;index=0')).toEqual({
      type: 'tamper',
      active: true
    })
  })

  it('ignora heartbeat e códigos desconhecidos', () => {
    expect(parseDahuaEvent('Heartbeat')).toBeNull()
    expect(parseDahuaEvent('Code=NewFile;action=Start;index=0')).toBeNull()
  })
})

describe('parseOnvifNotificationXml', () => {
  it('interpreta CellMotionDetector IsMotion true/false', () => {
    const xml = `<?xml version="1.0"?>
      <SOAP-ENV:Envelope xmlns:SOAP-ENV="http://www.w3.org/2003/05/soap-envelope">
        <SOAP-ENV:Body>
          <tev:PullMessagesResponse xmlns:tev="http://www.onvif.org/ver10/events/wsdl">
            <tev:NotificationMessage>
              <tev:Topic>tns1:RuleEngine/CellMotionDetector/Motion</tev:Topic>
              <tev:Message>
                <tt:Data xmlns:tt="http://www.onvif.org/ver10/schema">
                  <tt:SimpleItem Name="IsMotion" Value="true"/>
                </tt:Data>
              </tev:Message>
            </tev:NotificationMessage>
            <tev:NotificationMessage>
              <tev:Topic>tns1:RuleEngine/CellMotionDetector/Motion</tev:Topic>
              <tev:Message>
                <tt:Data xmlns:tt="http://www.onvif.org/ver10/schema">
                  <tt:SimpleItem Name="IsMotion" Value="false"/>
                </tt:Data>
              </tev:Message>
            </tev:NotificationMessage>
          </tev:PullMessagesResponse>
        </SOAP-ENV:Body>
      </SOAP-ENV:Envelope>`

    expect(parseOnvifNotificationXml(xml)).toEqual([
      { type: 'motion', active: true },
      { type: 'motion', active: false }
    ])
  })

  it('interpreta MotionAlarm e som', () => {
    const xml = `<?xml version="1.0"?>
      <Envelope><Body><PullMessagesResponse>
        <NotificationMessage>
          <Topic>tns1:VideoSource/MotionAlarm</Topic>
          <Message><Data><SimpleItem Name="State" Value="true"/></Data></Message>
        </NotificationMessage>
        <NotificationMessage>
          <Topic>tns1:AudioAnalytics/Audio/DetectedSound</Topic>
          <Message><Data><SimpleItem Name="IsSoundDetected" Value="true"/></Data></Message>
        </NotificationMessage>
      </PullMessagesResponse></Body></Envelope>`

    expect(parseOnvifNotificationXml(xml)).toEqual([
      { type: 'motion', active: true },
      { type: 'sound', active: true }
    ])
  })
})
