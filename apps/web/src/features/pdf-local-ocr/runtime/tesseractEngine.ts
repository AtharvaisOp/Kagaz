import type { Worker as TesseractWorker } from 'tesseract.js';
import workerScriptUrl from 'tesseract.js/dist/worker.min.js?url';
import coreSimdUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import type { RecognizedWord } from '../model/ocrText';

/**
 * Same-origin Tesseract assets. The default tesseract.js configuration loads
 * its worker, WebAssembly core and language data from public CDNs; Kagaz
 * serves all three itself so OCR works offline-after-first-load and no
 * third party learns that a document is being processed.
 *
 * The English LSTM model is emitted at /tessdata/eng.traineddata.gz by the
 * `localOcrLanguageData` Vite plugin and cached in IndexedDB by tesseract.js.
 */
export const LANGUAGE_DATA_PATH = '/tessdata';

// Smallest module using a v128 instruction (from wasm-feature-detect).
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8,
  0, 65, 0, 253, 15, 253, 98, 11,
]);

function absolute(url: string): string {
  // tesseract.js starts its worker from a blob: URL, where relative URLs fail.
  return new URL(url, window.location.href).href;
}

export function supportsWasmSimd(): boolean {
  try {
    return WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}

export interface RecognitionEngine {
  recognize(
    image: HTMLCanvasElement,
    signal: AbortSignal,
  ): Promise<readonly (readonly RecognizedWord[])[]>;
  terminate(): Promise<void>;
}

export async function createTesseractEngine(): Promise<RecognitionEngine> {
  const { createWorker, OEM } = await import('tesseract.js');
  const worker: TesseractWorker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: absolute(workerScriptUrl),
    corePath: absolute(supportsWasmSimd() ? coreSimdUrl : coreUrl),
    langPath: absolute(LANGUAGE_DATA_PATH),
    gzip: true,
    cacheMethod: 'write',
    logger: () => {},
    errorHandler: () => {},
  });
  let terminated = false;
  // One recognition at a time: the queue in useAutoLocalOcr already
  // serializes pages, and this guards against overlapping callers.
  let tail: Promise<unknown> = Promise.resolve();
  return {
    recognize(image, signal) {
      const job = tail.then(async () => {
        signal.throwIfAborted();
        const { data } = await worker.recognize(
          image,
          {},
          { text: false, blocks: true },
        );
        signal.throwIfAborted();
        const lines: RecognizedWord[][] = [];
        for (const block of data.blocks ?? [])
          for (const paragraph of block.paragraphs)
            for (const line of paragraph.lines)
              lines.push(
                line.words.map((word) => ({
                  text: word.text,
                  bbox: word.bbox,
                  confidence: word.confidence,
                })),
              );
        return lines;
      });
      tail = job.catch(() => {});
      return job;
    },
    async terminate() {
      if (terminated) return;
      terminated = true;
      await worker.terminate();
    },
  };
}
