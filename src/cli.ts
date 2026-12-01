#!/usr/bin/env node
// ABOUTME: The `teltonika-codec` bin: decodes a packet from an argument or stdin and prints it as JSON.
// ABOUTME: Also names AVL IO elements with --model and builds Codec 12/14 commands via the `command` subcommand.

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { decode } from './index.ts';
import { encodeCommand } from './command.ts';
import { bytesToHex } from './bytes.ts';
import { describeIo } from './avl-ids.ts';
import type { AvlPacket, Packet } from './types.ts';

const USAGE = `Usage:
  teltonika-codec <hex>            Decode a packet and print JSON (reads stdin when no hex is given)
  teltonika-codec command <text>   Build a Codec 12 command (Codec 14 with --imei)

Options:
  --model <MODEL>   Name AVL IO elements for a device model, e.g. FMB920
  --udp             Force UDP framing
  --tcp             Decode as TCP only
  --imei <IMEI>     15-digit IMEI for the command subcommand (Codec 14)
  -h, --help        Show this help
`;

function replacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return bytesToHex(value);
  return value;
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, replacer, 2)}\n`);
}

function withNamed(packet: AvlPacket, model: string): unknown {
  return {
    ...packet,
    records: packet.records.map((record) => ({
      ...record,
      io: record.io.map((element) => {
        const described = describeIo(element, model);
        return { ...element, named: { name: described.name, text: described.text } };
      }),
    })),
  };
}

function main(argv: string[]): void {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      model: { type: 'string' },
      udp: { type: 'boolean' },
      tcp: { type: 'boolean' },
      imei: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (values.udp && values.tcp) throw new Error('Use either --udp or --tcp, not both');

  if (positionals[0] === 'command') {
    const text = positionals[1];
    if (text === undefined) throw new Error('The command subcommand needs the command text');
    const imei = values.imei;
    const bytes = imei === undefined ? encodeCommand(text) : encodeCommand(text, { codec: 14, imei });
    process.stdout.write(`${bytesToHex(bytes)}\n`);
    return;
  }

  const hex = positionals[0] ?? readFileSync(0, 'utf8');
  const transport = values.udp ? 'udp' : values.tcp ? 'tcp' : undefined;
  const packet: Packet = decode(hex, transport === undefined ? {} : { transport });
  const output = values.model !== undefined && packet.kind === 'avl' ? withNamed(packet, values.model) : packet;
  printJson(output);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
