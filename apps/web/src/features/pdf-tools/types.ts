import type { ComponentType } from 'react';
import type { PdfExportController } from '../pdf-workspace/hooks/usePdfExport';

export type ToolCategory =
  'organize' | 'edit' | 'optimize' | 'convert' | 'security';

/**
 * Actions the workspace already implements. A tool of kind `workspace` maps
 * to one of these instead of owning a dialog.
 */
export type WorkspaceAction =
  | 'add-files'
  | 'extract'
  | 'page-manager'
  | 'compress'
  | 'ocr'
  | 'watermark'
  | 'annotate'
  | 'sign'
  | 'redact'
  | 'forms'
  | 'assistant';

/**
 * Contract for a tool that turns the current workspace into a new PDF or
 * file. It receives the same flattened export every download uses, so it
 * never needs to know about annotations, forms or redactions.
 */
export interface DerivativeToolProps {
  readonly prepareWorkspace: PdfExportController['prepareWorkspace'];
  /** Non-null while the workspace cannot be exported (e.g. an open text edit). */
  readonly blockReason: string | null;
  readonly onClose: () => void;
  /** Replaces the workspace with a PDF result; false when the user declines. */
  readonly onOpenInWorkspace?: (file: File) => boolean;
  /**
   * Document information of the file the first workspace page came from.
   * The export writes a fresh document, so this is the only place the
   * original title, author and so on survive.
   */
  readonly readSourceInfo?: () => Promise<SourceDocumentInfo | null>;
}

/** Info-dictionary strings of a source PDF; missing entries are omitted. */
export type SourceDocumentInfo = Partial<
  Readonly<
    Record<
      'title' | 'author' | 'subject' | 'keywords' | 'creator' | 'producer',
      string
    >
  >
>;

/** Contract for a tool that starts from files other than the workspace. */
export interface StandaloneToolProps {
  readonly onClose: () => void;
  /** Opens a PDF result as the workspace; false when the user declines. */
  readonly onOpenInWorkspace?: (file: File) => boolean;
}

interface ToolBase {
  /** URL-safe, stable: used in `#/tools/<id>` links. */
  readonly id: string;
  readonly title: string;
  /** One short sentence, shown in the directory. */
  readonly summary: string;
  readonly category: ToolCategory;
  /** True when the PDF leaves the device (server processing). */
  readonly usesServer: boolean;
}

export type ToolDefinition =
  | (ToolBase & {
      readonly kind: 'workspace';
      readonly action: WorkspaceAction;
    })
  | (ToolBase & {
      readonly kind: 'derivative';
      readonly Dialog: ComponentType<DerivativeToolProps>;
    })
  | (ToolBase & {
      readonly kind: 'standalone';
      readonly Dialog: ComponentType<StandaloneToolProps>;
    });

export interface ToolLaunch {
  readonly toolId: string;
  /** Changes on every request so the same tool can be launched twice. */
  readonly nonce: number;
}
