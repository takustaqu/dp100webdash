/**
 * Single shared DP100 session: connection state, polling loop and the
 * in-memory trace used by the chart.
 */
import { computed, ref, shallowRef, triggerRef } from 'vue'
import { Dp100 } from '../dp100/device'
import { Limits, type BasicInfo, type BasicSet, type DeviceInfo, type SystemInfo } from '../dp100/protocol'
import { t, type MessageKey } from '../i18n'

export interface Sample {
  /** Epoch milliseconds. */
  t: number
  /** Volts. */
  v: number
  /** Amperes. */
  i: number
  /** Watts. */
  p: number
  /** Input voltage, volts. */
  vin: number
  /** Body temperature, degC. */
  temp: number
}

export type SampleListener = (sample: Sample) => void

/** ~10 minutes at the default 200 ms poll interval. */
const TRACE_CAPACITY = 3000

/** Re-read the setpoints every N polls; they only change on our own writes. */
const SETPOINT_POLL_DIVIDER = 10

/** Time given to the output to reach a new setpoint before checking it. */
const SETTLE_MS = 250

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const supported = Dp100.isSupported()

const dp100 = shallowRef<Dp100 | null>(null)
const connected = ref(false)
const busy = ref(false)
/**
 * Errors are held as a message key where possible so they re-translate when
 * the language changes; text from thrown exceptions is kept verbatim.
 */
const errorKey = ref<MessageKey | null>(null)
const errorText = ref<string | null>(null)
const error = computed(() => (errorKey.value ? t(errorKey.value) : errorText.value))

const deviceInfo = ref<DeviceInfo | null>(null)
const basicInfo = ref<BasicInfo | null>(null)
const basicSet = ref<BasicSet | null>(null)
const systemInfo = ref<SystemInfo | null>(null)

const emptyPresets = (): Array<BasicSet | null> => new Array(Limits.presetCount).fill(null)
const presets = shallowRef<Array<BasicSet | null>>(emptyPresets())
const presetsLoading = ref(false)

const pollIntervalMs = ref(200)
/** Timestamp of the last setpoint write, used to let readings settle. */
const lastWriteAt = ref(0)
/** Timestamp of the last preset recall, so the form can drop unapplied edits. */
const lastPresetRecallAt = ref(0)
const trace = shallowRef<Sample[]>([])
const crcErrors = ref(0)
const timeouts = ref(0)
const staleFrames = ref(0)

const listeners = new Set<SampleListener>()
let pollTimer: ReturnType<typeof setTimeout> | null = null
let pollCounter = 0
let disconnectHooked = false
/**
 * Whether the currently shown error came from the poll loop. Polling runs
 * every few hundred ms, so letting a successful poll clear arbitrary errors
 * would wipe a user-action failure (e.g. a rejected write) almost instantly.
 */
let pollErrorShown = false

/**
 * True when the output is on and tracking the stored setpoint. Constant-current
 * operation and an input too weak to reach the setpoint both pull the voltage
 * down legitimately, so neither counts as a failure to track.
 */
function outputTracking(set: BasicSet, info: BasicInfo): boolean {
  if (set.state !== 1 || set.voSet === 0) return true
  if (info.voMax > 0 && set.voSet > info.voMax) return true
  if (info.iout >= set.ioSet * 0.95) return true
  return Math.abs(info.vout - set.voSet) <= Math.max(50, set.voSet * 0.05)
}

function sameSetpoints(a: BasicSet, b: BasicSet): boolean {
  return (
    a.voSet === b.voSet && a.ioSet === b.ioSet && a.ovpSet === b.ovpSet && a.ocpSet === b.ocpSet
  )
}

function fail(key: MessageKey): void {
  errorText.value = null
  errorKey.value = key
  pollErrorShown = false
}

function clearError(): void {
  errorKey.value = null
  errorText.value = null
}

/** For user-initiated actions, whose outcome replaces any poll error. */
function clearActionError(): void {
  clearError()
  pollErrorShown = false
}

function setError(err: unknown): void {
  errorKey.value = null
  errorText.value = err instanceof Error ? err.message : String(err)
}

function pushSample(info: BasicInfo): void {
  const sample: Sample = {
    t: Date.now(),
    v: info.vout / 1000,
    i: info.iout / 1000,
    p: (info.vout / 1000) * (info.iout / 1000),
    vin: info.vin / 1000,
    temp: info.temp1 / 10,
  }
  // Mutated in place and signalled manually: a shallowRef keeps Vue from
  // proxying every sample, which matters once the trace is thousands long.
  if (trace.value.length >= TRACE_CAPACITY) trace.value.shift()
  trace.value.push(sample)
  triggerRef(trace)

  for (const listener of listeners) listener(sample)
}

function resetSession(): void {
  deviceInfo.value = null
  basicInfo.value = null
  basicSet.value = null
  systemInfo.value = null
  presets.value = emptyPresets()
  crcErrors.value = 0
  timeouts.value = 0
  staleFrames.value = 0
  lastWriteAt.value = 0
}

async function poll(): Promise<void> {
  const device = dp100.value
  if (!device || !device.opened) return

  try {
    const info = await device.getBasicInfo()
    if (dp100.value !== device) return
    basicInfo.value = info
    pushSample(info)

    if (pollCounter % SETPOINT_POLL_DIVIDER === 0) {
      const set = await device.getBasicSet()
      if (dp100.value !== device) return
      basicSet.value = set
    }
    pollCounter++
    if (pollErrorShown) {
      clearError()
      pollErrorShown = false
    }
  } catch (err) {
    // Ignore errors caused by an intentional or physical disconnect.
    if (dp100.value !== device) return
    setError(err)
    pollErrorShown = true
  } finally {
    if (dp100.value === device) {
      crcErrors.value = device.crcErrors
      timeouts.value = device.timeouts
      staleFrames.value = device.staleFrames
    }
  }
}

function startPolling(): void {
  stopPolling()
  const tick = async () => {
    await poll()
    if (connected.value) pollTimer = setTimeout(tick, pollIntervalMs.value)
  }
  pollTimer = setTimeout(tick, 0)
}

function stopPolling(): void {
  if (pollTimer !== null) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

/**
 * Reads all 10 stored presets. Requests are serialized by the transport, so
 * this can run alongside the polling loop.
 */
async function readAllPresets(device: Dp100): Promise<void> {
  presetsLoading.value = true
  try {
    const next = emptyPresets()
    for (let index = 0; index < Limits.presetCount; index++) {
      next[index] = await device.getBasicSet(index)
      // Fill the table in as answers arrive rather than all at the end.
      if (dp100.value !== device) return
      presets.value = next.slice()
    }
  } finally {
    presetsLoading.value = false
  }
}

async function attach(device: Dp100): Promise<void> {
  await device.open()
  dp100.value = device
  connected.value = true
  resetSession()

  try {
    deviceInfo.value = await device.getDeviceInfo()
    systemInfo.value = await device.getSystemInfo()
    basicSet.value = await device.getBasicSet()
  } catch (err) {
    // Unwind fully: a half-attached session (connected but not polling)
    // would leave the UI claiming a link that does not work.
    stopPolling()
    connected.value = false
    dp100.value = null
    resetSession()
    await device.close().catch(() => undefined)
    throw err
  }
  // Skip the setpoint read on the very first poll tick since we just fetched it.
  pollCounter = 1
  startPolling()

  // Non-fatal: connecting should succeed even if the preset sweep does not.
  void readAllPresets(device).catch((err) => setError(err))
}

function hookDisconnect(): void {
  if (disconnectHooked || !supported) return
  disconnectHooked = true
  navigator.hid.addEventListener('disconnect', (event) => {
    if (dp100.value && event.device === dp100.value.device) {
      stopPolling()
      connected.value = false
      dp100.value = null
      resetSession()
      fail('error.disconnected')
    }
  })
}

export function useDp100() {
  hookDisconnect()

  /** Opens a device the user already granted, without showing the picker. */
  async function reconnectGranted(): Promise<boolean> {
    if (!supported || connected.value) return false
    try {
      const device = await Dp100.findGranted()
      if (!device) return false
      await attach(device)
      return true
    } catch {
      // A granted device can still be busy or unplugged; stay quiet and let
      // the user press connect.
      return false
    }
  }

  async function connect(): Promise<void> {
    if (!supported) {
      fail('error.unsupported')
      return
    }
    busy.value = true
    clearActionError()
    try {
      const device = await Dp100.request()
      if (!device) {
        fail('error.noDeviceSelected')
        return
      }
      await attach(device)
    } catch (err) {
      setError(err)
    } finally {
      busy.value = false
    }
  }

  async function disconnect(): Promise<void> {
    stopPolling()
    connected.value = false
    const device = dp100.value
    dp100.value = null
    resetSession()
    if (device) {
      try {
        await device.close()
      } catch (err) {
        setError(err)
      }
    }
  }

  /** Runs a device write, then refreshes the setpoints. */
  async function withDevice<T>(action: (device: Dp100) => Promise<T>): Promise<T | null> {
    const device = dp100.value
    if (!device) {
      fail('error.notConnected')
      return null
    }
    busy.value = true
    try {
      const result = await action(device)
      clearActionError()
      return result
    } catch (err) {
      setError(err)
      pollErrorShown = false
      return null
    } finally {
      busy.value = false
    }
  }

  /**
   * Writes the setpoints into the active working set (index flag 0x20), which
   * is what actually drives the output. `current.index` comes from the 0x80
   * readback, so the write always lands on whichever slot the device reports
   * as active.
   */
  async function writeSettingsWith(device: Dp100, patch: Partial<BasicSet>): Promise<boolean> {
    const current = basicSet.value
    if (!current) return false
    const next: BasicSet = { ...current, ...patch }
    const accepted = await device.setBasicSet(next)
    basicSet.value = await device.getBasicSet()
    lastWriteAt.value = Date.now()
    return accepted
  }

  /** Forces the device to re-latch `target` (mV) onto the output. */
  async function relatchOutputWith(device: Dp100, target: number): Promise<boolean> {
    await writeSettingsWith(device, { voSet: target > 0 ? target - 1 : 1 })
    return writeSettingsWith(device, { voSet: target })
  }

  /**
   * Applies setpoints and verifies that the output actually followed.
   *
   * On real hardware a single accepted write sometimes updates the stored
   * setpoint without moving the output — the readback then reports the new
   * value while the output stays put, so the write looks successful. Stepping
   * 1 mV away and straight back re-latches it. This runs only when the output
   * is measurably not tracking, so the normal path stays a single write.
   *
   * Held inside a single `withDevice` call so `busy` stays true across the
   * settle window and concurrent writes cannot interleave with re-latching.
   */
  async function applySettings(patch: Partial<BasicSet>): Promise<boolean> {
    if (!basicSet.value) {
      fail('error.noSettings')
      return false
    }
    const ok = await withDevice(async (device) => {
      if (!(await writeSettingsWith(device, patch))) return false

      const set = basicSet.value
      if (!set || set.state !== 1) return true

      await delay(SETTLE_MS)
      if (dp100.value !== device) return false
      const info = await device.getBasicInfo()
      if (outputTracking(set, info)) return true

      return relatchOutputWith(device, set.voSet)
    })
    // The device answers every write with an accept/reject byte. Silently
    // dropping a rejection is what made a failed apply look like a no-op.
    if (ok === false) fail('error.writeRejected')
    return ok === true
  }

  /** Manual recovery for the 出力へ再適用 button. */
  async function reapplyOutput(): Promise<boolean> {
    const current = basicSet.value
    if (!current) {
      fail('error.noSettings')
      return false
    }
    const ok = await withDevice((device) => relatchOutputWith(device, current.voSet))
    if (ok === false) fail('error.writeRejected')
    return ok === true
  }

  async function setOutput(on: boolean): Promise<boolean> {
    return applySettings({ state: on ? 1 : 0 })
  }

  async function reloadPresets(): Promise<void> {
    await withDevice((device) => readAllPresets(device))
  }

  /**
   * Recalls a preset by copying its setpoints into the active working set —
   * the same write the 適用 button performs, which is the only path proven
   * against real hardware (pydp100 drives the output this way).
   *
   * The activation flag (0x80) is deliberately not used. On real hardware it
   * only updates the stored slot: the 0x80 readback then reports the recalled
   * values while the output keeps running on the old ones, so there is no way
   * to tell from the readback that nothing was applied.
   *
   * The output on/off state is carried over unchanged — recalling a preset
   * never energises a switched-off output.
   */
  async function recallPreset(index: number): Promise<boolean> {
    const preset = presets.value[index]
    if (!preset) return false

    const ok = await applySettings({
      voSet: preset.voSet,
      ioSet: preset.ioSet,
      ovpSet: preset.ovpSet,
      ocpSet: preset.ocpSet,
    })
    if (ok) lastPresetRecallAt.value = Date.now()
    return ok
  }

  async function refreshSystemInfo(): Promise<void> {
    await withDevice(async (device) => {
      systemInfo.value = await device.getSystemInfo()
    })
  }


  function clearTrace(): void {
    trace.value = []
    triggerRef(trace)
  }

  function onSample(listener: SampleListener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  return {
    supported,
    connected,
    busy,
    error,
    deviceInfo,
    basicInfo,
    basicSet,
    systemInfo,
    pollIntervalMs,
    trace,
    crcErrors,
    timeouts,
    staleFrames,
    outputOn: computed(() => basicSet.value?.state === 1),
    latest: computed<Sample | null>(() => trace.value[trace.value.length - 1] ?? null),
    /** Output is on but not following the setpoint — see {@link applySettings}. */
    outputStale: computed(() => {
      if (!connected.value) return false
      const set = basicSet.value
      const info = basicInfo.value
      if (!set || !info) return false
      // Give a fresh write time to take effect before flagging it.
      if (Date.now() - lastWriteAt.value < 1500) return false
      return !outputTracking(set, info)
    }),
    lastPresetRecallAt,
    connect,
    disconnect,
    reconnectGranted,
    applySettings,
    reapplyOutput,
    setOutput,
    presets,
    presetsLoading,
    /** Slot whose stored values match the setpoints currently in effect. */
    matchingPreset: computed(() => {
      const current = basicSet.value
      if (!current) return -1
      return presets.value.findIndex((preset) => preset !== null && sameSetpoints(preset, current))
    }),
    reloadPresets,
    recallPreset,
    refreshSystemInfo,
    clearTrace,
    onSample,
  }
}
