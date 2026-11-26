import assert from 'node:assert/strict'
import { settingsFromFields } from '../src/components/outputFields'
import { outputTracking, updateOutput, type SettingsPatch } from '../src/dp100/output'
import type { BasicSet } from '../src/dp100/protocol'

const initial = { index: 3, state: 1, voSet: 5000, ioSet: 1000, ovpSet: 8000, ocpSet: 2000 }
const info = { vin: 12000, vout: 5000, iout: 0, voMax: 10000, temp1: 250, temp2: 250, dc5v: 5000, outMode: 1, workState: 0 }

function fixture() {
  const device = {
    settings: { ...initial },
    measured: 5000,
    rejectWrite: 0,
    writes: [] as BasicSet[],
    async getBasicSet() { return { ...this.settings } },
    async setBasicSet(next: BasicSet) {
      this.writes.push(next)
      if (this.writes.length === this.rejectWrite) return false
      this.settings = { ...next }
      return true
    },
    async getBasicInfo() { return { ...info, vout: this.measured } },
  }
  const run = (patch: SettingsPatch, manual = false, settle = async () => {}) =>
    updateOutput(device, patch, manual, () => {}, () => {}, settle)
  return { device, run }
}

export async function checkOutput(): Promise<void> {
  const fields = { voSet: 5, ioSet: 1, ovpSet: 8, ocpSet: 2 }
  for (const invalid of ['', NaN, Infinity, -1, 31]) {
    assert.equal(settingsFromFields({ ...fields, ovpSet: invalid }, new Set(['voSet'])), null)
  }
  assert.deepEqual(settingsFromFields({ ...fields, voSet: 0 }, new Set(['voSet'])), { voSet: 0 })

  const off = fixture()
  off.device.settings = { ...initial, index: 5, state: 0, ioSet: 750 }
  await off.run({ voSet: 3000 })
  assert.deepEqual(off.device.writes, [{ ...initial, index: 5, state: 0, ioSet: 750, voSet: 3000 }])

  assert.equal(outputTracking({ ...initial, voSet: 0, ioSet: 0 }, info), false)
  assert.equal(outputTracking({ ...initial, voSet: 0 }, { ...info, vout: 50 }), true)

  const rejected = fixture()
  rejected.device.rejectWrite = 2
  await assert.rejects(rejected.run({ voSet: 0 }), { key: 'error.writeRejected' })
  assert.deepEqual(rejected.device.writes.map(s => s.voSet), [0, 1])

  const stuck = fixture()
  await assert.rejects(stuck.run({ voSet: 0 }), { key: 'error.outputMismatch' })
  assert.deepEqual(stuck.device.writes.map(s => s.voSet), [0, 1, 0])

  const recovered = fixture()
  await recovered.run({ voSet: 0 }, false, async () => {
    if (recovered.device.writes.length === 3) recovered.device.measured = 0
  })
  assert.deepEqual(recovered.device.writes.map(s => s.voSet), [0, 1, 0])

  const changed = fixture()
  await assert.rejects(changed.run({ voSet: 3000 }, false, async () => {
    changed.device.settings.state = 0
  }), { key: 'error.settingsChanged' })
  assert.equal(changed.device.writes.length, 1)

  const delayed = fixture()
  let reads = 0
  delayed.device.getBasicSet = async () => ++reads === 2 ? { ...initial } : { ...delayed.device.settings }
  delayed.device.measured = 6000
  await delayed.run({ voSet: 6000 })
  assert.equal(delayed.device.writes.length, 1)

  const mismatch = fixture()
  mismatch.device.getBasicSet = async () => ({ ...initial })
  await assert.rejects(mismatch.run({ voSet: 6000 }), { key: 'error.readbackMismatch', detail: 'V 6000 mV → 5000 mV' })
  assert.equal(mismatch.device.writes.length, 1)

  const manual = fixture()
  manual.device.rejectWrite = 1
  await assert.rejects(manual.run({}, true), { key: 'error.writeRejected' })
  assert.equal(manual.device.writes.length, 1)
  console.log('  ok   output writes, tracking, recovery and form validation')
}
