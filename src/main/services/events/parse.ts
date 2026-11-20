import { XMLParser } from 'fast-xml-parser'
import type { CameraEventType } from '@shared/types'
import { asArray, attrOf, textOf } from '../onvif/xml'

export interface ParsedCameraEvent {
  type: CameraEventType
  active: boolean
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
  textNodeName: '#text'
})

type XmlNode = Record<string, unknown>

export function mapDahuaCode(code: string): CameraEventType | null {
  switch (code.trim()) {
    case 'VideoMotion':
    case 'CrossLineDetection':
    case 'CrossRegionDetection':
      return 'motion'
    case 'SmartMotionHuman':
      return 'person'
    case 'SmartMotionVehicle':
      return 'vehicle'
    case 'AudioMutation':
    case 'AudioAnomaly':
      return 'sound'
    case 'VideoLoss':
    case 'VideoBlind':
      return 'tamper'
    case 'AlarmLocal':
    case 'Alarm':
      return 'alarm'
    default:
      return null
  }
}

export function parseDahuaEvent(payload: string): ParsedCameraEvent | null {
  const body = payload.trim()
  if (!body || /^heartbeat$/i.test(body)) return null

  const code = /(?:^|;)code=([^;]+)/i.exec(body)?.[1]
  if (!code) return null

  const action = /(?:^|;)action=([^;]+)/i.exec(body)?.[1]?.toLowerCase() ?? ''
  const type = mapDahuaCode(code)
  if (!type) return null

  const active = action !== 'stop' && action !== 'end'
  return { type, active }
}

function truthy(value: string | null | undefined): boolean | null {
  if (value === null || value === undefined) return null
  const normalized = value.trim().toLowerCase()
  if (['true', '1', 'on', 'yes', 'active', 'start'].includes(normalized)) return true
  if (['false', '0', 'off', 'no', 'inactive', 'stop'].includes(normalized)) return false
  return null
}

function simpleValue(node: XmlNode, names: string[]): string | null {
  const items = asArray(node.SimpleItem as XmlNode | XmlNode[])
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const name = (textOf(item, 'Name') ?? attrOf(item, 'Name'))?.toLowerCase() ?? ''
    if (names.some((candidate) => name === candidate.toLowerCase())) {
      return textOf(item, 'Value') ?? attrOf(item, 'Value')
    }
  }
  return null
}

function eventTypeForTopic(topic: string): CameraEventType | null {
  const value = topic.toLowerCase()
  if (value.includes('audio') || value.includes('sound')) return 'sound'
  if (value.includes('tamper') || value.includes('videoloss') || value.includes('videoblind')) {
    return 'tamper'
  }
  if (value.includes('human') || value.includes('person')) return 'person'
  if (value.includes('vehicle')) return 'vehicle'
  if (
    value.includes('motion') ||
    value.includes('fielddetector') ||
    value.includes('objectsinside')
  ) {
    return 'motion'
  }
  return null
}

export function parseOnvifNotificationXml(xml: string): ParsedCameraEvent[] {
  let document: XmlNode
  try {
    document = xmlParser.parse(xml) as XmlNode
  } catch {
    return []
  }

  const envelope = document.Envelope as XmlNode | undefined
  const body = (envelope?.Body ?? document.Body) as XmlNode | undefined
  if (!body) return []

  return parseOnvifNotificationBody(body)
}

export function parseOnvifNotificationBody(body: XmlNode): ParsedCameraEvent[] {
  const response = body.PullMessagesResponse as XmlNode | undefined
  if (!response) return []

  const messages = asArray(response.NotificationMessage as XmlNode | XmlNode[])
  const events: ParsedCameraEvent[] = []

  for (const message of messages) {
    if (!message || typeof message !== 'object') continue
    const topic = textOf(message, 'Topic') ?? ''
    const type = eventTypeForTopic(topic)
    if (!type) continue

    const messageNode = message.Message as XmlNode | undefined
    const data = messageNode?.Data as XmlNode | undefined
    const names =
      type === 'motion'
        ? ['IsMotion', 'State', 'IsInside', 'ObjectsInside', 'Motion']
        : type === 'sound'
          ? ['IsSoundDetected', 'State', 'IsAudioDetected', 'AudioDetected']
          : ['State', 'IsTamper', 'Tamper', 'IsInside']

    const value = data ? simpleValue(data, names) : null
    const active = truthy(value) ?? true
    events.push({ type, active })
  }

  return events
}
