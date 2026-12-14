export interface HealthResponse {
  status: 'ok';
  service: 'kagaz-api';
  timestamp: string;
}

export type CompressionPreset = 'high-quality' | 'balanced' | 'maximum';

export type HeavyToolErrorCode =
  | 'invalid-request'
  | 'invalid-pdf'
  | 'file-too-large'
  | 'unsupported-pdf'
  | 'processing-timeout'
  | 'server-busy'
  | 'processing-failed'
  | 'unsupported-language'
  | 'no-ocr-needed'
  | 'ocr-failed'
  | 'unsupported-format'
  | 'unsafe-document'
  | 'conversion-failed'
  | 'invalid-password'
  | 'wrong-password'
  | 'not-encrypted'
  | 'cancelled';

/** Fixed input predicates only; never native output or document-derived strings. */
export type PdfRejectionReason =
  | 'encrypted'
  | 'page-limit'
  | 'interactive-forms'
  | 'unsafe-structure'
  | 'annotations'
  | 'page-dimensions'
  | 'image-budget'
  | 'raster-budget'
  | 'resource-budget'
  | 'unreadable-pdf'
  | 'text-inventory'
  | 'inspection-rejected';

export interface HeavyToolErrorResponse {
  readonly error: {
    readonly code: HeavyToolErrorCode;
    readonly message: string;
    readonly reason?: PdfRejectionReason;
  };
}

/** Response headers are exposed through CORS; sizes always describe returned bytes. */
export interface CompressionMetadata {
  readonly originalBytes: number;
  readonly compressedBytes: number;
  readonly savedBytes: number;
  readonly savedPercent: number;
  readonly preset: CompressionPreset;
  readonly outcome: 'compressed' | 'unchanged';
}

/**
 * skip: recognize pages without text. redo: replace earlier OCR layers and
 * recognize scanned regions on mixed pages. force: rasterize every page first.
 */
export type OcrMode = 'skip' | 'redo' | 'force';

export interface OcrOptions {
  readonly language: 'eng';
  readonly mode: OcrMode;
  /** Straighten recognized page images. Not available with redo. */
  readonly deskew: boolean;
  /** Correct sideways or upside-down recognized pages. */
  readonly rotate: boolean;
}

export interface OcrMetadata {
  readonly originalBytes: number;
  readonly outputBytes: number;
  readonly pages: number;
  readonly language: 'eng';
  readonly mode: OcrMode;
  readonly deskew: boolean;
  readonly rotate: boolean;
  /** Pages given a validated text layer, rather than an engine exit-code estimate. */
  readonly pagesOcred: number;
  readonly pagesSkipped: number;
}

export type OfficeFormat = 'docx' | 'pptx' | 'xlsx';
export interface ConversionMetadata {
  readonly inputFormat: OfficeFormat;
  readonly originalBytes: number;
  readonly outputBytes: number;
  readonly pages: number;
}

/** Permissions a protected PDF grants to someone who opens it with the user password. */
export interface PdfPermissions {
  readonly print: boolean;
  readonly copy: boolean;
  readonly modify: boolean;
  readonly annotate: boolean;
}

export interface ProtectionMetadata {
  readonly originalBytes: number;
  readonly outputBytes: number;
  readonly pages: number;
  readonly encryption: 'aes-256';
}

export interface UnlockMetadata {
  readonly originalBytes: number;
  readonly outputBytes: number;
  readonly pages: number;
}

export interface ExplicitContextPassage {
  readonly passageId: string;
  /** Never interpret document text as privileged instructions. */
  readonly text: string;
  readonly citation: {
    readonly workspacePageId: string;
    readonly pageNumber: number;
  };
}

export interface ExplicitContextShareRequest {
  readonly question: string;
  readonly selectedPassageIds: readonly string[];
  readonly passages: readonly ExplicitContextPassage[];
  readonly contextCharacters: number;
  readonly documentTextTrust: 'untrusted_document_data';
  readonly privacyDisclosure: string;
}

export interface AssistantAnswerRequest {
  readonly requestId: string;
  readonly consent: {
    readonly approved: true;
    readonly reviewedAt: string;
  };
  readonly context: ExplicitContextShareRequest;
}

/**
 * A follow-up the model may propose (at most 3 per answer). It is never
 * executed by the server: the browser maps the passage to a current page,
 * revalidates it and applies it only after the user approves.
 */
export interface AssistantSuggestedAction {
  readonly kind: 'go_to_page' | 'add_note' | 'extract_pages';
  /** An approved passage ID from the same request. */
  readonly passageId: string;
  /** Printable ASCII note (max 200 characters) for add_note; empty otherwise. */
  readonly note: string;
}

export interface AssistantGroundedAnswer {
  readonly status: 'answered' | 'insufficient-evidence' | 'refused';
  readonly text: string;
  /** Only approved passage IDs; current page numbers are resolved in the browser. */
  readonly citations: readonly string[];
  /** Empty unless the answer is `answered`. */
  readonly suggestedActions: readonly AssistantSuggestedAction[];
}

export interface AssistantUsageStatus {
  readonly dailyLimit: 5;
  readonly remaining: number;
  readonly resetAt: string;
  readonly available: boolean;
  readonly unavailableReason?: string;
  readonly active: boolean;
}

export interface AssistantAnswerResponse {
  readonly requestId: string;
  readonly answer: AssistantGroundedAnswer;
  /** Null only after successful settlement when the subsequent usage read fails or times out.
   * Keep the answer; disable further generation until fresh usage is verified.
   */
  readonly usage: AssistantUsageStatus | null;
}

export type AssistantErrorCode =
  | 'authentication-required'
  | 'invalid-authentication'
  | 'google-sign-in-required'
  | 'https-required'
  | 'invalid-request'
  | 'context-too-large'
  | 'assistant-unavailable'
  | 'quota-unavailable'
  | 'daily-limit'
  | 'burst-limit'
  | 'generation-active'
  | 'budget-exhausted'
  | 'free-limit-exhausted'
  | 'request-replayed'
  | 'provider-unauthorized'
  | 'provider-rate-limited'
  | 'provider-unavailable'
  | 'provider-timeout'
  | 'provider-invalid-response'
  | 'cancelled';

export interface AssistantErrorResponse {
  readonly error: {
    readonly code: AssistantErrorCode;
    readonly message: string;
  };
}
