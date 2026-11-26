import type { Dp100 } from './device'
import type { BasicInfo, BasicSet } from './protocol'

type OutputDevice = Pick<Dp100, 'getBasicSet' | 'setBasicSet' | 'getBasicInfo'>
export type SettingsPatch = Partial<Omit<BasicSet, 'index'>>

export class OutputError extends Error {
  constructor(readonly key: 'error.writeRejected' | 'error.outputMismatch' | 'error.settingsChanged' | 'error.readbackMismatch', readonly detail = '') {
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
    if (!sameSettings(next, actual) && sameSettings(current, actual) && next.state === actual.state) {
      await settle()
      actual = await read()
    }
    if (!sameSettings(next, actual)) throw new OutputError('error.readbackMismatch', differences(next, actual))
    return actual
  }

  async function tracking(set: BasicSet): Promise<boolean> {
    await settle()
    checkSession()
    const info = await device.getBasicInfo()
    checkSession()
    return outputTracking(set, info)
  }

  let current = await read()
  if (!manualRecovery) {
    current = await write(current, patch)
    if (current.state !== 1 || await tracking(current)) return
  }
  if (current.state !== 1) return

  const target = current.voSet
  const live = await read()
  if (!sameSettings(current, live)) throw new OutputError('error.settingsChanged', differences(current, live))
  const stepped = await write(live, { voSet: target > 0 ? target - 1 : 1 })
  // The readback following the step is also the live base for the restore.
  const restored = await write(stepped, { voSet: target })
  if (!(await tracking(restored))) throw new OutputError('error.outputMismatch')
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
