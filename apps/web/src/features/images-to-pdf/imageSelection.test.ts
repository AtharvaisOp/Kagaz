import { describe, expect, it } from 'vitest';
import {
  MAX_IMAGES,
  MAX_TOTAL_BYTES,
  admitImages,
  imagesPdfName,
  moveItem,
} from './imageSelection';

describe('admitImages', () => {
  it('admits supported images and explains every rejection', () => {
    const result = admitImages({ count: 0, bytes: 0 }, [
      { name: 'a.jpg', size: 10, sniffed: 'jpeg' },
      { name: 'fake.png', size: 10, sniffed: null },
      { name: 'b.gif', size: 10, sniffed: 'gif' },
      { name: 'empty.png', size: 0, sniffed: 'png' },
      { name: 'c.webp', size: 10, sniffed: 'webp' },
    ]);
    expect(result.admitted).toEqual([
      { index: 0, type: 'jpeg' },
      { index: 4, type: 'webp' },
    ]);
    expect(result.rejections).toEqual([
      'fake.png is not a JPG, PNG or WebP image.',
      'b.gif is a GIF image. Use JPG, PNG or WebP.',
      'empty.png is empty.',
    ]);
  });

  it('enforces the image-count and total-size limits', () => {
    const count = admitImages({ count: MAX_IMAGES - 1, bytes: 0 }, [
      { name: '1.png', size: 1, sniffed: 'png' },
      { name: '2.png', size: 1, sniffed: 'png' },
      { name: '3.png', size: 1, sniffed: 'png' },
    ]);
    expect(count.admitted).toHaveLength(1);
    expect(count.rejections).toEqual([
      `2 images were not added: one PDF can hold up to ${MAX_IMAGES} images.`,
    ]);
    const size = admitImages({ count: 0, bytes: MAX_TOTAL_BYTES - 5 }, [
      { name: 'big.jpg', size: 10, sniffed: 'jpeg' },
      { name: 'small.jpg', size: 5, sniffed: 'jpeg' },
    ]);
    expect(size.admitted).toEqual([{ index: 1, type: 'jpeg' }]);
    expect(size.rejections[0]).toMatch(/^big\.jpg was not added: .*200 MB/);
  });
});

describe('moveItem', () => {
  it('moves by an offset and clamps at both ends', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 5)).toEqual(['a', 'b', 'c']);
  });
});

describe('imagesPdfName', () => {
  it('names single-image PDFs after the image', () => {
    expect(imagesPdfName(['Holiday photo.JPG'])).toBe('Holiday photo.pdf');
    expect(imagesPdfName(['a:b.png'])).toBe('a-b.pdf');
    expect(imagesPdfName(['.png'])).toBe('kagaz-images.pdf');
    expect(imagesPdfName(['a.png', 'b.png'])).toBe('kagaz-images.pdf');
  });
});
