// ABOUTME: Tests the generated AVL id table lookups and IO value formatting.
// ABOUTME: Covers value labels, scaling, signed reinterpretation, model families and unknown ids.

import assert from 'node:assert/strict';
import { it } from 'node:test';
import { describeIo, lookupAvlId } from '../src/avl-ids.ts';

it('looks up ignition 239 with its value labels', () => {
  const [entry] = lookupAvlId(239);
  assert.equal(entry?.name, 'Ignition');
  assert.deepEqual(entry?.values, { 0: 'Ignition Off', 1: 'Ignition On' });
  assert.equal(describeIo({ id: 239, size: 1, value: 1 }).text, 'Ignition On');
});

it('scales external voltage 66 by its multiplier', () => {
  const described = describeIo({ id: 66, size: 2, value: 12345 });
  assert.equal(described.name, 'External Voltage');
  assert.equal(described.value, 12.345);
  assert.equal(described.text, '12.345 V');
});

it('reinterprets a signed two-byte value', () => {
  const [entry] = lookupAvlId(201);
  assert.equal(entry?.type, 'Signed');
  const described = describeIo({ id: 201, size: 2, value: 0xffff });
  assert.equal(described.value, -1);
});

it('returns several id 80 candidates from different model families', () => {
  const entries = lookupAvlId(80);
  assert.ok(entries.length > 1);
  assert.ok(new Set(entries.map((entry) => entry.name)).size > 1);
});

it('reports no candidates for an unknown id', () => {
  const described = describeIo({ id: 999999, size: 1, value: 7 });
  assert.equal(described.candidates, 0);
  assert.equal(described.name, undefined);
  assert.equal(described.text, '7');
});

it('decodes an ASCII NX value such as the VIN 256 as text', () => {
  const vin = new TextEncoder().encode('WVWZZZ1KZAW000001');
  const described = describeIo({ id: 256, size: vin.length, value: vin });
  assert.equal(described.name, 'VIN');
  assert.equal(described.value, 'WVWZZZ1KZAW000001');
  assert.equal(described.text, 'WVWZZZ1KZAW000001');
});

it('drops NUL padding from an ASCII NX value', () => {
  const padded = new Uint8Array([0x41, 0x42, 0x43, 0x00, 0x00]);
  assert.equal(describeIo({ id: 264, size: padded.length, value: padded }).value, 'ABC');
});

it('keeps a non-ASCII NX value as hex', () => {
  const [entry] = lookupAvlId(385);
  assert.equal(entry?.type, 'HEX');
  const bytes = new Uint8Array([0x01, 0xab]);
  assert.equal(describeIo({ id: 385, size: bytes.length, value: bytes }).value, '01AB');
});

it('prints an unknown NX value as hex', () => {
  const bytes = new Uint8Array([0x12, 0x34]);
  const described = describeIo({ id: 999999, size: bytes.length, value: bytes });
  assert.equal(described.candidates, 0);
  assert.equal(described.value, '1234');
  assert.equal(described.text, '1234');
});

it('prefers the candidate whose byte width matches the element', () => {
  assert.equal(describeIo({ id: 463, size: 4, value: 1 }).name, 'BLE 1 Custom #2');
  assert.equal(describeIo({ id: 463, size: 2, value: 1 }).name, 'BLE1 EYE sensor lost alarm');
});

it('keeps the value most wiki pages agree on when one page has a typo', () => {
  assert.deepEqual(
    lookupAvlId(56, 'FMB920').map((e) => e.multiplier),
    [10, undefined],
  );
  assert.equal(lookupAvlId(30, 'FMB920')[0]?.type, 'Unsigned');
});
