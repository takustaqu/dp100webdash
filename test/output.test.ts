import assert from 'node:assert/strict'
import { coalesce, createThrottle, settingsFromFields, settledKeys } from '../src/components/outputFields'
import { outputTracking, updateOutput, type SettingsPatch } from '../src/dp100/output'
import type { BasicSet } from '../src/dp100/protocol'

const initial = { index: 3, state: 1, voSet: 5000, ioSet: 1000, ovpSet: 8000, ocpSet: 2000 }
const info = { vin: 12000, vout: 5000, iout: 0, voMax: 10000, temp1: 250, temp2: 250, dc5v: 5000, outMode: 1, workState: 0 }

function fixture() {
  const device = {
    settings: { ...initial },
    measured: 5000,
    rejectWrite: 0,
    /** Mimics the hardware, which keeps setpoints in 10 mV / 10 mA steps. */
    truncate: false,
    writes: [] as BasicSet[],
    async getBasicSet() { return { ...this.settings } },
    async setBasicSet(next: BasicSet) {
      this.writes.push(next)
      if (this.writes.length === this.rejectWrite) return false
      const keep = (v: number) => this.truncate ? Math.floor(v / 10) * 10 : v
      this.settings = { ...next, voSet: keep(next.voSet), ioSet: keep(next.ioSet), ovpSet: keep(next.ovpSet), ocpSet: keep(next.ocpSet) }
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
  // Voltages go out in the device's 10 mV steps; currents keep 1 mA.
  assert.deepEqual(settingsFromFields({ ...fields, voSet: 9.539, ovpSet: 26.414, ioSet: 1.234 }, new Set(['voSet', 'ovpSet', 'ioSet'])),
    { voSet: 9540, ovpSet: 26410, ioSet: 1234 })

  // Hardware log: a 9539 mV write reads back as 9530 mV. That is a success.
  const truncated = fixture()
  truncated.device.truncate = true
  truncated.device.measured = 9530
  await truncated.run({ voSet: 9539 })
  assert.deepEqual(truncated.device.writes.map(s => s.voSet), [9539])

  // A setpoint above voMax (10 V in the fixture) is refused before any write.
  const tooHigh = fixture()
  await assert.rejects(tooHigh.run({ voSet: 12000 }), { key: 'error.aboveVoMax' })
  assert.equal(tooHigh.device.writes.length, 0)

  // Unverified (live drag) writes: one write, no follow check, no re-latch.
  const quick = fixture()
  let infoReads = 0
  const getInfo = quick.device.getBasicInfo.bind(quick.device)
  quick.device.getBasicInfo = async () => { infoReads++; return getInfo() }
  await updateOutput(quick.device, { voSet: 4000 }, false, () => {}, () => {}, async () => {}, false)
  assert.deepEqual(quick.device.writes.map(s => s.voSet), [4000])
  assert.equal(infoReads, 0)

  // Re-latching steps 1 mV away (the hardware-proven sequence) and back.
  const relatch = fixture()
  relatch.device.truncate = true
  relatch.device.measured = 0
  await assert.rejects(relatch.run({}, true), { key: 'error.outputMismatch' })
  assert.deepEqual(relatch.device.writes.map(s => s.voSet), [4999, 5000])

  // Re-latching from 0 V must still move the setpoint after truncation.
  const fromZero = fixture()
  fromZero.device.truncate = true
  fromZero.device.settings = { ...initial, voSet: 0 }
  fromZero.device.measured = 0
  await fromZero.run({}, true)
  assert.deepEqual(fromZero.device.writes.map(s => s.voSet), [10, 0])

  // Live apply: triggers during a write collapse into one rerun with the newest value.
  const sent: number[] = []
  let value = 1
  let release: () => void = () => {}
  const run = coalesce(async () => {
    sent.push(value)
    if (sent.length === 1) await new Promise<void>((resolve) => { release = resolve })
  })
  const first = run()
  value = 2; void run()
  value = 3; void run()
  release()
  await first
  assert.deepEqual(sent, [1, 3])

  // A drag (input every ~16 ms) must still write while it continues.
  let fired = 0
  const throttle = createThrottle(() => { fired++ }, 40)
  for (let i = 0; i < 12; i++) { throttle.schedule(); await new Promise((r) => setTimeout(r, 16)) }
  throttle.cancel()
  assert.ok(fired >= 3, `throttle fired ${fired} times during a 190 ms drag`)
  throttle.now()
  assert.equal(fired >= 4, true)

  // A field edited again during the write stays pending; untouched ones settle.
  assert.deepEqual(settledKeys({ voSet: 5000, ioSet: 1000 }, { voSet: 6000, ioSet: 1000 }), ['ioSet'])
  assert.deepEqual(settledKeys({ voSet: 5000 }, null), [])

  const off = fixture()
  off.device.settings = { ...initial, index: 5, state: 0, ioSet: 750 }
  await off.run({ voSet: 3000 })
  assert.deepEqual(off.device.writes, [{ ...initial, index: 5, state: 0, ioSet: 750, voSet: 3000 }])

  assert.equal(outputTracking({ ...initial, voSet: 0, ioSet: 0 }, info), false)
  assert.equal(outputTracking({ ...initial, voSet: 0 }, { ...info, vout: 50 }), true)

  const rejected = fixture()
  rejected.device.rejectWrite = 2
  await assert.rejects(rejected.run({ voSet: 0 }), { key: 'error.writeRejected' })
  assert.deepEqual(rejected.device.writes.map(s => s.voSet), [0, 10])

  const stuck = fixture()
  await assert.rejects(stuck.run({ voSet: 0 }), { key: 'error.outputMismatch' })
  assert.deepEqual(stuck.device.writes.map(s => s.voSet), [0, 10, 0])

  const recovered = fixture()
  await recovered.run({ voSet: 0 }, false, async () => {
    if (recovered.device.writes.length === 3) recovered.device.measured = 0
  })
  assert.deepEqual(recovered.device.writes.map(s => s.voSet), [0, 10, 0])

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
