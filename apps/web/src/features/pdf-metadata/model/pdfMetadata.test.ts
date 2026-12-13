import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { mergeMetadata, validateMetadata } from './metadataFields';
import { readPdfMetadata, writePdfMetadata } from './pdfMetadata';

async function fixture({ xmp = false } = {}) {
  const document = await PDFDocument.create();
  document.addPage();
  document.setTitle('Quarterly report');
  document.setAuthor('Finance');
  document.setProducer('Kagaz export');
  if (xmp) {
    const stream = document.context.stream('<x:xmpmeta/>', {
      Type: 'Metadata',
      Subtype: 'XML',
    });
    document.catalog.set(
      PDFName.of('Metadata'),
      document.context.register(stream),
    );
  }
  return document.save();
}

describe('PDF metadata', () => {
  it('reads the Info dictionary and notices XMP', async () => {
    const result = await readPdfMetadata(await fixture({ xmp: true }));
    expect(result.fields).toMatchObject({
      title: 'Quarterly report',
      author: 'Finance',
      producer: 'Kagaz export',
      subject: '',
    });
    expect(result.hasXmp).toBe(true);
  });

  it('updates fields, keeps Unicode, drops empty ones and stale XMP', async () => {
    const result = await writePdfMetadata(
      await fixture({ xmp: true }),
      {
        kind: 'update',
        fields: {
          title: 'Rapport — été',
          author: '',
          subject: 'Budget',
          keywords: 'finance, 2026',
          creator: 'Writer',
          producer: 'Kagaz',
        },
      },
      new Date('2026-12-01T00:00:00Z'),
    );
    expect(result.removedXmp).toBe(true);
    const output = await PDFDocument.load(result.bytes, {
      updateMetadata: false,
    });
    expect(output.getTitle()).toBe('Rapport — été');
    expect(output.getAuthor()).toBeUndefined();
    expect(output.getSubject()).toBe('Budget');
    expect(output.getKeywords()).toBe('finance, 2026');
    expect(output.getProducer()).toBe('Kagaz');
    expect(output.getModificationDate()?.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(output.catalog.has(PDFName.of('Metadata'))).toBe(false);
  });

  it('removes the Info dictionary and XMP for privacy', async () => {
    const result = await writePdfMetadata(await fixture({ xmp: true }), {
      kind: 'clear',
    });
    const text = new TextDecoder('latin1').decode(result.bytes);
    expect(text).not.toMatch(/\/Info\b/);
    expect(text).not.toContain('xmpmeta');
    const output = await PDFDocument.load(result.bytes, {
      updateMetadata: false,
    });
    expect(output.getTitle()).toBeUndefined();
    expect(output.getProducer()).toBeUndefined();
    expect(output.getPageCount()).toBe(1);
  });

  it('prefers the original file values when prefilling', () => {
    expect(
      mergeMetadata(
        {
          title: '',
          author: '',
          subject: '',
          keywords: '',
          creator: 'pdf-lib',
          producer: 'pdf-lib',
        },
        { title: 'Original', producer: 'Word' },
      ),
    ).toMatchObject({
      title: 'Original',
      creator: 'pdf-lib',
      producer: 'Word',
    });
  });

  it('rejects control characters and overlong values', () => {
    const base = {
      title: '',
      author: '',
      subject: '',
      keywords: '',
      creator: '',
      producer: '',
    };
    expect(validateMetadata({ ...base, title: 'a\u0001' })).toMatch(/control/);
    expect(validateMetadata({ ...base, author: 'x'.repeat(2001) })).toMatch(
      /2000/,
    );
  });
});
