import type { PDFObject } from 'pdf-lib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from 'pdf-lib';

/**
 * OCR runs on the server under a deliberately narrow input policy: source
 * annotations, external links and page actions are rejected there because
 * their retention cannot be verified after OCRmyPDF rewrites a page.
 *
 * Instead of weakening that policy, the browser uploads a copy without page
 * annotations or page actions, then copies the original annotations back onto
 * the verified OCR result locally. Annotation data never leaves the device.
 * OCR keeps every page's MediaBox, so annotation rectangles remain valid.
 */

const PAGE_KEYS_REMOVED_FOR_UPLOAD = ['Annots', 'AA'] as const;
/** Bound hostile or accidental object graphs during the local deep copy. */
const MAXIMUM_COPIED_OBJECTS = 50_000;

export class AnnotationTransferError extends Error {}

export interface DetachedAnnotations {
  /** Bytes safe to upload: identical pages without annotations or page actions. */
  readonly uploadBytes: Uint8Array;
  /** Number of source annotations kept locally for reattachment. */
  readonly annotationCount: number;
  /** Whether anything was removed and must be restored after OCR. */
  readonly detached: boolean;
}

function pageAnnotationCount(page: PDFDict): number {
  const annotations = page.lookup(PDFName.of('Annots'));
  return annotations instanceof PDFArray ? annotations.size() : 0;
}

export async function detachAnnotations(
  bytes: Uint8Array,
): Promise<DetachedAnnotations> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  let annotationCount = 0,
    changed = false;
  for (const page of document.getPages()) {
    annotationCount += pageAnnotationCount(page.node);
    for (const key of PAGE_KEYS_REMOVED_FOR_UPLOAD)
      if (page.node.has(PDFName.of(key))) {
        page.node.delete(PDFName.of(key));
        changed = true;
      }
  }
  if (!changed)
    return { uploadBytes: bytes, annotationCount: 0, detached: false };
  return {
    uploadBytes: await document.save({ updateFieldAppearances: false }),
    annotationCount,
    detached: true,
  };
}

/**
 * Deep-copies annotations from `original` into `ocr`, remapping every
 * reference to an original page onto the matching OCR page. References to
 * page objects outside the page tree are dropped rather than duplicated.
 */
export async function reattachAnnotations(
  original: Uint8Array,
  ocrBytes: Uint8Array,
): Promise<Uint8Array> {
  const source = await PDFDocument.load(original, { updateMetadata: false });
  const target = await PDFDocument.load(ocrBytes, { updateMetadata: false });
  const sourcePages = source.getPages(),
    targetPages = target.getPages();
  if (sourcePages.length !== targetPages.length)
    throw new AnnotationTransferError(
      'The OCR result has a different page count, so annotations could not be restored.',
    );
  const pageMap = new Map<string, PDFRef>();
  sourcePages.forEach((page, index) =>
    pageMap.set(page.ref.toString(), targetPages[index]!.ref),
  );
  const copied = new Map<string, PDFRef>();
  let budget = MAXIMUM_COPIED_OBJECTS;

  const copy = (value: PDFObject): PDFObject => {
    if ((budget -= 1) < 0)
      throw new AnnotationTransferError(
        'These annotations are too complex to restore after OCR.',
      );
    if (value instanceof PDFRef) {
      const key = value.toString();
      const page = pageMap.get(key);
      if (page) return page;
      const existing = copied.get(key);
      if (existing) return existing;
      const resolved = source.context.lookup(value);
      if (
        resolved instanceof PDFDict &&
        resolved.get(PDFName.of('Type')) === PDFName.of('Page')
      )
        return PDFNull;
      if (!resolved) return PDFNull;
      // Reserve first so cycles (annotation ↔ popup) terminate.
      const reserved = target.context.nextRef();
      copied.set(key, reserved);
      target.context.assign(reserved, copy(resolved));
      return reserved;
    }
    if (value instanceof PDFDict) {
      const result = target.context.obj({});
      for (const [name, child] of value.entries())
        result.set(name, copy(child));
      return result;
    }
    if (value instanceof PDFArray) {
      const result = target.context.obj([]);
      for (let index = 0; index < value.size(); index++)
        result.push(copy(value.get(index)));
      return result;
    }
    if (value instanceof PDFRawStream) {
      const dict = copy(value.dict);
      if (!(dict instanceof PDFDict))
        throw new AnnotationTransferError('Invalid annotation stream.');
      return PDFRawStream.of(dict, value.contents.slice());
    }
    if (value instanceof PDFStream)
      throw new AnnotationTransferError(
        'An annotation stream could not be restored after OCR.',
      );
    // Names, numbers, strings, booleans and null are immutable values.
    return value;
  };

  let restored = 0;
  sourcePages.forEach((page, index) => {
    const annotations = page.node.lookup(PDFName.of('Annots'));
    const actions = page.node.get(PDFName.of('AA'));
    const targetNode = targetPages[index]!.node;
    if (annotations instanceof PDFArray && annotations.size() > 0) {
      const copiedAnnotations = copy(annotations);
      if (!(copiedAnnotations instanceof PDFArray))
        throw new AnnotationTransferError('Invalid annotation array.');
      targetNode.set(PDFName.of('Annots'), copiedAnnotations);
      restored += annotations.size();
    }
    if (actions) targetNode.set(PDFName.of('AA'), copy(actions));
  });
  if (restored === 0 && copied.size === 0) return ocrBytes;
  return target.save({ updateFieldAppearances: false });
}
