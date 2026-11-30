import type { OnvifCredentials } from '@shared/types'
import { assertOnvifUrlAllowed, findResponseNode, postSoap } from '../onvif/client'
import { textOf } from '../onvif/xml'
import { parseOnvifNotificationBody, type ParsedCameraEvent } from './parse'

export interface OnvifEventSourceOptions {
  xaddr: string
  credentials: OnvifCredentials
  onEvent: (event: ParsedCameraEvent) => void
  onError: (message: string) => void
}

const GET_CAPABILITIES_ACTION = 'http://www.onvif.org/ver10/device/wsdl/GetCapabilities'
const CREATE_SUBSCRIPTION_ACTION =
  'http://www.onvif.org/ver10/events/wsdl/EventPortType/CreatePullPointSubscriptionRequest'
const PULL_MESSAGES_ACTION =
  'http://www.onvif.org/ver10/events/wsdl/PullPointSubscription/PullMessagesRequest'

function normalizeXaddr(xaddr: string): string {
  if (/^https?:\/\//i.test(xaddr)) return xaddr
  return `http://${xaddr.replace(/^\/+/, '')}`
}

export class OnvifEventSource {
  private stopped = false
  private controller = new AbortController()
  private subscriptionUrl: string | null = null
  private subscriptionCreatedAt = 0
  private failures = 0

  constructor(private readonly options: OnvifEventSourceOptions) {}

  async start(): Promise<boolean> {
    this.stopped = false
    this.controller = new AbortController()
    try {
      const eventsUrl = await this.resolveEventService()
      if (!eventsUrl) return false
      const subscription = await this.createSubscription(eventsUrl)
      if (!subscription) return false
      this.subscriptionUrl = subscription
      this.subscriptionCreatedAt = Date.now()
      void this.pullLoop()
      return true
    } catch {
      return false
    }
  }

  stop(): void {
    this.stopped = true
    this.controller.abort()
    this.subscriptionUrl = null
  }

  private async resolveEventService(): Promise<string | null> {
    const body = await postSoap(
      normalizeXaddr(this.options.xaddr),
      GET_CAPABILITIES_ACTION,
      '<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>',
      this.options.credentials,
      this.controller.signal
    )
    const response = findResponseNode(body, 'GetCapabilitiesResponse')
    const capabilities = response.Capabilities as Record<string, unknown> | undefined
    const events = capabilities?.Events as Record<string, unknown> | undefined
    return textOf(events, 'XAddr')
  }

  private async createSubscription(eventsUrl: string): Promise<string | null> {
    const body = await postSoap(
      eventsUrl,
      CREATE_SUBSCRIPTION_ACTION,
      `<tev:CreatePullPointSubscription>
        <tev:InitialTerminationTime>PT10M</tev:InitialTerminationTime>
      </tev:CreatePullPointSubscription>`,
      this.options.credentials,
      this.controller.signal
    )
    const response = findResponseNode(body, 'CreatePullPointSubscriptionResponse')
    const reference = response.SubscriptionReference as Record<string, unknown> | undefined
    const address = textOf(reference, 'Address')
    if (!address) return null

    let resolved: string
    try {
      resolved = new URL(address, eventsUrl).toString()
    } catch {
      resolved = address
    }
    await assertOnvifUrlAllowed(resolved)
    return resolved
  }

  private async pullLoop(): Promise<void> {
    while (!this.stopped) {
      if (Date.now() - this.subscriptionCreatedAt > 8 * 60 * 1000) {
        try {
          const eventsUrl = await this.resolveEventService()
          const subscription = eventsUrl ? await this.createSubscription(eventsUrl) : null
          if (subscription) {
            this.subscriptionUrl = subscription
            this.subscriptionCreatedAt = Date.now()
          }
        } catch {
          // mantém a assinatura atual e tenta no próximo ciclo
        }
      }

      if (!this.subscriptionUrl) {
        this.options.onError('Assinatura ONVIF indisponível')
        return
      }

      try {
        const body = await postSoap(
          this.subscriptionUrl,
          PULL_MESSAGES_ACTION,
          `<tev:PullMessages>
            <tev:Timeout>PT8S</tev:Timeout>
            <tev:MessageLimit>10</tev:MessageLimit>
          </tev:PullMessages>`,
          this.options.credentials,
          this.controller.signal
        )
        const events = parseOnvifNotificationBody(body)
        for (const event of events) this.options.onEvent(event)
        this.failures = 0
      } catch (error) {
        if (this.stopped) return
        this.failures += 1
        if (this.failures >= 4) {
          this.options.onError(
            error instanceof Error ? error.message : 'Falha na assinatura de eventos ONVIF'
          )
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    }
  }
}
