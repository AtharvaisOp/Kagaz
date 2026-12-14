import { ImagesToPdfDialog } from '../images-to-pdf/ImagesToPdfDialog';
import { ConvertDialog } from '../office-conversion/ConvertDialog';
import { PdfToImagesDialog } from '../pdf-to-images/PdfToImagesDialog';
import { ProtectDialog } from '../pdf-security/ProtectDialog';
import { UnlockDialog } from '../pdf-security/UnlockDialog';
import { CropDialog } from '../pdf-crop/CropDialog';
import { MetadataDialog } from '../pdf-metadata/MetadataDialog';
import { PageNumbersDialog } from '../pdf-page-numbers/PageNumbersDialog';
import type { ToolCategory, ToolDefinition } from './types';

export const TOOL_CATEGORIES: readonly {
  readonly id: ToolCategory;
  readonly label: string;
}[] = [
  { id: 'organize', label: 'Organize' },
  { id: 'edit', label: 'Edit & sign' },
  { id: 'optimize', label: 'Optimize' },
  { id: 'convert', label: 'Convert' },
  { id: 'security', label: 'Security' },
];

/**
 * Every tool Kagaz offers, in directory order. New tools register here and
 * nowhere else: the landing directory, the in-editor tools menu and the
 * `#/tools/<id>` links all read this list.
 */
export const TOOLS: readonly ToolDefinition[] = [
  {
    id: 'merge',
    title: 'Merge PDF',
    summary: 'Combine several PDFs into one, in any order.',
    category: 'organize',
    usesServer: false,
    kind: 'workspace',
    action: 'add-files',
  },
  {
    id: 'split',
    title: 'Split & extract',
    summary: 'Save chosen pages or ranges as a new PDF.',
    category: 'organize',
    usesServer: false,
    kind: 'workspace',
    action: 'extract',
  },
  {
    id: 'organize',
    title: 'Organize pages',
    summary: 'Reorder, rotate and delete pages.',
    category: 'organize',
    usesServer: false,
    kind: 'workspace',
    action: 'page-manager',
  },
  {
    id: 'edit',
    title: 'Edit & annotate',
    summary: 'Add text, highlights, shapes, drawings and images.',
    category: 'edit',
    usesServer: false,
    kind: 'workspace',
    action: 'annotate',
  },
  {
    id: 'sign',
    title: 'Sign PDF',
    summary: 'Draw, type or upload a visual signature.',
    category: 'edit',
    usesServer: false,
    kind: 'workspace',
    action: 'sign',
  },
  {
    id: 'fill-forms',
    title: 'Fill forms',
    summary: 'Type into PDF form fields and flatten on export.',
    category: 'edit',
    usesServer: false,
    kind: 'workspace',
    action: 'forms',
  },
  {
    id: 'watermark',
    title: 'Watermark',
    summary: 'Stamp text or an image across chosen pages.',
    category: 'edit',
    usesServer: false,
    kind: 'workspace',
    action: 'watermark',
  },
  {
    id: 'redact',
    title: 'Redact',
    summary: 'Permanently black out sensitive content.',
    category: 'security',
    usesServer: false,
    kind: 'workspace',
    action: 'redact',
  },
  {
    id: 'protect',
    title: 'Protect PDF',
    summary: 'Add an open password and AES-256 encryption.',
    category: 'security',
    usesServer: true,
    kind: 'derivative',
    Dialog: ProtectDialog,
  },
  {
    id: 'unlock',
    title: 'Unlock PDF',
    summary: 'Remove a password you know from an encrypted PDF.',
    category: 'security',
    usesServer: true,
    kind: 'standalone',
    Dialog: UnlockDialog,
  },
  {
    id: 'compress',
    title: 'Compress PDF',
    summary: 'Shrink file size with a quality preset.',
    category: 'optimize',
    usesServer: true,
    kind: 'workspace',
    action: 'compress',
  },
  {
    id: 'ocr',
    title: 'OCR PDF',
    summary: 'Make scanned pages searchable and selectable.',
    category: 'optimize',
    usesServer: true,
    kind: 'workspace',
    action: 'ocr',
  },
  {
    id: 'office-to-pdf',
    title: 'Office to PDF',
    summary: 'Convert Word, PowerPoint and Excel files.',
    category: 'convert',
    usesServer: true,
    kind: 'standalone',
    Dialog: ConvertDialog,
  },
  {
    id: 'pdf-to-images',
    title: 'PDF to images',
    summary: 'Save pages as JPG or PNG images.',
    category: 'convert',
    usesServer: false,
    kind: 'derivative',
    Dialog: PdfToImagesDialog,
  },
  {
    id: 'images-to-pdf',
    title: 'Images to PDF',
    summary: 'Turn JPG, PNG and WebP images into one PDF.',
    category: 'convert',
    usesServer: false,
    kind: 'standalone',
    Dialog: ImagesToPdfDialog,
  },
  {
    id: 'assistant',
    title: 'AI Assistant',
    summary: 'Search, summarize and act on your document.',
    category: 'edit',
    usesServer: false,
    kind: 'workspace',
    action: 'assistant',
  },
  {
    id: 'page-numbers',
    title: 'Page numbers',
    summary: 'Add page numbers, Bates labels, headers and footers.',
    category: 'edit',
    usesServer: false,
    kind: 'derivative',
    Dialog: PageNumbersDialog,
  },
  {
    id: 'crop',
    title: 'Crop pages',
    summary: 'Trim page margins on every page or a range.',
    category: 'organize',
    usesServer: false,
    kind: 'derivative',
    Dialog: CropDialog,
  },
  {
    id: 'metadata',
    title: 'Edit metadata',
    summary: 'Change title and author, or strip all metadata.',
    category: 'edit',
    usesServer: false,
    kind: 'derivative',
    Dialog: MetadataDialog,
  },
];

export function findTool(id: string | null): ToolDefinition | null {
  if (!id) return null;
  return TOOLS.find((tool) => tool.id === id) ?? null;
}
