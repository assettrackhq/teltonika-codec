# teltonika-codec

Decode and encode the Teltonika protocol in Node.js and the browser: Codec 8, 8 Extended and 16 AVL data, Codec 12, 13 and 14 GPRS commands, TCP and UDP framing, and CRC-16, with no dependencies.

Use it for:

- Teltonika codec 8 parser
- Codec 8 Extended decoder
- Teltonika AVL packet parser
- Teltonika protocol decoder
- Codec 12 GPRS command encoder

If you would rather not write code, the same decoder runs online at [theassettrack.com/tools/teltonika-decoder](https://theassettrack.com/tools/teltonika-decoder/) — paste hex, see the records; it runs in the browser. The AVL ID list is at [theassettrack.com/tools/teltonika-avl-ids](https://theassettrack.com/tools/teltonika-avl-ids/).

## Install

```bash
npm i teltonika-codec
```

Zero dependencies. Node.js 20.10 or newer, or any modern browser.

## Usage

`decode()` accepts hex (spaces and `0x` prefixes are fine) or a `Uint8Array`, works out the framing, and returns an AVL packet, a command packet or an IMEI login packet.

```ts
import { decode, encodeTcpAck } from 'teltonika-codec';

const packet = decode(
  '000000000000003608010000016B40D8EA30010000000000000000000000000000000105021503010101425E0F01F10000601A014E0000000000000000010000C7CF',
);

if (packet.kind === 'avl' && packet.transport === 'tcp') {
  console.log(packet.records.length); // 1
  console.log(packet.records[0]?.timestamp.toISOString()); // 2019-06-10T10:04:46.000Z
  console.log(packet.records[0]?.io[0]); // { id: 21, size: 1, value: 3 }
  console.log(packet.crc?.ok); // true

  // Acknowledge the records to the device.
  const ack = encodeTcpAck(packet.records.length); // 00000001
}
```

IO values are raw. To name and scale them, use the separate `teltonika-codec/avl-ids` entry point (it carries the AVL ID table, so it is not loaded by the main import):

```ts
import { decode } from 'teltonika-codec';
import { describeIo } from 'teltonika-codec/avl-ids';

const packet = decode(hex);
if (packet.kind === 'avl') {
  for (const record of packet.records) {
    for (const element of record.io) {
      const reading = describeIo(element, 'FMB920');
      console.log(reading.name, reading.text); // External Voltage 24.079 V
    }
  }
}
```

Building a server command is just as short:

```ts
import { bytesToHex, encodeCommand } from 'teltonika-codec';

bytesToHex(encodeCommand('getinfo'));
// '000000000000000F0C010500000007676574696E666F0100004312'

bytesToHex(encodeCommand('getver', { codec: 14, imei: '352093081452251' }));
```

### CLI

```bash
npx teltonika-codec 000000000000003608010000016B40D8EA30010000000000000000000000000000000105021503010101425E0F01F10000601A014E0000000000000000010000C7CF
npx teltonika-codec < packet.hex --model FMB920   # hex on stdin
npx teltonika-codec --udp 003DCAFE0105000F...
npx teltonika-codec command getinfo               # Codec 12 packet hex
npx teltonika-codec command getver --imei 352093081452251   # Codec 14
```

Decoded packets are printed as JSON with 2-space indent; bigints become strings, byte arrays become hex, and dates become ISO strings. `--model` adds a `named: { name, text }` object to every IO element. Errors go to stderr and exit with code 1.

## Supported

| Codec | TCP | UDP |
| --- | --- | --- |
| 8 — AVL data | yes | yes |
| 8 Extended — AVL data | yes | yes |
| 16 — AVL data | yes | yes |
| 12 — GPRS command | yes | not used by the protocol |
| 13 — GPRS command | yes | not used by the protocol |
| 14 — GPRS command with IMEI | yes | not used by the protocol |

Supported means decode for all of them, plus encode for TCP ACKs, UDP ACKs, IMEI ACKs, and Codec 12/14 commands. Not included: a TCP server that accepts device connections, and Codec 15.

## Lenient decoding

A damaged packet does not throw when it is still readable: the decoders return the records that parsed and put a human-readable message in `packet.warnings` for every problem they found, such as a length that disagrees with the stream, a CRC mismatch, or a truncated record. Check `packet.warnings` in production and treat an empty array as a clean decode. Only input that is not a Teltonika packet at all makes `decode()` throw.

## AVL IDs

`teltonika-codec/avl-ids` is generated from the Data Sending Parameters tables on the Teltonika wiki. The same IO id can mean different things on different device families (FMB, FMC, FMM, and so on), so `lookupAvlId()` returns every candidate entry and `describeIo()` accepts a model to prefer the right one. Among equally ranked candidates the one whose byte width matches the element wins; otherwise the most widely used one is taken, and `candidates` tells you how ambiguous the id was. Unknown ids fall through to the raw value.

## Updating the AVL ID list

`src/avl-ids.json` is generated, not hand-edited. Save the Data Sending Parameters ID pages from [wiki.teltonika-gps.com](https://wiki.teltonika-gps.com/) as HTML into `wiki-cache/html/` (one file per device page, for example `FMB140_Teltonika_Data_Sending_Parameters_ID.html`), then run:

```bash
npm run avl-ids
```

Rows from different pages merge when the id, name, size and type match, and stay separate when their multiplier or units disagree.

## License

MIT.
