import assert from 'node:assert/strict'
import { Dp100 } from '../src/dp100/device'
import { crc16Modbus } from '../src/dp100/crc16'
import { DIR_D2H, Op } from '../src/dp100/protocol'

/** Answers every request at once and records when each frame was sent. */
function fakeHid() {
  let listener: ((event: { data: DataView }) => void) | null = null
  const sent: Array<{ op: number; len: number; at: number }> = []
  const reply = (op: number, data: number[]) => {
    const frame = [DIR_D2H, op, 0, data.length, ...data]
    const crc = crc16Modbus(new Uint8Array(frame))
    frame.push(crc & 0xff, crc >> 8)
    listener?.({ data: new DataView(new Uint8Array(frame).buffer) })
  }
  const device = {
    opened: true,
    async open() {},
    async close() {},
    addEventListener(_: string, fn: typeof listener) { listener = fn },
    removeEventListener() { listener = null },
    async sendReport(_: number, report: Uint8Array) {
      const op = report[1], len = report[3]
      sent.push({ op, len, at: performance.now() })
      queueMicrotask(() => {
        if (op === Op.BasicSet && len === 10) reply(op, [1])
        else if (op === Op.BasicSet) reply(op, [0, 1, 0x88, 0x13, 0xe8, 0x03, 0x24, 0x77, 0xba, 0x13])
        else reply(op, new Array(16).fill(0))
      })
    },
  }
  return { device, sent }
}

const set = { index: 0, state: 1, voSet: 5000, ioSet: 1000, ovpSet: 30500, ocpSet: 5050 }

export async function checkDevice(): Promise<void> {
  const { device, sent } = fakeHid()
  const dp100 = new Dp100(device as unknown as HIDDevice)
  await dp100.open()

  // Hardware: a setpoint read right after a write stops the output following.
  await dp100.setBasicSet(set)
  await dp100.getBasicSet()
  const [write, read] = sent
  assert.ok(read.at - write.at >= 95, `setpoint read only ${read.at - write.at} ms after write`)

  // A read queued behind the write still waits, and measurement reads do not.
  sent.length = 0
  const pending = [dp100.setBasicSet(set), dp100.getBasicInfo(), dp100.getBasicSet()]
  await Promise.all(pending)
  assert.ok(sent[1].at - sent[0].at < 50, 'measurement read was delayed')
  assert.ok(sent[2].at - sent[0].at >= 95, 'queued setpoint read was not delayed')

  // Reads with no write before them are not slowed down.
  sent.length = 0
  const fresh = new Dp100(fakeHid().device as unknown as HIDDevice)
  await fresh.open()
  const started = performance.now()
  await fresh.getBasicSet()
  assert.ok(performance.now() - started < 50, 'first setpoint read was delayed')
  console.log('  ok   setpoint reads wait 100 ms after a write')
}
