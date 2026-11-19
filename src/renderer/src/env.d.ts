/// <reference types="vite/client" />

import type { DockiotApi } from '@shared/api'

declare global {
  interface Window {
    dockiot: DockiotApi
  }
}

declare module '*.jpg' {
  const src: string
  export default src
}

declare module '*.png' {
  const src: string
  export default src
}

export {}
