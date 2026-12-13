import { DownloadIcon, FileIcon } from '../../components/icons';

/**
 * Success actions shared by the server-tool dialogs: keep the result in the
 * editor (secondary) or save it as a download (primary).
 */
export function DerivativeResultActions({
  downloadLabel,
  onDownload,
  onOpenInWorkspace,
}: {
  readonly downloadLabel: string;
  readonly onDownload: () => void;
  readonly onOpenInWorkspace?: () => void;
}) {
  return (
    <>
      {onOpenInWorkspace ? (
        <button
          type="button"
          className="text-button"
          onClick={onOpenInWorkspace}
        >
          <FileIcon className="size-4" />
          Open in Kagaz
        </button>
      ) : null}
      <button type="button" className="primary-button" onClick={onDownload}>
        <DownloadIcon className="size-4" />
        {downloadLabel}
      </button>
    </>
  );
}
