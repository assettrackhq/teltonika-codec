// ABOUTME: Package entry point: `decode()` sniffs the framing of a Teltonika packet and routes it to the right codec.
// ABOUTME: Re-exports the whole public API so `import { decode, decodeAvlTcp } from 'teltonika-codec'` works.

import { hexToBytes } from './bytes.ts';
import { decodeAvlTcp, decodeAvlUdp, decodeImei } from './avl.ts';
import { decodeCommand } from './command.ts';
import { CODEC_12, CODEC_13, CODEC_14 } from './types.ts';
import type { Packet } from './types.ts';

export * from './bytes.ts';
export * from './crc.ts';
export * from './types.ts';
export * from './avl.ts';
export * from './command.ts';

export interface DecodeOptions {
  /** Skip detection: `'udp'` always decodes UDP framing, `'tcp'` never tries UDP. */
  transport?: 'tcp' | 'udp';
}

function u16(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
}

function u32(bytes: Uint8Array, at: number): number {
  return u16(bytes, at) * 0x10000 + u16(bytes, at + 2);
}

function allDigits(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  for (const byte of bytes) {
    if (byte < 0x30 || byte > 0x39) return false;
  }
  return true;
}

/** Decodes any Teltonika packet from hex or bytes, detecting AVL TCP, AVL UDP, IMEI login and command framing. */
export function decode(input: string | Uint8Array, options: DecodeOptions = {}): Packet {
  const bytes = typeof input === 'string' ? hexToBytes(input) : input;
  if (bytes.length === 0) throw new Error('Not a Teltonika packet: the input is empty');
  const transport = options.transport;
  if (transport === 'udp') return decodeAvlUdp(bytes);

  if (bytes.length >= 12 && u32(bytes, 0) === 0) {
    const codec = bytes[8] ?? 0;
    if (codec === CODEC_12 || codec === CODEC_13 || codec === CODEC_14) return decodeCommand(bytes);
    return decodeAvlTcp(bytes);
  }

  if (bytes.length >= 2 && u16(bytes, 0) === bytes.length - 2) {
    if (allDigits(bytes.subarray(2))) return decodeImei(bytes);
    if (transport !== 'tcp') return decodeAvlUdp(bytes);
  }

  const checked: string[] = [
    'a 0x00000000 preamble with a Codec 8/8E/16/12/13/14 id at byte 8 (needs 12 bytes)',
    `a 2-byte length of ${bytes.length - 2} followed by an ASCII IMEI`,
  ];
  if (transport !== 'tcp') checked.push('a 2-byte length followed by a UDP AVL body');
  throw new Error(`Not a Teltonika packet: ${bytes.length} bytes, expected ${checked.join(' or ')}`);
}
