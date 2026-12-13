import { describe, expect, it } from 'vitest';
import {
  StoreZipWriter,
  ZipLimitError,
  buildStoreZip,
  crc32,
  dosDateTime,
} from './storeZip';

const text = (value: string) => new TextEncoder().encode(value);

/** A tiny reader that walks the central directory the way unzip tools do. */
function readZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  let cursor = view.getUint32(end + 16, true);
  expect(cursor + centralSize).toBe(end);
  const entries: { name: string; data: Uint8Array; crc: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    expect(view.getUint16(cursor + 10, true)).toBe(0);
    const crc = view.getUint32(cursor + 16, true);
    const size = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const local = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(cursor + 46, cursor + 46 + nameLength),
    );
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint32(local + 14, true)).toBe(crc);
    expect(view.getUint16(local + 26, true)).toBe(nameLength);
    const start = local + 30 + nameLength;
    entries.push({ name, crc, data: bytes.subarray(start, start + size) });
    cursor += 46 + nameLength;
  }
  return entries;
}

describe('crc32', () => {
  it('matches the standard check values', () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
    expect(crc32(text('The quick brown fox jumps over the lazy dog'))).toBe(
      0x414fa339,
    );
  });

  it('can be computed incrementally', () => {
    const whole = text('incremental checksum');
    expect(crc32(whole.subarray(6), crc32(whole.subarray(0, 6)))).toBe(
      crc32(whole),
    );
  });
});

describe('store-only ZIP writer', () => {
  it('round-trips names, bytes and checksums', () => {
    const first = text('first page');
    const second = new Uint8Array(1000).map((_, index) => index % 251);
    const zip = buildStoreZip([
      { name: 'report-p01.jpg', bytes: first },
      { name: 'rapport-é-p02.png', bytes: second },
    ]);
    const entries = readZip(zip);
    expect(entries.map((entry) => entry.name)).toEqual([
      'report-p01.jpg',
      'rapport-é-p02.png',
    ]);
    expect(entries[0]?.data).toEqual(first);
    expect(entries[1]?.data).toEqual(second);
    expect(entries[1]?.crc).toBe(crc32(second));
  });

  it('marks names as UTF-8 and stores the modification time', () => {
    const modified = new Date(2026, 11, 13, 10, 30, 42);
    const zip = buildStoreZip([{ name: 'a.png', bytes: text('x') }], modified);
    const view = new DataView(zip.buffer);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800);
    const { time, date } = dosDateTime(modified);
    expect(view.getUint16(10, true)).toBe(time);
    expect(view.getUint16(12, true)).toBe(date);
    expect(date >> 9).toBe(2026 - 1980);
    expect((time & 0x1f) * 2).toBe(42);
  });

  it('writes a valid empty archive', () => {
    expect(readZip(buildStoreZip([]))).toEqual([]);
  });

  it('refuses archives beyond the non-ZIP64 limits', () => {
    const writer = new StoreZipWriter();
    expect(() => writer.entryHeader('huge.png', 0, 0xffffffff)).toThrow(
      ZipLimitError,
    );
    expect(() => writer.entryHeader('', 0, 1)).toThrow(ZipLimitError);
  });
});
