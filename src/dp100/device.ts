/**
 * WebHID transport for the DP100.
 *
 * Requests are serialized: the device answers one interrupt-IN frame per
 * interrupt-OUT frame, so overlapping requests would race for responses.
 */
import {
  CrcError,
  DP100_PRODUCT_ID,
  DP100_VENDOR_ID,
  Op,
  REPORT_ID,
  REPORT_LENGTH,
  SetFlag,
  decodeFrame,
  encodeBasicSet,
  encodeFrame,
  parseBasicInfo,
  parseBasicSet,
  parseDeviceInfo,
  parseSystemInfo,
  type BasicInfo,
  type BasicSet,
  type DeviceInfo,
  type Frame,
  type SystemInfo,
} from './protocol'

export const DP100_FILTERS: HIDDeviceFilter[] = [
  { vendorId: DP100_VENDOR_ID, productId: DP100_PRODUCT_ID },
]

/**
 * Frame-level tracing, off by default. Enable from the browser console with
 * `localStorage.dp100Debug = '1'` and reload; every frame is then logged as
 * hex, which is the only practical way to diagnose firmware quirks.
 */
const DEBUG = (() => {
  try {
    return localStorage.getItem('dp100Debug') === '1'
  } catch {
    return false
  }
})()

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')
}

/**
 * Minimum gap between a setpoint write and the next setpoint read.
 *
 * Measured on hardware: a BASIC_SET read (0x35) sent within ~20 ms of an
 * acknowledged write leaves the new values stored and readable, but the live
 * output never moves to them (2/12 followed with a ~3 ms gap, 8/10 at 20 ms,
 * 10/10 from 50 ms). Measurement reads (0x30) are unaffected. This is the
 * "write accepted but output stays put" behaviour once blamed on the
 * firmware, and it is why re-latching only helped by chance.
 */
const READ_AFTER_WRITE_MS = 100

export class TimeoutError extends Error {
  constructor(op: number) {
    super(`Timed out waiting for a response to opcode 0x${op.toString(16)}`)
    this.name = 'TimeoutError'
  }
}

interface Pending {
  op: number
  /**
   * Expected payload length. Opcode alone cannot disambiguate: a BASIC_SET
   * read response (len 10) and a write ack (len 1) share opcode 0x35, so a
   * late response from a timed-out request could otherwise resolve the next
   * request of the same opcode with the wrong kind of frame.
   */
  expectLen?: number
  resolve: (frame: Frame) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class Dp100 {
  readonly device: HIDDevice

  /** Counters surfaced in the UI to make link quality visible. */
  crcErrors = 0
  timeouts = 0
  /** Late or mismatched responses that were dropped as stale. */
  staleFrames = 0

  private pending: Pending | null = null
  /** When the last setpoint write was acknowledged (performance.now()). */
  private lastSetpointWriteAt = -Infinity
  private chain: Promise<unknown> = Promise.resolve()

  constructor(device: HIDDevice) {
    this.device = device
  }

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'hid' in navigator
  }

  /** Reopens a device the user already granted access to, if one is present. */
  static async findGranted(): Promise<Dp100 | null> {
    if (!Dp100.isSupported()) return null
    const devices = await navigator.hid.getDevices()
    const match = devices.find(
      (d) => d.vendorId === DP100_VENDOR_ID && d.productId === DP100_PRODUCT_ID,
    )
    return match ? new Dp100(match) : null
  }

  /** Shows the browser device picker. Returns null when the user cancels. */
  static async request(): Promise<Dp100 | null> {
    const devices = await navigator.hid.requestDevice({ filters: DP100_FILTERS })
    return devices.length > 0 ? new Dp100(devices[0]) : null
  }

  get opened(): boolean {
    return this.device.opened
  }

  async open(): Promise<void> {
    if (!this.device.opened) await this.device.open()
    this.device.addEventListener('inputreport', this.handleInputReport)
  }

  async close(): Promise<void> {
    this.device.removeEventListener('inputreport', this.handleInputReport)
    this.failPending(new Error('Device closed'))
    if (this.device.opened) await this.device.close()
  }

  private handleInputReport = (event: HIDInputReportEvent): void => {
    if (DEBUG) {
      const raw = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)
      const len = raw.length >= 4 ? Math.min(raw.length, 4 + raw[3] + 2) : raw.length
      console.debug('DP100 rx', hex(raw.subarray(0, len)))
    }
    let frame: Frame | null
    try {
      frame = decodeFrame(event.data)
    } catch (error) {
      if (error instanceof CrcError) {
        this.crcErrors++
        return
      }
      throw error
    }
    if (!frame) return

    const pending = this.pending
    if (!pending) return
    if (frame.op !== pending.op) return
    if (pending.expectLen !== undefined && frame.data.length !== pending.expectLen) {
      // Same opcode but the wrong shape: a stale answer to an earlier,
      // timed-out request. Dropping it keeps the request/response pairing
      // from slipping out of step.
      this.staleFrames++
      if (DEBUG) console.debug('DP100 stale frame dropped', { op: frame.op, len: frame.data.length })
      return
    }
    clearTimeout(pending.timer)
    this.pending = null
    pending.resolve(frame)
  }

  private failPending(error: Error): void {
    const pending = this.pending
    if (!pending) return
    clearTimeout(pending.timer)
    this.pending = null
    pending.reject(error)
  }

  /** Sends one frame and waits for the matching response. */
  private request(op: number, data?: Uint8Array, expectLen?: number, timeoutMs = 1000): Promise<Frame> {
    const isSetpointRead = op === Op.BasicSet && expectLen === 10
    const isSetpointWrite = op === Op.BasicSet && expectLen === 1
    const task = async (): Promise<Frame> => {
      if (!this.device.opened) throw new Error('Device is not open')
      // Waiting inside the queue keeps any other request from slipping in
      // between and resetting the gap.
      if (isSetpointRead) {
        const wait = this.lastSetpointWriteAt + READ_AFTER_WRITE_MS - performance.now()
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
      }

      const response = new Promise<Frame>((resolve, reject) => {
        this.pending = {
          op,
          expectLen,
          resolve,
          reject,
          timer: setTimeout(() => {
            this.timeouts++
            this.failPending(new TimeoutError(op))
          }, timeoutMs),
        }
      })

      try {
        const frame = encodeFrame(op, data)
        if (frame.length > REPORT_LENGTH) {
          throw new RangeError(`Encoded frame exceeds ${REPORT_LENGTH}-byte HID report`)
        }
        const report = new Uint8Array(REPORT_LENGTH)
        report.set(frame)
        if (DEBUG) console.debug('DP100 tx', hex(frame))
        await this.device.sendReport(REPORT_ID, report)
      } catch (error) {
        this.failPending(error as Error)
        throw error
      }
      const answer = await response
      if (isSetpointWrite) this.lastSetpointWriteAt = performance.now()
      return answer
    }

    const next = this.chain.then(task, task)
    this.chain = next.catch(() => undefined)
    return next
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return parseDeviceInfo((await this.request(Op.DeviceInfo, undefined, 40)).data)
  }

  async getBasicInfo(): Promise<BasicInfo> {
    return parseBasicInfo((await this.request(Op.BasicInfo, undefined, 16)).data)
  }

  /**
   * Reads a preset. Omit `index` to read the active one.
   * The device stores 10 presets (0..9).
   */
  async getBasicSet(index?: number): Promise<BasicSet> {
    const selector = index === undefined ? SetFlag.Active : index & 0x0f
    const frame = await this.request(Op.BasicSet, new Uint8Array([selector]), 10)
    return parseBasicSet(frame.data)
  }

  /**
   * Writes the setpoints into the addressed slot (index flag 0x20).
   *
   * The activation flag (0xA0) is deliberately not offered: on real hardware
   * it updates the stored slot without moving the live output, and the 0x80
   * readback still reports the new values, so the failure is undetectable.
   */
  async setBasicSet(set: BasicSet): Promise<boolean> {
    const frame = await this.request(Op.BasicSet, encodeBasicSet(set, SetFlag.Modify), 1)
    return frame.data[0] === 1
  }

  async getSystemInfo(): Promise<SystemInfo> {
    // Length left open: 8 on real hardware, 6 in the reference docs.
    return parseSystemInfo((await this.request(Op.SystemInfo)).data)
  }
}
