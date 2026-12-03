// ABOUTME: Encodes and decodes Teltonika GPRS command packets (Codec 12, 13 and 14).
// ABOUTME: Encoding builds server commands; decoding is lenient and reports problems in `warnings`.

import { Reader, bytesToHex, latin1Text } from './bytes.ts';
import { crc16 } from './crc.ts';
import { CODEC_12, CODEC_13, CODEC_14 } from './types.ts';
import type { CommandCodec, CommandPacket, Crc } from './types.ts';

/** Fixed header: preamble, data size, codec id, quantity 1, type and body size. */
const HEADER_SIZE = 15;

export interface EncodeCommandOptions {
  codec?: 12 | 14;
  imei?: string;
}

function latin1Bytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) throw new Error(`Character at index ${i} (U+${code.toString(16)}) does not fit in latin1`);
    out[i] = code;
  }
  return out;
}


function imeiToBytes(imei: string): Uint8Array {
  if (!/^\d{15}$/.test(imei)) throw new Error(`IMEI must be 15 digits, got "${imei}"`);
  const out = new Uint8Array(8);
  const hex = `0${imei}`;
  for (let i = 0; i < 8; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function imeiFromBytes(bytes: Uint8Array): string {
  return bytesToHex(bytes).slice(1);
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** Builds a Codec 12 (default) or Codec 14 command packet of type 0x05. */
export function encodeCommand(text: string, options: EncodeCommandOptions = {}): Uint8Array {
  const codec = options.codec ?? 12;
  if (codec !== 12 && codec !== 14) throw new Error(`Commands are encoded as Codec 12 or 14, got ${String(codec)}`);
  const body = latin1Bytes(text);
  const fullBody = codec === 14 ? concat(imeiToBytes(options.imei ?? ''), body) : body;

  const out = new Uint8Array(20 + fullBody.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0);
  view.setUint32(4, 8 + fullBody.length);
  out[8] = codec === 14 ? CODEC_14 : CODEC_12;
  out[9] = 1;
  out[10] = 0x05;
  view.setUint32(11, fullBody.length);
  out.set(fullBody, 15);
  out[15 + fullBody.length] = 1;
  view.setUint32(16 + fullBody.length, crc16(out.subarray(8, 16 + fullBody.length)));
  return out;
}

/** Decodes a Codec 12, 13 or 14 packet (server command, device response or Codec 14 nACK). */
export function decodeCommand(bytes: Uint8Array): CommandPacket {
  if (bytes.length < HEADER_SIZE) {
    throw new Error(`Packet is ${bytes.length} bytes, need at least ${HEADER_SIZE}`);
  }
  const reader = new Reader(bytes);
  const preamble = reader.u32();
  const dataSize = reader.u32();
  const codecId = reader.u8();
  if (codecId !== CODEC_12 && codecId !== CODEC_13 && codecId !== CODEC_14) {
    throw new Error(`Not a command codec: 0x${codecId.toString(16).padStart(2, '0')}`);
  }
  const codec = codecId as CommandCodec;
  const quantity1 = reader.u8();
  const type = reader.u8();
  const bodySize = reader.u32();
  const warnings: string[] = [];

  if (preamble !== 0) warnings.push(`Unexpected preamble 0x${preamble.toString(16)} (expected 0)`);
  if (dataSize !== bodySize + 8) {
    warnings.push(`Data size says ${dataSize} bytes but the body needs ${bodySize + 8}`);
  }

  let truncated = false;
  let body: Uint8Array = new Uint8Array(0);
  try {
    body = reader.bytesOf(bodySize);
  } catch {
    truncated = true;
    body = bytes.subarray(reader.pos);
    reader.pos = bytes.length;
  }

  if (!truncated) {
    try {
      const quantity2 = reader.u8();
      if (quantity2 !== quantity1) {
        warnings.push(`Quantity 2 is ${quantity2} but quantity 1 is ${quantity1}`);
      }
    } catch {
      truncated = true;
      warnings.push('Packet is truncated: missing the second quantity');
    }
  }

  let crc: Crc = { expected: 0, actual: 0, ok: false };
  if (!truncated) {
    const crcStart = reader.pos;
    try {
      const expected = reader.u32();
      const actual = crc16(bytes.subarray(8, crcStart));
      const ok = expected === actual;
      crc = { expected, actual, ok };
      if (!ok) {
        const got = `0x${actual.toString(16).padStart(4, '0')}`;
        warnings.push(`CRC mismatch: packet has 0x${expected.toString(16).padStart(4, '0')}, computed ${got}`);
      }
    } catch {
      warnings.push('Packet is truncated: missing the CRC');
    }
  }
  if (truncated && warnings.every((w) => !w.startsWith('Packet is truncated'))) {
    warnings.push(`Packet is truncated: expected ${bodySize} body bytes, got ${body.length}`);
  }

  let payload = body;
  let timestamp: Date | undefined;
  let imei: string | undefined;
  if (codec === CODEC_13) {
    if (body.length >= 4) {
      timestamp = new Date(new Reader(body).u32() * 1000);
      payload = body.subarray(4);
    } else {
      warnings.push('Codec 13 body is too short for a timestamp');
      payload = new Uint8Array(0);
    }
  } else if (codec === CODEC_14) {
    if (body.length >= 8) {
      const raw = bytesToHex(body.subarray(0, 8));
      if (!/^0\d{15}$/.test(raw)) warnings.push(`Codec 14 IMEI field is 0x${raw}, expected 0 followed by 15 decimal digits`);
      imei = imeiFromBytes(body.subarray(0, 8));
      payload = body.subarray(8);
    } else {
      warnings.push('Codec 14 body is too short for an IMEI');
      payload = new Uint8Array(0);
    }
  }

  const packet: CommandPacket = {
    kind: 'command',
    codec,
    type,
    text: latin1Text(payload),
    payload,
    crc,
    warnings,
  };
  if (timestamp !== undefined) packet.timestamp = timestamp;
  if (imei !== undefined) packet.imei = imei;
  return packet;
}
