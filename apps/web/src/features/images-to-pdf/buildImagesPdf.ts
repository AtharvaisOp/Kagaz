import { HeavyPdfError } from '../pdf-heavy-tools/uploadHeavyPdf';
import { jpegOrientation, type SupportedImageType } from './imageFormat';
import {
  orientationMatrix,
  orientationSwapsAxes,
  placeImage,
  type ImagesToPdfOptions,
} from './pageLayout';

export interface ImageSource {
  readonly file: File;
  readonly type: SupportedImageType;
}

/**
 * A failure whose message is written for the person using the tool. It
 * extends HeavyPdfError because `useDerivative` shows those messages as-is.
 */
export class ImagesToPdfError extends HeavyPdfError {
  override readonly name = 'ImagesToPdfError';
}

/**
 * WebP has no PDF filter, so it is decoded by the browser and re-encoded as
 * lossless PNG. JPEG and PNG bytes are embedded unchanged.
 */
async function webpToPng(file: File): Promise<Uint8Array> {
  let bitmap: ImageBitmap | null = null;
  const canvas = document.createElement('canvas');
  try {
    bitmap = await createImageBitmap(file);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas2D unavailable.');
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!blob) throw new Error('PNG encoding failed.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap?.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Builds one page per image, in order. Images are read and embedded one at a
 * time; pdf-lib keeps the embedded streams until `save()`.
 */
export async function buildImagesPdf(
  images: readonly ImageSource[],
  options: ImagesToPdfOptions,
  signal: AbortSignal,
  onProgress: (current: number, total: number) => void,
): Promise<Uint8Array> {
  if (images.length === 0)
    throw new ImagesToPdfError('Add at least one image.');
  const {
    PDFDocument,
    concatTransformationMatrix,
    drawObject,
    popGraphicsState,
    pushGraphicsState,
  } = await import('pdf-lib');
  signal.throwIfAborted();
  const pdf = await PDFDocument.create();
  pdf.setProducer('Kagaz');
  pdf.setCreator('Kagaz');

  for (const [index, source] of images.entries()) {
    onProgress(index + 1, images.length);
    let bytes: Uint8Array;
    try {
      bytes =
        source.type === 'webp'
          ? await webpToPng(source.file)
          : new Uint8Array(await source.file.arrayBuffer());
    } catch {
      throw new ImagesToPdfError(`${source.file.name} could not be read.`);
    }
    signal.throwIfAborted();
    let embedded;
    try {
      embedded =
        source.type === 'jpeg'
          ? await pdf.embedJpg(bytes)
          : await pdf.embedPng(bytes);
    } catch {
      throw new ImagesToPdfError(
        `${source.file.name} appears to be damaged or uses an unsupported ${source.type === 'jpeg' ? 'JPEG' : 'PNG'} variant.`,
      );
    }
    signal.throwIfAborted();
    const orientation = source.type === 'jpeg' ? jpegOrientation(bytes) : 1;
    const swap = orientationSwapsAxes(orientation);
    const placement = placeImage(
      swap ? embedded.height : embedded.width,
      swap ? embedded.width : embedded.height,
      options,
    );
    const page = pdf.addPage([placement.pageWidth, placement.pageHeight]);
    const name = page.node.newXObject('Image', embedded.ref);
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...orientationMatrix(orientation, placement)),
      drawObject(name),
      popGraphicsState(),
    );
  }
  signal.throwIfAborted();
  return pdf.save();
}
