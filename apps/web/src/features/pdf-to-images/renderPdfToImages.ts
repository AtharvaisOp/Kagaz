import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  PDFDocumentLoadingTask,
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist';
import { StoreZipWriter, crc32 } from '../../lib/storeZip';
import { parsePageRange } from '../pdf-workspace/model/rangeParser';
import {
  archiveName,
  describeRangeError,
  pageImageName,
  renderSize,
  type PdfToImagesOptions,
} from './imagePlan';

/** A failure whose message is written for the person using the tool. */
export class PdfToImagesError extends Error {
  override readonly name = 'PdfToImagesError';
}

export interface RenderProgress {
  /** One-based position within the selected pages. */
  readonly current: number;
  readonly total: number;
}

export interface PdfImagesResult {
  readonly blob: Blob;
  readonly fileName: string;
  readonly imageCount: number;
  /** One-based page numbers rendered below the requested resolution. */
  readonly downscaledPages: readonly number[];
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number | undefined,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(
              new PdfToImagesError(
                'The browser could not encode a page image.',
              ),
            ),
      type,
      quality,
    );
  });
}

/**
 * Renders the chosen pages of `bytes` one at a time, so at most one canvas is
 * alive. Several pages become a store-only ZIP whose entries stay as Blobs.
 */
export async function renderPdfToImages(
  bytes: Uint8Array,
  baseName: string,
  options: PdfToImagesOptions,
  signal: AbortSignal,
  onProgress: (progress: RenderProgress) => void,
): Promise<PdfImagesResult> {
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let renderTask: RenderTask | null = null;
  const abort = () => renderTask?.cancel();
  signal.addEventListener('abort', abort, { once: true });
  try {
    const pdfjs = await import('pdfjs-dist');
    signal.throwIfAborted();
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    loadingTask = pdfjs.getDocument({ data: bytes });
    const document = await loadingTask.promise;
    signal.throwIfAborted();
    const pageCount = document.numPages;
    let indexes: readonly number[];
    if (options.range.trim() === '') {
      indexes = Array.from({ length: pageCount }, (_, index) => index);
    } else {
      const parsed = parsePageRange(options.range, pageCount);
      if (!parsed.ok)
        throw new PdfToImagesError(describeRangeError(parsed.error, pageCount));
      indexes = parsed.indexes;
    }
    const mime = options.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const quality = options.format === 'jpeg' ? options.quality : undefined;
    const zip = indexes.length > 1 ? new StoreZipWriter() : null;
    const parts: BlobPart[] = [];
    const downscaledPages: number[] = [];
    let single: Blob | null = null;

    for (const [position, index] of indexes.entries()) {
      onProgress({ current: position + 1, total: indexes.length });
      let page: PDFPageProxy | null = null;
      let canvas: HTMLCanvasElement | null = null;
      try {
        page = await document.getPage(index + 1);
        signal.throwIfAborted();
        // The default viewport applies the page's /Rotate, as viewers do.
        const natural = page.getViewport({ scale: 1 });
        const size = renderSize(natural.width, natural.height, options.dpi);
        if (size.downscaled) downscaledPages.push(index + 1);
        canvas = globalThis.document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context)
          throw new PdfToImagesError(
            `The browser could not allocate an image for page ${index + 1}.`,
          );
        renderTask = page.render({
          canvas,
          canvasContext: context,
          viewport: page.getViewport({ scale: size.scale }),
          background: '#ffffff',
        });
        await renderTask.promise;
        renderTask = null;
        signal.throwIfAborted();
        const blob = await canvasToBlob(canvas, mime, quality);
        signal.throwIfAborted();
        const name = pageImageName(
          baseName,
          index + 1,
          pageCount,
          options.format,
        );
        if (zip) {
          // Read the encoded image once for its checksum, then keep the Blob.
          const encoded = new Uint8Array(await blob.arrayBuffer());
          parts.push(
            zip.entryHeader(name, crc32(encoded), encoded.length),
            blob,
          );
        } else {
          single = blob;
        }
      } finally {
        if (canvas) {
          // Releasing the backing store promptly matters for 300 DPI pages.
          canvas.width = 0;
          canvas.height = 0;
        }
        page?.cleanup();
      }
    }

    if (zip) {
      parts.push(zip.finish());
      return {
        blob: new Blob(parts, { type: 'application/zip' }),
        fileName: archiveName(baseName),
        imageCount: indexes.length,
        downscaledPages,
      };
    }
    const firstIndex = indexes[0];
    if (!single || firstIndex === undefined)
      throw new PdfToImagesError('There are no pages to convert.');
    return {
      blob: single,
      fileName: pageImageName(
        baseName,
        firstIndex + 1,
        pageCount,
        options.format,
      ),
      imageCount: 1,
      downscaledPages,
    };
  } catch (error) {
    if (signal.aborted) throw new DOMException('Cancelled.', 'AbortError');
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    if (loadingTask) await loadingTask.destroy().catch(() => undefined);
  }
}
