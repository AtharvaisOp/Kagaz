import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
} from 'pdf-lib';
import {
  validateMetadata,
  type MetadataChange,
  type MetadataKey,
  type PdfMetadataFields,
} from './metadataFields';
import { PageToolError } from '../../pdf-tools/model/pageScope';

const INFO_KEYS: Readonly<Record<MetadataKey, string>> = {
  title: 'Title',
  author: 'Author',
  subject: 'Subject',
  keywords: 'Keywords',
  creator: 'Creator',
  producer: 'Producer',
};

export interface MetadataInspection {
  readonly fields: PdfMetadataFields;
  readonly hasXmp: boolean;
}

export interface MetadataResult {
  readonly bytes: Uint8Array;
  readonly removedXmp: boolean;
}

function load(bytes: Uint8Array) {
  // updateMetadata: false keeps pdf-lib from stamping its own Producer/dates.
  return PDFDocument.load(bytes, { updateMetadata: false });
}

export async function readPdfMetadata(
  bytes: Uint8Array,
): Promise<MetadataInspection> {
  const document = await load(bytes);
  return {
    fields: {
      title: document.getTitle() ?? '',
      author: document.getAuthor() ?? '',
      subject: document.getSubject() ?? '',
      keywords: document.getKeywords() ?? '',
      creator: document.getCreator() ?? '',
      producer: document.getProducer() ?? '',
    },
    hasXmp: document.catalog.has(PDFName.of('Metadata')),
  };
}

function removeXmp(document: PDFDocument): boolean {
  const key = PDFName.of('Metadata');
  const entry = document.catalog.get(key);
  if (!entry) return false;
  document.catalog.delete(key);
  if (entry instanceof PDFRef) document.context.delete(entry);
  return true;
}

function existingInfo(document: PDFDocument): PDFDict | undefined {
  const info = document.context.trailerInfo.Info;
  return info ? document.context.lookupMaybe(info, PDFDict) : undefined;
}

/**
 * Update the document Info dictionary, or remove it together with the XMP
 * metadata stream. When updating, an existing XMP stream is removed too:
 * readers prefer XMP, so stale XMP would hide the new values.
 */
export async function writePdfMetadata(
  bytes: Uint8Array,
  change: MetadataChange,
  now: Date = new Date(),
): Promise<MetadataResult> {
  const document = await load(bytes);
  const removedXmp = removeXmp(document);
  if (change.kind === 'clear') {
    const info = document.context.trailerInfo.Info;
    if (info instanceof PDFRef) document.context.delete(info);
    document.context.trailerInfo.Info = undefined;
    return { bytes: await document.save(), removedXmp };
  }
  const invalid = validateMetadata(change.fields);
  if (invalid) throw new PageToolError(invalid);
  let info = existingInfo(document);
  if (!info) {
    info = document.context.obj({});
    document.context.trailerInfo.Info = document.context.register(info);
  }
  for (const [key, name] of Object.entries(INFO_KEYS) as [
    MetadataKey,
    string,
  ][]) {
    const value = change.fields[key].trim();
    if (value) info.set(PDFName.of(name), PDFHexString.fromText(value));
    else info.delete(PDFName.of(name));
  }
  info.set(PDFName.of('ModDate'), PDFString.fromDate(now));
  return { bytes: await document.save(), removedXmp };
}
