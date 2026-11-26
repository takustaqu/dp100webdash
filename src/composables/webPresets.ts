import { ref } from 'vue'
import { Limits, type BasicSet } from '../dp100/protocol'

export type Setpoints = Pick<BasicSet, 'voSet' | 'ioSet' | 'ovpSet' | 'ocpSet'>
export interface CurrentWarning { enabled: boolean; threshold: number | null }
export interface WebPreset { name: string; settings: Setpoints; warning: CurrentWarning }

const warningKey = 'dp100.currentWarning.v1'
const presetsKey = 'dp100.webPresets.v1'
const defaults: CurrentWarning = { enabled: false, threshold: null }

function load(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}

function inRange(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
}

function validWarning(value: unknown): value is CurrentWarning {
  if (!value || typeof value !== 'object' || !('enabled' in value) || !('threshold' in value)) return false
  return typeof value.enabled === 'boolean' && (
    (!value.enabled && value.threshold === null) || (inRange(value.threshold, Limits.currentMax) && value.threshold > 0)
  )
}

function validPreset(value: unknown): value is WebPreset {
  if (!value || typeof value !== 'object' || !('name' in value) || typeof value.name !== 'string' ||
      !value.name.trim() || !('warning' in value) || !validWarning(value.warning) || !('settings' in value)) return false
  const s = value.settings
  return !!s && typeof s === 'object' && 'voSet' in s && inRange(s.voSet, Limits.voltageMax) &&
    'ioSet' in s && inRange(s.ioSet, Limits.currentMax) && 'ovpSet' in s && inRange(s.ovpSet, Limits.ovpMax) &&
    'ocpSet' in s && inRange(s.ocpSet, Limits.ocpMax)
}

const savedWarning = load(warningKey)
export const currentWarning = ref<CurrentWarning>(validWarning(savedWarning) ? savedWarning : defaults)
const savedPresets = load(presetsKey)
export const webPresets = ref<WebPreset[]>(Array.isArray(savedPresets) ? savedPresets.filter(validPreset) : [])
export const warningActive = ref(false)
export const warningStorageFailed = ref(false)
let aboveSince: number | null = null

export function resetWarning(): void {
  aboveSince = null
  warningActive.value = false
}

export function observeCurrent(ma: number, time: number): void {
  const { enabled, threshold } = currentWarning.value
  if (!enabled || threshold === null || ma < threshold) return resetWarning()
  aboveSince ??= time
  warningActive.value = time - aboveSince >= 1000
}

export function setCurrentWarning(warning: CurrentWarning): void {
  if (!validWarning(warning)) return
  currentWarning.value = { ...warning }
  resetWarning()
  try {
    localStorage.setItem(warningKey, JSON.stringify(warning))
    warningStorageFailed.value = false
  } catch { warningStorageFailed.value = true }
}

export function setpointsOf({ voSet, ioSet, ovpSet, ocpSet }: Setpoints): Setpoints {
  return { voSet, ioSet, ovpSet, ocpSet }
}

// Commit to storage before updating the list so a failed save can be retried.
export function storeWebPresets(next: WebPreset[]): void {
  localStorage.setItem(presetsKey, JSON.stringify(next))
  webPresets.value = next
}
