import assert from 'node:assert/strict';
import { it } from 'node:test';
import { bytesToHex, hexToBytes } from '../src/bytes.ts';
import { decodeAvlTcp, decodeAvlUdp, decodeImei, encodeImeiAck, encodeTcpAck, encodeUdpAck } from '../src/avl.ts';
import { codec8, codec8e, codec12, codec16 } from './fixtures.ts';

it('decodes the Codec 8 TCP example with IO of every width', () => {
  const packet = decodeAvlTcp(hexToBytes(codec8.tcp1));
  assert.equal(packet.kind, 'avl');
  assert.equal(packet.transport, 'tcp');
  assert.equal(packet.codec, 0x08);
  assert.deepEqual(packet.warnings, []);
  assert.equal(packet.records.length, 1);
  const record = packet.records[0];
  assert.ok(record);
  assert.equal(record.timestamp.toISOString(), '2019-06-10T10:04:46.000Z');
  assert.equal(record.priority, 1);
  assert.deepEqual(record.gps, { longitude: 0, latitude: 0, altitude: 0, angle: 0, satellites: 0, speed: 0 });
  assert.equal(record.eventIoId, 1);
  assert.deepEqual(record.io, [
    { id: 21, size: 1, value: 3 },
    { id: 1, size: 1, value: 1 },
    { id: 66, size: 2, value: 0x5e0f },
    { id: 241, size: 4, value: 0x601a },
    { id: 78, size: 8, value: 0n },
  ]);
  assert.deepEqual(packet.crc, { expected: 0xc7cf, actual: 0xc7cf, ok: true });
  assert.equal(bytesToHex(encodeTcpAck(packet.records.length)), '00000001');
});

it('decodes the other Codec 8 TCP examples', () => {
  const one = decodeAvlTcp(hexToBytes(codec8.tcp2));
  assert.deepEqual(one.warnings, []);
  assert.equal(one.records.length, 1);
  assert.equal(bytesToHex(encodeTcpAck(one.records.length)), '00000001');

  const two = decodeAvlTcp(hexToBytes(codec8.tcp3));
  assert.deepEqual(two.warnings, []);
  assert.equal(two.records.length, 2);
  assert.equal(two.crc?.ok, true);
  assert.equal(bytesToHex(encodeTcpAck(two.records.length)), '00000002');
});

it('decodes the Codec 8 UDP example and its ACK', () => {
  const packet = decodeAvlUdp(hexToBytes(codec8.udp));
  assert.equal(packet.transport, 'udp');
  assert.deepEqual(packet.udp, { packetId: 0xcafe, avlPacketId: 5, imei: '352093086403655' });
  assert.deepEqual(packet.warnings, []);
  assert.equal(packet.records.length, 1);
  assert.equal(packet.crc, undefined);
  assert.equal(bytesToHex(encodeUdpAck(0xcafe, 5, packet.records.length)), '0005CAFE010501');
});

it('decodes the Codec 8 Extended TCP example', () => {
  const packet = decodeAvlTcp(hexToBytes(codec8e.tcp));
  assert.equal(packet.codec, 0x8e);
  assert.deepEqual(packet.warnings, []);
  const record = packet.records[0];
  assert.ok(record);
  assert.equal(record.eventIoId, 1);
  assert.deepEqual(record.io, [
    { id: 1, size: 1, value: 1 },
    { id: 17, size: 2, value: 0x1d },
    { id: 16, size: 4, value: 0x015e2c88 },
    { id: 11, size: 8, value: 0x3544c87an },
    { id: 14, size: 8, value: 0x1dd7e06an },
  ]);
  assert.equal(packet.crc?.expected, 0x2994);
  assert.equal(packet.crc?.ok, true);
  assert.equal(bytesToHex(encodeTcpAck(packet.records.length)), '00000001');
});

it('decodes the Codec 8 Extended UDP example and its ACK', () => {
  const packet = decodeAvlUdp(hexToBytes(codec8e.udp));
  assert.equal(packet.codec, 0x8e);
  assert.deepEqual(packet.udp, { packetId: 0xcafe, avlPacketId: 7, imei: '352093086403655' });
  assert.deepEqual(packet.warnings, []);
  assert.equal(packet.records.length, 1);
  assert.equal(bytesToHex(encodeUdpAck(0xcafe, 7, packet.records.length)), '0005CAFE010701');
});

it('decodes the Codec 16 TCP example with its generation type', () => {
  const packet = decodeAvlTcp(hexToBytes(codec16.tcp));
  assert.equal(packet.codec, 0x10);
  assert.deepEqual(packet.warnings, []);
  assert.equal(packet.records.length, 2);
  const record = packet.records[0];
  assert.ok(record);
  assert.equal(record.eventIoId, 11);
  assert.equal(record.generationType, 5);
  assert.deepEqual(record.io, [
    { id: 1, size: 1, value: 0 },
    { id: 3, size: 1, value: 0 },
    { id: 11, size: 2, value: 0x27 },
    { id: 66, size: 2, value: 0x563a },
  ]);
  assert.equal(packet.crc?.expected, 0x5fb3);
  assert.equal(packet.crc?.ok, true);
  assert.equal(bytesToHex(encodeTcpAck(packet.records.length)), '00000002');
});

it('keeps the records parsed before a truncated Codec 16 UDP packet and warns', () => {
  const packet = decodeAvlUdp(hexToBytes(codec16.udpTruncated));
  assert.equal(packet.codec, 0x10);
  assert.equal(packet.records.length, 1);
  assert.ok(packet.warnings.includes('Packet ends inside record 2 of 7'));
});

it('flags a corrupted CRC but still returns the records', () => {
  const bytes = hexToBytes(codec8.tcp1);
  bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
  const packet = decodeAvlTcp(bytes);
  assert.equal(packet.crc?.ok, false);
  assert.equal(packet.records.length, 1);
  assert.ok(packet.warnings.some((warning) => warning.includes('CRC mismatch')));
});

it('decodes the IMEI login packet and answers it', () => {
  const packet = decodeImei(hexToBytes('000F333532303933303836343033363535'));
  assert.deepEqual(packet, { kind: 'imei', imei: '352093086403655', warnings: [] });
  assert.equal(bytesToHex(encodeImeiAck(true)), '01');
  assert.equal(bytesToHex(encodeImeiAck(false)), '00');
});

it('rejects a packet that is not an AVL codec', () => {
  assert.throws(() => decodeAvlTcp(hexToBytes(codec12.getinfo)), /Unsupported AVL codec id/);
});

it('warns when a record declares a different IO element count than it holds', () => {
  // codec8.tcp2 declares 3 IO elements: byte 27 of the data field (after codec, count, timestamp, priority, GPS and event id).
  const bytes = hexToBytes(codec8.tcp2);
  bytes[8 + 27] = 4;
  const packet = decodeAvlTcp(bytes);
  assert.equal(packet.records.length, 1);
  assert.equal(packet.records[0]?.io.length, 3);
  assert.ok(packet.warnings.includes('Record 1 of 1: IO element count 4 does not match the 3 elements parsed'));
});

it('warns when a record timestamp does not fit in a Date', () => {
  const bytes = hexToBytes(codec8.tcp2);
  bytes[10] = 0xff;
  const packet = decodeAvlTcp(bytes);
  assert.ok(Number.isNaN(packet.records[0]?.timestamp.getTime()));
  assert.ok(packet.warnings.some((w) => /timestamp .* outside the range a Date can hold/.test(w)));
});

it('reports a CRC field with nonzero upper bytes as a mismatch', () => {
  const bytes = hexToBytes(codec8.tcp2);
  bytes[bytes.length - 4] = 0x01;
  const packet = decodeAvlTcp(bytes);
  assert.equal(packet.crc?.ok, false);
});

it('refuses ACK record counts outside 0-255', () => {
  for (const count of [-1, 256, 1.5]) {
    assert.throws(() => encodeTcpAck(count), RangeError);
    assert.throws(() => encodeUdpAck(1, 1, count), RangeError);
  }
});
