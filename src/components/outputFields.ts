import { Limits, type BasicSet } from '../dp100/protocol'

export type FieldKey = 'voSet' | 'ioSet' | 'ovpSet' | 'ocpSet'
type Fields = Record<FieldKey, number | string>

const VOLTAGE_KEYS: ReadonlySet<FieldKey> = new Set(['voSet', 'ovpSet'])

export function settingsFromFields(fields: Fields, edited: ReadonlySet<FieldKey>) {
  const limits = { voSet: Limits.voltageMax, ioSet: Limits.currentMax, ovpSet: Limits.ovpMax, ocpSet: Limits.ocpMax }
  const patch: Partial<Pick<BasicSet, FieldKey>> = {}
  for (const key of Object.keys(limits) as FieldKey[]) {
    const value = fields[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > limits[key] / 1000) {
      return null
    }
    // The device keeps voltages in 10 mV steps; send what it will store.
    if (edited.has(key)) patch[key] = VOLTAGE_KEYS.has(key) ? Math.round(value * 100) * 10 : Math.round(value * 1000)
  }
  return patch
}

/**
 * Wraps an async task so that calls arriving while it runs collapse into a
 * single rerun once it finishes. Live apply uses this so a slider drag sends
 * only the newest value after each device write, never a backlog.
 */
export function coalesce(task: () => Promise<void>): () => Promise<void> {
  let running = false
  let again = false
  return async () => {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        await task()
      } while (again)
    } finally {
      running = false
    }
  }
}

type Patch = Partial<Record<FieldKey, number>>

/**
 * Keys whose form value still equals what was just written. Only those stop
 * counting as edited; a field changed again during the write stays pending.
 */
export function settledKeys(sent: Patch, now: Patch | null): FieldKey[] {
  return (Object.keys(sent) as FieldKey[]).filter((key) => now?.[key] === sent[key])
}

/**
 * Leading-delay throttle: the first `schedule()` runs `run` after `waitMs`;
 * calls made while that is pending do not push it back. A debounce here
 * would never fire during a continuous slider drag, whose input events
 * arrive every ~16 ms.
 */
export function createThrottle(run: () => void, waitMs: number) {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    schedule() {
      if (timer === null) timer = setTimeout(() => { timer = null; run() }, waitMs)
    },
    /** Runs immediately, replacing any pending call. */
    now() {
      cancel()
      run()
    },
    cancel,
  }
}
