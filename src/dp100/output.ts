import type { Dp100 } from './device'
import type { BasicInfo, BasicSet } from './protocol'

type OutputDevice = Pick<Dp100, 'getBasicSet' | 'setBasicSet' | 'getBasicInfo'>
export type SettingsPatch = Partial<Omit<BasicSet, 'index'>>

export class OutputError extends Error {
  constructor(readonly key: 'error.writeRejected' | 'error.outputMismatch' | 'error.settingsChanged' | 'error.readbackMismatch' | 'error.aboveVoMax', readonly detail = '') {
    super(key)
  }
}

export function outputTracking(set: BasicSet, info: BasicInfo): boolean {
  if (set.state !== 1) return true
  const difference = info.vout - set.voSet
  if (Math.abs(difference) <= Math.max(50, set.voSet * 0.05)) return true
  // Current limiting and insufficient input voltage only explain an undershoot.
  return difference < 0 && (
    (info.voMax > 0 && set.voSet > info.voMax) || info.iout >= set.ioSet * 0.95
  )
}

/** Checks the live slot before each write. Recovery stops if the front panel changed it. */
export async function updateOutput(
  device: OutputDevice,
  patch: SettingsPatch,
  manualRecovery: boolean,
  checkSession: () => void,
  publish: (set: BasicSet) => void,
  settle: () => Promise<void>,
  /**
   * False skips waiting for the output to follow (and any re-latch). Live
   * slider drags use it so each write costs ~110 ms instead of 350 ms+; the
   * release then sends a verified write.
   */
  verify = true,
): Promise<void> {
  async function read(): Promise<BasicSet> {
    checkSession()
    const set = await device.getBasicSet()
    checkSession()
    publish(set)
    return set
  }

  async function write(current: BasicSet, changes: SettingsPatch): Promise<BasicSet> {
    checkSession()
    const next = { ...current, ...changes }
    if (!(await device.setBasicSet(next))) throw new OutputError('error.writeRejected')
    let actual = await read()
    // An ACK can precede the updated readback. Retry only the read, and only
    // when the entire previous snapshot is intact and the output state agrees.
    if (!applied(next, actual) && sameSettings(current, actual) && next.state === actual.state) {
      await settle()
      actual = await read()
    }
    if (!applied(next, actual)) throw new OutputError('error.readbackMismatch', differences(next, actual))
    return actual
  }

  /**
   * Hardware: with no load, a downward step takes up to ~500 ms to settle,
   * so one check after a single settle window re-latched outputs that were
   * merely still moving. Check a few windows before giving up.
   */
  async function tracking(set: BasicSet): Promise<boolean> {
    for (let attempt = 0; attempt < TRACKING_ATTEMPTS; attempt++) {
      await settle()
      checkSession()
      const info = await device.getBasicInfo()
      checkSession()
      if (outputTracking(set, info)) return true
    }
    return false
  }

  let current = await read()
  if (!manualRecovery) {
    // The output cannot exceed voMax (set by the input voltage), so such a
    // setpoint would only leave the output short of the target.
    if (patch.voSet !== undefined && patch.voSet > current.voSet) {
      checkSession()
      const { voMax } = await device.getBasicInfo()
      checkSession()
      if (voMax > 0 && patch.voSet > voMax) {
        throw new OutputError('error.aboveVoMax', `${(patch.voSet / 1000).toFixed(2)} V > ${(voMax / 1000).toFixed(2)} V`)
      }
    }
    current = await write(current, patch)
    if (!verify || current.state !== 1 || await tracking(current)) return
  }
  if (current.state !== 1) return

  const target = current.voSet
  const live = await read()
  if (!sameSettings(current, live)) throw new OutputError('error.settingsChanged', differences(current, live))
  // The 1 mV step is the sequence proven on hardware. From 0 V it would
  // truncate back to 0, so step a full resolution unit up instead.
  const stepped = await write(live, { voSet: target > 0 ? target - 1 : RESOLUTION })
  // The readback following the step is also the live base for the restore.
  const restored = await write(stepped, { voSet: target })
  if (!(await tracking(restored))) throw new OutputError('error.outputMismatch')
}

/**
 * The DP100 stores setpoints truncated to 10 units (observed on hardware:
 * a 9539 mV write reads back as 9530 mV). Writes are compared against that.
 */
const RESOLUTION = 10

/** Settle windows (250 ms each in the app) to wait for the output to follow. */
const TRACKING_ATTEMPTS = 4

function truncated(value: number): number {
  return Math.floor(value / RESOLUTION) * RESOLUTION
}

/** True when `actual` is what the device keeps after accepting `expected`. */
function applied(expected: BasicSet, actual: BasicSet): boolean {
  const keys = ['voSet', 'ioSet', 'ovpSet', 'ocpSet'] as const
  return expected.index === actual.index && expected.state === actual.state &&
    keys.every((key) => actual[key] === expected[key] || actual[key] === truncated(expected[key]))
}

function sameSettings(a: BasicSet, b: BasicSet): boolean {
  return a.index === b.index && a.state === b.state && a.voSet === b.voSet &&
    a.ioSet === b.ioSet && a.ovpSet === b.ovpSet && a.ocpSet === b.ocpSet
}

function differences(expected: BasicSet, actual: BasicSet): string {
  const fields = [
    ['index', '#', ''], ['state', 'ON/OFF', ''], ['voSet', 'V', ' mV'],
    ['ioSet', 'I', ' mA'], ['ovpSet', 'OVP', ' mV'], ['ocpSet', 'OCP', ' mA'],
  ] as const
  return fields.filter(([key]) => expected[key] !== actual[key])
    .map(([key, label, unit]) => `${label} ${expected[key]}${unit} → ${actual[key]}${unit}`).join(', ')
}
