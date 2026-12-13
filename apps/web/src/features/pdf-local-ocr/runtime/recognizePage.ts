import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { acquirePdfPage } from '../../pdf-workspace/runtime/pdfPageLifecycle';
import type { LocalOcrPageState } from '../model/localOcrStore';
import { wordsToPageText } from '../model/ocrText';
import type { RecognitionEngine } from './tesseractEngine';

/** ~300 DPI is Tesseract's sweet spot; the pixel cap bounds canvas memory. */
export const RECOGNITION_RASTER = {
  dpi: 300,
  maximumPixels: 12_000_000,
} as const;

export function recognitionScale(width: number, height: number): number {
  const dpiScale = RECOGNITION_RASTER.dpi / 72;
  const pixelScale = Math.sqrt(
    RECOGNITION_RASTER.maximumPixels / Math.max(1, width * height),
  );
  return Math.max(0.5, Math.min(dpiScale, pixelScale));
}

export async function pageHasText(page: PDFPageProxy): Promise<boolean> {
  const content = await page.getTextContent({ includeMarkedContent: false });
  return content.items.some(
    (item) => 'str' in item && item.str.trim().length > 0,
  );
}

/**
 * Recognizes one source page entirely in the browser. Pages that already
 * carry text are left alone: their own text layer is authoritative.
 */
export async function recognizePage(
  document: PDFDocumentProxy,
  pageIndex: number,
  /** Called only when a page needs recognition, so text PDFs never load it. */
  getEngine: () => Promise<RecognitionEngine>,
  signal: AbortSignal,
): Promise<LocalOcrPageState> {
  const lease = acquirePdfPage(document, pageIndex + 1);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const page = await lease.page;
    signal.throwIfAborted();
    if (await pageHasText(page)) return { status: 'has-text' };
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: recognitionScale(base.width, base.height),
    });
    canvas = window.document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return { status: 'failed' };
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const task = page.render({ canvas, canvasContext: context, viewport });
    const cancel = () => task.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try {
      await task.promise;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
    signal.throwIfAborted();
    const engine = await getEngine();
    signal.throwIfAborted();
    const lines = await engine.recognize(canvas, signal);
    const text = wordsToPageText(lines, (x, y) => {
      const [px, py] = viewport.convertToPdfPoint(x, y) as [number, number];
      return [px, py];
    });
    return { status: 'recognized', text };
  } finally {
    if (canvas) {
      // Release the raster immediately; large canvases are costly on mobile.
      canvas.width = 0;
      canvas.height = 0;
    }
    lease.release(true);
  }
}
