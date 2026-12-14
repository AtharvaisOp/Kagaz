export const METADATA_FIELDS = [
  { key: 'title', label: 'Title' },
  { key: 'author', label: 'Author' },
  { key: 'subject', label: 'Subject' },
  { key: 'keywords', label: 'Keywords' },
  { key: 'creator', label: 'Creator', hint: 'App that made the original' },
  { key: 'producer', label: 'Producer', hint: 'App that wrote the PDF' },
] as const;

export type MetadataKey = (typeof METADATA_FIELDS)[number]['key'];

export type PdfMetadataFields = Readonly<Record<MetadataKey, string>>;

export const EMPTY_METADATA: PdfMetadataFields = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  creator: '',
  producer: '',
};

export const MAX_METADATA_LENGTH = 2000;

export type MetadataChange =
  | { readonly kind: 'update'; readonly fields: PdfMetadataFields }
  | { readonly kind: 'clear' };

export function validateMetadata(fields: PdfMetadataFields): string | null {
  for (const { key, label } of METADATA_FIELDS) {
    const value = fields[key];
    if (value.length > MAX_METADATA_LENGTH)
      return `${label} is limited to ${MAX_METADATA_LENGTH} characters.`;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value))
      return `${label} contains control characters.`;
  }
  return null;
}

/**
 * Prefill with the original file's values where it has them, otherwise with
 * what the exported PDF records (the export writes its own Producer/Creator).
 */
export function mergeMetadata(
  exported: PdfMetadataFields,
  source: Partial<PdfMetadataFields> | null,
): PdfMetadataFields {
  const merged: Record<MetadataKey, string> = { ...exported };
  for (const { key } of METADATA_FIELDS) {
    const value = source?.[key]?.trim();
    if (value) merged[key] = value;
  }
  return merged;
}
