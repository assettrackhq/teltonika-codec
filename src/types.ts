// ABOUTME: Public result types shared by the AVL data codecs (8, 8 Extended, 16) and the command codecs (12, 13, 14).
// ABOUTME: Values are kept raw here; src/avl-ids.ts names and scales IO elements.

export type Transport = 'tcp' | 'udp';

/** Codec ids as they appear on the wire. */
export const CODEC_8 = 0x08;
export const CODEC_8E = 0x8e;
export const CODEC_16 = 0x10;
export const CODEC_12 = 0x0c;
export const CODEC_13 = 0x0d;
export const CODEC_14 = 0x0e;

export type AvlCodec = typeof CODEC_8 | typeof CODEC_8E | typeof CODEC_16;
export type CommandCodec = typeof CODEC_12 | typeof CODEC_13 | typeof CODEC_14;

export interface Gps {
  /** Degrees, WGS84. Negative is west. */
  longitude: number;
  /** Degrees, WGS84. Negative is south. */
  latitude: number;
  /** Metres above sea level. */
  altitude: number;
  /** Heading in degrees from north, 0-360. */
  angle: number;
  satellites: number;
  /** km/h. 0 also when the GPS fix is invalid. */
  speed: number;
}

export interface IoElement {
  id: number;
  /** Width in bytes: 1, 2, 4 or 8 for fixed elements, any length for Codec 8E variable-length (NX) elements. */
  size: number;
  /** Unsigned value for 1, 2 and 4-byte elements; bigint for 8-byte elements; raw bytes for NX elements. */
  value: number | bigint | Uint8Array;
}

export interface AvlRecord {
  timestamp: Date;
  /** 0 low, 1 high, 2 panic. */
  priority: number;
  gps: Gps;
  /** Id of the IO element that triggered the record, 0 when the record is periodic. */
  eventIoId: number;
  /** Codec 16 only: 0 on exit, 1 on entrance, 2 on both, 3 reserved, 4 hysteresis, 5 on change, 6 eventual, 7 periodical. */
  generationType?: number;
  io: IoElement[];
}

export interface Crc {
  /** CRC carried in the packet. */
  expected: number;
  /** CRC computed over the data field. */
  actual: number;
  ok: boolean;
}

export interface UdpHeader {
  packetId: number;
  avlPacketId: number;
  imei: string;
}

export interface AvlPacket {
  kind: 'avl';
  transport: Transport;
  codec: AvlCodec;
  records: AvlRecord[];
  /** TCP only. */
  crc?: Crc;
  /** UDP only. */
  udp?: UdpHeader;
  warnings: string[];
}

export interface CommandPacket {
  kind: 'command';
  codec: CommandCodec;
  /** 0x05 command, 0x06 response, 0x11 nACK (Codec 14: IMEI did not match). */
  type: number;
  /** Payload decoded as text (latin1 control characters kept). */
  text: string;
  payload: Uint8Array;
  /** Codec 13 only. */
  timestamp?: Date;
  /** Codec 14 only. */
  imei?: string;
  crc: Crc;
  warnings: string[];
}

/** First packet a device sends over TCP: 2-byte length followed by the IMEI in ASCII. */
export interface ImeiPacket {
  kind: 'imei';
  imei: string;
  warnings: string[];
}

export type Packet = AvlPacket | CommandPacket | ImeiPacket;
