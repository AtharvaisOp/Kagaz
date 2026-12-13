import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFString,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { detachAnnotations, reattachAnnotations } from './annotationTransfer';

async function annotatedPdf() {
  const document = await PDFDocument.create();
  const first = document.addPage([300, 400]);
  const second = document.addPage([300, 400]);
  const popup = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Popup',
      Rect: [0, 0, 1, 1],
    }),
  );
  const note = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [10, 10, 30, 30],
      Contents: PDFString.of('Reviewer note'),
      P: first.ref,
      Popup: popup,
    }),
  );
  (document.context.lookup(popup) as PDFDict).set(PDFName.of('Parent'), note);
  first.node.set(
    PDFName.of('Annots'),
    document.context.obj([
      note,
      popup,
      {
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [40, 40, 120, 60],
        A: { S: 'URI', URI: PDFString.of('https://example.com/') },
      },
      {
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [40, 80, 120, 100],
        Dest: [second.ref, 'Fit'],
      },
    ]),
  );
  second.node.set(PDFName.of('AA'), document.context.obj({}));
  return document.save();
}

describe('local annotation transfer around server OCR', () => {
  it('uploads pages without annotations or page actions', async () => {
    const detached = await detachAnnotations(await annotatedPdf());
    expect(detached).toMatchObject({ annotationCount: 4, detached: true });
    const upload = await PDFDocument.load(detached.uploadBytes);
    for (const page of upload.getPages()) {
      expect(page.node.has(PDFName.of('Annots'))).toBe(false);
      expect(page.node.has(PDFName.of('AA'))).toBe(false);
    }
  });

  it('leaves an annotation-free PDF byte-identical', async () => {
    const document = await PDFDocument.create();
    document.addPage();
    const bytes = await document.save();
    const detached = await detachAnnotations(bytes);
    expect(detached.detached).toBe(false);
    expect(detached.uploadBytes).toBe(bytes);
  });

  it('restores annotations onto the OCR result with page references remapped', async () => {
    const original = await annotatedPdf();
    // Simulate an OCR result: same pages, rewritten objects, no annotations.
    const stripped = (await detachAnnotations(original)).uploadBytes;
    const ocr = await PDFDocument.load(stripped);
    ocr.addPage([10, 10]);
    ocr.removePage(2);
    const restoredBytes = await reattachAnnotations(original, await ocr.save());
    const restored = await PDFDocument.load(restoredBytes);
    const [first, second] = restored.getPages();
    const annotations = first!.node.lookup(PDFName.of('Annots'), PDFArray);
    expect(annotations.size()).toBe(4);
    const note = annotations.lookup(0, PDFDict);
    expect(note.get(PDFName.of('P'))).toBe(first!.ref);
    const popup = note.lookup(PDFName.of('Popup'), PDFDict);
    expect(popup.get(PDFName.of('Parent'))).toBe(annotations.get(0));
    const internal = annotations
      .lookup(3, PDFDict)
      .lookup(PDFName.of('Dest'), PDFArray);
    expect(internal.get(0)).toBe(second!.ref);
    expect(internal.get(0)).toBeInstanceOf(PDFRef);
    expect(second!.node.has(PDFName.of('AA'))).toBe(true);
    expect(restored.getPageCount()).toBe(2);
  });

  it('refuses to restore onto a result with a different page count', async () => {
    const original = await annotatedPdf();
    const other = await PDFDocument.create();
    other.addPage();
    await expect(
      reattachAnnotations(original, await other.save()),
    ).rejects.toThrow('different page count');
  });
});
