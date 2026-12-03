// ABOUTME: Looks up Teltonika AVL IO ids and turns raw values into named, scaled readings.
// ABOUTME: Data comes from the generated avl-ids.json; unknown ids fall through to the raw value.

import data from './avl-ids.json' with { type: 'json' };

export interface AvlIdEntry {
  id: number;
  name: string;
  bytes: string;
  type: string;
  min?: number | string;
  max?: number | string;
  multiplier?: number;
  units?: string;
  values?: Record<string, string>;
  group?: string;
  models: string[];
}

export const avlIds: readonly AvlIdEntry[] = data as unknown as readonly AvlIdEntry[];

/** All entries for the id, most widely used first; when model is given, entries listing that model come first (exact match, case-insensitive). */
export function lookupAvlId(id: number, model?: string): AvlIdEntry[] {
  // Without a model, the entry shared by the most models (usually the FMB family) comes first.
  const entries = avlIds.filter((entry) => entry.id === id).sort((a, b) => b.models.length - a.models.length);
  if (model === undefined) return entries;
  return entries
    .filter((entry) => listsModel(entry, model))
    .concat(entries.filter((entry) => !listsModel(entry, model)));
}

function listsModel(entry: AvlIdEntry, model: string | undefined): boolean {
  if (model === undefined) return false;
  const wanted = model.toLowerCase();
  return entry.models.some((name) => name.toLowerCase() === wanted);
}

export interface DescribedIo {
  id: number;
  name?: string;
  value: number | bigint | string;
  text: string;
  units?: string;
  candidates: number;
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex.toUpperCase();
}

/** Decodes ASCII bytes, dropping the NUL padding devices add to fixed-width text such as a VIN. */
function asciiText(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) if (byte !== 0) text += String.fromCharCode(byte);
  return text.trim();
}

function isAscii(type: string): boolean {
  return type.trim().toLowerCase() === 'ascii';
}

function isSigned(type: string): boolean {
  const name = type.trim().toLowerCase();
  return name === 'signed' || name === 'singed';
}

function reinterpretSigned(value: number | bigint, size: number): number | bigint {
  if (size <= 0 || size > 8) return value;
  const modulus = 1n << BigInt(size * 8);
  const half = modulus >> 1n;
  const raw = typeof value === 'bigint' ? value : BigInt(Math.trunc(value));
  const unsigned = ((raw % modulus) + modulus) % modulus;
  const signed = unsigned >= half ? unsigned - modulus : unsigned;
  return size === 8 ? signed : Number(signed);
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Number.parseFloat(value.toPrecision(12)));
}

function scale(value: number | bigint, multiplier: number | undefined): number | bigint {
  if (multiplier === undefined || multiplier === 1) return value;
  return typeof value === 'bigint' ? Number(value) * multiplier : value * multiplier;
}

/** Uses the first entry from lookupAvlId, skipping ahead to one whose byte width matches the element when the model ranks them equally. Signed types reinterpret the raw unsigned value by its byte width; multiplier applies to numbers; values map gives the label; NX bytes become text for ASCII entries and hex otherwise. */
export function describeIo(
  io: { id: number; size: number; value: number | bigint | Uint8Array },
  model?: string,
): DescribedIo {
  const entries = lookupAvlId(io.id, model);
  const first = entries[0];
  const entry =
    first &&
    (entries.find((e) => listsModel(e, model) === listsModel(first, model) && e.bytes === String(io.size)) ?? first);

  if (entry === undefined) {
    const raw = io.value instanceof Uint8Array ? toHex(io.value) : io.value;
    return { id: io.id, value: raw, text: String(raw), candidates: 0 };
  }

  if (io.value instanceof Uint8Array) {
    const shown = isAscii(entry.type) ? asciiText(io.value) : toHex(io.value);
    const text = entry.units === undefined ? shown : `${shown} ${entry.units}`;
    return { id: io.id, name: entry.name, value: shown, text, units: entry.units, candidates: entries.length };
  }

  if (typeof io.value === 'string') {
    const text = entry.units === undefined ? io.value : `${io.value} ${entry.units}`;
    return { id: io.id, name: entry.name, value: io.value, text, units: entry.units, candidates: entries.length };
  }

  const numeric = isSigned(entry.type) ? reinterpretSigned(io.value, io.size) : io.value;
  const label = entry.values?.[String(numeric)];
  const scaled = scale(numeric, entry.multiplier);

  let text: string;
  if (label !== undefined) {
    text = entry.units === undefined ? label : `${label} ${entry.units}`;
  } else {
    const printed = typeof scaled === 'bigint' ? scaled.toString() : formatNumber(scaled);
    text = entry.units === undefined ? printed : `${printed} ${entry.units}`;
  }

  return { id: io.id, name: entry.name, value: scaled, text, units: entry.units, candidates: entries.length };
}
