// ABOUTME: CRC-16/IBM (polynomial 0xA001 reflected, initial value 0) as Teltonika uses for TCP packets.
// ABOUTME: It covers the data field: from the codec id up to and including the second record count.

export function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}
