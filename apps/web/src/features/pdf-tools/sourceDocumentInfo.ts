import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SourceDocumentInfo } from './types';

const INFO_KEYS = {
  title: 'Title',
  author: 'Author',
  subject: 'Subject',
  keywords: 'Keywords',
  creator: 'Creator',
  producer: 'Producer',
} as const;

/**
 * Read Info-dictionary strings through the already-open PDF.js document, so
 * no source bytes are re-parsed. PDF.js types `info` as a bare object; only
 * string values are admitted.
 */
export async function readSourceDocumentInfo(
  document: PDFDocumentProxy | null,
): Promise<SourceDocumentInfo | null> {
  if (!document) return null;
  try {
    const { info } = await document.getMetadata();
    if (typeof info !== 'object' || info === null) return null;
    const record = info as Readonly<Record<string, unknown>>;
    const result: Partial<Record<keyof typeof INFO_KEYS, string>> = {};
    for (const [key, name] of Object.entries(INFO_KEYS) as [
      keyof typeof INFO_KEYS,
      string,
    ][]) {
      const value = record[name];
      if (typeof value === 'string' && value.trim()) result[key] = value.trim();
    }
    return result;
  } catch {
    // Metadata is a convenience for prefilling; a damaged Info dict is not fatal.
    return null;
  }
}
