export interface FileLoadIssue {
  readonly fileName: string;
  readonly message: string;
  /** An in-app link that resolves the issue, e.g. the Unlock tool. */
  readonly action?: { readonly href: string; readonly label: string };
}

export interface LoadingProgress {
  readonly currentIndex: number;
  readonly total: number;
  readonly fileName: string;
}
