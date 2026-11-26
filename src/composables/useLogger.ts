/**
 * CSV recorder. Subscribes to the DP100 sample stream and thins it down to
 * the configured interval so long runs stay manageable.
 */
import { computed, ref, shallowRef, triggerRef, watch } from 'vue'
import { useDp100 } from './useDp100'

export interface LogRow {
  t: number
  elapsed: number
  v: number
  i: number
  p: number
  vin: number
  temp: number
  state: number
}

const MAX_ROWS = 200_000

const recording = ref(false)
const intervalMs = ref(1000)
/** shallowRef + triggerRef: rows are appended in place and never proxied. */
const rows = shallowRef<LogRow[]>([])
const truncated = ref(false)

let unsubscribe: (() => void) | null = null
let disconnectWatchHooked = false
let startedAt = 0
let lastRecordedAt = 0

export function useLogger() {
  const { connected, basicSet, pollIntervalMs, onSample } = useDp100()

  function stop(): void {
    recording.value = false
    unsubscribe?.()
    unsubscribe = null
  }

  if (!disconnectWatchHooked) {
    disconnectWatchHooked = true
    watch(connected, (isConnected) => {
      if (!isConnected && recording.value) stop()
    })
  }

  function start(): void {
    if (recording.value) return
    rows.value = []
    truncated.value = false
    startedAt = Date.now()
    lastRecordedAt = 0
    recording.value = true

    unsubscribe = onSample((sample) => {
      // Allow a small tolerance for timer jitter so matching poll and log
      // intervals do not alternate between skipping and recording.
      const tolerance = Math.min(20, intervalMs.value * 0.1)
      if (intervalMs.value > pollIntervalMs.value && sample.t - lastRecordedAt < intervalMs.value - tolerance) {
        return
      }
      if (rows.value.length >= MAX_ROWS) {
        truncated.value = true
        stop()
        return
      }
      lastRecordedAt = sample.t
      rows.value.push({
        t: sample.t,
        elapsed: (sample.t - startedAt) / 1000,
        v: sample.v,
        i: sample.i,
        p: sample.p,
        vin: sample.vin,
        temp: sample.temp,
        state: basicSet.value?.state ?? 0,
      })
      triggerRef(rows)
    })
  }

  function toggle(): void {
    if (recording.value) stop()
    else start()
  }

  function clear(): void {
    rows.value = []
    truncated.value = false
    triggerRef(rows)
  }

  function toCsv(): string {
    const header = 'timestamp,elapsed_s,vout_V,iout_A,power_W,vin_V,temp_C,output_on'
    const lines = rows.value.map((row) =>
      [
        new Date(row.t).toISOString(),
        row.elapsed.toFixed(3),
        row.v.toFixed(4),
        row.i.toFixed(4),
        row.p.toFixed(4),
        row.vin.toFixed(4),
        row.temp.toFixed(1),
        row.state,
      ].join(','),
    )
    return [header, ...lines].join('\n') + '\n'
  }

  function download(): void {
    if (rows.value.length === 0) return
    const blob = new Blob([toCsv()], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const link = document.createElement('a')
    link.href = url
    link.download = `dp100-log-${stamp}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return {
    recording,
    intervalMs,
    rows,
    truncated,
    rowCount: computed(() => rows.value.length),
    /** Newest first, for the preview table. */
    recent: computed(() => rows.value.slice(-6).reverse()),
    durationSec: computed(() => rows.value[rows.value.length - 1]?.elapsed ?? 0),
    start,
    stop,
    toggle,
    clear,
    download,
  }
}
