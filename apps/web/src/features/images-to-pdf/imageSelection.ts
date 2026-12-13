import { sanitizePdfFileName } from '../../lib/pdf-export/fileNames';
import {
  isSupportedImageType,
  unsupportedImageMessage,
  type SniffedImageType,
  type SupportedImageType,
} from './imageFormat';

export const MAX_IMAGES = 200;
export const MAX_TOTAL_BYTES = 200 * 1024 * 1024;

export interface ImageCandidate {
  readonly name: string;
  readonly size: number;
  /** From the file's leading bytes. */
  readonly sniffed: SniffedImageType | null;
}

export interface AdmittedImage {
  /** Index into the candidates passed to `admitImages`. */
  readonly index: number;
  readonly type: SupportedImageType;
}

/**
 * Accepts candidates in order until a limit is reached; every rejection gets
 * a message naming the file and the reason.
 */
export function admitImages(
  current: { readonly count: number; readonly bytes: number },
  candidates: readonly ImageCandidate[],
): { readonly admitted: AdmittedImage[]; readonly rejections: string[] } {
  const admitted: AdmittedImage[] = [];
  const rejections: string[] = [];
  let count = current.count;
  let bytes = current.bytes;
  let countRejections = 0;
  for (const [index, candidate] of candidates.entries()) {
    if (candidate.size === 0) {
      rejections.push(`${candidate.name} is empty.`);
      continue;
    }
    if (!isSupportedImageType(candidate.sniffed)) {
      rejections.push(
        unsupportedImageMessage(candidate.name, candidate.sniffed),
      );
      continue;
    }
    if (count >= MAX_IMAGES) {
      countRejections += 1;
      continue;
    }
    if (bytes + candidate.size > MAX_TOTAL_BYTES) {
      rejections.push(
        `${candidate.name} was not added: images are limited to ${MAX_TOTAL_BYTES / 1024 / 1024} MB in total.`,
      );
      continue;
    }
    admitted.push({ index, type: candidate.sniffed });
    count += 1;
    bytes += candidate.size;
  }
  if (countRejections > 0)
    rejections.push(
      `${countRejections} ${countRejections === 1 ? 'image was' : 'images were'} not added: one PDF can hold up to ${MAX_IMAGES} images.`,
    );
  return { admitted, rejections };
}

/** Moves the item at `from` by `offset` positions, clamped to the list. */
export function moveItem<T>(
  items: readonly T[],
  from: number,
  offset: number,
): T[] {
  const to = Math.min(Math.max(from + offset, 0), items.length - 1);
  const next = [...items];
  if (from < 0 || from >= items.length || to === from) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** `photos.pdf` for one image, otherwise `kagaz-images.pdf`. */
export function imagesPdfName(imageNames: readonly string[]): string {
  if (imageNames.length !== 1) return 'kagaz-images.pdf';
  return sanitizePdfFileName(
    (imageNames[0] ?? '').replace(/\.[^.]*$/, ''),
    'kagaz-images',
  );
}
