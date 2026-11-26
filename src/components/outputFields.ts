import { Limits, type BasicSet } from '../dp100/protocol'

export type FieldKey = 'voSet' | 'ioSet' | 'ovpSet' | 'ocpSet'
type Fields = Record<FieldKey, number | string>

export function settingsFromFields(fields: Fields, edited: ReadonlySet<FieldKey>) {
  const limits = { voSet: Limits.voltageMax, ioSet: Limits.currentMax, ovpSet: Limits.ovpMax, ocpSet: Limits.ocpMax }
  const patch: Partial<Pick<BasicSet, FieldKey>> = {}
  for (const key of Object.keys(limits) as FieldKey[]) {
    const value = fields[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > limits[key] / 1000) {
      return null
    }
    if (edited.has(key)) patch[key] = Math.round(value * 1000)
  }
  return patch
}
