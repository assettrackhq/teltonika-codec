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
