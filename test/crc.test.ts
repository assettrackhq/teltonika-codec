import assert from 'node:assert/strict';
import { it } from 'node:test';
import { hexToBytes } from '../src/bytes.ts';
import { crc16 } from '../src/crc.ts';

it('matches the CRC of the Codec 8 example from the Teltonika wiki', () => {
  // Data field of 000000000000003608...0000C7CF: codec id through the second record count.
  const data = hexToBytes('08010000016B40D8EA30010000000000000000000000000000000105021503010101425E0F01F10000601A014E000000000000000001');
  assert.equal(crc16(data), 0xc7cf);
});
