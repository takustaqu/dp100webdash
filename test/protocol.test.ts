/**
 * Protocol round-trip checks against real DP100 captures.
 *
 * The device->host frames below are the traces recorded in pydp100's source
 * comments (64-byte HID reports, trailing bytes are stale buffer contents).
 *
 *   node --run test
 */
import { crc16Modbus } from '../src/dp100/crc16'
import {
  Op,
  SetFlag,
  decodeFrame,
  encodeBasicSet,
  encodeFrame,
  parseBasicInfo,
  parseBasicSet,
  parseDeviceInfo,
  parseSystemInfo,
} from '../src/dp100/protocol'

let failures = 0

function check(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a === b) {
    console.log(`  ok   ${name} = ${a}`)
  } else {
    failures++
    console.error(`  FAIL ${name}: expected ${b}, got ${a}`)
  }
}

function hex(text: string): DataView {
  const bytes = new Uint8Array(text.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16)
  return new DataView(bytes.buffer)
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

const CAPTURES = {
  basicInfo:
    'fa300010651400000000ba133f013901cc1302000f2f00000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
  deviceInfo:
    'fa10002841544b2d445031303000ffffffffffff0e000e000b00aa00e235140000c026220a276905e807010a270d000000000000000000000000000000000000',
  systemInfo:
    'fa40000850001a04020201005a34ffffffffffff0e000e000b00aa00e235140000c026220a276905e807010a270d000000000000000000000000000000000000',
  basicSet:
    'fa35000a0000b80be8032477ba1356abd01302002c710e000b00aa00e235140000c026220a276905e807010a270d000000000000000000000000000000000000',
  setResult:
    'fa35000101338813d0072477ba133556d2130100861e0e000b00aa00e235140000c026220a276905e807010a270d000000000000000000000000000000000000',
}

console.log('CRC-16/MODBUS')
// Known vector for the MODBUS variant.
check('crc16("123456789")', crc16Modbus(new TextEncoder().encode('123456789')), 0x4b37)

console.log('\nencodeFrame')
// The exact BASIC_INFO poll frame documented in open_dp100's DP100_Protocol.md.
check('BASIC_INFO request', toHex(encodeFrame(Op.BasicInfo)), 'fb300000310f')
check(
  'BASIC_SET query (active)',
  toHex(encodeFrame(Op.BasicSet, new Uint8Array([SetFlag.Active]))).slice(0, 10),
  'fb35000180',
)
check(
  'BASIC_SET write payload',
  toHex(
    encodeBasicSet(
      { index: 0, state: 1, voSet: 3300, ioSet: 1000, ovpSet: 30500, ocpSet: 5050 },
      SetFlag.Modify,
    ),
  ),
  '2001e40ce8032477ba13',
)

console.log('\ndecodeFrame + parsers')
const basicInfoFrame = decodeFrame(hex(CAPTURES.basicInfo))!
check('basicInfo.op', basicInfoFrame.op, Op.BasicInfo)
const info = parseBasicInfo(basicInfoFrame.data)
check('vin (mV)', info.vin, 5221)
check('vout (mV)', info.vout, 0)
check('iout (mA)', info.iout, 0)
check('voMax (mV)', info.voMax, 5050)
check('temp1 (0.1C)', info.temp1, 319)
check('dc5v (mV)', info.dc5v, 5068)

const deviceInfo = parseDeviceInfo(decodeFrame(hex(CAPTURES.deviceInfo))!.data)
check('deviceType', deviceInfo.deviceType, 'ATK-DP100')
check('hardwareVersion', deviceInfo.hardwareVersion, 1.4)
check('appVersion', deviceInfo.appVersion, 1.4)
check('bootVersion', deviceInfo.bootVersion, 1.1)
check('date', `${deviceInfo.year}-${deviceInfo.month}-${deviceInfo.day}`, '2024-1-10')

const systemInfo = parseSystemInfo(decodeFrame(hex(CAPTURES.systemInfo))!.data)
// 105.0 W is the DP100's rated maximum output power.
check('opp (0.1W)', systemInfo.opp, 1050)
check('opt (0.1C)', systemInfo.opt, 514)
check('backlight', systemInfo.backlight, 80)

const set = parseBasicSet(decodeFrame(hex(CAPTURES.basicSet))!.data)
check('index', set.index, 0)
check('state', set.state, 0)
check('voSet (mV)', set.voSet, 3000)
check('ioSet (mA)', set.ioSet, 1000)
// The documented protocol ceilings: 30.5 V / 5.05 A.
check('ovpSet (mV)', set.ovpSet, 30500)
check('ocpSet (mA)', set.ocpSet, 5050)

check('write ack', decodeFrame(hex(CAPTURES.setResult))!.data[0], 1)

console.log('\nCRC rejection')
const corrupt = hex(CAPTURES.basicInfo)
corrupt.setUint8(5, corrupt.getUint8(5) ^ 0xff)
let threw = false
try {
  decodeFrame(corrupt)
} catch {
  threw = true
}
check('corrupted frame throws', threw, true)

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
