/**
 * A minimal store-only (method 0, no compression) ZIP writer.
 *
 * Kagaz only zips JPEG and PNG files, which are already compressed, so
 * DEFLATE would cost CPU for almost no gain. The writer emits local headers as
 * entries arrive and the central directory at the end, which lets callers keep
 * entry payloads as Blobs instead of holding every image in one buffer.
 * ZIP64 is intentionally unsupported: the limits below are enforced instead.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1)
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

/** Incremental CRC-32 (IEEE 802.3). Pass the previous result to continue. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let crc = ~previous >>> 0;
  for (let index = 0; index < bytes.length; index += 1)
    crc = CRC_TABLE[(crc ^ bytes[index]!) & 0xff]! ^ (crc >>> 8);
  return ~crc >>> 0;
}

export const ZIP_MAX_ENTRIES = 0xffff;
export const ZIP_MAX_BYTES = 0xffffffff;

export class ZipLimitError extends Error {
  override readonly name = 'ZipLimitError';
}

interface CentralRecord {
  readonly name: Uint8Array;
  readonly crc: number;
  readonly size: number;
  readonly offset: number;
  readonly time: number;
  readonly date: number;
}

/** DOS date/time as stored in ZIP headers (local time, 2-second precision). */
export function dosDateTime(value: Date): {
  readonly time: number;
  readonly date: number;
} {
  const year = Math.min(Math.max(value.getFullYear(), 1980), 2107);
  return {
    time:
      (value.getHours() << 11) |
      (value.getMinutes() << 5) |
      Math.floor(value.getSeconds() / 2),
    date:
      ((year - 1980) << 9) | ((value.getMonth() + 1) << 5) | value.getDate(),
  };
}

// General-purpose flag bit 11: file names are UTF-8.
const UTF8_FLAG = 0x0800;

export class StoreZipWriter {
  private readonly records: CentralRecord[] = [];
  private offset = 0;
  private readonly encoder = new TextEncoder();

  constructor(private readonly modified: Date = new Date()) {}

  /**
   * Returns the local header for one entry. The caller must append exactly
   * `size` payload bytes (whose CRC-32 is `crc`) right after it.
   */
  entryHeader(
    fileName: string,
    crc: number,
    size: number,
  ): Uint8Array<ArrayBuffer> {
    const name = this.encoder.encode(fileName);
    if (name.length === 0 || name.length > 0xffff)
      throw new ZipLimitError('A ZIP entry needs a name of 1–65535 bytes.');
    if (this.records.length >= ZIP_MAX_ENTRIES)
      throw new ZipLimitError('Too many files for one ZIP archive.');
    const header = new Uint8Array(30 + name.length);
    if (this.offset + header.length + size > ZIP_MAX_BYTES)
      throw new ZipLimitError('The ZIP archive would exceed 4 GiB.');
    const { time, date } = dosDateTime(this.modified);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true); // version needed: 2.0
    view.setUint16(6, UTF8_FLAG, true);
    view.setUint16(8, 0, true); // method: store
    view.setUint16(10, time, true);
    view.setUint16(12, date, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    header.set(name, 30);
    this.records.push({ name, crc, size, offset: this.offset, time, date });
    this.offset += header.length + size;
    return header;
  }

  /** Central directory plus end-of-central-directory record. */
  finish(): Uint8Array<ArrayBuffer> {
    const centralSize = this.records.reduce(
      (total, record) => total + 46 + record.name.length,
      0,
    );
    if (this.offset + centralSize + 22 > ZIP_MAX_BYTES)
      throw new ZipLimitError('The ZIP archive would exceed 4 GiB.');
    const output = new Uint8Array(centralSize + 22);
    const view = new DataView(output.buffer);
    let cursor = 0;
    for (const record of this.records) {
      view.setUint32(cursor, 0x02014b50, true);
      view.setUint16(cursor + 4, 20, true); // version made by
      view.setUint16(cursor + 6, 20, true); // version needed
      view.setUint16(cursor + 8, UTF8_FLAG, true);
      view.setUint16(cursor + 10, 0, true);
      view.setUint16(cursor + 12, record.time, true);
      view.setUint16(cursor + 14, record.date, true);
      view.setUint32(cursor + 16, record.crc, true);
      view.setUint32(cursor + 20, record.size, true);
      view.setUint32(cursor + 24, record.size, true);
      view.setUint16(cursor + 28, record.name.length, true);
      // Extra, comment, disk start, internal and external attributes stay 0.
      view.setUint32(cursor + 42, record.offset, true);
      output.set(record.name, cursor + 46);
      cursor += 46 + record.name.length;
    }
    view.setUint32(cursor, 0x06054b50, true);
    view.setUint16(cursor + 8, this.records.length, true);
    view.setUint16(cursor + 10, this.records.length, true);
    view.setUint32(cursor + 12, centralSize, true);
    view.setUint32(cursor + 16, this.offset, true);
    return output;
  }
}

/** Convenience for small in-memory archives (and tests). */
export function buildStoreZip(
  entries: readonly { readonly name: string; readonly bytes: Uint8Array }[],
  modified?: Date,
): Uint8Array {
  const writer = new StoreZipWriter(modified);
  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    parts.push(
      writer.entryHeader(entry.name, crc32(entry.bytes), entry.bytes.length),
      entry.bytes,
    );
  }
  parts.push(writer.finish());
  const output = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let cursor = 0;
  for (const part of parts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output;
}
