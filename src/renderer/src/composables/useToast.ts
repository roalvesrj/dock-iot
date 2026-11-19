import { readonly, shallowRef } from 'vue'

export type ToastTone = 'info' | 'success' | 'error'

export interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

const items = shallowRef<ToastItem[]>([])
const timers = new Map<number, number>()
let sequence = 0

function dismiss(id: number): void {
  const timer = timers.get(id)
  if (timer) window.clearTimeout(timer)
  timers.delete(id)
  items.value = items.value.filter((item) => item.id !== id)
}

function push(message: string, tone: ToastTone = 'info'): number {
  const id = ++sequence
  items.value = [...items.value, { id, message, tone }].slice(-3)
  const timer = window.setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4200)
  timers.set(id, timer)
  return id
}

export function useToast() {
  return { toasts: readonly(items), push, dismiss }
}
