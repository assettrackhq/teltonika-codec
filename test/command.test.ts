// ABOUTME: Decodes the Codec 12, 13 and 14 examples published on the Teltonika wiki.
// ABOUTME: Also round-trips server commands and checks that a damaged CRC is reported, not thrown.

import assert from 'node:assert/strict';
import { it } from 'node:test';
import { bytesToHex, hexToBytes } from '../src/bytes.ts';
import { decodeCommand, encodeCommand } from '../src/command.ts';
import { codec12, codec13, codec14 } from './fixtures.ts';

it('decodes every Codec 12 fixture with a valid CRC', () => {
  for (const hex of Object.values(codec12)) {
    assert.equal(decodeCommand(hexToBytes(hex)).crc.ok, true);
  }
  const packet = decodeCommand(hexToBytes(codec12.getioResponse));
  assert.equal(packet.codec, 0x0c);
  assert.equal(packet.type, 0x06);
  assert.equal(packet.text, 'DI1:1 DI2:0 DI3:0 AIN1:0 AIN2:16924 DO1:0 DO2:1');
});

it('decodes the Codec 13 fixture with its timestamp and text', () => {
  const packet = decodeCommand(hexToBytes(codec13.message));
  assert.equal(packet.codec, 0x0d);
  assert.equal(packet.type, 0x06);
  assert.equal(packet.timestamp?.getTime(), 0x64e83281 * 1000);
  assert.equal(packet.text, 'hello lets test\r\n');
  assert.equal(packet.crc.ok, true);
});

it('decodes every Codec 14 fixture and reads the IMEI', () => {
  assert.equal(decodeCommand(hexToBytes(codec14.getver)).crc.ok, true);
  assert.equal(decodeCommand(hexToBytes(codec14.getverResponse)).crc.ok, true);
  const nack = decodeCommand(hexToBytes(codec14.nack));
  assert.equal(nack.codec, 0x0e);
  assert.equal(nack.type, 0x11);
  assert.equal(nack.imei, '352093081452468');
  assert.equal(nack.text, '');
  // The wiki nACK CRC (32AC) was computed with IMEI ...251, so the published stream fails its own CRC.
  assert.equal(nack.crc.ok, false);
});

it('encodes the two wiki commands byte for byte', () => {
  assert.equal(bytesToHex(encodeCommand('getinfo')), codec12.getinfo);
  const getver = encodeCommand('getver', { codec: 14, imei: '352093081452251' });
  assert.equal(bytesToHex(getver), codec14.getver);
});

it('reports a CRC mismatch as a warning instead of throwing', () => {
  const bytes = hexToBytes(codec12.getinfo);
  const last = bytes.length - 1;
  bytes[last] = (bytes[last] ?? 0) ^ 0xff;
  const packet = decodeCommand(bytes);
  assert.equal(packet.crc.ok, false);
  assert.ok(packet.warnings.some((warning) => warning.includes('CRC mismatch')));
});

it('refuses to encode a codec other than 12 or 14', () => {
  assert.throws(() => encodeCommand('getinfo', { codec: 13 as 12 }), /Codec 12 or 14/);
});

it('warns when the Codec 14 IMEI field does not start with a zero nibble', () => {
  const bytes = encodeCommand('getinfo', { codec: 14, imei: '352093081452251' });
  bytes[15] = 0x93;
  assert.ok(decodeCommand(bytes).warnings.some((w) => w.startsWith('Codec 14 IMEI field is 0x93')));
});
