import { describe, expect, it } from 'vitest';
import {
  isSupportedImageType,
  jpegOrientation,
  sniffImageType,
  unsupportedImageMessage,
} from './imageFormat';

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (value: string) =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/** A JPEG prefix with an APP1 Exif segment holding one Orientation entry. */
function exifJpeg(orientation: number, littleEndian: boolean): Uint8Array {
  const tiff = new Uint8Array(8 + 2 + 12 + 4);
  const view = new DataView(tiff.buffer);
  tiff.set(littleEndian ? ascii('II') : ascii('MM'));
  view.setUint16(2, 42, littleEndian);
  view.setUint32(4, 8, littleEndian);
  view.setUint16(8, 1, littleEndian);
  view.setUint16(10, 0x0112, littleEndian);
  view.setUint16(12, 3, littleEndian); // SHORT
  view.setUint32(14, 1, littleEndian);
  view.setUint16(18, orientation, littleEndian);
  const payload = concat(ascii('Exif\0\0'), tiff);
  const length = payload.length + 2;
  return concat(
    bytes(0xff, 0xd8),
    // An APP0 segment first, as most cameras write.
    bytes(0xff, 0xe0, 0x00, 0x04, 0x00, 0x00),
    bytes(0xff, 0xe1, length >> 8, length & 0xff),
    payload,
    bytes(0xff, 0xda, 0x00, 0x02),
  );
}

describe('sniffImageType', () => {
  it('identifies formats by magic bytes', () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(
      sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
    ).toBe('png');
    expect(
      sniffImageType(concat(ascii('RIFF'), bytes(0, 0, 0, 0), ascii('WEBP'))),
    ).toBe('webp');
    expect(sniffImageType(ascii('GIF89a'))).toBe('gif');
    expect(sniffImageType(concat(bytes(0, 0, 0, 24), ascii('ftypheic')))).toBe(
      'heic',
    );
    expect(sniffImageType(concat(bytes(0, 0, 0, 24), ascii('ftypavif')))).toBe(
      'avif',
    );
  });

  it('ignores names and rejects lookalikes', () => {
    expect(sniffImageType(ascii('%PDF-1.7'))).toBeNull();
    expect(sniffImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
    expect(isSupportedImageType('gif')).toBe(false);
    expect(isSupportedImageType('webp')).toBe(true);
    expect(unsupportedImageMessage('a.gif', 'gif')).toMatch(/GIF image/);
    expect(unsupportedImageMessage('a.jpg', null)).toMatch(/not a JPG/);
  });
});

describe('jpegOrientation', () => {
  it('reads the EXIF orientation in either byte order', () => {
    for (const value of [1, 3, 6, 8])
      expect(jpegOrientation(exifJpeg(value, true))).toBe(value);
    expect(jpegOrientation(exifJpeg(5, false))).toBe(5);
  });

  it('defaults to upright when the tag is missing or invalid', () => {
    expect(jpegOrientation(bytes(0xff, 0xd8, 0xff, 0xda, 0, 2))).toBe(1);
    expect(jpegOrientation(exifJpeg(9, true))).toBe(1);
    expect(jpegOrientation(ascii('not a jpeg'))).toBe(1);
    // Truncated inside the Exif segment.
    expect(jpegOrientation(exifJpeg(6, true).subarray(0, 20))).toBe(1);
  });
});
