// ABOUTME: Builds src/avl-ids.json from the saved Teltonika wiki AVL id tables.
// ABOUTME: Parses the fixed table HTML with regex, normalises cells and merges duplicate ids.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface AvlIdEntry {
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

const cacheDir = process.argv[2] ?? 'wiki-cache';
const htmlDir = join(cacheDir, 'html');
const outFile = join('src', 'avl-ids.json');

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function clean(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function optionalText(html: string | undefined): string | undefined {
  if (html === undefined) return undefined;
  const text = clean(html);
  return text === '' || text === '-' || text === '–' ? undefined : text;
}

function numeric(html: string | undefined): number | undefined {
  if (html === undefined) return undefined;
  const text = clean(html).replace(/\*+$/, '');
  if (!/^-?\d+(?:[.,]\d+)?$/.test(text)) return undefined;
  return Number(text.replace(',', '.'));
}

function minMax(html: string | undefined): number | string | undefined {
  const text = optionalText(html);
  if (text === undefined) return undefined;
  return numeric(text) ?? text;
}

/** The wiki misspells the type on some pages ("Unsinged", "Unisgned", "Singed"); describeIo matches on the canonical names. */
function normaliseType(text: string): string {
  const lower = text.toLowerCase();
  if (/^un[signed]{4,6}$/.test(lower) || lower === 'unsigned long int') return 'Unsigned';
  if (lower === 'signed' || lower === 'singed') return 'Signed';
  if (lower === 'ascii') return 'ASCII';
  if (lower === 'hex') return 'HEX';
  return text;
}

function expandIds(html: string | undefined): number[] {
  const text = clean(html ?? '');
  if (/^\d+$/.test(text)) return [Number(text)];
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(text);
  if (!range) return [];
  const start = Number(range[1]);
  const end = Number(range[2]);
  if (end < start) return [];
  const ids: number[] = [];
  for (let id = start; id <= end; id++) ids.push(id);
  return ids;
}

function parseValues(html: string): Record<string, string> | undefined {
  const lines = html
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .split('\n')
    .map(clean)
    .filter((line) => line !== '');
  if (lines.length === 0) return undefined;
  const values: Record<string, string> = {};
  for (const line of lines) {
    const match = /^(-?\d+)\s*[–-]\s*(.+)$/.exec(line);
    if (!match || match[2] === undefined) return undefined;
    values[match[1]] = match[2].trim();
  }
  return values;
}

function parseModels(html: string | undefined, fallback: string): string[] {
  if (html === undefined) return [fallback];
  const models: string[] = [];
  for (const anchor of html.match(/<a\b[^>]*>/gi) ?? []) {
    if (!/\bhref\s*=\s*["']\/view\//i.test(anchor)) continue;
    const title = /\btitle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(anchor);
    const name = decodeEntities(title?.[2] ?? title?.[3] ?? '').replace(/\s*\(page does not exist\)$/i, '').trim();
    if (name !== '') models.push(name);
  }
  if (models.length === 0) {
    const text = clean(html);
    if (text !== '' && text !== '-' && text !== '–') models.push(...text.split(/\s+/));
  }
  const unique = [...new Set(models.length > 0 ? models : [fallback])];
  return unique.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function firstTableRow(table: string): string {
  const row = /<tr\b[^>]*>([\s\S]*?)<\/tr>/i.exec(table);
  return row?.[1] ?? '';
}

function cell(html: string, tag: 'th' | 'td'): string | undefined {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(html);
  return match?.[1];
}

function tableHasIdHeader(table: string): boolean {
  const header = cell(firstTableRow(table), 'th');
  return header !== undefined && clean(header).startsWith('Property ID');
}

function rowCells(row: string): string[] {
  return [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => match[1] ?? '');
}

const byKey = new Map<string, AvlIdEntry>();
const rowCount = new Map<AvlIdEntry, number>();
let skippedRows = 0;

const files = readdirSync(htmlDir)
  .filter((file) => file.endsWith('.html'))
  .sort();

for (const file of files) {
  const model = file.split('_')[0] ?? file;
  const html = readFileSync(join(htmlDir, file), 'utf8');
  const tables = html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];

  for (const table of tables) {
    if (!tableHasIdHeader(table)) continue;
    const rows = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    for (const row of rows) {
      const cells = rowCells(row);
      if (cells.length < 9) continue;
      const ids = expandIds(cells[0]);
      if (ids.length === 0) {
        skippedRows++;
        continue;
      }

      const name = clean(cells[1] ?? '');
      const bytes = clean(cells[2] ?? '');
      const type = normaliseType(clean(cells[3] ?? ''));
      const min = minMax(cells[4]);
      const max = minMax(cells[5]);
      const multiplier = numeric(cells[6]);
      const units = optionalText(cells[7]);
      const values = parseValues(cells[8] ?? '');
      const models = parseModels(cells[9], model);
      const group = cells.length > 10 ? optionalText(cells[10]?.replace(/®/g, ' ')) : undefined;

      for (const id of ids) {
        // Rows merge across device pages unless their scaling contradicts (e.g. Axis X is mG on FMB, 0.001 G on TFT100).
        const base = `${id}|${name}|${bytes}|${type}`;
        const same = byKey.get(base);
        const conflicts =
          same !== undefined &&
          ((same.multiplier !== undefined && multiplier !== undefined && same.multiplier !== multiplier) ||
            (same.units !== undefined && units !== undefined && same.units !== units));
        const key = conflicts ? `${base}|${multiplier ?? ''}|${units ?? ''}` : base;
        const existing = byKey.get(key);
        if (existing === undefined) {
          const entry: AvlIdEntry = { id, name, bytes, type, models };
          if (min !== undefined) entry.min = min;
          if (max !== undefined) entry.max = max;
          if (multiplier !== undefined) entry.multiplier = multiplier;
          if (units !== undefined) entry.units = units;
          if (values !== undefined) entry.values = values;
          if (group !== undefined) entry.group = group;
          byKey.set(key, entry);
          rowCount.set(entry, 1);
        } else {
          rowCount.set(existing, (rowCount.get(existing) ?? 0) + 1);
          existing.models = [...new Set([...existing.models, ...models])].sort((a, b) =>
            a < b ? -1 : a > b ? 1 : 0,
          );
          if (existing.min === undefined && min !== undefined) existing.min = min;
          if (existing.max === undefined && max !== undefined) existing.max = max;
          if (existing.multiplier === undefined && multiplier !== undefined) existing.multiplier = multiplier;
          if (existing.units === undefined && units !== undefined) existing.units = units;
          if (existing.group === undefined && group !== undefined) existing.group = group;
          if (values !== undefined) existing.values = existing.values ?? values;
        }
      }
    }
  }
}

// Some pages copy a row with a typo (FMC150 gives Number of DTC as ASCII and a 0.1 multiplier for fuel rail
// pressure where every other page says Unsigned and 10). Entries that end up with the same name, group and
// device list describe the same row, so keep the one most rows agree on.
const kept = new Map<string, AvlIdEntry>();
for (const entry of byKey.values()) {
  const key = `${entry.id}|${entry.name}|${entry.group ?? ''}|${entry.models.join(',')}`;
  const other = kept.get(key);
  if (other === undefined || (rowCount.get(entry) ?? 0) > (rowCount.get(other) ?? 0)) kept.set(key, entry);
}

const entries = [...kept.values()].sort((a, b) => {
  if (a.id !== b.id) return a.id - b.id;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  if (a.bytes !== b.bytes) return a.bytes < b.bytes ? -1 : 1;
  return a.type < b.type ? -1 : a.type > b.type ? 1 : 0;
});

writeFileSync(outFile, `${JSON.stringify(entries, null, 2)}\n`);

console.log(`entries written: ${entries.length}`);
console.log(`unique ids: ${new Set(entries.map((entry) => entry.id)).size}`);
console.log(`skipped rows: ${skippedRows}`);
