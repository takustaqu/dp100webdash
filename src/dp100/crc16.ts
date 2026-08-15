/**
 * CRC-16/MODBUS (poly 0x8005 reflected = 0xA001, init 0xFFFF, no final xor).
 *
 * pydp100 uses `crcmod.mkCrcFun(0x18005, rev=True, initCrc=0xFFFF, xorOut=0x0000)`,
 * which is exactly this variant.
 */
const TABLE = /* @__PURE__ */ (() => {
  const table = new Uint16Array(256)
  for (let i = 0; i < 256; i++) {
    let value = i
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? (value >>> 1) ^ 0xa001 : value >>> 1
    }
    table[i] = value
  }
  return table
})()

export function crc16Modbus(data: Uint8Array): number {
  let crc = 0xffff
  for (let i = 0; i < data.length; i++) {
    crc = (crc >>> 8) ^ TABLE[(crc ^ data[i]) & 0xff]
  }
  return crc & 0xffff
}
