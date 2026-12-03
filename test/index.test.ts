// ABOUTME: Tests for the package entry point: decode() picks the right decoder for every framing.
// ABOUTME: Also covers the IMEI login packet and the error for bytes that are not Teltonika at all.

import assert from 'node:assert/strict';
import { it } from 'node:test';
import { decode } from '../src/index.ts';
import { codec8, codec8e, codec12, codec13, codec14, codec16 } from './fixtures.ts';

it('detects AVL TCP packets for Codec 8, 8 Extended and 16', () => {
  const cases: Array<[string, number]> = [
    [codec8.tcp1, 0x08],
    [codec8.tcp2, 0x08],
    [codec8.tcp3, 0x08],
    [codec8e.tcp, 0x8e],
    [codec16.tcp, 0x10],
  ];
  for (const [hex, codec] of cases) {
    const packet = decode(hex);
    assert.equal(packet.kind, 'avl');
    assert.equal(packet.transport, 'tcp');
    assert.equal(packet.codec, codec);
  }
});

it('detects AVL UDP packets from the length prefix', () => {
  for (const [hex, codec] of [
    [codec8.udp, 0x08],
    [codec8e.udp, 0x8e],
  ] as Array<[string, number]>) {
    const packet = decode(hex);
    assert.equal(packet.kind, 'avl');
    assert.equal(packet.transport, 'udp');
    assert.equal(packet.codec, codec);
  }
});

it('detects every command codec', () => {
  const cases: Array<[string, number]> = [
    [codec12.getinfo, 0x0c],
    [codec12.getioResponse, 0x0c],
    [codec13.message, 0x0d],
    [codec14.getver, 0x0e],
    [codec14.nack, 0x0e],
  ];
  for (const [hex, codec] of cases) {
    const packet = decode(hex);
    assert.equal(packet.kind, 'command');
    assert.equal(packet.codec, codec);
  }
});

it('detects the IMEI login packet', () => {
  const packet = decode('000F333532303933303836343033363535');
  assert.equal(packet.kind, 'imei');
  assert.equal(packet.imei, '352093086403655');
});

it('decodes a packet that fails the length check only when UDP is forced', () => {
  const packet = decode(codec16.udpTruncated, { transport: 'udp' });
  assert.equal(packet.kind, 'avl');
  assert.equal(packet.transport, 'udp');
  assert.ok(packet.warnings.length > 0);
});

it('accepts bytes and rejects input that is not a Teltonika packet', () => {
  const bytes = Uint8Array.from([0x00, 0x0f, ...new TextEncoder().encode('352093086403655')]);
  assert.equal(decode(bytes).kind, 'imei');
  assert.throws(() => decode('DEADBEEF'), /Not a Teltonika packet/);
});

it('says the input is empty instead of describing framings', () => {
  assert.throws(() => decode(''), /the input is empty/);
});
