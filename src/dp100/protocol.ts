/**
 * DP100 (Alientek ATK-DP100) USB-HID protocol.
 *
 * Frame layout (little endian throughout):
 *
 *   | 0         | 1      | 2        | 3   | 4 .. 4+len-1 | +0  | +1  |
 *   | direction | opcode | reserved | len | data         | crc lo | crc hi |
 *
 * direction is 0xFB host->device and 0xFA device->host.
 * The CRC covers bytes 0 .. 4+len-1.
 *
 * Ported from https://github.com/palzhj/pydp100, cross-checked against
 * https://github.com/lessu/open_dp100 (DP100_Protocol.md).
 */
import { crc16Modbus } from './crc16'

export const DP100_VENDOR_ID = 0x2e3c
export const DP100_PRODUCT_ID = 0xaf01

/** DP100 always uses 64-byte reports without a report ID. */
export const REPORT_ID = 0
export const REPORT_LENGTH = 64

export const DIR_H2D = 0xfb
export const DIR_D2H = 0xfa

export const Op = {
  DeviceInfo: 0x10,
  BasicInfo: 0x30,
  BasicSet: 0x35,
  SystemInfo: 0x40,
  /** Unimplemented: the guessed payload layout was rejected by real hardware. */
  SystemSet: 0x45,
  ScanOut: 0x50,
  SerialOut: 0x55,
  Disconnect: 0x80,
} as const

/** High nibble flags on the `index` byte of a BasicSet frame. */
export const SetFlag = {
  /** Write the values into the addressed preset (and apply them live). */
  Modify: 0x20,
  /** Read: query the active preset. Write: make the addressed preset active. */
  Active: 0x80,
} as const

/** Hardware ceilings of the DP100 (30.5 V / 5.05 A / 105 W). */
export const Limits = {
  voltageMax: 30_500, // mV
  currentMax: 5_050, // mA
  ovpMax: 30_500, // mV
  ocpMax: 5_050, // mA
  presetCount: 10,
} as const

export interface Frame {
  op: number
  sequence: number
  data: Uint8Array
}

export interface DeviceInfo {
  deviceType: string
  hardwareVersion: number
  appVersion: number
  bootVersion: number
  runArea: number
  serial: string
  year: number
  month: number
  day: number
}

export interface BasicInfo {
  /** Input voltage, mV. */
  vin: number
  /** Output voltage readback, mV. */
  vout: number
  /** Output current readback, mA. */
  iout: number
  /** Highest output voltage the present input can support, mV. */
  voMax: number
  /** System temperature, 0.1 degC. */
  temp1: number
  /** Secondary temperature, 0.1 degC (signed). */
  temp2: number
  /** Internal 5 V rail, mV. */
  dc5v: number
  outMode: number
  workState: number
}

export interface BasicSet {
  /** Preset slot 0..9 (flags are masked off on read). */
  index: number
  /** Output enable, 0 = off, 1 = on. */
  state: number
  /** Output voltage setpoint, mV. */
  voSet: number
  /** Output current setpoint, mA. */
  ioSet: number
  /** Over-voltage protection, mV. */
  ovpSet: number
  /** Over-current protection, mA. */
  ocpSet: number
}

export interface SystemInfo {
  /** Backlight level. */
  backlight: number
  /** Over-power protection, 0.1 W. */
  opp: number
  /** Over-temperature protection, 0.1 degC. */
  opt: number
  /** Buzzer volume. */
  volume: number
  /** Raw payload, so the UI can show unverified fields verbatim. */
  raw: Uint8Array
}

export function encodeFrame(op: number, data: Uint8Array = new Uint8Array(0)): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(4 + data.length + 2)
  frame[0] = DIR_H2D
  frame[1] = op & 0xff
  frame[2] = 0x00
  frame[3] = data.length & 0xff
  frame.set(data, 4)

  const crc = crc16Modbus(frame.subarray(0, 4 + data.length))
  frame[4 + data.length] = crc & 0xff
  frame[5 + data.length] = (crc >> 8) & 0xff
  return frame
}

export class CrcError extends Error {
  constructor() {
    super('CRC mismatch in received frame')
    this.name = 'CrcError'
  }
}

/**
 * Parses an inbound HID report. Returns null for reports that are not
 * device->host frames; throws {@link CrcError} when the checksum fails.
 */
export function decodeFrame(report: DataView): Frame | null {
  if (report.byteLength < 6) return null
  if (report.getUint8(0) !== DIR_D2H) return null

  const length = report.getUint8(3)
  if (report.byteLength < 4 + length + 2) return null

  const bytes = new Uint8Array(report.buffer, report.byteOffset, 4 + length + 2)
  // The trailing CRC makes the whole frame check out to zero.
  if (crc16Modbus(bytes) !== 0) throw new CrcError()

  return {
    op: report.getUint8(1),
    sequence: report.getUint8(2),
    data: bytes.slice(4, 4 + length),
  }
}

function view(data: Uint8Array, minLength: number, name: string): DataView {
  if (data.byteLength < minLength) {
    throw new RangeError(`${name} payload too short: expected >= ${minLength} bytes, got ${data.byteLength}`)
  }
  return new DataView(data.buffer, data.byteOffset, data.byteLength)
}

export function parseDeviceInfo(data: Uint8Array): DeviceInfo {
  const dv = view(data, 40, 'DeviceInfo')
  const nameBytes = data.subarray(0, 16)
  const nul = nameBytes.indexOf(0)
  return {
    deviceType: new TextDecoder().decode(nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes),
    // The device reports 11 for version 1.1.
    hardwareVersion: dv.getUint16(16, true) / 10,
    appVersion: dv.getUint16(18, true) / 10,
    bootVersion: dv.getUint16(20, true) / 10,
    runArea: dv.getUint16(22, true),
    serial: Array.from(data.subarray(24, 36), (b) => b.toString(16).padStart(2, '0')).join(''),
    year: dv.getUint16(36, true),
    month: dv.getUint8(38),
    day: dv.getUint8(39),
  }
}

export function parseBasicInfo(data: Uint8Array): BasicInfo {
  const dv = view(data, 16, 'BasicInfo')
  return {
    vin: dv.getUint16(0, true),
    vout: dv.getUint16(2, true),
    iout: dv.getUint16(4, true),
    voMax: dv.getUint16(6, true),
    temp1: dv.getUint16(8, true),
    temp2: dv.getInt16(10, true),
    dc5v: dv.getUint16(12, true),
    outMode: dv.getUint8(14),
    workState: dv.getUint8(15),
  }
}

export function parseBasicSet(data: Uint8Array): BasicSet {
  const dv = view(data, 10, 'BasicSet')
  return {
    index: dv.getUint8(0) & 0x0f,
    state: dv.getUint8(1),
    voSet: dv.getUint16(2, true),
    ioSet: dv.getUint16(4, true),
    ovpSet: dv.getUint16(6, true),
    ocpSet: dv.getUint16(8, true),
  }
}

export function encodeBasicSet(set: BasicSet, flags: number): Uint8Array {
  const data = new Uint8Array(10)
  const dv = view(data, 10, 'BasicSet')
  dv.setUint8(0, (set.index & 0x0f) | flags)
  dv.setUint8(1, set.state ? 1 : 0)
  dv.setUint16(2, set.voSet, true)
  dv.setUint16(4, set.ioSet, true)
  dv.setUint16(6, set.ovpSet, true)
  dv.setUint16(8, set.ocpSet, true)
  return data
}

/**
 * SYSTEM_INFO payload.
 *
 * pydp100 and open_dp100 read this as a packed 6-byte struct
 * (blk@0, opp@1, opt@3, vol@5), but real captures carry `len = 8` and that
 * reading yields nonsense: the sample `50 00 1a 04 02 02 01 00` decodes to
 * OPP = 665.6 W. With the natural C alignment of
 * `{u8 blk; u16 opp; u16 opt; u8 vol;}` (offsets 0/2/4/6, size 8) the same
 * bytes give OPP = 105.0 W, which is exactly the DP100's rated maximum.
 *
 * Falls back to the packed layout if a device ever reports only 6 bytes.
 */
export function parseSystemInfo(data: Uint8Array): SystemInfo {
  const dv = view(data, 6, 'SystemInfo')
  const aligned = data.length >= 8
  return {
    backlight: dv.getUint8(0),
    opp: dv.getUint16(aligned ? 2 : 1, true),
    opt: dv.getUint16(aligned ? 4 : 3, true),
    volume: dv.getUint8(aligned ? 6 : 5),
    raw: data.slice(),
  }
}

/**
 * Only partially reverse engineered — the UI shows the raw value alongside.
 * Mode 2 appears in captures taken with the output switched off.
 */
export function outModeKey(mode: number): 'cc' | 'cv' | 'off' | 'unknown' {
  switch (mode) {
    case 0:
      return 'cc'
    case 1:
      return 'cv'
    case 2:
      return 'off'
    default:
      return 'unknown'
  }
}
