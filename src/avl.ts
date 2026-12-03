// ABOUTME: Decodes Teltonika AVL packets (Codec 8, 8 Extended, 16) from TCP and UDP framing into src/types.ts shapes.
// ABOUTME: Lenient on purpose: a broken packet returns the records that parsed plus a warning for each problem found.

import { Reader, latin1Text } from './bytes.ts';
import { crc16 } from './crc.ts';
import { CODEC_8, CODEC_8E, CODEC_16 } from './types.ts';
import type { AvlCodec, AvlPacket, AvlRecord, Crc, Gps, ImeiPacket, IoElement } from './types.ts';

/** TCP framing: preamble, data field length, data field, CRC. */
const TCP_HEADER = 12;

function hex(value: number, width = 2): string {
  return value.toString(16).toUpperCase().padStart(width, '0');
}

function asAvlCodec(id: number): AvlCodec {
  if (id === CODEC_8 || id === CODEC_8E || id === CODEC_16) return id;
  throw new Error(`Unsupported AVL codec id 0x${hex(id)}: expected 0x08, 0x8E or 0x10`);
}

function readValue(reader: Reader, size: number): number | bigint {
  if (size === 1) return reader.u8();
  if (size === 2) return reader.u16();
  if (size === 4) return reader.u32();
  return reader.u64();
}

function decodeGps(reader: Reader): Gps {
  return {
    longitude: reader.i32() / 1e7,
    latitude: reader.i32() / 1e7,
    altitude: reader.i16(),
    angle: reader.u16(),
    satellites: reader.u8(),
    speed: reader.u16(),
  };
}

function decodeRecord(reader: Reader, codec: AvlCodec, warn: (message: string) => void): AvlRecord {
  const millis = reader.u64();
  const timestamp = new Date(Number(millis));
  if (Number.isNaN(timestamp.getTime())) warn(`Record timestamp ${millis} ms is outside the range a Date can hold`);
  const priority = reader.u8();
  const gps = decodeGps(reader);
  const eventIoId = codec === CODEC_8 ? reader.u8() : reader.u16();
  const generationType = codec === CODEC_16 ? reader.u8() : undefined;
  // Total IO element count, u16 in Codec 8 Extended; the per-width groups below are authoritative.
  const declaredIo = codec === CODEC_8E ? reader.u16() : reader.u8();
  const io: IoElement[] = [];
  for (const width of [1, 2, 4, 8]) {
    const count = codec === CODEC_8E ? reader.u16() : reader.u8();
    for (let i = 0; i < count; i++) {
      const id = codec === CODEC_8 ? reader.u8() : reader.u16();
      io.push({ id, size: width, value: readValue(reader, width) });
    }
  }
  if (codec === CODEC_8E) {
    const count = reader.u16();
    for (let i = 0; i < count; i++) {
      const id = reader.u16();
      const size = reader.u16();
      io.push({ id, size, value: reader.bytesOf(size) });
    }
  }
  if (io.length !== declaredIo) {
    warn(`IO element count ${declaredIo} does not match the ${io.length} elements parsed`);
  }
  const record: AvlRecord = { timestamp, priority, gps, eventIoId, io };
  if (generationType !== undefined) record.generationType = generationType;
  return record;
}

function decodeDataField(data: Uint8Array, warnings: string[]): { codec: AvlCodec; records: AvlRecord[] } {
  const reader = new Reader(data);
  const codec = asAvlCodec(reader.u8());
  if (reader.remaining === 0) throw new Error('AVL data field ends before the record count');
  const declared = reader.u8();
  const records: AvlRecord[] = [];
  for (let index = 0; index < declared; index++) {
    try {
      records.push(
        decodeRecord(reader, codec, (message) => warnings.push(`Record ${index + 1} of ${declared}: ${message}`)),
      );
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      warnings.push(`Packet ends inside record ${index + 1} of ${declared}`);
      return { codec, records };
    }
  }
  if (reader.remaining === 0) {
    warnings.push(`Packet ends before the record count after the records (${declared} expected)`);
  } else {
    const trailing = reader.u8();
    if (trailing !== declared) {
      warnings.push(`Record count ${declared} does not match the trailing count ${trailing}`);
    }
  }
  return { codec, records };
}

/** Decodes a TCP AVL packet: preamble, length, data field and CRC. */
export function decodeAvlTcp(bytes: Uint8Array): AvlPacket {
  if (bytes.length < TCP_HEADER) {
    throw new Error(`AVL TCP packet is ${bytes.length} bytes, the fixed header needs ${TCP_HEADER}`);
  }
  const warnings: string[] = [];
  const reader = new Reader(bytes);
  const preamble = reader.u32();
  if (preamble !== 0) warnings.push(`Preamble is 0x${hex(preamble, 8)}, expected 0x00000000`);
  const declaredLength = reader.u32();
  const available = bytes.length - TCP_HEADER;
  if (declaredLength !== available) {
    warnings.push(`Data field length is ${declaredLength} but ${available} bytes follow the header`);
  }
  const dataEnd = Math.min(8 + declaredLength, bytes.length);
  const data = bytes.subarray(8, dataEnd);
  if (data.length === 0) throw new Error('AVL TCP packet has an empty data field');
  reader.pos = dataEnd;
  const { codec, records } = decodeDataField(data, warnings);
  let crc: Crc | undefined;
  if (reader.remaining >= 4) {
    const expected = reader.u32();
    const actual = crc16(data);
    crc = { expected, actual, ok: expected === actual };
    if (!crc.ok) warnings.push(`CRC mismatch: packet says 0x${hex(expected, expected > 0xffff ? 8 : 4)}, computed 0x${hex(actual, 4)}`);
  } else {
    warnings.push('Packet ends before the CRC');
  }
  const packet: AvlPacket = { kind: 'avl', transport: 'tcp', codec, records, warnings };
  if (crc !== undefined) packet.crc = crc;
  return packet;
}

/** Decodes a UDP AVL packet: length, ids, IMEI and data field. There is no CRC. */
export function decodeAvlUdp(bytes: Uint8Array): AvlPacket {
  if (bytes.length < 9) {
    throw new Error(`AVL UDP packet is ${bytes.length} bytes, the fixed header needs at least 9`);
  }
  const warnings: string[] = [];
  const reader = new Reader(bytes);
  const declaredLength = reader.u16();
  const available = bytes.length - 2;
  if (declaredLength !== available) {
    warnings.push(`UDP length is ${declaredLength} but ${available} bytes follow the length field`);
  }
  const packetId = reader.u16();
  reader.u8();
  const avlPacketId = reader.u8();
  const imeiLength = reader.u16();
  const imei = latin1Text(reader.bytesOf(Math.min(imeiLength, reader.remaining)));
  if (!/^\d{15}$/.test(imei)) warnings.push(`IMEI "${imei}" is not 15 digits`);
  if (reader.remaining === 0) throw new Error('AVL UDP packet has no data field');
  const { codec, records } = decodeDataField(bytes.subarray(reader.pos), warnings);
  return { kind: 'avl', transport: 'udp', codec, records, udp: { packetId, avlPacketId, imei }, warnings };
}

/** Decodes the TCP login packet: 2-byte length followed by the IMEI in ASCII. */
export function decodeImei(bytes: Uint8Array): ImeiPacket {
  if (bytes.length < 2) {
    throw new Error(`IMEI packet is ${bytes.length} bytes, the length field needs 2`);
  }
  const warnings: string[] = [];
  const reader = new Reader(bytes);
  const declaredLength = reader.u16();
  const available = reader.remaining;
  if (declaredLength !== available) {
    warnings.push(`IMEI length is ${declaredLength} but ${available} bytes follow the length field`);
  }
  const imei = latin1Text(reader.bytesOf(Math.min(declaredLength, available)));
  if (!/^\d{15}$/.test(imei)) warnings.push(`IMEI "${imei}" is not 15 digits`);
  return { kind: 'imei', imei, warnings };
}

function recordCount(count: number): number {
  if (!Number.isInteger(count) || count < 0 || count > 255) {
    throw new RangeError(`Record count must be an integer from 0 to 255, got ${count}`);
  }
  return count;
}

/** TCP ACK: number of accepted records as a 4-byte big-endian count. */
export function encodeTcpAck(count: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, recordCount(count));
  return out;
}

/** UDP ACK: 0x0005, packet id, 0x01, AVL packet id and the accepted record count. */
export function encodeUdpAck(packetId: number, avlPacketId: number, count: number): Uint8Array {
  const out = new Uint8Array(7);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0x0005);
  view.setUint16(2, packetId);
  out[4] = 0x01;
  out[5] = avlPacketId & 0xff;
  out[6] = recordCount(count);
  return out;
}

/** IMEI ACK: 0x01 accepts the device, 0x00 rejects it. */
export function encodeImeiAck(accept: boolean): Uint8Array {
  return new Uint8Array([accept ? 0x01 : 0x00]);
}
